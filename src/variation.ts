import type { BpSpread, TrackVariation } from './types.ts'

export interface WalkVariation {
  insertedBp: number
  skippedBp: number
  lengthOnlyBp: number
  count: number
}

function spread(amounts: { bp: number; count: number }[]) {
  const sorted = [...amounts].sort((a, b) => a.bp - b.bp)
  const half = sorted.reduce((sum, a) => sum + a.count, 0) / 2
  let passed = 0
  let median = 0
  let found = false
  for (const { bp, count } of sorted) {
    passed += count
    if (!found && passed >= half) {
      median = bp
      found = true
    }
  }
  const result: BpSpread = {
    min: sorted[0]?.bp ?? 0,
    median,
    max: sorted.at(-1)?.bp ?? 0,
  }
  return result
}

export function variationOf(walks: WalkVariation[]) {
  const result: TrackVariation = {
    foldedAwayBp: spread(
      walks.map(w => ({ bp: w.insertedBp + w.skippedBp, count: w.count })),
    ),
    insertedBp: spread(walks.map(w => ({ bp: w.insertedBp, count: w.count }))),
    skippedBp: spread(walks.map(w => ({ bp: w.skippedBp, count: w.count }))),
    lengthOnlyBp: spread(
      walks.map(w => ({ bp: w.lengthOnlyBp, count: w.count })),
    ),
  }
  return result
}

export const noVariation = variationOf([
  { insertedBp: 0, skippedBp: 0, lengthOnlyBp: 0, count: 1 },
])
