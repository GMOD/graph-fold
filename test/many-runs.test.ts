import { describe, expect, test } from 'vitest'

import { bpPast, chainWalk } from '../src/chain.ts'
import { foldGraph } from '../src/index.ts'
import { chainWalkByPasses } from './chain-reference.ts'
import { flip } from './helpers.ts'
import { seeded } from './random.ts'

import type { Anchor, StoredWalk } from '../src/chain.ts'
import type { FoldedAway } from '../src/folded-away.ts'
import type { EndTable } from '../src/index.ts'

type Random = ReturnType<typeof seeded>

// what a caller may have folded away inside a stretch: nothing, changes with
// their places, or totals
type Holding = 'nothing' | 'changes' | 'totals'

const holdings: Holding[] = ['nothing', 'changes', 'totals']

// changes that lie apart inside reference steps `from` to `to`, listed the way
// the walk reads them
function changesInside(
  random: Random,
  { from, to, reversed }: { from: number; to: number; reversed: boolean },
  offsets: number[],
): FoldedAway | undefined {
  const table = {
    left: [] as number[],
    right: [] as number[],
    own: [] as number[],
    list: [] as number[],
  }
  let skippedBp = 0
  let left = from + 1 + random.below(4)
  let right = left + random.below(3)
  while (right < to) {
    table.left.push(left)
    table.right.push(right)
    table.own.push(random.below(20))
    skippedBp += offsets[right]! - offsets[left]!
    left = right + 1 + random.below(6)
    right = left + random.below(3)
  }
  const hi = table.left.length
  const list = table.left.map((_, c) => (reversed ? hi - 1 - c : c))
  return hi === 0
    ? undefined
    : {
        table: { ...table, list },
        lo: 0,
        hi,
        descending: reversed,
        addedBp: table.own.reduce((sum, bp) => sum + bp, 0),
        skippedBp,
      }
}

// a walk of many short stretches of the reference, most of which go on from the
// one before, turn or step back
function manyStretches(seed: number, holding: Holding) {
  const random = seeded(seed * 6011 + 29)
  const steps = 20 + random.below(150)
  const offsets = [0]
  for (let i = 0; i < steps; i++) {
    const bp = random.chance(0.1) ? random.below(400) : 1 + random.below(20)
    offsets.push(offsets.at(-1)! + bp)
  }
  const anchors: Anchor[] = []
  let at = 0
  let bp = 0
  const own = (chance: number) => {
    if (random.chance(chance)) {
      at += 1
      bp += random.chance(0.2) ? random.below(900) : random.below(40)
    }
  }
  own(0.3)
  let place = random.chance(0.6) ? 0 : random.below(steps)
  let reversed = random.chance(0.3)
  const count = 2 + random.below(random.chance(0.3) ? 200 : 30)
  for (let k = 0; k < count; k++) {
    if (random.chance(0.35)) {
      reversed = !reversed
    }
    if (random.chance(0.3)) {
      place += random.below(25) - 12
    }
    if (place < 0 || place >= steps) {
      place = random.below(steps)
    }
    const from = place
    const to = Math.min(
      steps,
      from + 1 + random.below(random.chance(0.2) ? 30 : 4),
    )
    const span = offsets[to]! - offsets[from]!
    const folded =
      holding === 'changes' && random.chance(0.6)
        ? changesInside(random, { from, to, reversed }, offsets)
        : undefined
    const anchor: Anchor = {
      from,
      to,
      reversed,
      at,
      bp,
      ...(folded === undefined ? {} : { folded }),
      ...(holding === 'totals' && span > 0 && random.chance(0.6)
        ? {
            totals: {
              addedBp: random.below(30),
              skippedBp: random.below(span),
            },
          }
        : {}),
    }
    anchors.push(anchor)
    at += to - from
    bp = bpPast(anchor, offsets)
    // reversed, the stretch ahead of it on the walk lies before it
    place = reversed && random.chance(0.7) ? from - 1 - random.below(4) : to
    own(0.25)
  }
  own(0.3)
  const walk: StoredWalk = { anchors, steps: at, bp }
  return { walk, offsets }
}

