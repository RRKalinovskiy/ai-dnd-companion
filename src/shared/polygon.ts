import { z } from 'zod'

import { GameIntentSchema } from './contracts'

/**
 * Release-safe Polygon contracts.
 *
 * The Polygon is a demo combat on a clone of the selected hero. Unlike
 * `test:*` it is available in a normal build, so its surface is deliberately
 * tiny: one scenario choice, one allowlisted combat intent, and a close
 * acknowledgement. The renderer never supplies a session id, encounter id or
 * snapshot.
 */

export const POLYGON_SCENARIO_IDS = ['wolf-pack', 'goblin-ambush'] as const
export type PolygonScenarioId = (typeof POLYGON_SCENARIO_IDS)[number]
export const PolygonScenarioIdSchema = z.enum(POLYGON_SCENARIO_IDS)

export const DEFAULT_POLYGON_SCENARIO_ID: PolygonScenarioId = 'wolf-pack'

export const PolygonStartRequestSchema = z
  .object({ scenarioId: PolygonScenarioIdSchema.optional() })
  .strict()
export type PolygonStartRequest = z.infer<typeof PolygonStartRequestSchema>

export const PolygonDispatchRequestSchema = z
  .object({ intent: GameIntentSchema })
  .strict()
export type PolygonDispatchRequest = z.infer<typeof PolygonDispatchRequestSchema>

export const PolygonCloseResultSchema = z.object({ closed: z.literal(true) }).strict()
export type PolygonCloseResult = z.infer<typeof PolygonCloseResultSchema>

/**
 * Typed failures of the Polygon route. The code survives in-process handlers
 * and is stable enough for renderer copy/tests even though Electron serializes
 * only the message across the bridge.
 */
export type PolygonIpcErrorCode =
  | 'polygon-unavailable'
  | 'polygon-real-combat'
  | 'polygon-not-open'
  | 'polygon-session-active'
  | 'polygon-unknown-scenario'
  | 'polygon-invalid-intent'
  | 'polygon-intent-rejected'
  | 'polygon-state-invalid'
  | 'polygon-invalid-request'
  | 'polygon-failed'

export class PolygonIpcError extends Error {
  readonly code: PolygonIpcErrorCode

  constructor(code: PolygonIpcErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PolygonIpcError'
    this.code = code
  }
}

/** Shared runtime narrowing for main and tests. */
export function isPolygonScenarioId(value: unknown): value is PolygonScenarioId {
  return PolygonScenarioIdSchema.safeParse(value).success
}
