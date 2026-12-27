import { expect, test } from 'vitest'

import { APART_BP, foldRuns } from '../src/index.ts'

import type { RunsFoldedAway } from '../src/index.ts'

// A walk that ends on the other strand from the one it starts on is drawn the
// way it reads more of the reference. Here it reads 6,000 bp forward, skipping
// 300, and 6,200 or 5,900 reversed
const inverted = (reversedBp: number, foldedAway?: RunsFoldedAway) => {
  const lengths = [3000, 300, 3000, reversedBp, 500]
  const starts = lengths.map((_, i) =>
    lengths.slice(0, i).reduce((sum, bp) => sum + bp, 0),
  )
  const input = {
    reference: {
      track: { name: 'ref' },
      nodes: lengths.map((sequenceLength, i) => ({
        name: `r${i}`,
        sequenceLength,
      })),
      starts,
    },
    tracks: [{ name: 'walk' }],
    offsets: [0, foldedAway ? 2 : 3],
    stretches: foldedAway
      ? {
          starts: [0, 6300],
          bp: [6300, reversedBp],
          against: [0, 1],
          offBefore: [0, 0],
        }
      : {
          starts: [0, 3300, 6300],
          bp: [3000, 3000, reversedBp],
          against: [0, 0, 1],
          offBefore: [0, 280, 0],
        },
    ...(foldedAway ? { foldedAway } : {}),
    leadBp: [0],
    tailBp: [0],
  }
  return [350, 1000, 2000].map(threshold => {
    const fold = foldRuns(input, { threshold })
    return fold.branches
      .filter(branch => branch.form === 'inversion')
      .map(branch => `${branch.refStart}-${branch.refEnd}`)
      .join()
  })
}

const by = { threshold: 350, apart: APART_BP }

test('the side of a walk called inverted is the one it reads less reference on, at every threshold and whether or not the caller folded a skip away', () => {
  const changes: RunsFoldedAway = {
    ...by,
    kind: 'changes',
    from: [0, 1],
    to: [1, 1],
    order: [0],
    starts: [3000],
    skippedBp: [300],
    addedBp: [280],
  }
  const totals: RunsFoldedAway = {
    ...by,
    kind: 'totals',
    addedBp: [280, 0],
    skippedBp: [300, 0],
  }
  for (const foldedAway of [undefined, changes, totals]) {
    expect(inverted(6200, foldedAway)).toEqual(['0-6300', '0-6300', '0-6300'])
    expect(inverted(5900, foldedAway)).toEqual([
      '6300-12200',
      '6300-12200',
      '6300-12200',
    ])
  }
})
