import type { BpSpread, TrackVariation } from './types.ts'

export interface WalkVariation {
  insertedBp: number
  skippedBp: number
  lengthOnlyBp: number
  freq: number
}

function spread(amounts: { bp: number; freq: number }[]) {
  const sorted = [...amounts].sort((a, b) => a.bp - b.bp)
  const half = sorted.reduce((sum, a) => sum + a.freq, 0) / 2
  let passed = 0
  let median = 0
  let found = false
  for (const { bp, freq } of sorted) {
    passed += freq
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
      walks.map(w => ({ bp: w.insertedBp + w.skippedBp, freq: w.freq })),
    ),
    insertedBp: spread(walks.map(w => ({ bp: w.insertedBp, freq: w.freq }))),
    skippedBp: spread(walks.map(w => ({ bp: w.skippedBp, freq: w.freq }))),
    lengthOnlyBp: spread(
      walks.map(w => ({ bp: w.lengthOnlyBp, freq: w.freq })),
    ),
  }
  return result
}

export const noVariation = variationOf([
  { insertedBp: 0, skippedBp: 0, lengthOnlyBp: 0, freq: 1 },
])
