import { describe, expect, it } from 'vitest'

import {
  levelForExperience,
  MAX_LEVEL,
  progressPercent,
  xpThresholdForLevel,
  xpToNextLevel
} from '../../src/core/experience'

/** PHB 2014 level -> minimum total XP. */
const LEVEL_XP: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [2, 300],
  [3, 900],
  [4, 2_700],
  [5, 6_500],
  [6, 14_000],
  [7, 23_000],
  [8, 34_000],
  [9, 48_000],
  [10, 64_000],
  [11, 85_000],
  [12, 100_000],
  [13, 120_000],
  [14, 140_000],
  [15, 165_000],
  [16, 195_000],
  [17, 225_000],
  [18, 265_000],
  [19, 305_000],
  [20, 355_000]
]

describe('experience thresholds', () => {
  it('uses the 5e 2014 table for every level', () => {
    for (const [level, xp] of LEVEL_XP) {
      expect(xpThresholdForLevel(level)).toBe(xp)
    }
  })

  it('maps each threshold to its level and the point below to the previous one', () => {
    for (const [level, xp] of LEVEL_XP) {
      expect(levelForExperience(xp)).toBe(level)
      if (level > 1) {
        expect(levelForExperience(xp - 1)).toBe(level - 1)
      }
    }
  })

  it('clamps invalid XP to level 1 and huge XP to level 20', () => {
    expect(levelForExperience(-500)).toBe(1)
    expect(levelForExperience(Number.NaN)).toBe(1)
    expect(levelForExperience(Number.POSITIVE_INFINITY)).toBe(1)
    expect(levelForExperience(1_000_000)).toBe(MAX_LEVEL)
  })
})

describe('experience progress', () => {
  it('reports XP remaining to the next level', () => {
    expect(xpToNextLevel(0)).toBe(300)
    expect(xpToNextLevel(299)).toBe(1)
    expect(xpToNextLevel(300)).toBe(600)
    expect(xpToNextLevel(354_999)).toBe(1)
    expect(xpToNextLevel(355_000)).toBe(0)
  })

  it('reports an integer percentage inside the level band', () => {
    expect(progressPercent(0)).toBe(0)
    expect(progressPercent(149)).toBe(49)
    expect(progressPercent(150)).toBe(50)
    expect(progressPercent(299)).toBe(99)
    expect(progressPercent(300)).toBe(0)
    expect(progressPercent(48_000)).toBe(0)
    expect(progressPercent(354_999)).toBe(99)
    expect(progressPercent(355_000)).toBe(100)
  })

  it('stops at level 20', () => {
    expect(MAX_LEVEL).toBe(20)
    expect(levelForExperience(Number.MAX_SAFE_INTEGER)).toBe(20)
    expect(xpToNextLevel(Number.MAX_SAFE_INTEGER)).toBe(0)
    expect(progressPercent(Number.MAX_SAFE_INTEGER)).toBe(100)
  })
})
