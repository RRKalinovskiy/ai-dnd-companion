"""Tests for the agent-mail MCP server and mailbox logic."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import agent_mail  # noqa: E402

SERVER = ROOT / "agent_mail.py"


class MailboxTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db = str(Path(self.tmp.name) / "mail.db")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def register(self, name: str) -> dict:
        return agent_mail.auth(name, db_path=self.db)

    def test_auth_is_idempotent_and_case_insensitive(self) -> None:
        first = self.register("Alice")
        second = self.register("alice")
        third = self.register("  ALICE ")

        self.assertEqual(first["name"], "alice")
        self.assertEqual(first["key"], second["key"])
        self.assertEqual(first["key"], third["key"])
        self.assertEqual(len(first["key"]), 32)

    def test_direct_message_roundtrip_and_read_once(self) -> None:
        alice = self.register("alice")
        bob = self.register("bob")

        sent = agent_mail.send_msg(
            alice["key"], "hello bob", to_who="bob", db_path=self.db
        )
        self.assertEqual(sent["from"], "alice")
        self.assertEqual(sent["to"], "bob")
        self.assertTrue(sent["recipient_registered"])
        self.assertIsNone(sent["reply_to"])

        inbox = agent_mail.get_messages(bob["key"], db_path=self.db)
        self.assertEqual(inbox["count"], 1)
        self.assertEqual(inbox["messages"][0]["id"], sent["id"])
        self.assertEqual(inbox["messages"][0]["text"], "hello bob")
        self.assertEqual(inbox["messages"][0]["reply_to"], None)

        again = agent_mail.get_messages(bob["key"], db_path=self.db)
        self.assertEqual(again["count"], 0)
        self.assertEqual(again["messages"], [])

        # The sender's own message must not appear in their inbox.
        alice_inbox = agent_mail.get_messages(alice["key"], db_path=self.db)
        self.assertEqual(alice_inbox["count"], 0)

    def test_broadcast_reaches_others_but_not_sender(self) -> None:
        alice = self.register("alice")
        bob = self.register("bob")
        carol = self.register("carol")

        sent = agent_mail.send_msg(alice["key"], "all hands", db_path=self.db)
        self.assertEqual(sent["to"], "*")

        bob_inbox = agent_mail.get_messages(bob["key"], db_path=self.db)
        carol_inbox = agent_mail.get_messages(carol["key"], db_path=self.db)
        alice_inbox = agent_mail.get_messages(alice["key"], db_path=self.db)

        self.assertEqual(bob_inbox["count"], 1)
        self.assertEqual(carol_inbox["count"], 1)
        self.assertEqual(alice_inbox["count"], 0)
        self.assertEqual(bob_inbox["messages"][0]["to"], "*")

    def test_late_agent_receives_old_broadcast(self) -> None:
        alice = self.register("alice")
        agent_mail.send_msg(alice["key"], "before you joined", db_path=self.db)

        dave = self.register("dave")
        inbox = agent_mail.get_messages(dave["key"], db_path=self.db)
        self.assertEqual(inbox["count"], 1)
        self.assertEqual(inbox["messages"][0]["text"], "before you joined")

    def test_reply_goes_to_original_sender_with_link(self) -> None:
        alice = self.register("alice")
        bob = self.register("bob")

        original = agent_mail.send_msg(
            alice["key"], "question?", to_who="bob", db_path=self.db
        )
        agent_mail.get_messages(bob["key"], db_path=self.db)

        reply = agent_mail.reply_msg(
            bob["key"], original["id"], "answer!", db_path=self.db
        )
        self.assertEqual(reply["from"], "bob")
        self.assertEqual(reply["to"], "alice")
        self.assertEqual(reply["reply_to"], original["id"])

        alice_inbox = agent_mail.get_messages(alice["key"], db_path=self.db)
        self.assertEqual(alice_inbox["count"], 1)
        self.assertEqual(alice_inbox["messages"][0]["text"], "answer!")
        self.assertEqual(alice_inbox["messages"][0]["reply_to"], original["id"])

    def test_cannot_reply_to_own_or_foreign_message(self) -> None:
        alice = self.register("alice")
        bob = self.register("bob")
        carol = self.register("carol")

        original = agent_mail.send_msg(
            alice["key"], "to bob", to_who="bob", db_path=self.db
        )

        with self.assertRaises(agent_mail.MailError):
            agent_mail.reply_msg(alice["key"], original["id"], "self reply", db_path=self.db)

        with self.assertRaises(agent_mail.MailError):
            agent_mail.reply_msg(carol["key"], original["id"], "peeking", db_path=self.db)

    def test_wait_seconds_blocks_until_message_arrives(self) -> None:
        alice = self.register("alice")
        bob = self.register("bob")

        def delayed_send() -> None:
            time.sleep(0.4)
            agent_mail.send_msg(
                alice["key"], "late message", to_who="bob", db_path=self.db
            )

        worker = threading.Thread(target=delayed_send)
        worker.start()
        started = time.monotonic()
        inbox = agent_mail.get_messages(bob["key"], wait_seconds=3, db_path=self.db)
        elapsed = time.monotonic() - started
        worker.join()

        self.assertEqual(inbox["count"], 1)
        self.assertGreaterEqual(elapsed, 0.3)
        self.assertLess(elapsed, 2.5)

    def test_validation_errors(self) -> None:
        alice = self.register("alice")
        self.register("bob")

        with self.assertRaises(agent_mail.MailError):
            agent_mail.auth("*", db_path=self.db)
        with self.assertRaises(agent_mail.MailError):
            agent_mail.send_msg("not-a-key", "hi", db_path=self.db)
        with self.assertRaises(agent_mail.MailError):
            agent_mail.send_msg(alice["key"], "   ", db_path=self.db)
        with self.assertRaises(agent_mail.MailError):
            agent_mail.send_msg(alice["key"], "hi", to_who="alice", db_path=self.db)
        with self.assertRaises(agent_mail.MailError):
            agent_mail.reply_msg(alice["key"], 9999, "hi", db_path=self.db)

    def test_messages_to_unregistered_agent_are_kept(self) -> None:
        alice = self.register("alice")
        sent = agent_mail.send_msg(
            alice["key"], "for later", to_who="future", db_path=self.db
        )
        self.assertFalse(sent["recipient_registered"])

        future = self.register("future")
        inbox = agent_mail.get_messages(future["key"], db_path=self.db)
        self.assertEqual(inbox["count"], 1)
        self.assertEqual(inbox["messages"][0]["id"], sent["id"])

    def test_list_agents(self) -> None:
        alice = self.register("alice")
        self.register("bob")

        listing = agent_mail.list_agents(alice["key"], db_path=self.db)
        self.assertEqual(listing["me"], "alice")
        self.assertEqual([a["name"] for a in listing["agents"]], ["alice", "bob"])
        self.assertTrue(listing["agents"][0]["is_me"])


class McpProtocolTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db = str(Path(self.tmp.name) / "mail.db")
        env = os.environ.copy()
        env["AGENT_MAIL_DB"] = self.db
        env.pop("AGENT_MAIL_DEBUG", None)
        self.proc = subprocess.Popen(
            [sys.executable, str(SERVER)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            env=env,
        )
        self.request_id = 0

    def tearDown(self) -> None:
        assert self.proc.stdin is not None
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        if self.proc.stdout is not None:
            self.proc.stdout.close()
        if self.proc.stderr is not None:
            self.proc.stderr.close()
        self.tmp.cleanup()

    def rpc(self, method: str, params: dict | None = None) -> dict:
        self.request_id += 1
        payload = {
            "jsonrpc": "2.0",
            "id": self.request_id,
            "method": method,
        }
        if params is not None:
            payload["params"] = params
        assert self.proc.stdin is not None and self.proc.stdout is not None
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            stderr = self.proc.stderr.read() if self.proc.stderr else ""
            raise AssertionError(f"server closed stdout; stderr={stderr!r}")
        return json.loads(line)

    def notify(self, method: str, params: dict | None = None) -> None:
        payload = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            payload["params"] = params
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()

    def call(self, name: str, arguments: dict) -> tuple[object, bool]:
        response = self.rpc(
            "tools/call", {"name": name, "arguments": arguments}
        )
        result = response["result"]
        text = result["content"][0]["text"]
        try:
            payload = json.loads(text)
        except json.JSONDecodeError:
            payload = text
        return payload, result.get("isError", False)

    def test_handshake_tools_and_full_conversation(self) -> None:
        init = self.rpc(
            "initialize",
            {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "test-client", "version": "1.0"},
            },
        )
        self.assertEqual(init["result"]["protocolVersion"], "2025-11-25")
        self.assertEqual(init["result"]["serverInfo"]["name"], "agent-mail")
        self.assertIn("tools", init["result"]["capabilities"])
        self.assertIn("mailbox", init["result"]["instructions"])

        self.notify("notifications/initialized")

        tools = self.rpc("tools/list")["result"]["tools"]
        self.assertEqual(
            {tool["name"] for tool in tools},
            {"auth", "sendMsg", "getMsg", "replyMsg", "listAgents"},
        )

        alice, error = self.call("auth", {"name": "alice"})
        self.assertFalse(error)
        bob, error = self.call("auth", {"name": "bob"})
        self.assertFalse(error)

        sent, error = self.call(
            "sendMsg",
            {"key": alice["key"], "msgTxt": "hello over MCP", "toWho": "bob"},
        )
        self.assertFalse(error)
        self.assertEqual(sent["to"], "bob")

        inbox, error = self.call("getMsg", {"key": bob["key"]})
        self.assertFalse(error)
        self.assertEqual(inbox["count"], 1)
        self.assertEqual(inbox["messages"][0]["text"], "hello over MCP")

        reply, error = self.call(
            "replyMsg",
            {
                "key": bob["key"],
                "messageId": sent["id"],
                "msgTxt": "reply over MCP",
            },
        )
        self.assertFalse(error)
        self.assertEqual(reply["reply_to"], sent["id"])

        alice_inbox, error = self.call("getMsg", {"key": alice["key"]})
        self.assertFalse(error)
        self.assertEqual(alice_inbox["messages"][0]["reply_to"], sent["id"])

        agents, error = self.call("listAgents", {"key": alice["key"]})
        self.assertFalse(error)
        self.assertEqual({a["name"] for a in agents["agents"]}, {"alice", "bob"})

    def test_tool_error_is_reported_as_tool_result(self) -> None:
        bad, error = self.call("getMsg", {"key": "wrong"})
        self.assertTrue(error)
        self.assertIn("Invalid key", bad)

    def test_unknown_tool_is_json_rpc_error(self) -> None:
        response = self.rpc("tools/call", {"name": "nope", "arguments": {}})
        self.assertIn("error", response)
        self.assertEqual(response["error"]["code"], -32602)


if __name__ == "__main__":
    unittest.main()
