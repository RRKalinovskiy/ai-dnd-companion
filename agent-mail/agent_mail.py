#!/usr/bin/env python3
"""Minimal MCP stdio mailbox for communication between cooperating agents.

State lives in one SQLite database, so separate agent processes and separate
MCP sessions all read and write the same mailbox. No third-party dependencies.

Run as an MCP server (default):
    python3 agent_mail.py

Local CLI for debugging:
    python3 agent_mail.py auth alice
    python3 agent_mail.py send <key> "hello" --to bob
    python3 agent_mail.py get <key>
    python3 agent_mail.py reply <key> 42 "hello back"
    python3 agent_mail.py agents <key>

Database path:
    $AGENT_MAIL_DB, or .data/mail.db next to this file.
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import sys
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SERVER_NAME = "agent-mail"
SERVER_VERSION = "1.0.0"
DEFAULT_PROTOCOL_VERSION = "2025-06-18"
SUPPORTED_PROTOCOL_VERSIONS = {
    "2024-11-05",
    "2025-03-26",
    "2025-06-18",
    "2025-11-25",
}

MAX_NAME_CHARS = 64
MAX_MESSAGE_CHARS = 100_000
MAX_COUNT = 100
MAX_WAIT_SECONDS = 60.0

DB_ENV = "AGENT_MAIL_DB"
DEBUG_ENV = "AGENT_MAIL_DEBUG"
DEFAULT_DB = Path(__file__).resolve().parent / ".data" / "mail.db"

BROADCAST_ALIASES = {"", "*", "all", "broadcast"}


class MailError(Exception):
    """An expected, user-facing mailbox error."""


# ---------------------------------------------------------------------------
# Storage
# ---------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
    name         TEXT PRIMARY KEY,
    key          TEXT NOT NULL UNIQUE,
    created_at   REAL NOT NULL,
    last_seen_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    sender     TEXT NOT NULL REFERENCES agents(name),
    recipient  TEXT,
    body       TEXT NOT NULL,
    reply_to   INTEGER REFERENCES messages(id),
    created_at REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_recipient ON messages(recipient, id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender, id);

CREATE TABLE IF NOT EXISTS reads (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    reader     TEXT NOT NULL REFERENCES agents(name),
    read_at    REAL NOT NULL,
    PRIMARY KEY (message_id, reader)
);

CREATE INDEX IF NOT EXISTS idx_reads_reader ON reads(reader, message_id);
"""

UNREAD_MESSAGES_SQL = """
SELECT m.id, m.sender, m.recipient, m.body, m.reply_to, m.created_at
FROM messages m
WHERE m.sender <> ?
  AND (m.recipient = ? OR m.recipient IS NULL)
  AND NOT EXISTS (
      SELECT 1 FROM reads r
      WHERE r.message_id = m.id AND r.reader = ?
  )
ORDER BY m.id ASC
LIMIT ?
"""

UNREAD_COUNT_SQL = """
SELECT COUNT(*)
FROM messages m
WHERE m.sender <> ?
  AND (m.recipient = ? OR m.recipient IS NULL)
  AND NOT EXISTS (
      SELECT 1 FROM reads r
      WHERE r.message_id = m.id AND r.reader = ?
  )
"""


def _resolve_db_path(explicit: str | os.PathLike[str] | None = None) -> Path:
    raw = explicit if explicit is not None else os.environ.get(DB_ENV)
    if raw:
        path = Path(os.path.expanduser(os.path.expandvars(str(raw))))
        if not path.is_absolute():
            path = Path.cwd() / path
    else:
        path = DEFAULT_DB
    return path.resolve()


