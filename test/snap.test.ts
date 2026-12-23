import { describe, expect, test } from 'vitest'

import {
  branchLabels,
  foldGraph,
  foldProblems,
  foldRuns,
} from '../src/index.ts'
import { nodesOf, twinOf } from './helpers.ts'
import { randomEndsHolding, randomSiblings } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'
import { walkersWrong } from './walkers.ts'

import type { Branch, FoldOptions, InputTrack } from '../src/index.ts'

const nodes = nodesOf({
  a: 100,
  b: 3,
  c: 200,
  d: 4,
  e: 100,
  f: 100,
  x: 80,
  y: 300,
})

const tracksOf = (...walks: string[]): InputTrack[] =>
  ['a b c d e f', ...walks].map((walk, i) => ({
    name: i === 0 ? 'ref' : `h${i}`,
    sequence: walk.split(' '),
  }))

function fold(tracks: InputTrack[], options: FoldOptions) {
  const given = { threshold: 50, cluster: true, ...options }
  const result = foldGraph(nodes, tracks, given)
  expect(foldProblems(nodes, tracks, result)).toEqual([])
  expect(walkersWrong(result, { nodes, tracks, reference: 0 })).toEqual([])
  return result
}

const places = (branches: Branch[]) =>
  branches.map(b => [b.kind, b.refStart, b.refEnd, b.haplotypes])

// a deletion of `c`, on two walks, and two that skip a few bp more beside it
const near = tracksOf('a b d e f', 'a b d e f', 'a d e f', 'a b e f')