// the walk stored back to front
function twinOf({ anchors, steps, bp }: StoredWalk, offsets: number[]) {
  const twin: StoredWalk = {
    anchors: anchors
      .map(anchor => ({
        ...anchor,
        reversed: !anchor.reversed,
        at: steps - anchor.at - (anchor.to - anchor.from),
        bp: bp - bpPast(anchor, offsets),
      }))
      .reverse(),
    steps,
    bp,
  }
  return twin
}

const thresholds = [1, 5, 12, 30, 80, 250, 1000]
const reads = [
  [false, false],
  [true, false],
  [false, true],
  [true, true],
] as const

describe('the runs of a walk', () => {
  test.each(holdings)(
    'are chained as one pass after another over all of them chains them, %s folded away',
    holding => {
      let ofSeveral = 0
      for (let seed = 1; seed <= 100; seed++) {
        const { walk, offsets } = manyStretches(seed, holding)
        for (const stored of [walk, twinOf(walk, offsets)]) {
          const before = JSON.stringify(stored)
          for (const threshold of thresholds) {
            for (const read of reads) {
              const fast = chainWalk(stored, offsets, threshold, read)
              const simple = chainWalkByPasses(stored, offsets, threshold, read)
              if (JSON.stringify(fast) !== JSON.stringify(simple)) {
                expect(fast, `seed ${seed}, ${threshold} bp, ${read}`).toEqual(
                  simple,
                )
              }
              ofSeveral += fast.runs.length < 3 ? 0 : 1
            }
          }
          // the runs share anchors with the walk, which is left as it was
          expect(JSON.stringify(stored)).toBe(before)
        }
      }
      // many keep several runs, so that the two are compared on them
      expect(ofSeveral).toBeGreaterThan(1000)
    },
  )
})

// Each takes a few seconds. Where the time grows with the square of the runs, a
// fast machine takes over three minutes for one, and passes the test timeout.
// One that keeps its runs did so four times faster than one that drops them, so
// it is given twice as many
describe('one walk of many runs folds', () => {
  const walksOf = (count: number) => {
    const nodes = Array.from({ length: count }, (_, i) => ({
      name: `r${i}`,
      sequenceLength: 10,
    }))
    const reference = nodes.map(node => node.name)
    return {
      count,
      nodes,
      reference,
      flips: reference.map((name, i) => (i % 2 === 1 ? flip(name) : name)),
      zigzag: reference.map((_, i) => `r${i % 2 === 0 ? i + 1 : i - 1}`),
    }
  }
  const kept = walksOf(200_000)
  const dropped = walksOf(100_000)
  const table = (): EndTable => ({
    kinds: ['nowhere', 'nowhere'],
    pos: [0, 0],
    reversed: [0, 0],
    ownBp: [0, 0],
    missingBp: [0, 0],
  })
  const ends = { before: table(), after: table() }
  const foldOf = (
    { nodes, reference }: ReturnType<typeof walksOf>,
    sequence: string[],
    options: Parameters<typeof foldGraph>[2],
  ) => {
    const folded = foldGraph(
      nodes,
      [
        { name: 'ref', sequence: reference },
        { name: 'hap', sequence },
      ],
      options,
    )
    return folded.tracks[folded.walks[1]!.track]!.sequence.length
  }

  test('that keeps each, turning at every other node', () => {
    expect(foldOf(kept, kept.flips, { threshold: 5 })).toBe(kept.count)
  })
  test('that keeps each, taking every two nodes in the other order', () => {
    expect(
      foldOf(kept, kept.zigzag, { threshold: 5, cluster: true, snap: 20 }),
    ).toBe(kept.count)
  })
  test('that drops them, turning at every other node', () => {
    expect(foldOf(dropped, dropped.flips, { threshold: 50 })).toBeLessThan(10)
    expect(
      foldOf(dropped, dropped.flips, { threshold: 50, ends }),
    ).toBeLessThan(10)
  })
  test('that drops them, taking every two nodes in the other order', () => {
    expect(foldOf(dropped, dropped.zigzag, { threshold: 50 })).toBeLessThan(10)
    expect(
      foldOf(dropped, dropped.zigzag, { threshold: 50, ends }),
    ).toBeLessThan(10)
  })
})