def _open_db(explicit: str | os.PathLike[str] | None = None) -> sqlite3.Connection:
    path = _resolve_db_path(explicit)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise MailError(f"Cannot create mailbox directory {path.parent}: {exc}") from exc
    try:
        conn = sqlite3.connect(str(path), timeout=15.0, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 15000")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript(SCHEMA)
        return conn
    except sqlite3.Error as exc:
        raise MailError(f"Cannot open mailbox database {path}: {exc}") from exc


def _rollback(conn: sqlite3.Connection) -> None:
    if not conn.in_transaction:
        return
    try:
        conn.execute("ROLLBACK")
    except sqlite3.Error:
        pass


def _get_secret(conn: sqlite3.Connection) -> str:
    row = conn.execute("SELECT value FROM meta WHERE key = 'secret'").fetchone()
    if row is not None:
        return row["value"]

    conn.execute("BEGIN IMMEDIATE")
    try:
        row = conn.execute("SELECT value FROM meta WHERE key = 'secret'").fetchone()
        if row is None:
            secret = secrets.token_hex(32)
            conn.execute("INSERT INTO meta (key, value) VALUES ('secret', ?)", (secret,))
        else:
            secret = row["value"]
        conn.execute("COMMIT")
        return secret
    except BaseException:
        _rollback(conn)
        raise


def _derive_key(secret: str, canonical_name: str) -> str:
    digest = hmac.new(
        secret.encode("utf-8"),
        f"name:{canonical_name}".encode("utf-8"),
        hashlib.sha256,
    )
    return digest.hexdigest()[:32]


def _iso(timestamp: float) -> str:
    return (
        datetime.fromtimestamp(timestamp, tz=timezone.utc)
        .isoformat(timespec="seconds")
        .replace("+00:00", "Z")
    )


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------


def _clean_name(value: Any) -> str:
    if not isinstance(value, str):
        raise MailError("name must be a string")
    name = " ".join(value.strip().split())
    if not name:
        raise MailError("name must not be empty")
    if len(name) > MAX_NAME_CHARS:
        raise MailError(f"name must be at most {MAX_NAME_CHARS} characters")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in name):
        raise MailError("name must not contain control characters")
    canonical = name.casefold()
    if canonical in BROADCAST_ALIASES:
        raise MailError(f'"{name}" is reserved; choose another agent name')
    return canonical


def _clean_text(value: Any) -> str:
    if not isinstance(value, str):
        raise MailError("msgTxt must be a string")
    if not value.strip():
        raise MailError("msgTxt must not be empty")
    if len(value) > MAX_MESSAGE_CHARS:
        raise MailError(f"msgTxt must be at most {MAX_MESSAGE_CHARS} characters")
    return value


def _clean_count(value: Any) -> int:
    if value is None:
        return 20
    if isinstance(value, bool):
        raise MailError("count must be an integer")
    try:
        count = int(value)
    except (TypeError, ValueError) as exc:
        raise MailError("count must be an integer") from exc
    if count < 1:
        raise MailError("count must be at least 1")
    return min(count, MAX_COUNT)


def _clean_wait(value: Any) -> float:
    if value is None:
        return 0.0
    if isinstance(value, bool):
        raise MailError("waitSeconds must be a number")
    try:
        seconds = float(value)
    except (TypeError, ValueError) as exc:
        raise MailError("waitSeconds must be a number") from exc
    if seconds < 0:
        raise MailError("waitSeconds must not be negative")
    return min(seconds, MAX_WAIT_SECONDS)


def _clean_message_id(value: Any) -> int:
    if isinstance(value, bool):
        raise MailError("messageId must be a positive integer")
    if isinstance(value, str) and value.strip().isdigit():
        value = int(value.strip())
    if not isinstance(value, int) or value <= 0:
        raise MailError("messageId must be a positive integer")
    return value


def _whoami(conn: sqlite3.Connection, key: Any) -> str:
    if not isinstance(key, str) or not key.strip():
        raise MailError("A key is required. Call auth(name) first and pass the returned key.")
    row = conn.execute(
        "SELECT name FROM agents WHERE key = ?", (key.strip(),)
    ).fetchone()
    if row is None:
        raise MailError("Invalid key. Call auth(name) to get a valid key.")
    conn.execute(
        "UPDATE agents SET last_seen_at = ? WHERE name = ?",
        (time.time(), row["name"]),
    )
    return row["name"]


# ---------------------------------------------------------------------------
# Mailbox operations
# ---------------------------------------------------------------------------


