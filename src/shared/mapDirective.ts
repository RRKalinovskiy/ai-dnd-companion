import { z } from 'zod'

import { MapRaritySchema } from './map'

/**
 * Phase 9 AI map directives (M10).
 *
 * The model may only ask for a typed change; it never sends free coordinates,
 * visibility flags or prices. The host validates the directive, assigns ids,
 * coordinates and timestamps, then applies it in one transaction.
 */

const DirectiveIdSchema = z.string().min(1).max(100)
const DirectiveNameSchema = z.string().min(1).max(200)
const DirectiveTextSchema = z.string().max(4_000)
const DirectiveReasonSchema = z.string().max(500)

/** `map.point.create` may only add player-facing point kinds. */
export const MapDirectivePointKindSchema = z.enum(['poi', 'resource', 'encounter'])
export type MapDirectivePointKind = z.infer<typeof MapDirectivePointKindSchema>

export const MapPointRevealDirectiveSchema = z
  .object({
    type: z.literal('map.point.reveal'),
    mapId: DirectiveIdSchema,
    nodeId: DirectiveIdSchema,
    reason: DirectiveReasonSchema.optional()
  })
  .strict()
export type MapPointRevealDirective = z.infer<typeof MapPointRevealDirectiveSchema>

export const MapPointCreateDirectiveSchema = z
  .object({
    type: z.literal('map.point.create'),
    mapId: DirectiveIdSchema,
    parentNodeId: DirectiveIdSchema,
    kind: MapDirectivePointKindSchema,
    nameRu: DirectiveNameSchema,
    nameEn: DirectiveNameSchema,
    description: DirectiveTextSchema.optional(),
    rarity: MapRaritySchema.optional()
  })
  .strict()
export type MapPointCreateDirective = z.infer<typeof MapPointCreateDirectiveSchema>

export const MapMerchantUpsertDirectiveSchema = z
  .object({
    type: z.literal('map.merchant.upsert'),
    mapId: DirectiveIdSchema,
    nodeId: DirectiveIdSchema,
    slotId: DirectiveIdSchema,
    nameRu: DirectiveNameSchema,
    nameEn: DirectiveNameSchema,
    tier: MapRaritySchema,
    rarity: MapRaritySchema
  })
  .strict()
export type MapMerchantUpsertDirective = z.infer<typeof MapMerchantUpsertDirectiveSchema>

export const MapNodeUpdateDirectiveSchema = z
  .object({
    type: z.literal('map.node.update'),
    mapId: DirectiveIdSchema,
    nodeId: DirectiveIdSchema,
    description: DirectiveTextSchema
  })
  .strict()
export type MapNodeUpdateDirective = z.infer<typeof MapNodeUpdateDirectiveSchema>

export const MapDirectiveSchema = z.discriminatedUnion('type', [
  MapPointRevealDirectiveSchema,
  MapPointCreateDirectiveSchema,
  MapMerchantUpsertDirectiveSchema,
  MapNodeUpdateDirectiveSchema
])
export type MapDirective = z.infer<typeof MapDirectiveSchema>
export type MapDirectiveType = MapDirective['type']
