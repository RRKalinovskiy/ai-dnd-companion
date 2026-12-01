import { z } from 'zod'

import { IsoUtcSchema } from './primitives'
import { WorldIdSchema } from './world'

/**
 * Phase 9 map contracts.
 *
 * Templates are read-only authored content. A world gets its own copy of
 * nodes, edges and merchant slots so AI edits and discovery never mutate the
 * template or another world.
 */

const MapIdSchema = z.string().min(1).max(100)
const MapNameSchema = z.string().min(1).max(200)
const MapTextSchema = z.string().max(4_000)

export const MapLevelSchema = z.enum(['world', 'region', 'city'])
export type MapLevel = z.infer<typeof MapLevelSchema>

export const MapNodeKindSchema = z.enum([
  'settlement',
  'poi',
  'merchant',
  'resource',
  'encounter',
  'entrance'
])
export type MapNodeKind = z.infer<typeof MapNodeKindSchema>

export const MapVisibilitySchema = z.enum(['hidden', 'discovered'])
export type MapVisibility = z.infer<typeof MapVisibilitySchema>

export const MapSourceSchema = z.enum(['template', 'ai', 'player', 'engine'])
export type MapSource = z.infer<typeof MapSourceSchema>

export const MapTravelModeSchema = z.enum(['road', 'trail', 'river', 'sea'])
export type MapTravelMode = z.infer<typeof MapTravelModeSchema>

export const MapRaritySchema = z.enum([
  'common',
  'uncommon',
  'rare',
  'very-rare',
  'legendary'
])
export type MapRarity = z.infer<typeof MapRaritySchema>

export const MapTemplateNodeSchema = z
  .object({
    id: MapIdSchema,
    kind: MapNodeKindSchema,
    x: z.number().finite().min(0).max(100_000),
    y: z.number().finite().min(0).max(100_000),
    nameRu: MapNameSchema,
    nameEn: MapNameSchema,
    description: MapTextSchema.default(''),
    rarity: MapRaritySchema.default('common'),
    slotId: z.string().min(1).max(100).optional(),
    parentNodeId: z.string().min(1).max(100).optional(),
    /** City/village template opened from this region settlement. */
    cityTemplateId: z.string().min(1).max(100).optional(),
    /** Entrance node inside `cityTemplateId`; defaults to `entrance`. */
    cityEntranceId: z.string().min(1).max(100).optional()
  })
  .strict()
export type MapTemplateNode = z.infer<typeof MapTemplateNodeSchema>

export const MapTemplateEdgeSchema = z
  .object({
    id: MapIdSchema,
    fromNodeId: z.string().min(1).max(100),
    toNodeId: z.string().min(1).max(100),
    distanceKm: z.number().finite().min(0).max(100_000),
    travelHours: z.number().finite().min(0).max(10_000),
    mode: MapTravelModeSchema
  })
  .strict()
export type MapTemplateEdge = z.infer<typeof MapTemplateEdgeSchema>

export const MapTemplateMerchantSchema = z
  .object({
    slotId: z.string().min(1).max(100),
    nodeId: z.string().min(1).max(100),
    nameRu: MapNameSchema,
    nameEn: MapNameSchema,
    tier: MapRaritySchema,
    rarity: MapRaritySchema,
    /** Authored trade-engine merchant, when this slot has a real shop. */
    tradeMerchantId: MapIdSchema.nullable().optional()
  })
  .strict()
export type MapTemplateMerchant = z.infer<typeof MapTemplateMerchantSchema>

export const MapTemplateDataSchema = z
  .object({
    nodes: z.array(MapTemplateNodeSchema).min(1).max(2_000),
    edges: z.array(MapTemplateEdgeSchema).max(5_000).default([]),
    merchants: z.array(MapTemplateMerchantSchema).max(200).default([]),
    lore: z.string().max(8_000).default('')
  })
  .strict()
  .superRefine((data, ctx) => {
    const nodeIds = new Set<string>()
    for (const [index, node] of data.nodes.entries()) {
      if (nodeIds.has(node.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['nodes', index, 'id'],
          message: 'Повторяющийся id узла карты.'
        })
      }
      nodeIds.add(node.id)
    }

    for (const [index, edge] of data.edges.entries()) {
      if (!nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['edges', index],
          message: 'Ребро ссылается на неизвестный узел.'
        })
      }
    }

    const slots = new Set<string>()
    for (const [index, merchant] of data.merchants.entries()) {
      if (slots.has(merchant.slotId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['merchants', index, 'slotId'],
          message: 'Повторяющийся торговый слот.'
        })
      }
      slots.add(merchant.slotId)
      if (!nodeIds.has(merchant.nodeId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['merchants', index, 'nodeId'],
          message: 'Торговец ссылается на неизвестный узел.'
        })
      }
    }
  })
export type MapTemplateData = z.infer<typeof MapTemplateDataSchema>

export const MapTemplateSchema = z
  .object({
    id: MapIdSchema,
    version: z.number().int().min(1).max(1_000_000),
    level: MapLevelSchema,
    width: z.number().int().positive().max(100_000),
    height: z.number().int().positive().max(100_000),
    svgAsset: z.string().min(1).max(500),
    biome: z.string().max(100).default(''),
    /** Display names for the map screen; fall back to the template id. */
    nameRu: z.string().max(200).default(''),
    nameEn: z.string().max(200).default(''),
    data: MapTemplateDataSchema,
    createdAt: IsoUtcSchema
  })
  .strict()