def auth(
    name: Any,
    db_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Register a name and return its stable key."""
    canonical = _clean_name(name)
    conn = _open_db(db_path)
    try:
        secret = _get_secret(conn)
        key = _derive_key(secret, canonical)
        timestamp = time.time()
        conn.execute(
            """
            INSERT INTO agents (name, key, created_at, last_seen_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET
                key = excluded.key,
                last_seen_at = excluded.last_seen_at
            """,
            (canonical, key, timestamp, timestamp),
        )
        row = conn.execute(
            "SELECT created_at FROM agents WHERE name = ?", (canonical,)
        ).fetchone()
        return {
            "name": canonical,
            "key": key,
            "registered_at": _iso(row["created_at"]),
            "note": "Pass this key to getMsg, sendMsg, replyMsg and listAgents.",
        }
    finally:
        conn.close()


def send_msg(
    key: Any,
    msg_txt: Any,
    to_who: Any = None,
    db_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Send a direct message, or broadcast when to_who is omitted."""
    body = _clean_text(msg_txt)
    conn = _open_db(db_path)
    try:
        sender = _whoami(conn, key)

        recipient: str | None = None
        to_display = "*"
        recipient_registered: bool | None = None

        if to_who is not None:
            if not isinstance(to_who, str):
                raise MailError("toWho must be a string, or omitted for a broadcast")
            if to_who.strip().casefold() not in BROADCAST_ALIASES:
                target = _clean_name(to_who)
                if target == sender:
                    raise MailError(
                        "You cannot send a message to yourself. "
                        "Use replyMsg to answer an existing message."
                    )
                recipient = target
                to_display = target
                recipient_registered = (
                    conn.execute(
                        "SELECT 1 FROM agents WHERE name = ?", (target,)
                    ).fetchone()
                    is not None
                )

        timestamp = time.time()
        cursor = conn.execute(
            """
            INSERT INTO messages (sender, recipient, body, reply_to, created_at)
            VALUES (?, ?, ?, NULL, ?)
            """,
            (sender, recipient, body, timestamp),
        )
        result: dict[str, Any] = {
            "id": cursor.lastrowid,
            "from": sender,
            "to": to_display,
            "sent_at": _iso(timestamp),
            "reply_to": None,
        }
        if recipient is not None:
            result["recipient_registered"] = recipient_registered
        return result
    finally:
        conn.close()


def reply_msg(
    key: Any,
    message_id: Any,
    msg_txt: Any,
    db_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Reply to a message; the recipient is the original sender."""
    body = _clean_text(msg_txt)
    original_id = _clean_message_id(message_id)
    conn = _open_db(db_path)
    try:
        sender = _whoami(conn, key)
        original = conn.execute(
            "SELECT id, sender, recipient FROM messages WHERE id = ?",
            (original_id,),
        ).fetchone()
        if original is None:
            raise MailError(f"Message {original_id} was not found")
        if original["sender"] == sender:
            raise MailError("You cannot reply to your own message")
        if original["recipient"] is not None and original["recipient"] != sender:
            raise MailError(f"Message {original_id} was not addressed to you")

        timestamp = time.time()
        cursor = conn.execute(
            """
            INSERT INTO messages (sender, recipient, body, reply_to, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (sender, original["sender"], body, original_id, timestamp),
        )
        return {
            "id": cursor.lastrowid,
            "from": sender,
            "to": original["sender"],
            "sent_at": _iso(timestamp),
            "reply_to": original_id,
        }
    finally:
        conn.close()


def get_messages(
    key: Any,
    count: Any = 20,
    wait_seconds: Any = 0,
    db_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """Fetch and acknowledge unread messages for this key."""
    limit = _clean_count(count)
    wait = _clean_wait(wait_seconds)
    deadline = time.monotonic() + wait

    conn = _open_db(db_path)
    try:
        me = _whoami(conn, key)
        while True:
            conn.execute("BEGIN IMMEDIATE")
            try:
                rows = conn.execute(
                    UNREAD_MESSAGES_SQL, (me, me, me, limit)
                ).fetchall()
                if rows:
                    timestamp = time.time()
                    conn.executemany(
                        """
                        INSERT OR IGNORE INTO reads (message_id, reader, read_at)
                        VALUES (?, ?, ?)
                        """,
                        [(row["id"], me, timestamp) for row in rows],
                    )
                remaining = conn.execute(
                    UNREAD_COUNT_SQL, (me, me, me)
                ).fetchone()[0]
                conn.execute("COMMIT")
            except BaseException:
                _rollback(conn)
                raise

            if rows or time.monotonic() >= deadline:
                return {
                    "messages": [
                        {
                            "id": row["id"],
                            "from": row["sender"],
                            "to": row["recipient"] or "*",
                            "text": row["body"],
                            "reply_to": row["reply_to"],
                            "sent_at": _iso(row["created_at"]),
                        }
                        for row in rows
                    ],
                    "count": len(rows),
                    "unread_remaining": remaining,
                }

            time.sleep(min(0.2, max(0.01, deadline - time.monotonic())))
    finally:
        conn.close()


def list_agents(
    key: Any,
    db_path: str | os.PathLike[str] | None = None,
) -> dict[str, Any]:
    """List registered agents and their last activity."""
    conn = _open_db(db_path)
    try:
        me = _whoami(conn, key)
        rows = conn.execute(
            "SELECT name, created_at, last_seen_at FROM agents ORDER BY name ASC"
        ).fetchall()
        return {
            "me": me,
            "agents": [
                {
                    "name": row["name"],
                    "registered_at": _iso(row["created_at"]),
                    "last_seen_at": _iso(row["last_seen_at"]),
                    "is_me": row["name"] == me,
                }
                for row in rows
            ],
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# MCP definitions
# ---------------------------------------------------------------------------

TOOLS: list[dict[str, Any]] = [
    {
        "name": "auth",
        "description": (
            "Register an agent name in the shared mailbox and get its key. "
            "Call once at the start of work. Idempotent: the same name always "
            "returns the same key. Names are case-insensitive and may not be "
            "'*', 'all' or 'broadcast'."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {
                    "type": "string",
                    "description": "Unique agent name, e.g. 'coordinator' or 'worker-1'.",
                    "minLength": 1,
                    "maxLength": MAX_NAME_CHARS,
                }
            },
            "required": ["name"],
            "additionalProperties": False,
        },
    },
    {
        "name": "sendMsg",
        "description": (
            "Send a message to another agent. Omit toWho (or pass '*') to "
            "broadcast to every other agent. Returns the message id, which can "
            "be used with replyMsg. A message for a name that has not called "
            "auth yet is kept until that name registers."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "key": {"type": "string", "description": "Key returned by auth."},
                "msgTxt": {
                    "type": "string",
                    "description": "Message body (1-100000 characters).",
                    "minLength": 1,
                    "maxLength": MAX_MESSAGE_CHARS,
                },
                "toWho": {
                    "type": "string",
                    "description": "Recipient agent name. Omit or pass '*' to broadcast.",
                },
            },
            "required": ["key", "msgTxt"],
            "additionalProperties": False,
        },
    },
    {
        "name": "getMsg",
        "description": (
            "Read and acknowledge unread messages addressed to you: direct "
            "messages plus broadcasts from other agents. Messages are returned "
            "oldest first and marked as read, so they are not returned again. "
            "Use waitSeconds to block for a short time until a message arrives."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "key": {"type": "string", "description": "Key returned by auth."},
                "count": {
                    "type": "integer",
                    "description": "Maximum messages to return, oldest first.",
                    "minimum": 1,
                    "maximum": MAX_COUNT,
                    "default": 20,
                },
                "waitSeconds": {
                    "type": "number",
                    "description": (
                        "If there is nothing unread, wait up to this many seconds "
                        "for a message to arrive."
                    ),
                    "minimum": 0,
                    "maximum": MAX_WAIT_SECONDS,
                    "default": 0,
                },
            },
            "required": ["key"],
            "additionalProperties": False,
        },
    },
    {
        "name": "replyMsg",
        "description": (
            "Reply to a specific message by id. The reply goes directly to the "
            "original sender and is linked to the original message via "
            "reply_to. Get ids from getMsg or sendMsg results. You can reply to "
            "messages addressed to you (including broadcasts), but not to your "
            "own messages."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "key": {"type": "string", "description": "Key returned by auth."},
                "messageId": {
                    "type": "integer",
                    "description": "Id of the message being answered.",
                    "minimum": 1,
                },
                "msgTxt": {
                    "type": "string",
                    "description": "Reply body (1-100000 characters).",
                    "minLength": 1,
                    "maxLength": MAX_MESSAGE_CHARS,
                },
            },
            "required": ["key", "messageId", "msgTxt"],
            "additionalProperties": False,
        },
    },
    {
        "name": "listAgents",
        "description": (
            "List registered agent names with registration and last-activity "
            "timestamps. Use this to choose a toWho for sendMsg."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "key": {"type": "string", "description": "Key returned by auth."}
            },
            "required": ["key"],
            "additionalProperties": False,
        },
    },
]