describe('snap draws an allele at the breakpoints of a more carried one near it', () => {
  test('and lists each at its own, the walks stating the bp they are drawn off their route', () => {
    const result = fold(near, { snap: 10 })
    expect(result.folded && result.snap).toBe(10)
    expect(places(result.branches)).toEqual([['deletion', 103, 303, 4]])
    expect(result.branches[0]?.alleles).toEqual([
      {
        refStart: 103,
        refEnd: 303,
        insertedBp: 0,
        deletedBp: 200,
        haplotypes: 2,
      },
      {
        refStart: 100,
        refEnd: 303,
        insertedBp: 0,
        deletedBp: 203,
        haplotypes: 1,
      },
      {
        refStart: 103,
        refEnd: 307,
        insertedBp: 0,
        deletedBp: 204,
        haplotypes: 1,
      },
    ])
    expect(result.walks.map(walk => walk.skippedBp)).toEqual([0, 0, 0, 3, 4])
    expect(branchLabels(result, near)).toEqual([
      'deletion 200 bp to 204 bp (cluster of 3 alleles), 4 haplotypes',
    ])
  })

  test('0 or without cluster, which draw every walk where it leaves and rejoins the reference', () => {
    const apart = [
      ['deletion', 100, 303, 1],
      ['deletion', 103, 303, 2],
      ['deletion', 103, 307, 1],
    ]
    expect(fold(near, {})).toEqual(fold(near, { snap: 0 }))
    expect(places(fold(near, {}).branches)).toEqual(apart)
    const plain = fold(near, { snap: 10, cluster: false })
    expect(places(plain.branches)).toEqual(apart)
    expect(plain).not.toHaveProperty('snap')
  })

  test('where each breakpoint is within it, and the two move by less than the threshold', () => {
    expect(places(fold(near, { snap: 3 }).branches)).toEqual([
      ['deletion', 103, 303, 3],
      ['deletion', 103, 307, 1],
    ])
    const both = tracksOf('a b d e f', 'a b d e f', 'a e f')
    const drawn = (threshold: number) =>
      places(fold(both, { snap: 10, threshold }).branches).length
    expect([drawn(7), drawn(8)]).toEqual([2, 1])
  })

  test('never an insertion as a deletion, nor one beside another detour of its walk with no reference between', () => {
    const unlike = tracksOf(
      'a b d e f',
      'a b d e f',
      'a b x d e f',
      'a y d e f',
    )
    // of two carried alike, the first on the reference leads
    expect(places(fold(unlike, { snap: 10 }).branches)).toEqual([
      ['other', 100, 303, 2],
      ['deletion', 103, 303, 2],
    ])
    // h3 steps `b` alone between its insertion and its deletion
    const tight = tracksOf(
      'a x b c d e f',
      'a x b c d e f',
      'a b y c d e f',
      'a x b d e f',
    )
    const result = fold(tight, { snap: 10 })
    expect(places(result.branches)).toEqual([
      ['insertion', 100, 100, 4],
      ['deletion', 103, 303, 1],
    ])
  })

  test('not at an open site, whose alleles are drawn at their own breakpoints', () => {
    const at = { leaves: 103, rejoins: 303 }
    expect(places(fold(near, { snap: 10, openSites: 'all' }).branches)).toEqual(
      [
        ['deletion', 100, 303, 1],
        ['deletion', 103, 303, 2],
        ['deletion', 103, 307, 1],
      ],
    )
    // the two others are near each other
    expect(places(fold(near, { snap: 10, openSites: [at] }).branches)).toEqual([
      ['deletion', 100, 303, 2],
      ['deletion', 103, 303, 2],
    ])
  })

  test('for foldRuns as for foldGraph', () => {
    const options = { threshold: 50, cluster: true, snap: 10 }
    const runs = foldRuns(stepsToRuns(nodes, near, 0).input, options)
    expect(runs.branches).toEqual(fold(near, options).branches)
  })

  test('on 1,000 seeded random graphs of walks and siblings that break a few bp apart, breaking nothing foldProblems checks, whatever the order of the walks and whichever way each is stored', () => {
    const facts = (branches: Branch[]) =>
      branches
        .map(b =>
          JSON.stringify([
            b.form,
            b.kind,
            b.insertedBp,
            b.deletedBp,
            b.refStart,
            b.refEnd,
            b.haplotypes,
            b.cluster,
          ]),
        )
        .sort()
    let snapped = 0
    let fewer = 0
    for (let seed = 1; seed <= 1000; seed++) {
      const { nodes: some, tracks, options } = randomSiblings(seed, 0.2)
      const reference = options.reference ?? 0
      const given = { ...options, snap: 20 }
      const result = foldGraph(some, tracks, given)
      expect([
        seed,
        foldProblems(some, tracks, result),
        walkersWrong(result, { nodes: some, tracks, reference }),
      ]).toEqual([seed, [], []])
      const stored = tracks.map((track, t) =>
        t === reference
          ? track
          : { ...track, sequence: twinOf(track.sequence) },
      )
      const once = facts(result.branches)
      expect([seed, facts(foldGraph(some, stored, given).branches)]).toEqual([
        seed,
        once,
      ])
      expect([
        seed,
        facts(
          foldGraph(some, [...tracks].reverse(), {
            ...given,
            reference: tracks.length - 1 - reference,
          }).branches,
        ),
      ]).toEqual([seed, once])
      snapped += result.branches.filter(b =>
        b.alleles?.some(
          a => a.refStart !== b.refStart || a.refEnd !== b.refEnd,
        ),
      ).length
      fewer += Number(
        result.branches.length <
          foldGraph(some, tracks, options).branches.length,
      )
    }
    expect(snapped).toBeGreaterThan(300)
    expect(fewer).toBeGreaterThan(150)
  }, 300_000)

  test('with ends, inversions boxed or not, and joined changes and junctions, on 150 of those graphs, breaking nothing foldProblems checks', () => {
    // the last has a plain insertion alone where a snapped walk's is in a box
    const seeds = [...Array.from({ length: 150 }, (_, k) => k + 1), 200_107]
    for (const seed of seeds) {
      const { nodes: some, tracks, options } = randomSiblings(seed, 0.2)
      const reference = options.reference ?? 0
      const ends = randomEndsHolding(seed, some, tracks, reference)
      for (const inversions of ['walk', 'box'] as const) {
        for (const threshold of [options.threshold, 200]) {
          const given = { ...options, threshold, inversions, ends, snap: 50 }
          const result = foldGraph(some, tracks, given)
          expect([
            seed,
            foldProblems(some, tracks, result, ends),
            walkersWrong(result, { nodes: some, tracks, reference }),
          ]).toEqual([seed, [], []])
        }
      }
    }
  }, 300_000)
})
