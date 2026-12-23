import { describe, expect, test } from 'vitest'

import {
  branchLabels,
  foldGraph,
  foldProblems,
  foldRuns,
} from '../src/index.ts'
import { nodeName, nodesOf, twinOf } from './helpers.ts'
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
  z: 85,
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
      'a z d e f',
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
      'a b z c d e f',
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

  test('and an insertion only at one whose length is within `snap` bp or a tenth of its own, so none is drawn through another 1 bp away and far longer', () => {
    const insertions = (own: number, snap: number) => {
      const { result } = spelled(
        'r5000 s1 t5000',
        ['r X12200 s t', 'r X s t', `r s Y${own} t`],
        { threshold: 1000, snap },
      )
      return result.branches.map(b => [b.insertedBp, b.haplotypes])
    }
    const apart = (own: number) => [
      [12_200, 2],
      [own, 1],
    ]
    expect(insertions(1600, 50)).toEqual(apart(1600))
    expect(insertions(10_979, 50)).toEqual(apart(10_979))
    expect(insertions(10_980, 50)).toEqual([[12_200, 3]])
    expect(insertions(10_979, 1221)).toEqual([[12_200, 3]])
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
    // snapping moves detours, and no other branch
    const others = (branches: Branch[]) =>
      facts(branches.filter(b => b.form !== 'detour'))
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
      const exact = foldGraph(some, tracks, options)
      expect([seed, others(result.branches)]).toEqual([
        seed,
        others(exact.branches),
      ])
      snapped += result.branches.filter(b =>
        b.alleles?.some(
          a => a.refStart !== b.refStart || a.refEnd !== b.refEnd,
        ),
      ).length
      fewer += Number(result.branches.length < exact.branches.length)
    }
    expect(snapped).toBeGreaterThan(200)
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

  // a fold of walks given with their nodes' lengths, `a100 m3 n10`
  const spelled = (
    reference: string,
    walks: string[],
    options: FoldOptions = {},
  ) => {
    const steps = reference.split(' ')
    const name = (step: string) => step.replace(/\d+$/, '')
    const some = [...steps, ...walks.join(' ').split(' ')]
      .filter(step => /\d$/.test(step))
      .map(step => ({
        name: nodeName(name(step)),
        sequenceLength: Number(/\d+$/.exec(step)![0]),
      }))
    const tracks = [steps, ...walks.map(walk => walk.split(' '))].map(
      (walk, i) => ({
        name: i === 0 ? 'ref' : `h${i}`,
        sequence: walk.map(name),
      }),
    )
    const given = { threshold: 50, cluster: true, snap: 50, ...options }
    const result = foldGraph(some, tracks, given)
    expect(foldProblems(some, tracks, result)).toEqual([])
    return {
      result,
      forms: result.branches.map(b => [b.form, b.refStart, b.refEnd]),
    }
  }

  test('and a skip its jump covers is on no step', () => {
    const walks = ['a e', 'a e', 'a -m n e', 'a n e']
    const { result } = spelled('a100 m3 n10 D60 e100', walks, { threshold: 20 })
    expect(result.branches).toHaveLength(1)
    for (const { steps } of result.walks) {
      for (const step of steps) {
        expect([step.largestSkippedBp, step.passedBp ?? 0]).toEqual([0, 0])
      }
    }
  })

  test('not over reference another run of the walk covers, so its repeats and inversions are its own', () => {
    const reference = 'a100 p45 q10 D200 e100 f100 g100'
    // `p` alone is passed twice, 45 bp
    expect(
      spelled(reference, ['a p q e f g', 'a p q e f g', 'a p e f -q -p g'])
        .forms,
    ).not.toContainEqual(expect.arrayContaining(['repeat']))
    // `p q`, 55 bp
    expect(
      spelled(reference, ['a p e f g', 'a p e f g', 'a p q e f -q -p g']).forms,
    ).toContainEqual(['repeat', 100, 155])
    expect(
      spelled(reference, ['a p q e f g', 'a p q e f g', 'a p e f -D -q g'])
        .forms,
    ).toContainEqual(['inversion', 145, 355])
  })

  test('and a haplotype snapped to a site is not one that only folds there', () => {
    const { result } = spelled('r100 s10 t100', [
      'r X100 s t',
      'r X s t',
      'r y10 s Z100 t',
    ])
    expect(result.branches.map(b => [b.refStart, b.haplotypes])).toEqual([
      [100, 3],
    ])
    expect(result.folded && result.partlyMergedSites).toEqual([])
  })

  test('and foldProblems does not take the bp a walk is drawn off its route for the way it runs', () => {
    const { forms } = spelled('a50 q10 D200 b50 c105', [
      'a b c',
      'a b c',
      'a q b -c',
    ])
    expect(forms).toContainEqual(['inversion', 310, 415])
  })

  test('and its node says what it replaces only where every carrier replaces that', () => {
    const { result } = spelled('a100 b3 c200 e100', [
      'a x80 e',
      'a x e',
      'a b y90 e',
    ])
    const [node] = result.folded
      ? result.nodes.filter(n => n.kind === 'branch')
      : []
    expect(node?.cluster?.members).toBe(2)
    expect(node).not.toHaveProperty('replaces')
  })

  test('and foldProblems holds the cluster to the sizes and number of its alleles', () => {
    const result = fold(near, { snap: 10 })
    const changed = (change: object) =>
      foldProblems(nodes, near, {
        ...result,
        branches: result.branches.map(branch => ({
          ...branch,
          cluster: { ...branch.cluster!, ...change },
        })),
      })
    expect(changed({ minLength: 1 })).toEqual([
      'the branch at 103-303 spans 1-204 bp and its alleles 200-204 bp',
    ])
    expect(changed({ members: 77 })).toEqual([
      'the branch at 103-303 counts 77 alleles and lists 3',
    ])
  })
})