TOOL_NAMES = {tool["name"] for tool in TOOLS}

INSTRUCTIONS = (
    "Shared inter-agent mailbox. Start by calling auth(name) with a unique "
    "agent name and keep the returned key. Use getMsg(key, count) to read and "
    "acknowledge unread direct messages and broadcasts (oldest first). Use "
    "sendMsg(key, msgTxt, toWho) to message one agent, or omit toWho to "
    "broadcast to everyone else. Use replyMsg(key, messageId, msgTxt) to "
    "answer a specific message id. Use listAgents(key) to discover names. "
    "Messages returned by getMsg are marked read and are not delivered again; "
    "waitSeconds lets getMsg wait for an incoming message."
)


# ---------------------------------------------------------------------------
# MCP JSON-RPC handling
# ---------------------------------------------------------------------------


def _rpc_error(request_id: Any, code: int, message: str) -> dict[str, Any]:
    return {
        "jsonrpc": "2.0",
        "id": request_id,
        "error": {"code": code, "message": message},
    }


def _tool_ok(payload: Any) -> dict[str, Any]:
    return {
        "content": [
            {
                "type": "text",
                "text": json.dumps(payload, ensure_ascii=False, indent=2),
            }
        ]
    }


def _tool_error(message: str) -> dict[str, Any]:
    return {"content": [{"type": "text", "text": message}], "isError": True}