export type MapTemplate = z.infer<typeof MapTemplateSchema>

export const WorldMapSchema = z
  .object({
    id: MapIdSchema,
    campaignId: WorldIdSchema,
    parentMapId: MapIdSchema.nullable().default(null),
    templateId: MapIdSchema,
    templateVersion: z.number().int().min(1),
    level: MapLevelSchema,
    variantSeed: z.string().min(1).max(200),
    partyNodeId: MapIdSchema.nullable().default(null),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict()
export type WorldMap = z.infer<typeof WorldMapSchema>

/** Renderer-safe map list row; no seed, template data or hidden points. */
export const MapSummarySchema = z
  .object({
    id: MapIdSchema,
    templateId: MapIdSchema,
    templateVersion: z.number().int().min(1),
    level: MapLevelSchema,
    parentMapId: MapIdSchema.nullable().default(null),
    partyNodeId: MapIdSchema.nullable().default(null),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    nameRu: z.string().min(1).max(200),
    nameEn: z.string().min(1).max(200)
  })
  .strict()
export type MapSummary = z.infer<typeof MapSummarySchema>

export const MapNodeSchema = z
  .object({
    id: MapIdSchema,
    mapId: MapIdSchema,
    templateNodeId: MapIdSchema.nullable().default(null),
    kind: MapNodeKindSchema,
    x: z.number().finite().min(0).max(100_000),
    y: z.number().finite().min(0).max(100_000),
    nameRu: MapNameSchema,
    nameEn: MapNameSchema,
    description: MapTextSchema.default(''),
    visibility: MapVisibilitySchema.default('hidden'),
    discoveredAt: IsoUtcSchema.nullable().default(null),
    source: MapSourceSchema.default('template'),
    rarity: MapRaritySchema.default('common'),
    slotId: z.string().min(1).max(100).nullable().default(null),
    /** Derived at read time from the region template; never model-supplied. */
    cityMapId: MapIdSchema.nullable().default(null)
  })
  .strict()
export type MapNode = z.infer<typeof MapNodeSchema>

export const MapEdgeSchema = z
  .object({
    id: MapIdSchema,
    mapId: MapIdSchema,
    fromNodeId: MapIdSchema,
    toNodeId: MapIdSchema,
    distanceKm: z.number().finite().min(0),
    travelHours: z.number().finite().min(0),
    mode: MapTravelModeSchema,
    discovered: z.boolean().default(false)
  })
  .strict()
export type MapEdge = z.infer<typeof MapEdgeSchema>

export const MapMerchantSchema = z
  .object({
    id: MapIdSchema,
    mapId: MapIdSchema,
    nodeId: MapIdSchema,
    npcId: MapIdSchema.nullable().default(null),
    templateSlotId: z.string().min(1).max(100),
    tier: MapRaritySchema,
    rarity: MapRaritySchema,
    tradeMerchantId: MapIdSchema.nullable().default(null),
    lastVisitAt: IsoUtcSchema.nullable().default(null),
    /** Resolved from the template at read time; never persisted. */
    nameRu: z.string().max(200).default(''),
    nameEn: z.string().max(200).default('')
  })
  .strict()
export type MapMerchant = z.infer<typeof MapMerchantSchema>

/** Player or GM projection of one map. Hidden nodes never cross to the player. */
export const MapViewSchema = z
  .object({
    map: WorldMapSchema,
    nodes: z.array(MapNodeSchema),
    edges: z.array(MapEdgeSchema),
    merchants: z.array(MapMerchantSchema)
  })
  .strict()
export type MapView = z.infer<typeof MapViewSchema>

/** Result of a shortest-path query over `map_edges`; distances are engine facts. */
export const MapPathSchema = z
  .object({
    fromNodeId: MapIdSchema,
    toNodeId: MapIdSchema,
    nodeIds: z.array(MapIdSchema).min(1),
    distanceKm: z.number().finite().min(0),
    travelHours: z.number().finite().min(0)
  })
  .strict()
export type MapPath = z.infer<typeof MapPathSchema>

/** Renderer request for one player-safe map projection. */
export const MapViewRequestSchema = z
  .object({ mapId: MapIdSchema })
  .strict()
export type MapViewRequest = z.infer<typeof MapViewRequestSchema>

/** Host-owned party travel to a discovered region settlement. */
export const MapTravelRequestSchema = z
  .object({ mapId: MapIdSchema, nodeId: MapIdSchema })
  .strict()
export type MapTravelRequest = z.infer<typeof MapTravelRequestSchema>

export const MapTravelResultSchema = z
  .object({
    region: MapViewSchema,
    path: MapPathSchema,
    /** City map linked to the destination, if the settlement has a ref. */
    cityMapId: MapIdSchema.nullable().default(null)
  })
  .strict()
export type MapTravelResult = z.infer<typeof MapTravelResultSchema>

/** Renderer-safe world-creation map pack. */
export const MapPackSummarySchema = z
  .object({
    id: MapIdSchema,
    nameRu: z.string().min(1).max(200),
    nameEn: z.string().min(1).max(200),
    descriptionRu: z.string().max(600).default(''),
    descriptionEn: z.string().max(600).default(''),
    regionTemplateId: MapIdSchema,
    startNodeId: MapIdSchema
  })
  .strict()
export type MapPackSummary = z.infer<typeof MapPackSummarySchema>