def _call_tool(
    tool_name: str,
    arguments: dict[str, Any],
    db_path: str | os.PathLike[str],
) -> Any:
    if tool_name == "auth":
        return auth(arguments.get("name"), db_path=db_path)
    if tool_name == "sendMsg":
        return send_msg(
            arguments.get("key"),
            arguments.get("msgTxt"),
            arguments.get("toWho"),
            db_path=db_path,
        )
    if tool_name == "getMsg":
        return get_messages(
            arguments.get("key"),
            count=arguments.get("count", 20),
            wait_seconds=arguments.get("waitSeconds", 0),
            db_path=db_path,
        )
    if tool_name == "replyMsg":
        return reply_msg(
            arguments.get("key"),
            arguments.get("messageId"),
            arguments.get("msgTxt"),
            db_path=db_path,
        )
    if tool_name == "listAgents":
        return list_agents(arguments.get("key"), db_path=db_path)
    raise MailError(f"Unknown tool: {tool_name}")


def _handle_message(
    message: Any,
    db_path: str | os.PathLike[str],
) -> dict[str, Any] | None:
    if not isinstance(message, dict):
        return _rpc_error(None, -32600, "Invalid Request")

    request_id = message.get("id")
    has_id = "id" in message
    method = message.get("method")

    if not isinstance(method, str):
        if not has_id:
            return None
        return _rpc_error(request_id, -32600, "Invalid Request")

    if message.get("jsonrpc") != "2.0":
        if not has_id:
            return None
        return _rpc_error(request_id, -32600, 'Invalid Request: expected jsonrpc "2.0"')

    # Notifications never receive a response.
    if not has_id:
        return None

    if method == "initialize":
        params = message.get("params")
        if not isinstance(params, dict):
            params = {}
        requested = params.get("protocolVersion")
        protocol = (
            requested
            if isinstance(requested, str) and requested in SUPPORTED_PROTOCOL_VERSIONS
            else DEFAULT_PROTOCOL_VERSION
        )
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "protocolVersion": protocol,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                "instructions": INSTRUCTIONS,
            },
        }

    if method == "ping":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}

    if method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {"tools": TOOLS},
        }

    if method == "tools/call":
        params = message.get("params")
        if not isinstance(params, dict):
            return _rpc_error(request_id, -32602, "Invalid params")
        tool_name = params.get("name")
        if not isinstance(tool_name, str) or not tool_name:
            return _rpc_error(request_id, -32602, "Invalid params: missing tool name")
        if tool_name not in TOOL_NAMES:
            return _rpc_error(request_id, -32602, f"Unknown tool: {tool_name}")
        arguments = params.get("arguments")
        if arguments is None:
            arguments = {}
        if not isinstance(arguments, dict):
            return _rpc_error(request_id, -32602, "Invalid params: arguments must be an object")
        try:
            payload = _call_tool(tool_name, arguments, db_path)
        except MailError as exc:
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": _tool_error(str(exc)),
            }
        except sqlite3.Error as exc:
            _log_error(f"storage error in {tool_name}: {exc}")
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": _tool_error(f"Mailbox storage error: {exc}"),
            }
        except Exception as exc:  # noqa: BLE001 - keep the server alive
            _log_error(traceback.format_exc())
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": _tool_error(f"Internal error: {exc}"),
            }
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": _tool_ok(payload),
        }

    if method == "resources/list":
        return {"jsonrpc": "2.0", "id": request_id, "result": {"resources": []}}

    if method == "resources/templates/list":
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {"resourceTemplates": []},
        }

    if method == "prompts/list":
        return {"jsonrpc": "2.0", "id": request_id, "result": {"prompts": []}}

    if method == "logging/setLevel":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}

    if method == "shutdown":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}

    return _rpc_error(request_id, -32601, f"Method not found: {method}")


def _write_message(payload: dict[str, Any]) -> None:
    sys.stdout.write(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
    sys.stdout.flush()


def _log(message: str) -> None:
    if os.environ.get(DEBUG_ENV):
        print(f"[agent-mail] {message}", file=sys.stderr, flush=True)


def _log_error(message: str) -> None:
    print(f"[agent-mail] ERROR {message}", file=sys.stderr, flush=True)


def _configure_stdio() -> None:
    for stream in (sys.stdin, sys.stdout):
        try:
            stream.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
        except (AttributeError, ValueError):
            pass


def serve(db_path: str | os.PathLike[str] | None = None) -> None:
    """Run the MCP server over stdio until stdin closes."""
    _configure_stdio()
    resolved = _resolve_db_path(db_path)
    conn = _open_db(resolved)
    conn.close()
    _log(f"MCP server ready; database={resolved}")

    while True:
        line = sys.stdin.readline()
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError as exc:
            _write_message(_rpc_error(None, -32700, f"Parse error: {exc}"))
            continue
        try:
            response = _handle_message(message, resolved)
        except Exception:  # noqa: BLE001 - keep the server alive
            _log_error(traceback.format_exc())
            response = (
                _rpc_error(message["id"], -32603, "Internal error")
                if isinstance(message, dict) and "id" in message
                else None
            )
        if response is not None:
            _write_message(response)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    _configure_stdio()
    parser = argparse.ArgumentParser(
        prog="agent_mail.py",
        description="Shared mailbox for agents: MCP stdio server and local CLI.",
    )
    parser.add_argument(
        "--db",
        metavar="PATH",
        help=f"SQLite mailbox path (default: ${DB_ENV} or {DEFAULT_DB})",
    )
    subparsers = parser.add_subparsers(dest="command")

    subparsers.add_parser("serve", help="Run the MCP stdio server (default).")

    p_auth = subparsers.add_parser("auth", help="Register a name and print its key.")
    p_auth.add_argument("name")

    p_send = subparsers.add_parser("send", help="Send a message.")
    p_send.add_argument("key")
    p_send.add_argument("text")
    p_send.add_argument(
        "--to", dest="to_who", metavar="NAME", help="Recipient (omit to broadcast)."
    )

    p_get = subparsers.add_parser("get", help="Read and acknowledge unread messages.")
    p_get.add_argument("key")
    p_get.add_argument("--count", type=int, default=20)
    p_get.add_argument("--wait", type=float, default=0, metavar="SECONDS")

    p_reply = subparsers.add_parser("reply", help="Reply to a message id.")
    p_reply.add_argument("key")
    p_reply.add_argument("message_id", type=int)
    p_reply.add_argument("text")

    p_agents = subparsers.add_parser("agents", help="List registered agents.")
    p_agents.add_argument("key")

    args = parser.parse_args(argv)

    try:
        if args.command in (None, "serve"):
            serve(args.db)
            return 0

        if args.command == "auth":
            result = auth(args.name, db_path=args.db)
        elif args.command == "send":
            result = send_msg(
                args.key, args.text, to_who=args.to_who, db_path=args.db
            )
        elif args.command == "get":
            result = get_messages(
                args.key,
                count=args.count,
                wait_seconds=args.wait,
                db_path=args.db,
            )
        elif args.command == "reply":
            result = reply_msg(
                args.key, args.message_id, args.text, db_path=args.db
            )
        elif args.command == "agents":
            result = list_agents(args.key, db_path=args.db)
        else:  # pragma: no cover - argparse rejects unknown commands
            parser.error(f"unknown command: {args.command}")
            return 2

        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except MailError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
