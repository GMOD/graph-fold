import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { chainWalk, endStep, firstRef, lastRef } from '../src/chain.ts'
import {
  bpLabel,
  foldGraph,
  foldProblems,
  foldRuns,
  referenceLabel,
  trackLabel,
  variationLabel,
} from '../src/index.ts'
import { clusterProblems } from './cluster-check.ts'
import { branchNodes, nodeName, twinOf } from './helpers.ts'
import { randomEndsHolding, randomGraph } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type { Anchor } from '../src/chain.ts'
import type {
  Branch,
  BranchForm,
  EndKind,
  FoldOptions,
  FoldedStep,
  InputNode,
  InputTrack,
  WalkEnds,
} from '../src/index.ts'

function graph(
  lengths: Record<string, number>,
  walks: string[],
  counts: number[] = [],
) {
  const nodes: InputNode[] = Object.entries(lengths).map(
    ([name, sequenceLength]) => ({ name, sequenceLength }),
  )
  const tracks: InputTrack[] = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    sequence: walk.split(' '),
    count: counts[i] ?? 1,
  }))
  return { nodes, tracks }
}

function fold(
  lengths: Record<string, number>,
  walks: string[],
  options: FoldOptions,
  counts?: number[],
) {
  const { nodes, tracks } = graph(lengths, walks, counts)
  const result = foldGraph(nodes, tracks, options)
  expect(foldProblems(nodes, tracks, result)).toEqual([])
  if (!result.folded) {
    throw new Error(result.reason)
  }
  return result
}

const sequences = (result: { tracks: { sequence: string[] }[] }) =>
  result.tracks.map(track => track.sequence.join(' '))

describe('detours under the threshold', () => {
  test('a small replacement joins the reference node', () => {
    const result = fold({ a: 100, b: 10, c: 100, x: 12 }, ['a b c', 'a x c'], {
      threshold: 50,
    })
    expect(result.nodes).toEqual([
      {
        name: 'a~c',
        sequenceLength: 210,
        kind: 'reference',
        refStart: 0,
        refEnd: 210,
      },
    ])
    expect(sequences(result)).toEqual(['a~c', 'a~c'])
    expect(result.branches).toEqual([])
    expect(result.members['a~c']).toEqual(['a', 'b', 'c', 'x'])
    expect(result.walks[1]).toMatchObject({
      originalBp: 212,
      foldedBp: 210,
      insertedBp: 12,
      skippedBp: 10,
      steps: [
        { step: 0, node: 'a~c', insertedBp: 12, skippedBp: 10, clippedBp: 0 },
      ],
    })
  })

  test('an insertion and a deletion one bp short of the threshold fold', () => {
    const result = fold(
      { a: 100, b: 49, c: 100, x: 49 },
      ['a b c', 'a c', 'a x b c'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual(['a~c', 'a~c'])
    expect(result.tracks[1]).toMatchObject({
      count: 2,
      names: ['hap1', 'hap2'],
    })
  })

  test('a small inversion folds', () => {
    const result = fold({ a: 100, b: 10, c: 100 }, ['a b c', 'a -b c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a~c', 'a~c'])
    expect(result.walks[1]).toMatchObject({ insertedBp: 10, skippedBp: 10 })
  })

  test('a short tandem repeat of a reference node folds', () => {
    const result = fold({ a: 100, b: 10, c: 100 }, ['a b c', 'a b b b c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a~c', 'a~c'])
    expect(result.walks[1]).toMatchObject({ insertedBp: 20, skippedBp: 0 })
  })
})

describe('detours at or over the threshold', () => {
  test('an insertion of exactly the threshold is a branch', () => {
    const result = fold(
      { a: 100, b: 100, x: 30, y: 20 },
      ['a b', 'a x y b'],
      { threshold: 50 },
      [1, 7],
    )
    expect(sequences(result)).toEqual(['a b', 'a ins:a:50 b'])
    expect(result.members['ins:a:50']).toEqual(['x', 'y'])
    expect(result.branches).toEqual([
      {
        kind: 'insertion',
        form: 'detour',
        insertedBp: 50,
        deletedBp: 0,
        refStart: 100,
        refEnd: 100,
        site: { leaves: 100, rejoins: 100 },
        haplotypes: 7,
        nodes: ['ins:a:50'],
        from: 'a',
        to: 'b',
        tracks: [1],
        anchored: true,
      },
    ])
  })

  test('a deletion of exactly the threshold is a branch', () => {
    const result = fold(
      { a: 100, b: 20, c: 30, d: 100 },
      ['a b c d', 'a d'],
      { threshold: 50 },
      [1, 3],
    )
    expect(sequences(result)).toEqual(['a b~c d', 'a d'])
    expect(result.branches).toMatchObject([
      {
        kind: 'deletion',
        refStart: 100,
        refEnd: 150,
        haplotypes: 3,
        from: 'a',
        to: 'd',
      },
    ])
  })

  test('a small allele that replaces a large stretch of reference is a deletion', () => {
    const result = fold({ a: 100, b: 500, c: 100, x: 5 }, ['a b c', 'a x c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a b c', 'a c'])
    expect(result.branches).toMatchObject([
      { kind: 'deletion', deletedBp: 500 },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 5, skippedBp: 0 })
  })

  test('a large allele over a few reference bp replaces them, and the walk goes round them', () => {
    const result = fold({ a: 100, b: 5, c: 100, x: 500 }, ['a b c', 'a x c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a b c', 'a ins:a:500:c c'])
    expect(result.branches).toMatchObject([
      { kind: 'other', insertedBp: 500, deletedBp: 5, refStart: 100 },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 0, skippedBp: 0 })
  })

  test('a large allele over a large stretch of reference is a replacement', () => {
    const result = fold(
      { a: 100, b: 300, c: 100, x: 500 },
      ['a b c', 'a x c'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual(['a b c', 'a ins:a:500:c c'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        insertedBp: 500,
        deletedBp: 300,
      },
    ])
  })

  test('small variants beside a kept branch fold into its flanks', () => {
    const result = fold(
      { a: 100, s: 1, t: 1, b: 100, c: 400, d: 100, e: 3, f: 100 },
      ['a s b c d e f', 'a t b d f'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual(['a~b c d~f', 'a~b d~f'])
    expect(result.walks[1]!.steps).toEqual([
      {
        step: 0,
        node: 'a~b',
        insertedBp: 1,
        skippedBp: 1,
        clippedBp: 0,
        largestInsertedBp: 1,
        largestSkippedBp: 1,
      },
      {
        step: 1,
        node: 'd~f',
        insertedBp: 0,
        skippedBp: 3,
        clippedBp: 0,
        largestInsertedBp: 0,
        largestSkippedBp: 3,
      },
    ])
  })
})

describe('a length-only node, a stretch whose length the caller knows and whose sequence it did not read', () => {
  const foldMarked = (
    lengths: Record<string, number>,
    lengthOnly: string[],
    walks: string[],
    options: FoldOptions,
  ) => {
    const { nodes, tracks } = graph(lengths, walks)
    const marked = nodes.map(node =>
      lengthOnly.includes(node.name) ? { ...node, lengthOnly: true } : node,
    )
    const result = foldGraph(marked, tracks, options)
    expect(foldProblems(marked, tracks, result, options.ends)).toEqual([])
    if (!result.folded) {
      throw new Error(result.reason)
    }
    return result
  }
  test('passes through as itself, apart from a loaded allele of its length at its site, and clusters with none', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, x: 300, y: 310, p: 300 },
      ['p'],
      ['r1 r2', 'r1 x r2', 'r1 y r2', 'r1 p r2'],
      { threshold: 50, cluster: true },
    )
    expect(sequences(result)).toEqual(['r1 r2', 'r1 ins:r1:300 r2', 'r1 p r2'])
    expect(branchNodes(result)).toEqual([
      expect.objectContaining({
        name: 'ins:r1:300',
        cluster: expect.objectContaining({ members: 2 }),
      }),
      {
        name: 'p',
        sequenceLength: 300,
        kind: 'branch',
        refStart: 100,
        refEnd: 100,
        site: { leaves: 100, rejoins: 100 },
        lengthOnly: true,
        replaces: { refStart: 100, refEnd: 100 },
      },
    ])
    expect(result.members.p).toEqual(['p'])
    expect(result.branches).toMatchObject([
      { kind: 'insertion', insertedBp: 300, haplotypes: 2 },
      {
        kind: 'insertion',
        insertedBp: 300,
        haplotypes: 1,
        nodes: ['p'],
        from: 'r1',
        to: 'r2',
        tracks: [2],
      },
    ])
  })

  test('of two walks, of one length at one site, is two nodes on two tracks', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, p: 90_000, q: 90_000 },
      ['p', 'q'],
      ['r1 r2', 'r1 p r2', 'r1 q r2'],
      { threshold: 1000, cluster: true },
    )
    expect(sequences(result)).toEqual(['r1 r2', 'r1 p r2', 'r1 q r2'])
    expect(branchNodes(result).map(node => node.cluster)).toEqual([
      undefined,
      undefined,
    ])
  })

  test('stepped by two walks between the same two reference steps is one node on one track', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, p: 5000 },
      ['p'],
      ['r1 r2', 'r1 p r2', 'r1 p r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2', 'r1 p r2'])
    expect(result.branches).toMatchObject([
      { refStart: 100, nodes: ['p'], haplotypes: 2, tracks: [1] },
    ])
  })

  test('stepped at two sites is a branch at each, and its node names neither site', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, r4: 100, h: 5000 },
      ['h'],
      ['r1 r2 r3 r4', 'r1 h r2 r3 r4', 'r1 r2 r3 h r4'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual([
      'r1 r2~r3 r4',
      'r1 h r2~r3 r4',
      'r1 r2~r3 h r4',
    ])
    expect(branchNodes(result)).toEqual([
      { name: 'h', sequenceLength: 5000, kind: 'branch', lengthOnly: true },
    ])
    expect(result.branches).toMatchObject([
      { refStart: 100, from: 'r1', to: 'r2~r3', nodes: ['h'], tracks: [1] },
      { refStart: 300, from: 'r2~r3', to: 'r4', nodes: ['h'], tracks: [2] },
    ])
  })

  test('stepped twice by one walk at two sites is a branch at each', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, p: 5000 },
      ['p'],
      ['r1 r2 r3', 'r1 p r2 p r3'],
      { threshold: 1000 },
    )
    expect(branchNodes(result)).toEqual([
      { name: 'p', sequenceLength: 5000, kind: 'branch', lengthOnly: true },
    ])
    expect(result.branches).toMatchObject([
      { refStart: 100, from: 'r1', to: 'r2', nodes: ['p'] },
      { refStart: 200, from: 'r2', to: 'r3', nodes: ['p'] },
    ])
  })

  test('joined from stretches whose names hold commas is told apart from another join of the same names', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, 'a,b': 400, c: 700, a: 300, 'b,c': 900 },
      ['a,b', 'c', 'a', 'b,c'],
      ['r1 r2', 'r1 a,b c r2', 'r1 a b,c r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2', 'r1 a,b~c r2', 'r1 a~b,c r2'])
    expect(branchNodes(result).map(node => node.sequenceLength)).toEqual([
      1100, 1200,
    ])
  })

  test('whose names hold commas puts walks of other steps on other tracks', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, 'a,b': 2000, c: 2000, a: 2000, 'b,c': 2000 },
      ['a,b', 'c', 'a', 'b,c'],
      ['r1 r2', 'r1 a,b c r2', 'r1 a b,c r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2', 'r1 a,b c r2', 'r1 a b,c r2'])
  })

  test('under the threshold folds into the reference, as loaded sequence of its length would', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, p: 5 },
      ['p'],
      ['r1 r2', 'r1 p r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1~r2', 'r1~r2'])
    expect(result.members['r1~r2']).toEqual(['r1', 'r2', 'p'])
    expect(result.walks[1]).toMatchObject({ foldedBp: 200, insertedBp: 5 })
  })

  test('under the threshold in place of a kept deletion folds into the reference beside it', () => {
    const result = foldMarked(
      { r1: 100, r2: 2000, r3: 100, p: 5 },
      ['p'],
      ['r1 r2 r3', 'r1 p r3'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2 r3', 'r1 r3'])
    expect(result.branches).toMatchObject([
      { kind: 'deletion', deletedBp: 2000, from: 'r1', to: 'r3' },
    ])
  })

  test("at or over the threshold in place of a deletion is the walk's replacement, and the walk is no carrier of the deletion it does not jump", () => {
    const lengths = { r1: 100, r2: 2000, r3: 100, p: 5000, q: 10 }
    const walks = ['r1 r2 r3', 'r1 q p r3', 'r1 r3']
    const result = foldMarked(lengths, ['p'], walks, { threshold: 1000 })
    expect(sequences(result)).toEqual(['r1 r2 r3', 'r1 p r3', 'r1 r3'])
    expect(result.branches).toMatchObject([
      { kind: 'other', insertedBp: 5000, deletedBp: 2000, nodes: ['p'] },
      { kind: 'deletion', deletedBp: 2000, haplotypes: 1, tracks: [2] },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 10, skippedBp: 0 })
    const loaded = fold(lengths, walks, { threshold: 1000 })
    expect(loaded.branches.map(b => [b.kind, b.haplotypes, b.tracks])).toEqual([
      ['other', 1, [1]],
      ['deletion', 1, [2]],
    ])
  })

  test('at or over the threshold in place of reference keeps the walk off the reference it replaces', () => {
    const result = foldMarked(
      { r1: 100, r2: 20, r3: 100, p: 5000 },
      ['p'],
      ['r1 r2 r3', 'r1 p r3'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2 r3', 'r1 p r3'])
    expect(result.branches).toMatchObject([
      { kind: 'other', insertedBp: 5000, deletedBp: 20, from: 'r1', to: 'r3' },
    ])
  })

  test('beside loaded steps of a detour leaves them their own allele, which merges with a walk that carries it loaded, and folds into it under the threshold', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, y: 5000, p: 2 },
      ['p'],
      ['r1 r2', 'r1 y r2', 'r1 y p r2'],
      { threshold: 1000, cluster: true },
    )
    expect(sequences(result)).toEqual([
      'r1 r2',
      'r1 ins:r1:5000 r2',
      'r1 ins:r1:5000 r2',
    ])
    expect(branchNodes(result)).toEqual([
      expect.objectContaining({ name: 'ins:r1:5000', sequenceLength: 5000 }),
    ])
    expect(result.members['ins:r1:5000']).toEqual(['y', 'p'])
    expect(result.branches).toMatchObject([
      { kind: 'insertion', insertedBp: 5000, haplotypes: 2, tracks: [1, 2] },
    ])
    expect(result.walks[2]).toMatchObject({ insertedBp: 2, lengthOnlyBp: 2 })
  })

  test('kept beside loaded steps of a detour sits beside their allele in walk order', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, y: 5000, p: 3000 },
      ['p'],
      ['r1 r2', 'r1 y p r2', 'r1 p y r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual([
      'r1 r2',
      'r1 ins:r1:5000 p r2',
      'r1 p ins:r1:5000 r2',
    ])
    expect(result.branches).toMatchObject([
      {
        kind: 'insertion',
        insertedBp: 5000,
        haplotypes: 2,
        nodes: ['ins:r1:5000'],
      },
      { kind: 'insertion', insertedBp: 3000, haplotypes: 2, nodes: ['p'] },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 0, lengthOnlyBp: 0 })
  })

  test('of short pieces between two reference steps joins into one node where together they pass the threshold', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, p: 600, q: 600, y: 10, s: 300, t: 300 },
      ['p', 'q', 's', 't'],
      ['r1 r2 r3', 'r1 p y q r2 s t r3'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1 r2~r3', 'r1 p~q r2~r3'])
    expect(branchNodes(result)).toEqual([
      {
        name: 'p~q',
        sequenceLength: 1200,
        kind: 'branch',
        refStart: 100,
        refEnd: 100,
        site: { leaves: 100, rejoins: 100 },
        lengthOnly: true,
        replaces: { refStart: 100, refEnd: 100 },
      },
    ])
    expect(result.members['p~q']).toEqual(['p', 'q'])
    expect(result.walks[1]).toMatchObject({
      insertedBp: 610,
      lengthOnlyBp: 600,
    })
  })

  test('folded away is stated on its walk, and keeps the walk off the track of one that hides none', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, p: 5, q: 7 },
      ['p', 'q'],
      ['r1 r2', 'r1 r2', 'r1 p r2', 'r1 q r2'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1~r2', 'r1~r2', 'r1~r2'])
    expect(result.walks.map(walk => [walk.track, walk.lengthOnlyBp])).toEqual([
      [0, 0],
      [1, 0],
      [2, 5],
      [2, 7],
    ])
    expect(result.tracks[2]!.variation.lengthOnlyBp).toEqual({
      min: 5,
      median: 5,
      max: 7,
    })
    expect(result.tracks[1]!.variation.lengthOnlyBp.max).toBe(0)
  })

  test('on a walk with no reference step is drawn whole, short pieces joined, beside its loaded steps', () => {
    const result = foldMarked(
      { r1: 100, p: 20, q: 30, y: 40 },
      ['p', 'q'],
      ['r1', 'p q', 'p y q'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual(['r1', 'p~q', 'p~q off:2:40'])
    expect(result.walks.map(walk => walk.lengthOnlyBp)).toEqual([0, 0, 0])
  })

  test('beside loaded steps on a walk that runs reversed keeps walk order', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, y: 5000, p: 3000 },
      ['p'],
      ['r1 r2 r3', '-r3 -p -y -r2 -r1'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual([
      'r1~r2 r3',
      '-r3 -p -ins:r2:5000 -r1~r2',
    ])
  })

  test('at an end the caller read is drawn where ends are given, its loaded steps there left out', () => {
    const kinds: EndKind[] = ['edge', 'edge']
    const before = { kinds, pos: [0, 0], reversed: [0, 0] }
    const after = { kinds, pos: [0, 0], reversed: [0, 0] }
    const result = foldMarked(
      { r1: 100, r2: 100, y: 40, p: 3000, q: 20 },
      ['p', 'q'],
      ['r1 r2', 'y p r1 r2 q'],
      {
        threshold: 1000,
        ends: {
          before: { ...before, ownBp: [0, 3040], missingBp: [0, 0] },
          after: { ...after, ownBp: [0, 20], missingBp: [0, 0] },
        },
      },
    )
    expect(sequences(result)).toEqual(['r1~r2', 'p r1~r2 q'])
    expect(result.walks[1]).toMatchObject({ outerBp: 40, lengthOnlyBp: 0 })
  })

  test('keeps its own direction on a walk that runs reversed', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, p: 400, q: 500 },
      ['p', 'q'],
      ['r1 r2 r3', '-r3 -p -r2 q -r1'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual(['r1 r2 r3', '-r3 -p -r2 q -r1'])
  })

  test('at a walk end and between two runs is one node and one branch for a walk and its twin stored back to front, beside a loaded stretch they also share', () => {
    const result = foldMarked(
      { r0: 100, r1: 100, r2: 100, r3: 100, x: 40, p: 3000, q: 600, s: 700 },
      ['p', 'q', 's'],
      [
        'r0 r1 r2 r3',
        'r1 r2 x p',
        '-p -x -r2 -r1',
        'r0 r1 q -s -r3 -r2',
        'r2 r3 s -q -r1 -r0',
      ],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual([
      'r0~r1 r2~r3',
      'r0~r1 r2~r3 tail:r2:40 p',
      '-p -tail:r2:40 -r2~r3 -r0~r1',
      'r0~r1 q~s -r2~r3',
      'r2~r3 -q~s -r0~r1',
    ])
    expect(
      result.branches.flatMap(b =>
        b.insertedBp > 0 ? [[b.nodes, b.tracks, b.haplotypes]] : [],
      ),
    ).toEqual([
      [['q~s'], [3, 4], 2],
      [['tail:r2:40'], [1, 2], 2],
      [['p'], [1, 2], 2],
    ])
  })

  test('before the first reference step, between runs and on a walk with no reference step, is itself', () => {
    const result = foldMarked(
      { r1: 100, r2: 100, r3: 100, p: 20, q: 3000, s: 40 },
      ['p', 'q', 's'],
      ['r1 r2 r3', 'p r1 r2', 'r3 q -r1', 's'],
      { threshold: 1000 },
    )
    expect(sequences(result)).toEqual([
      'r1 r2~r3',
      'p r1 r2~r3',
      'r2~r3 q -r1',
      's',
    ])
  })
})

describe('inversions', () => {
  const lengths = { a: 100, b: 30, c: 40, d: 30, e: 100 }

  test('reference walked in reverse stays an inverted block', () => {
    const result = fold(
      lengths,
      ['a b c d e', 'a -d -c -b e'],
      { threshold: 50 },
      [1, 9],
    )
    expect(sequences(result)).toEqual(['a b~d e', 'a -b~d e'])
    expect(result.branches).toEqual([
      {
        kind: 'inversion',
        form: 'inversion',
        insertedBp: 0,
        deletedBp: 0,
        refStart: 100,
        refEnd: 200,
        haplotypes: 9,
        nodes: ['b~d'],
        from: 'a',
        to: 'e',
        tracks: [1],
        anchored: true,
      },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 0, skippedBp: 0 })
  })

  test('a small variant inside the inversion folds into the inverted block', () => {
    const result = fold(lengths, ['a b c d e', 'a -d -b e'], { threshold: 50 })
    expect(sequences(result)).toEqual(['a b~d e', 'a -b~d e'])
    expect(result.walks[1]).toMatchObject({ insertedBp: 0, skippedBp: 40 })
  })

  test('a walk written against the reference has no inversion', () => {
    const result = fold(lengths, ['a b c d e', '-e -d -c -b -a'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a~e', '-a~e'])
    expect(result.branches).toEqual([])
  })
})

describe('window edges', () => {
  test('flanks shorter than the threshold do not erase an inversion', () => {
    const result = fold({ a: 20, b: 6000, c: 20 }, ['a b c', 'a -b c'], {
      threshold: 5000,
    })
    expect(sequences(result)).toEqual(['a b c', 'a -b c'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', refStart: 20, refEnd: 6020 },
    ])
  })

  test('an inversion the window cuts through is kept, and marked open', () => {
    const result = fold({ a: 6000, b: 20, c: 30 }, ['a b c', 'a -c -b'], {
      threshold: 5000,
    })
    expect(sequences(result)).toEqual(['a b~c', 'a -b~c'])
    expect(result.branches).toMatchObject([{ kind: 'inversion', open: true }])
  })

  test('a walk that starts or ends inside a merged node is clipped, not skipped', () => {
    const result = fold({ a: 10, b: 100, c: 100, d: 7 }, ['a b c d', 'b c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a~d', 'a~d'])
    expect(result.walks[1]).toMatchObject({
      originalBp: 200,
      foldedBp: 217,
      skippedBp: 0,
      clippedBp: 17,
    })
  })

  test('sequence off the reference at a walk end never rejoins in the window, so it is kept however short', () => {
    const result = fold({ a: 100, b: 100, x: 80, y: 8 }, ['a b', 'x a b y'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a~b', 'lead:a:80 a~b tail:b:8'])
    expect(result.branches.map(b => [b.kind, b.insertedBp])).toEqual([
      ['other', 80],
      ['other', 8],
    ])
  })

  test('walks that enter one reference node at its two ends start from two nodes, one at each end', () => {
    const result = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, y: 40, z: 40 },
      ['r0 r1 r2 r3', 'y r1 r2 r3', 'z -r1 -r0'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'r0 r1 r2~r3',
      'lead:r1:40 r1 r2~r3',
      '-tail:r1:40 -r1 -r0',
    ])
    expect(
      result.branches.flatMap(b =>
        b.nodes.length > 0 ? [[b.refStart, b.nodes[0], b.tracks]] : [],
      ),
    ).toEqual([
      [100, 'lead:r1:40', [1]],
      [200, 'tail:r1:40', [2]],
    ])
  })

  test('walks that leave one reference node at its two ends end in two nodes, one at each end', () => {
    const result = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, y: 40, z: 40 },
      ['r0 r1 r2 r3', 'r0 r1 r2 y', '-r3 -r2 z'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'r0~r1 r2 r3',
      'r0~r1 r2 tail:r2:40',
      '-r3 -r2 -lead:r2:40',
    ])
    expect(
      result.branches.flatMap(b =>
        b.nodes.length > 0 ? [[b.refStart, b.nodes[0], b.tracks]] : [],
      ),
    ).toEqual([
      [200, 'lead:r2:40', [2]],
      [300, 'tail:r2:40', [1]],
    ])
  })

  test('a walk and its twin stored back to front share the node at each end, its branch and the walk-end branch, and step the node opposite ways', () => {
    const result = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, y: 40, z: 60 },
      ['r0 r1 r2 r3', 'y r1 r2 z', '-z -r2 -r1 -y'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'r0 r1~r2 r3',
      'lead:r1:40 r1~r2 tail:r2:60',
      '-tail:r2:60 -r1~r2 -lead:r1:40',
    ])
    expect(
      result.nodes.flatMap(n => (n.kind === 'branch' ? [n.name] : [])),
    ).toEqual(['lead:r1:40', 'tail:r2:60'])
    expect(
      result.branches.map(b => [b.refStart, b.nodes, b.tracks, b.haplotypes]),
    ).toEqual([
      [100, [], [1, 2], 2],
      [100, ['lead:r1:40'], [1, 2], 2],
      [300, ['tail:r2:60'], [1, 2], 2],
      [300, [], [1, 2], 2],
    ])
  })

  test('walks that enter one reference node at its two ends, each with its twin stored back to front, draw one node at each end shared by the twins', () => {
    const result = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, y: 40, z: 40 },
      ['r0 r1 r2 r3', 'y r1 r2 r3', '-r3 -r2 -r1 -y', 'z -r1 -r0', 'r0 r1 -z'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'r0 r1 r2~r3',
      'lead:r1:40 r1 r2~r3',
      '-r2~r3 -r1 -lead:r1:40',
      '-tail:r1:40 -r1 -r0',
      'r0 r1 tail:r1:40',
    ])
    expect(
      result.branches.flatMap(b =>
        b.nodes.length > 0 ? [[b.refStart, b.nodes, b.tracks]] : [],
      ),
    ).toEqual([
      [100, ['lead:r1:40'], [1, 2]],
      [200, ['tail:r1:40'], [3, 4]],
    ])
  })

  test('sequence between two runs is one node and one branch for a walk and its twin stored back to front, named and placed by the two reference ends it joins', () => {
    const result = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, r4: 100, x: 80, y: 70 },
      [
        'r0 r1 r2 r3 r4',
        'r0 r1 x -r3 -r2',
        'r2 r3 -x -r1 -r0',
        'r2 r3 y r0 r1',
        '-r1 -r0 -y -r3 -r2',
      ],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'r0~r1 r2~r3 r4',
      'r0~r1 join:r1:-r3:80 -r2~r3',
      'r2~r3 -join:r1:-r3:80 -r0~r1',
      'r2~r3 join:r3:r0:70 r0~r1',
      '-r0~r1 -join:r3:r0:70 -r2~r3',
    ])
    expect(
      result.branches.flatMap(b =>
        b.nodes.length > 0 && b.insertedBp > 0
          ? [[b.refStart, b.nodes, b.tracks, b.haplotypes]]
          : [],
      ),
    ).toEqual([
      [200, ['join:r1:-r3:80'], [1, 2], 2],
      [400, ['join:r3:r0:70'], [3, 4], 2],
    ])
    const twins = fold(
      { r0: 100, r1: 100, r2: 100, r3: 100, r4: 100, x: 80, y: 70 },
      ['r0 r1 r2 r3 r4', 'r2 r3 -x -r1 -r0', '-r1 -r0 -y -r3 -r2'],
      { threshold: 50 },
    )
    expect(
      twins.branches.flatMap(b =>
        b.insertedBp > 0 ? [[b.refStart, b.nodes]] : [],
      ),
    ).toEqual([
      [200, ['join:r1:-r3:80']],
      [400, ['join:r3:r0:70']],
    ])
  })

  test('a walk with no step on the reference is one node of its own bp, named by the walk and shared with no other', () => {
    const result = fold(
      { a: 100, b: 100, x: 3000, y: 2000, z: 5000 },
      ['a b', 'a x y b', 'x y', 'z', 'x y'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'a b',
      'a ins:a:5000 b',
      'off:2:5000',
      'off:3:5000',
      'off:4:5000',
    ])
    expect(result.branches.map(b => b.kind)).toEqual(['insertion'])
    expect(result.nodes.filter(n => n.name.startsWith('off:'))).toEqual([
      { name: 'off:2:5000', sequenceLength: 5000, kind: 'branch' },
      { name: 'off:3:5000', sequenceLength: 5000, kind: 'branch' },
      { name: 'off:4:5000', sequenceLength: 5000, kind: 'branch' },
    ])
    expect(result.members['off:2:5000']).toEqual(['x', 'y'])
    expect(result.walks.slice(2).map(w => [w.foldedBp, w.steps])).toEqual([
      [5000, []],
      [5000, []],
      [5000, []],
    ])
  })

  test('a walk that ends the threshold or more short of the reference is drawn ending there', () => {
    const result = fold(
      { a: 100, b: 100, c: 7000, x: 5 },
      ['a b c', 'a b x', 'a b'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual(['a~b c', 'a~b tail:b:5', 'a~b'])
    expect(result.branches).toMatchObject([
      { kind: 'other', insertedBp: 5 },
      {
        kind: 'other',
        refStart: 200,
        refEnd: 200,
        haplotypes: 2,
        nodes: [],
        anchored: false,
      },
    ])
    expect(result.walks[1]).toMatchObject({ skippedBp: 0, clippedBp: 0 })
  })

  test('a walk that starts the threshold into the reference is drawn starting there, and one that starts a bp short of it is clipped', () => {
    expect(
      [50, 49].map(bp => {
        const result = fold({ a: bp, b: 100, c: 100 }, ['a b c', 'b c'], {
          threshold: 50,
        })
        return [sequences(result), result.walks[1]!.clippedBp]
      }),
    ).toEqual([
      [['a b~c', 'b~c'], 0],
      [['a~c', 'a~c'], 49],
    ])
  })

  test('a departure past the window whose own bp are the threshold is a node of them, and one a bp short of it a node of 0 bp', () => {
    const { nodes, tracks } = graph({ a: 1000, b: 1000, c: 1000, d: 1000 }, [
      'a b c d',
      'a b',
    ])
    const departing = (ownBp: number) => {
      const ends: WalkEnds = {
        before: {
          kinds: ['nowhere', 'nowhere'],
          pos: [0, 0],
          reversed: [0, 0],
          ownBp: [0, 0],
          missingBp: [0, 0],
        },
        after: {
          kinds: ['nowhere', 'beyond'],
          pos: [0, 6000],
          reversed: [0, 0],
          ownBp: [0, ownBp],
          missingBp: [0, 0],
        },
      }
      const result = foldGraph(nodes, tracks, { threshold: 50, ends })
      expect(foldProblems(nodes, tracks, result, ends)).toEqual([])
      return result.branches.map(b => [b.kind, b.insertedBp, b.nodes])
    }
    expect(departing(50)).toEqual([['other', 50, ['open:b:right:50:6000']]])
    expect(departing(49)).toEqual([['deletion', 0, ['open:b:right:0:6000']]])
  })

  test('a walk that steps only the 0 bp reference node of a backbone node skips the rest of it', () => {
    const result = fold(
      { a: 100, z: 0, b: 10, y: 100, c: 100, x: 20 },
      ['a z b c', 'x z c', 'a z b y c'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'a z~b c',
      'lead:z:20 z~b c',
      'a z~b ins:b:100 c',
    ])
    expect(result.walks[1]!.steps).toMatchObject([
      { node: 'z~b', skippedBp: 10 },
    ])
  })
})

describe('a reference that passes a node twice', () => {
  const { nodes, tracks } = graph({ a: 100, b: 10, c: 100, x: 10 }, [
    'a b c b',
    'a x c b',
  ])

  test('is returned unfolded, with the reason', () => {
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(result).toMatchObject({
      folded: false,
      reason: expect.stringMatching(
        /passes 1 nodes of this window more than once/,
      ),
      threshold: 50,
      haplotypes: 2,
      branches: [],
      walks: [],
      members: {},
    })
    expect(result.nodes).toBe(nodes)
    expect(result.tracks).toBe(tracks)
    expect(foldProblems(nodes, tracks, result)).toEqual([])
  })

  test('so is a window of a file whose header counts revisited nodes', () => {
    const single = graph({ a: 100, b: 10, c: 100, x: 10 }, ['a b c', 'a x c'])
    const result = foldGraph(single.nodes, single.tracks, {
      threshold: 50,
      referenceRevisits: 12,
    })
    expect(result).toMatchObject({
      folded: false,
      reason: expect.stringMatching(
        /passes 12 nodes of the graph more than once/,
      ),
    })
    expect(result.tracks).toBe(single.tracks)
  })

  test('a header with no count leaves the window to decide', () => {
    const single = graph({ a: 100, b: 10, c: 100, x: 10 }, ['a b c', 'a x c'])
    expect(
      foldGraph(single.nodes, single.tracks, { referenceRevisits: Number.NaN })
        .folded,
    ).toBe(true)
  })
})

describe('input the fold cannot read', () => {
  test('a step on a node that is not among the nodes is refused, naming the track and node', () => {
    const { nodes, tracks } = graph({ a: 100, b: 100 }, ['a b', 'a z b'])
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(result).toMatchObject({
      folded: false,
      reason: 'hap1 steps node z, which is not among the nodes',
    })
    expect(result.tracks).toBe(tracks)
  })

  test('no reference track is refused', () => {
    expect(foldGraph([], [])).toMatchObject({
      folded: false,
      reason: 'there is no reference walk at track 0',
      haplotypes: 0,
    })
  })
})

describe('what a consumer passed', () => {
  test("a folded track keeps its first walk's own fields, and its sourceTrackID", () => {
    const nodes = [
      { name: 'a', sequenceLength: 100 },
      { name: 'b', sequenceLength: 100 },
      { name: 'x', sequenceLength: 3 },
    ]
    const tracks = [
      { name: 'ref', sequence: ['a', 'b'], sourceTrackID: 4, color: 'grey' },
      { name: 'h1', sequence: ['a', 'x', 'b'], sourceTrackID: 7, color: 'red' },
      { name: 'h2', sequence: ['a', 'b'], sourceTrackID: 7, color: 'blue' },
    ]
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(result.folded && result.tracks).toMatchObject([
      { id: 0, name: 'ref', label: 'ref', sourceTrackID: 4, color: 'grey' },
      {
        id: 1,
        name: 'h1',
        label: '2 haplotypes',
        names: ['h1', 'h2'],
        count: 2,
        sourceTrackID: 7,
        color: 'red',
      },
    ])
    expect(result.haplotypes).toBe(3)
  })

  test('walks come out in the order of the tracks, wherever the reference is', () => {
    const { nodes, tracks } = graph({ a: 100, b: 100, x: 3 }, [
      'a x b',
      'a b',
      'a b',
    ])
    const result = foldGraph(nodes, tracks, { threshold: 50, reference: 1 })
    expect(result.walks.map(w => [w.name, w.track, w.insertedBp])).toEqual([
      ['ref', 1, 3],
      ['hap1', 0, 0],
      ['hap2', 1, 0],
    ])
    expect(result.folded && result.tracks.map(t => t.label)).toEqual([
      'hap1',
      '2 haplotypes',
    ])
  })
})

describe('labels', () => {
  test('variationLabel states the haplotypes of a track and the spread folded away in each', () => {
    const result = fold(
      { a: 500, b: 500, x: 1000, y: 1010, c: 30000, d: 500, z: 20000 },
      ['a b c d', 'a x b c d', 'a y b c d', 'a b d', 'a b z d'],
      { threshold: 50, cluster: true },
      [1, 5, 2, 4, 1],
    )
    expect(result.tracks.map(variationLabel)).toEqual([
      '1 haplotype, nothing folded away',
      '7 haplotypes, 0 bp to 10 bp folded away in each',
      '4 haplotypes, nothing folded away',
      '1 haplotype, nothing folded away',
    ])
  })

  test('bpLabel prints bp under 1,000, then kb, then Mb from where kb would round to 1000', () => {
    expect(
      [
        999, 1000, 45_516, 123_456, 999_499, 999_999, 1_000_000, 1_250_000,
        2_000_000,
      ].map(bpLabel),
    ).toEqual([
      '999 bp',
      '1 kb',
      '45.5 kb',
      '123 kb',
      '999 kb',
      '1 Mb',
      '1 Mb',
      '1.3 Mb',
      '2 Mb',
    ])
  })

  test('trackLabel is the one name of one haplotype, and a count of haplotypes otherwise', () => {
    expect(trackLabel(1, ['hap1'])).toBe('hap1')
    expect(trackLabel(1, ['S#1#contigA', 'S#1#contigB'])).toBe('S#1#contigA')
    expect(trackLabel(1, [])).toBe('1 haplotype')
    expect(trackLabel(2, ['hap1', 'hap2'])).toBe('2 haplotypes')
    expect(trackLabel(1439, ['hap1'])).toBe('1,439 haplotypes')
  })

  test('referenceLabel is the name, and the haplotypes identical to it where there are more than one', () => {
    expect(referenceLabel('ref', 1)).toBe('ref')
    expect(referenceLabel('ref', 2)).toBe('ref and 1 identical haplotype')
    expect(referenceLabel('ref', 1001)).toBe(
      'ref and 1,000 identical haplotypes',
    )
  })
})

describe('what a tube stands for', () => {
  test('walks that fold alike share a track, which names each of them', () => {
    const result = fold(
      { a: 100, b: 10, c: 100 },
      ['a b c', 'a c', 'a c', 'a b c'],
      { threshold: 50 },
    )
    expect(result.tracks.map(t => [t.count, t.names])).toEqual([
      [1, ['ref']],
      [3, ['hap1', 'hap2', 'hap3']],
    ])
  })

  test('a reference given with a count names the haplotypes identical to it', () => {
    const result = fold(
      { a: 100, b: 100 },
      ['a b', 'a b'],
      { threshold: 50 },
      [3, 2],
    )
    expect(result.tracks.map(t => t.label)).toEqual([
      'ref and 2 identical haplotypes',
      '2 haplotypes',
    ])
  })

  test('a spread whose ends round alike reads as one size', () => {
    const result = fold(
      { a: 100, b: 2900, c: 2910, d: 100 },
      ['a d', 'a b d', 'a c d'],
      { threshold: 5000 },
    )
    expect(result.tracks.map(variationLabel)).toEqual([
      '1 haplotype, nothing folded away',
      '2 haplotypes, about 2.9 kb folded away in each',
    ])
  })

  test('an inversion the window cuts through is marked open', () => {
    const result = fold({ a: 6000, b: 20, c: 30 }, ['a b c', 'a -c -b'], {
      threshold: 5000,
    })
    expect(result.branches).toMatchObject([
      { kind: 'inversion', haplotypes: 1, open: true },
    ])
  })
})

describe('where a branch is', () => {
  test('a branch holds kind, sizes and carriers, and a cluster its range and count, and the fold writes no sentence for it', () => {
    const result = fold(
      { a: 500, b: 500, x: 1000, y: 1010, c: 30000, d: 500, z: 20000 },
      ['a b c d', 'a x b c d', 'a y b c d', 'a b d', 'a b z d'],
      { threshold: 50, cluster: true },
      [1, 5, 2, 4, 1],
    )
    expect(
      result.branches.map(b => [
        b.kind,
        b.insertedBp,
        b.deletedBp,
        b.haplotypes,
        b.cluster,
      ]),
    ).toEqual([
      [
        'insertion',
        1000,
        0,
        7,
        {
          members: 2,
          minLength: 1000,
          maxLength: 1010,
          haplotypes: 7,
          groups: [{ length: 1000, minLength: 1000, maxLength: 1010 }],
        },
      ],
      ['deletion', 0, 30000, 4, undefined],
      ['other', 20000, 30000, 1, undefined],
    ])
    expect(result.branches.some(b => 'description' in b)).toBe(false)
  })

  test('a branch names the folded tracks that carry it', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, x: 200 },
      ['a b c', 'a c', 'a x b c', 'a x c'],
      { threshold: 50 },
    )
    expect(result.branches.map(b => [b.kind, b.tracks, b.anchored])).toEqual([
      ['insertion', [2], true],
      ['deletion', [1], true],
      ['other', [3], true],
    ])
  })

  test('a branch with no box or jump of its own says so, and where on the reference it applies', () => {
    const result = fold({ a: 100, b: 100, c: 7000 }, ['a b c', 'a b'], {
      threshold: 50,
    })
    expect(result.branches).toEqual([
      {
        kind: 'other',
        form: 'walk-end',
        insertedBp: 0,
        deletedBp: 0,
        refStart: 200,
        refEnd: 200,
        haplotypes: 1,
        nodes: [],
        tracks: [1],
        anchored: false,
      },
    ])
  })

  test('foldProblems finds a branch whose carrier does not step its nodes between its from and to', () => {
    const { nodes, tracks } = graph(
      { a: 100, b: 100, c: 100, d: 100, x: 200, y: 200 },
      ['a b c d', 'a x b c d', 'a b c y d'],
    )
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    const swapped = {
      ...result,
      branches: result.branches.map(branch => ({
        ...branch,
        tracks: branch.tracks.map(track => 3 - track),
      })),
    }
    expect(foldProblems(nodes, tracks, swapped)).toEqual([
      'insertion at 100 lists ins:a:200 between a and b~c, and hap2 does not step them there',
      'insertion at 300 lists ins:c:200 between b~c and d, and hap1 does not step them there',
    ])
  })

  test('foldProblems finds a length-only branch whose carrier steps one of its nodes elsewhere', () => {
    const { nodes, tracks } = graph(
      { r1: 100, r2: 100, r3: 100, p: 2000, q: 2000 },
      ['r1 r2 r3', 'r1 p q r2 r3'],
    )
    const marked = nodes.map(node =>
      node.name === 'p' || node.name === 'q'
        ? { ...node, lengthOnly: true }
        : node,
    )
    const result = foldGraph(marked, tracks, { threshold: 1000 })
    expect(foldProblems(marked, tracks, result)).toEqual([])
    if (!result.folded) {
      throw new Error(result.reason)
    }
    const moved = {
      ...result,
      tracks: result.tracks.map(track =>
        track.id === 1
          ? { ...track, sequence: ['r1', 'p', 'r2~r3', 'q'] }
          : track,
      ),
    }
    expect(foldProblems(marked, tracks, moved)).toContain(
      'insertion at 100 lists p q between r1 and r2~r3, and hap1 does not step them there',
    )
  })
})

describe('what a branch is', () => {
  const forms = (result: { branches: { form: string; kind: string }[] }) =>
    result.branches.map(branch => `${branch.form} ${branch.kind}`)

  test('a detour between two reference steps is an insertion, a deletion or a replacement by its kind', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, x: 200 },
      ['a b c', 'a c', 'a x b c', 'a x c'],
      { threshold: 50 },
    )
    expect(forms(result)).toEqual([
      'detour insertion',
      'detour deletion',
      'detour other',
    ])
  })

  test('reference left unwalked between two runs is a detour', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a -c -b e'],
      { threshold: 50 },
    )
    expect(forms(result)).toEqual(['inversion inversion', 'detour deletion'])
  })

  test('a walk that starts or ends inside the window is a walk end', () => {
    const result = fold({ a: 100, b: 100, c: 7000 }, ['a b c', 'a b'], {
      threshold: 50,
    })
    expect(forms(result)).toEqual(['walk-end other'])
  })

  test('reference a walk passes twice is a repeat', () => {
    const result = fold({ a: 100, b: 300, c: 100 }, ['a b c', 'a b b c'], {
      threshold: 50,
    })
    expect(forms(result)).toEqual(['repeat other'])
  })

  test('reference a walk takes out of order is out of order', () => {
    const result = fold(
      { a: 100, b: 300, c: 300, d: 300, e: 100 },
      ['a b c d e', 'a c d b e'],
      { threshold: 50 },
    )
    expect(forms(result)).toEqual([
      'detour deletion',
      'out-of-order other',
      'detour deletion',
    ])
  })

  test('reference a walk takes out of order by jumps under the threshold is out of order, and no repeat of what it reads once', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a c b d e'],
      { threshold: 101 },
    )
    expect(sequences(result)).toEqual(['a b c d~e', 'a c b d~e'])
    expect(forms(result)).toEqual(['out-of-order other'])
    expect(result.walks[1]).toMatchObject({ skippedBp: 0, insertedBp: 0 })
  })

  test('a jump over reference the walk reads in another run leaves from the step before it, and the jump across two runs is one move each', () => {
    const lengths = { a: 100, b: 20, c: 30, d: 30, e: 30, f: 100, x: 200 }
    const result = fold(
      lengths,
      ['a b c d e f', 'a b e b f', 'a b c x d e f'],
      { threshold: 101 },
    )
    expect(forms(result)).toEqual(['out-of-order other', 'detour insertion'])
    const moves = fold(
      { a: 100, b: 100, c: 40, d: 40, e: 100, f: 100 },
      ['a b c d e f', 'a c b e d f'],
      { threshold: 101 },
    )
    expect(moves.branches.map(branch => branch.nodes)).toEqual([
      ['b', 'c'],
      ['d', 'e'],
    ])
  })

  // 20 nodes of 100 bp a walk passes twice, each time without some single bases
  // that it reads the other time
  const copies = (snps: number) => {
    const names = Array.from({ length: 20 }, (_, i) => `n${i}`)
    const lengths = Object.fromEntries([
      ['a', 1000],
      ...names.flatMap((name, i) => [
        [name, 100],
        ...(i < snps ? [[`s${i}`, 1]] : []),
      ]),
      ['z', 1000],
    ])
    const pass = (reads: (i: number) => boolean) =>
      names
        .flatMap((name, i) => [
          name,
          ...(i < snps && reads(i) ? [`s${i}`] : []),
        ])
        .join(' ')
    return {
      lengths,
      walks: [
        `a ${pass(() => true)} z`,
        `a ${pass(i => i % 2 === 0)} ${pass(i => i % 2 === 1)} z`,
      ],
    }
  }

  test('two passes of the same reference that differ at single bases are a repeat, wherever the threshold lies between what both read and what both pass', () => {
    const { lengths, walks } = copies(18)
    for (const threshold of [1000, 2000, 2001, 2010, 2018]) {
      const result = fold(lengths, walks, { threshold })
      expect([threshold, ...forms(result)]).toEqual([threshold, 'repeat other'])
      expect(result.branches[0]).toMatchObject({ refStart: 1000, refEnd: 3018 })
      expect(result.walks[1]).toMatchObject({ skippedBp: 18 })
    }
  })

  test('single bases two passes differ at are no moves beside a piece that is one', () => {
    const lengths = { a: 500, b: 300, s: 1, m: 90, t: 1, n: 90, c: 260, d: 500 }
    const walks = ['a b s m t n c d', 'a s m n c b m t n d']
    const result = fold(lengths, walks, { threshold: 400 })
    expect(forms(result)).toEqual(['out-of-order other', 'out-of-order other'])
    expect(result.branches.map(({ nodes }) => nodes)).toEqual([['b'], ['c']])
    const twin = fold(
      lengths,
      [walks[0]!, twinOf(walks[1]!.split(' ')).join(' ')],
      { threshold: 400 },
    )
    expect(twin.branches).toEqual(result.branches)
  })

  test('small pieces a walk reads in turns, each in one of two passes, are no repeat, however small each is', () => {
    const names = Array.from({ length: 30 }, (_, i) => `n${i}`)
    const lengths = Object.fromEntries([
      ['a', 1000],
      ...names.map((name, i) => [name, 30 + (i % 5)]),
      ['z', 1000],
    ])
    const half = (side: number) =>
      names.filter((_, i) => i % 2 === side).join(' ')
    const walks = [`a ${names.join(' ')} z`, `a ${half(0)} ${half(1)} z`]
    for (const threshold of [40, 100, 400, 800]) {
      expect(new Set(forms(fold(lengths, walks, { threshold })))).toEqual(
        new Set(['out-of-order other']),
      )
    }
  })

  test('of the pieces read in one of two passes the largest are moves, those of one size together, until no more is read once than twice', () => {
    // in the second, one of the two pieces of 200 bp would do
    for (const [m, n] of [
      [60, 60],
      [145, 140],
    ] as const) {
      const result = fold(
        { a: 500, b: 200, m, c: 200, n, e: 90, k: 10, d: 500 },
        ['a b m c n e k d', 'a m c n k b m n e k d'],
        { threshold: 300 },
      )
      expect(result.branches.map(({ form, nodes }) => [form, nodes])).toEqual([
        ['out-of-order', ['b']],
        ['out-of-order', ['c']],
      ])
      expect(result.walks[1]).toMatchObject({ skippedBp: 90 })
    }
  })

  test('reference two passes both skip, or all but a base of it, says nothing of whether they are a repeat', () => {
    for (const s of [0, 1]) {
      const result = fold(
        { a: 500, b: 100, x: 200, s, c: 100, d: 500 },
        ['a b x s c d', 'a b c b s c d'],
        { threshold: 300 },
      )
      expect(forms(result)).toEqual(['repeat other'])
    }
  })

  test('a step between two reference nodes the walk reads elsewhere is no move', () => {
    fold(
      { a: 100, b: 10, c: 10, d: 90, e: 100, f: 100, x: 5 },
      ['a b c d e f', 'a b x c d b c e f'],
      { threshold: 101 },
    )
  })

  test('a site another walk merges stays merged beside a walk that moves the reference there', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a c b d e', 'a c d e'],
      { threshold: 101 },
    )
    expect(result.mergedSites).toEqual([
      { leaves: 100, rejoins: 200, haplotypes: 1 },
    ])
  })

  test('reference a walk reads twice, beside reference it jumps under the threshold, is a repeat', () => {
    const result = fold(
      { a: 100, b: 100, c: 300, d: 100 },
      ['a b c d', 'a c b c d'],
      { threshold: 101 },
    )
    expect(forms(result)).toEqual(['repeat other'])
  })

  test('reference walked in reverse is an inversion', () => {
    const result = fold(
      { a: 100, b: 30, c: 40, d: 30, e: 100 },
      ['a b c d e', 'a -d -c -b e'],
      { threshold: 50 },
    )
    expect(forms(result)).toEqual(['inversion inversion'])
  })

  test('sequence off the reference before the first reference step or after the last is an overhang, and between two runs a junction', () => {
    const result = fold(
      { r1: 100, r2: 100, r3: 100, x: 20, y: 30, q: 3000 },
      ['r1 r2 r3', 'x r1 r2 r3 y', 'r1 q -r3 -r2'],
      { threshold: 1000 },
    )
    expect(forms(result)).toEqual([
      'overhang other',
      'inversion inversion',
      'junction other',
      'overhang other',
    ])
    expect(result.branches.map(branch => branch.insertedBp)).toEqual([
      20, 0, 3000, 30,
    ])
  })

  test('a departure past the window is a departure', () => {
    const { nodes, tracks } = graph({ a: 1000, b: 1000, c: 1000, d: 1000 }, [
      'a b c d',
      'a b',
    ])
    const kinds: EndKind[] = ['nowhere', 'beyond']
    const table = {
      kinds,
      pos: [0, 6000],
      reversed: [0, 0],
      ownBp: [0, 0],
      missingBp: [0, 0],
    }
    const ends = {
      before: { ...table, kinds: kinds.map(() => 'nowhere' as const) },
      after: table,
    }
    const result = foldGraph(nodes, tracks, { threshold: 50, ends })
    expect(foldProblems(nodes, tracks, result, ends)).toEqual([])
    expect(forms(result)).toEqual(['departure deletion'])
  })

  test('a branch of length-only nodes is length only, at a detour and at a walk end', () => {
    const { nodes, tracks } = graph(
      { r1: 100, r2: 100, r3: 100, p: 3000, q: 3000 },
      ['r1 r2 r3', 'r1 p r2 r3', 'q r1 r2 r3'],
    )
    const marked = nodes.map(node =>
      node.name === 'p' || node.name === 'q'
        ? { ...node, lengthOnly: true }
        : node,
    )
    const result = foldGraph(marked, tracks, { threshold: 1000 })
    expect(foldProblems(marked, tracks, result)).toEqual([])
    expect(forms(result)).toEqual([
      'length-only other',
      'length-only insertion',
    ])
  })

  test('foldProblems finds a branch whose fields are not those of its form', () => {
    const { nodes, tracks } = graph({ a: 100, b: 300, c: 100, d: 7000 }, [
      'a b c d',
      'a b b c',
    ])
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    const swap: Partial<Record<BranchForm, BranchForm>> = {
      repeat: 'detour',
      'walk-end': 'repeat',
    }
    const swapped = {
      ...result,
      branches: result.branches.map(branch => ({
        ...branch,
        form: swap[branch.form] ?? branch.form,
      })),
    }
    expect(foldProblems(nodes, tracks, swapped)).toEqual([
      'the detour at 100-400 deletes 0 bp of reference',
      'a detour has a site and the backbone nodes either side of it, and the one at 100-400 does not',
      'detour at 100-400 has copies, which only a repeat has',
      'a repeat has nodes, copies and no bp, and the one at 500-500 does not',
      'the detour at 100-400 inserts 0 bp and its node b is 300 bp',
      'hap1 passes b more than once, which no repeat it carries lists',
    ])
  })
})

describe('a pggb graph', () => {
  const window: {
    nodes: InputNode[]
    tracks: InputTrack[]
    revisited: number
  } = JSON.parse(
    readFileSync(new URL('fixtures/ecoli-pggb.json', import.meta.url), 'utf8'),
  )

  test('folds where its reference passes each node once, as the E. coli K12 example does', () => {
    expect(window.revisited).toBe(0)
    const result = foldGraph(window.nodes, window.tracks, {
      threshold: 50,
      referenceRevisits: window.revisited,
    })
    expect(result.folded).toBe(true)
    expect(foldProblems(window.nodes, window.tracks, result)).toEqual([])
  })

  test('is refused where the file counts a revisited node', () => {
    expect(
      foldGraph(window.nodes, window.tracks, { referenceRevisits: 1 }).folded,
    ).toBe(false)
  })
})

describe('a walk and its twin stored back to front', () => {
  const foldTwins = (
    lengths: Record<string, number>,
    walk: string,
    threshold: number,
  ) => {
    const reference = Object.keys(lengths)
      .filter(name => name.startsWith('r'))
      .join(' ')
    const twin = twinOf(walk.split(' ')).join(' ')
    const result = fold(lengths, [reference, walk, twin], { threshold })
    const [, forward, backward] = sequences(result)
    expect(twinOf(backward!.split(' ')).join(' ')).toBe(forward)
    return result
  }

  test('keep the same copy of a repeat shorter than the threshold, where the twin kept the other copy and drew the walk as an overhang', () => {
    const result = foldTwins({ r0: 10, r1: 1000, x: 100 }, 'r0 x r0 r1', 50)
    expect(sequences(result).slice(1)).toEqual([
      'r0 ins:r0:110 r1',
      '-r1 -ins:r0:110 -r0',
    ])
    expect(result.branches).toMatchObject([
      { kind: 'insertion', refStart: 10, insertedBp: 110, tracks: [1, 2] },
    ])
  })

  test('drop the same one of two runs of one length that both read between two others', () => {
    const result = foldTwins(
      { r0: 1000, r1: 10, r2: 10, r3: 1000 },
      'r0 -r1 r1 r0',
      50,
    )
    expect(sequences(result).slice(1)).toEqual(['r0 r1 r0', '-r0 -r1 -r0'])
    expect(result.branches.map(branch => branch.tracks)).toEqual([
      [1, 2],
      [1, 2],
    ])
  })

  test('invert the same run where the two runs walk as many reference bp each way', () => {
    const result = foldTwins({ r0: 25, r1: 25 }, 'r0 -r1', 50)
    expect(sequences(result).slice(1)).toEqual(['r0 -r1', 'r1 -r0'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', refStart: 25, refEnd: 50, tracks: [1, 2] },
    ])
  })

  test('step the node between two runs that turn on one reference node opposite ways', () => {
    const result = foldTwins(
      { r0: 10, r1: 10, r2: 1000, x: 100 },
      'r0 r1 x -r1',
      50,
    )
    expect(sequences(result).slice(1)).toEqual([
      'r0~r1 join:r1:-r1:100 -r0~r1',
      'r0~r1 -join:r1:-r1:100 -r0~r1',
    ])
    expect(result.branches).toMatchObject([
      { form: 'junction', nodes: ['join:r1:-r1:100'], tracks: [1, 2] },
    ])
  })

  test('keep both runs where the walk steps back to reference wholly before it, where the walk drew the second run as sequence past the first and its twin as sequence before it', () => {
    const result = foldTwins({ r0: 20, r1: 40 }, 'r1 r0', 100)
    expect(sequences(result).slice(1)).toEqual(['r0~r1 r0~r1', '-r0~r1 -r0~r1'])
    expect(result.branches).toEqual([])
  })

  test('take reference out of order where the walk steps back less than the threshold to reference wholly before it', () => {
    const result = foldTwins(
      { r0: 1000, r1: 20, r2: 40, r3: 1000 },
      'r2 r1',
      100,
    )
    expect(sequences(result).slice(1)).toEqual(['r2 r1', '-r1 -r2'])
    expect(
      result.branches.filter(branch => branch.form === 'out-of-order'),
    ).toMatchObject([
      { refStart: 1000, refEnd: 1060, nodes: ['r1', 'r2'], tracks: [1, 2] },
    ])
  })

  test.each([false, true])(
    'fold to one route and one set of branches on 3,000 seeded random graphs, some nodes length only: %s',
    lengthOnly => {
      const apart: [number, number][] = []
      for (let seed = 1; seed <= 3000; seed++) {
        const graph = randomGraph(seed, true)
        const nodes = graph.nodes.map((node, i) =>
          lengthOnly && node.name.startsWith('x') && (i + seed) % 2 === 0
            ? { ...node, lengthOnly: true }
            : node,
        )
        const { tracks, options } = graph
        const reference = options.reference ?? 0
        const onReference = new Set(
          tracks[reference]?.sequence.map(step => nodeName(step)),
        )
        const unsignedOff = (sequence: string[]) =>
          sequence
            .map(step =>
              onReference.has(nodeName(step)) ? step : nodeName(step),
            )
            .join(' ')
        const twins = tracks.map((track, i) =>
          i === reference
            ? track
            : { ...track, sequence: twinOf(track.sequence) },
        )
        const given = foldGraph(nodes, tracks, options)
        const twinned = foldGraph(nodes, twins, options)
        const route = (
          result: typeof given,
          walk: number,
          flipped: boolean,
        ) => {
          const track = result.walks[walk]?.track ?? -1
          const sequence = result.tracks[track]?.sequence ?? []
          return {
            sequence: flipped ? twinOf(sequence) : sequence,
            branches: result.branches
              .filter(branch => branch.tracks.includes(track))
              .map(branch => JSON.stringify(branch))
              .sort(),
          }
        }
        if (given.folded && twinned.folded) {
          tracks.forEach(({ sequence }, walk) => {
            const own = unsignedOff(sequence) === unsignedOff(twinOf(sequence))
            const placed = sequence.some(step =>
              onReference.has(nodeName(step)),
            )
            if (
              walk !== reference &&
              placed &&
              !own &&
              JSON.stringify(route(given, walk, false)) !==
                JSON.stringify(route(twinned, walk, true))
            ) {
              apart.push([seed, walk])
            }
          })
        }
      }
      expect(apart).toEqual([])
    },
    60_000,
  )
})

describe('a haplotype that walks reference twice', () => {
  test('a large repeat is kept as a branch of kind other', () => {
    const result = fold({ a: 100, b: 300, c: 100 }, ['a b c', 'a b b c'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a b c', 'a b b c'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        nodes: ['b'],
        copies: [{ passes: 2, reversed: 0, haplotypes: 1, tracks: [1] }],
      },
    ])
  })

  const blocks = { a: 100, b: 300, c: 300, d: 300, e: 100 }

  test('a branch says how many times each track passes the block, and counts a carrier once', () => {
    const result = fold(
      blocks,
      ['a b c d e', 'a b b b c d e', 'a b b c d e'],
      { threshold: 50 },
      [1, 2, 5],
    )
    expect(sequences(result)).toEqual(['a b c~e', 'a b b b c~e', 'a b b c~e'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        haplotypes: 7,
        nodes: ['b'],
        tracks: [1, 2],
        copies: [
          { passes: 2, reversed: 0, haplotypes: 5, tracks: [2] },
          { passes: 3, reversed: 0, haplotypes: 2, tracks: [1] },
        ],
      },
    ])
  })

  test('three passes by every carrier read as three', () => {
    const result = fold(blocks, ['a b c d e', 'a b c d b c d b c d e'], {
      threshold: 50,
    })
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        haplotypes: 1,
        copies: [{ passes: 3, reversed: 0, haplotypes: 1, tracks: [1] }],
      },
    ])
  })

  test('a copy walked backwards is a second pass, not an inversion', () => {
    const result = fold(blocks, ['a b c d e', 'a b -b c d e'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a b c~e', 'a b -b c~e'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        nodes: ['b'],
        copies: [{ passes: 2, reversed: 1, haplotypes: 1, tracks: [1] }],
      },
    ])
  })

  test("with inversions: 'box' the backwards pass steps the copy, and the branch names both", () => {
    const result = fold(blocks, ['a b c d e', 'a b -b c d e'], {
      threshold: 50,
      inversions: 'box',
    })
    expect(sequences(result)).toEqual(['a b c~e', 'a b inv:b c~e'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        nodes: ['b', 'inv:b'],
        copies: [{ passes: 2, reversed: 1, haplotypes: 1, tracks: [1] }],
      },
    ])
  })

  test('a reversed run is an inversion only over the reference it alone walks', () => {
    const result = fold(blocks, ['a b c d e', 'a b -c -b d e'], {
      threshold: 50,
    })
    expect(sequences(result)).toEqual(['a b c d~e', 'a b -c -b d~e'])
    expect(result.branches).toMatchObject([
      {
        kind: 'other',
        refStart: 100,
        refEnd: 400,
        nodes: ['b'],
        copies: [{ passes: 2, reversed: 1, haplotypes: 1, tracks: [1] }],
      },
      {
        kind: 'inversion',
        refStart: 400,
        refEnd: 700,
        nodes: ['c'],
        from: 'b',
        to: 'd~e',
      },
    ])
  })

  test('a step back that repeats nothing is out of order, not walked twice', () => {
    const result = fold(blocks, ['a b c d e', 'a c d b e'], { threshold: 50 })
    expect(sequences(result)).toEqual(['a b c~d e', 'a c~d b e'])
    expect(result.branches.map(b => b.kind)).toEqual([
      'deletion',
      'other',
      'deletion',
    ])
    expect(result.branches[1]).toMatchObject({
      kind: 'other',
      refStart: 100,
      refEnd: 1000,
      nodes: ['b', 'c~d'],
    })
    expect(result.branches[1]!.copies).toBeUndefined()
  })

  test('a jump a walk takes on both of its passes counts its haplotypes once', () => {
    const { nodes, tracks } = graph(
      blocks,
      ['a b c d e', 'a c d e -e -d -c -a'],
      [1, 4],
    )
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    expect(result.branches.find(b => b.kind === 'deletion')).toMatchObject({
      refStart: 100,
      refEnd: 400,
      haplotypes: 4,
    })
  })

  test('a count above what the tracks hold is a problem', () => {
    const { nodes, tracks } = graph(blocks, ['a b c d e', 'a c d e'])
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    const inflated = {
      ...result,
      branches: result.branches.map(b => ({ ...b, haplotypes: 2 })),
    }
    expect(foldProblems(nodes, tracks, inflated)).toEqual([
      'deletion at 100 counts 2 haplotypes and its tracks hold 1',
    ])
  })
})

describe('reference left unwalked beside an inversion', () => {
  const lengths = { a: 100, b: 100, c: 100, d: 100, e: 100 }

  test('is a deletion, shared with the walks that jump it', () => {
    const result = fold(
      lengths,
      ['a b c d e', 'a -c -b e', 'a b c e'],
      { threshold: 50 },
      [1, 3, 2],
    )
    expect(sequences(result)).toEqual(['a b~c d e', 'a -b~c e', 'a b~c e'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', refStart: 100, refEnd: 300, haplotypes: 3 },
      {
        kind: 'deletion',
        refStart: 300,
        refEnd: 400,
        deletedBp: 100,
        haplotypes: 5,
        from: 'b~c',
        to: 'e',
        tracks: [1, 2],
      },
    ])
  })

  test('on both sides of it', () => {
    const result = fold(lengths, ['a b c d e', 'a -c e'], { threshold: 50 })
    expect(
      result.branches.map(b => [b.kind, b.refStart, b.refEnd, b.from, b.to]),
    ).toEqual([
      ['deletion', 100, 200, 'a', 'c'],
      ['inversion', 200, 300, 'b', 'd'],
      ['deletion', 300, 400, 'c', 'e'],
    ])
  })

  test('a walk that ends before it returns leaves no deletion', () => {
    const result = fold(lengths, ['a b c d e', 'a -e -d'], { threshold: 50 })
    expect(result.branches.map(b => b.kind)).not.toContain('deletion')
  })

  test('clustered, a deletion counts the walk that leaves its reference unwalked, and one a few bp off stays its own', () => {
    const result = fold(
      { ...lengths, c: 1000, d: 1000, s: 10 },
      ['a b c s d e', 'a -c -b e', 'a b c e', 'a b c s e'],
      { threshold: 50, cluster: true },
    )
    expect(
      result.branches.flatMap(b =>
        b.kind === 'deletion' ? [[b.deletedBp, b.haplotypes, b.cluster]] : [],
      ),
    ).toEqual([
      [1010, 2, undefined],
      [1000, 1, undefined],
    ])
  })
})

describe('clustering near-equal alleles', () => {
  const lengths = { a: 500, b: 500, x: 1000, y: 1010, z: 2000 }
  const walks = ['a b', 'a x b', 'a y b', 'a z b']
  const counts = [1, 5, 2, 4]

  test('is off by default: every length is its own branch, none marked', () => {
    const result = fold(lengths, walks, { threshold: 50 }, counts)
    expect(result.branches.map(b => [b.insertedBp, b.haplotypes])).toEqual([
      [1000, 5],
      [1010, 2],
      [2000, 4],
    ])
    expect(result.branches.some(b => b.cluster !== undefined)).toBe(false)
    expect(result.nodes.some(n => n.cluster !== undefined)).toBe(false)
  })

  test('when on, every length at a site that carries sequence is one band', () => {
    const result = fold(
      lengths,
      walks,
      { threshold: 50, cluster: true },
      counts,
    )
    expect(sequences(result)).toEqual(['a b', 'a ins:a:1000 b'])
    expect(result.branches).toMatchObject([
      {
        insertedBp: 1000,
        haplotypes: 11,
        cluster: {
          members: 3,
          minLength: 1000,
          maxLength: 2000,
          haplotypes: 11,
        },
      },
    ])
  })

  test('when on with the site open, a merged branch and its node say they are a cluster', () => {
    const result = fold(
      lengths,
      walks,
      { threshold: 50, cluster: true, openSites: 'all' },
      counts,
    )
    const cluster = {
      members: 2,
      minLength: 1000,
      maxLength: 1010,
      haplotypes: 7,
    }
    expect(sequences(result)).toEqual([
      'a b',
      'a ins:a:1000 b',
      'a ins:a:2000 b',
    ])
    expect(result.branches).toMatchObject([
      {
        insertedBp: 1000,
        haplotypes: 7,
        cluster,
        alleles: [
          { insertedBp: 1000, haplotypes: 5 },
          { insertedBp: 1010, haplotypes: 2 },
        ],
      },
      { insertedBp: 2000, haplotypes: 4 },
    ])
    expect(result.branches[1]!.cluster).toBeUndefined()
    expect(result.nodes.find(n => n.name === 'ins:a:1000')?.cluster).toEqual(
      cluster,
    )
    expect(result.members['ins:a:1000']).toEqual(['x', 'y'])
    expect(result.walks[2]).toMatchObject({
      originalBp: 2010,
      foldedBp: 2000,
      insertedBp: 10,
      steps: [{ step: 1, node: 'ins:a:1000', insertedBp: 10 }],
    })
  })

  // HLA-II: 927 and 935 bp in place of 3,852 bp of GRCh38 drew as a node
  // labelled 3.9 kb
  test('a clustered replacement spans its alleles own lengths, and its label says what they replace', () => {
    const result = fold(
      { a: 500, d: 3852, c: 500, x: 927, y: 935 },
      ['a d c', 'a x c', 'a y c'],
      { threshold: 50, cluster: true },
    )
    const [branch] = result.branches
    expect(branch?.cluster).toEqual({
      members: 2,
      minLength: 927,
      maxLength: 935,
      haplotypes: 2,
      groups: [{ length: 927, minLength: 927, maxLength: 935 }],
    })
    expect(
      result.nodes.find(node => node.kind === 'branch')?.cluster,
    ).toMatchObject({ minLength: 927, maxLength: 935 })
    expect(branch).toMatchObject({
      kind: 'other',
      insertedBp: 927,
      deletedBp: 3852,
      haplotypes: 2,
    })
  })

  // chr18:20,853,563 at 1,000 bp drew HG00621#1 walking 2,552 bp it does not
  // walk, and chr20:30,005,257 at 50 bp moved HG01123#2 877 bp, under slack of
  // 5% of the event size
  test.each([
    { threshold: 50, shift: 80, size: 2000 },
    { threshold: 1000, shift: 2552, size: 53_000 },
  ])(
    'at $threshold bp deletions whose breakpoints are $shift bp apart stay two',
    ({ threshold, shift, size }) => {
      const result = fold(
        { a: 5000, b: shift, c: size, e: 5000 },
        ['a b c e', 'a e', 'a b e'],
        { threshold, cluster: true },
        [1, 3, 1],
      )
      expect(sequences(result)).toEqual(['a b c e', 'a e', 'a b e'])
      expect(
        result.branches.map(b => [b.deletedBp, b.haplotypes, b.cluster]),
      ).toEqual([
        [shift + size, 3, undefined],
        [size, 1, undefined],
      ])
    },
  )

  test('with the site open, no allele joins one whose length differs by the threshold or more', () => {
    const result = fold(
      { a: 500, b: 500, x: 2000, y: 2080 },
      ['a b', 'a x b', 'a y b'],
      { threshold: 50, cluster: true, openSites: 'all' },
      [1, 3, 1],
    )
    expect(sequences(result)).toEqual([
      'a b',
      'a ins:a:2000 b',
      'a ins:a:2080 b',
    ])
    expect(
      result.branches.map(b => [b.insertedBp, b.haplotypes, b.cluster]),
    ).toEqual([
      [2000, 3, undefined],
      [2080, 1, undefined],
    ])
  })

  test('lengths at one site under the threshold apart join, however far apart as a share', () => {
    const result = fold(
      { a: 500, b: 500, x: 1000, y: 1900 },
      ['a b', 'a x b', 'a x b', 'a y b'],
      { threshold: 1000, cluster: true },
    )
    expect(
      result.branches.map(b => [
        b.insertedBp,
        b.haplotypes,
        b.cluster?.maxLength,
      ]),
    ).toEqual([[1000, 3, 1900]])
  })

  test('deletions whose breakpoints differ by a few bp do not join, so each walk is drawn where it rejoins', () => {
    const result = fold(
      { a: 500, b: 10, c: 1000, d: 500 },
      ['a b c d', 'a d', 'a b d'],
      { threshold: 50, cluster: true },
      [1, 6, 2],
    )
    expect(sequences(result)).toEqual(['a b c d', 'a d', 'a b d'])
    expect(
      result.branches.map(b => [b.kind, b.deletedBp, b.haplotypes, b.cluster]),
    ).toEqual([
      ['deletion', 1010, 6, undefined],
      ['deletion', 1000, 2, undefined],
    ])
  })

  // a cap on breakpoint slack moved two sites of H's one run apart and drew H
  // as a off f, off 1,998 bp of c and d it walks, over a link no walk takes
  test('a walk between two clustered sites is drawn on the reference it walks', () => {
    const lengths = { a: 5000, b: 30_000, c: 999, d: 999, e: 30_000, f: 5000 }
    const walks = [
      'a b c d e f',
      'a c d f',
      'a d e f',
      'a d e f',
      'a d e f',
      'a b c f',
      'a b c f',
      'a b c f',
    ]
    const plain = fold(lengths, walks, { threshold: 1000 })
    const clustered = fold(lengths, walks, { threshold: 1000, cluster: true })
    expect(sequences(clustered)).toEqual(sequences(plain))
    expect(sequences(clustered)[1]).toBe('a c d f')
    expect(clusterProblems(plain, clustered, walks.length, 1000)).toEqual([])
  })
})

describe('chr15:92768150-92768700 of the HPRC v2.1 graph', () => {
  const window: {
    nodes: InputNode[]
    tracks: InputTrack[]
    revisited: number
  } = JSON.parse(
    readFileSync(
      new URL('fixtures/chr15-92768150-92768700.json', import.meta.url),
      'utf8',
    ),
  )
  const foldAt = (threshold: number) => {
    const result = foldGraph(window.nodes, window.tracks, {
      threshold,
      referenceRevisits: window.revisited,
    })
    expect(foldProblems(window.nodes, window.tracks, result)).toEqual([])
    return result
  }

  test('at 50 bp keeps the six alleles with their carriers', () => {
    const result = foldAt(50)
    expect(window.nodes).toHaveLength(439)
    expect(window.tracks).toHaveLength(88)
    expect(result.nodes).toHaveLength(15)
    expect(result.tracks.map(t => t.count)).toEqual([1, 151, 177, 2, 39, 92, 2])
    expect(
      result.branches.map(b => [
        b.kind,
        b.insertedBp,
        b.deletedBp,
        b.refStart,
        b.haplotypes,
      ]),
    ).toEqual([
      ['insertion', 50, 0, 92768131, 177],
      ['insertion', 51, 0, 92768131, 2],
      ['insertion', 99, 0, 92768250, 310],
      ['deletion', 0, 74, 92768558, 310],
      ['deletion', 0, 156, 92768737, 39],
      ['deletion', 0, 80, 92768749, 271],
      ['other', 159, 71, 92769429, 2],
    ])
  })

  test('every original node is held by one folded node or more', () => {
    const held = new Set(Object.values(foldAt(50).members).flat())
    expect(window.nodes.filter(n => !held.has(n.name))).toEqual([])
  })

  test('at 1000 bp is one node', () => {
    const result = foldAt(1000)
    expect(result.nodes).toHaveLength(1)
    expect(result.tracks.map(t => t.count)).toEqual([1, 463])
    expect(result.branches).toEqual([])
  })
})

describe("inversions: 'box'", () => {
  const lengths = { a: 100, b: 30, c: 40, d: 30, e: 100 }
  const box = { threshold: 50, inversions: 'box' as const }

  test('the default is the walk through the reference node, reversed', () => {
    const walks = ['a b c d e', 'a -d -c -b e']
    expect(fold(lengths, walks, { threshold: 50 })).toEqual(
      fold(lengths, walks, { threshold: 50, inversions: 'walk' }),
    )
  })

  test('a carrier stored forward steps through a copy of the block, forward', () => {
    const result = fold(lengths, ['a b c d e', 'a -d -c -b e'], box, [1, 9])
    expect(sequences(result)).toEqual(['a b~d e', 'a inv:b~d e'])
    expect(result.nodes.find(n => n.name === 'inv:b~d')).toEqual({
      name: 'inv:b~d',
      sequenceLength: 100,
      kind: 'branch',
      refStart: 100,
      refEnd: 200,
      invertedOf: 'b~d',
    })
    expect(result.members['inv:b~d']).toEqual(['b', 'c', 'd'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', haplotypes: 9, nodes: ['inv:b~d'] },
    ])
    expect(result.walks[1]).toMatchObject({ insertedBp: 0, skippedBp: 0 })
  })

  test('a carrier stored back to front steps through the copy the way it travels', () => {
    const result = fold(lengths, ['a b c d e', '-e b c d -a'], box)
    expect(sequences(result)).toEqual(['a b~d e', '-e -inv:b~d -a'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', nodes: ['inv:b~d'] },
    ])
  })

  test('a non-carrier stored back to front gets no box', () => {
    const result = fold(lengths, ['a b c d e', '-e -d -c -b -a'], box)
    expect(sequences(result)).toEqual(['a~e', '-a~e'])
    expect(result.nodes.some(n => n.invertedOf !== undefined)).toBe(false)
  })

  test('a small variant inside the block folds into the copy', () => {
    const result = fold({ ...lengths, x: 3 }, ['a b c d e', 'a -d x -b e'], box)
    expect(sequences(result)).toEqual(['a b~d e', 'a inv:b~d e'])
    expect(result.members['inv:b~d']).toEqual(['b', 'c', 'd', 'x'])
    expect(result.members['b~d']).toEqual(['b', 'c', 'd'])
    expect(result.walks[1]!.steps).toEqual([
      {
        step: 1,
        node: 'inv:b~d',
        insertedBp: 3,
        skippedBp: 40,
        clippedBp: 0,
        largestInsertedBp: 3,
        largestSkippedBp: 40,
      },
    ])
  })

  test('an inversion the window cuts through is boxed and stays open', () => {
    const result = fold({ a: 6000, b: 20, c: 30 }, ['a b c', 'a -c -b'], {
      threshold: 5000,
      inversions: 'box',
    })
    expect(sequences(result)).toEqual(['a b~c', 'a inv:b~c'])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', open: true, nodes: ['inv:b~c'] },
    ])
  })

  test('two inversions in one window get a copy each', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a -b c d e', 'a b c -d e', 'a -b c -d e'],
      box,
    )
    expect(sequences(result)).toEqual([
      'a b c d e',
      'a inv:b c d e',
      'a b c inv:d e',
      'a inv:b c inv:d e',
    ])
    expect(result.branches.map(b => [b.nodes, b.haplotypes])).toEqual([
      [['inv:b'], 2],
      [['inv:d'], 2],
    ])
  })

  test('a block another branch cuts is a copy of each piece, in the order the carrier walks them', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a -d -c -b e', 'a b d e'],
      box,
    )
    expect(sequences(result)).toEqual([
      'a b c d e',
      'a inv:d inv:c inv:b e',
      'a b d e',
    ])
    expect(result.branches.find(b => b.kind === 'inversion')?.nodes).toEqual([
      'inv:b',
      'inv:c',
      'inv:d',
    ])
  })

  test('an insertion inside the block is a node of its own, walked the way the carrier travels', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 100, x: 200 },
      ['a b c d', 'a -c x -b d', 'a b x c d'],
      box,
    )
    expect(sequences(result)).toEqual([
      'a b c d',
      'a inv:c inv:ins:b:200 inv:b d',
      'a b ins:b:200 c d',
    ])
    expect(result.nodes.find(n => n.name === 'inv:ins:b:200')).toMatchObject({
      kind: 'branch',
      sequenceLength: 200,
    })
    expect(
      result.nodes.find(n => n.name === 'inv:ins:b:200')?.invertedOf,
    ).toBeUndefined()
    expect(result.branches.find(b => b.kind === 'insertion')).toMatchObject({
      haplotypes: 2,
      nodes: ['inv:ins:b:200', 'ins:b:200'],
    })
  })

  test('a length-only node inside the block is itself, shared with a forward carrier and stepped as the walk steps it', () => {
    const { nodes, tracks } = graph(
      { a: 100, b: 100, c: 100, d: 100, p: 500 },
      ['a b c d', 'a -c -p -b d', 'a b p c d'],
    )
    const marked = nodes.map(node =>
      node.name === 'p' ? { ...node, lengthOnly: true } : node,
    )
    const result = foldGraph(marked, tracks, box)
    expect(foldProblems(marked, tracks, result)).toEqual([])
    expect(sequences(result)).toEqual([
      'a b c d',
      'a inv:c -p inv:b d',
      'a b p c d',
    ])
    expect(result.branches).toMatchObject([
      { kind: 'inversion', nodes: ['inv:b', 'inv:c'] },
      { kind: 'insertion', nodes: ['p'], tracks: [1, 2] },
    ])
  })

  test('a copy takes a name no input node has', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, 'inv:b': 5 },
      ['a b c', 'a -b c', 'a inv:b b c'],
      box,
    )
    expect(sequences(result)).toEqual(['a b c', "a inv:b' c", 'a b c'])
    expect(result.nodes.find(n => n.invertedOf === 'b')?.name).toBe("inv:b'")
  })

  test('reference a carrier alone takes reversed at its end, under the threshold beside a reversed pass of a repeat, is drawn as the walk steps it, and the repeat lists the copies', () => {
    const result = fold(
      { a: 100, b: 100, c: 100, d: 40 },
      ['a b c d', 'a b c -d -c -b'],
      box,
    )
    expect(sequences(result)).toEqual(['a b~c d', 'a b~c -d inv:b~c'])
    expect(result.branches).toMatchObject([
      {
        form: 'repeat',
        nodes: ['b~c', 'inv:b~c'],
        copies: [{ passes: 2, reversed: 1, tracks: [1] }],
      },
    ])
  })

  test('reference a carrier alone takes reversed beside a repeat it passes reversed is drawn as the walk steps it, the same for the walk and its twin stored back to front', () => {
    const lengths = { a: 100, b: 100, c: 40, d: 100, e: 100 }
    const walk = 'a b -c -b d e'
    const result = fold(
      lengths,
      ['a b c d e', walk, twinOf(walk.split(' ')).join(' ')],
      box,
    )
    expect(sequences(result)).toEqual([
      'a b c d~e',
      'a b -c inv:b d~e',
      '-d~e -inv:b c -b -a',
    ])
    expect(
      result.branches.map(({ form, nodes, tracks }) => [form, nodes, tracks]),
    ).toEqual([['repeat', ['b', 'inv:b'], [1, 2]]])
  })

  test('a copy beside reference the carrier passes with no base of its own is joined to it as the copy is to the node it copies', () => {
    const result = fold(
      { a: 100, b: 40, c: 9, d: 100, e: 100, f: 100, x: 200 },
      ['a b c d e f', 'b d c -f -e -d', 'a b x c d e f'],
      box,
    )
    expect(sequences(result)).toEqual([
      'a b c d e~f',
      'b c -inv:d -e~f -d',
      'a b ins:b:200 c d e~f',
    ])
    expect(result.walks[1]!.steps).toMatchObject([
      { step: 1, node: 'c', skippedBp: 9 },
      { step: 2, node: 'inv:d', insertedBp: 9 },
    ])
  })

  test('the chr15 window, which has no inversion, folds the same either way', () => {
    const window: { nodes: InputNode[]; tracks: InputTrack[] } = JSON.parse(
      readFileSync(
        new URL('fixtures/chr15-92768150-92768700.json', import.meta.url),
        'utf8',
      ),
    )
    expect(foldGraph(window.nodes, window.tracks, box)).toEqual(
      foldGraph(window.nodes, window.tracks, { threshold: 50 }),
    )
  })
})

describe('a name the fold makes', () => {
  test('of merged reference takes a name no input node has', () => {
    const result = fold(
      { p: 100, q: 100, 'p~q': 100, r: 100, x: 500, y: 500 },
      ['p q p~q r', 'p q x p~q r', 'p q p~q y r'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      "p~q' p~q r",
      "p~q' ins:q:500 p~q r",
      "p~q' p~q ins:p~q:500 r",
    ])
    expect(result.members).toMatchObject({ "p~q'": ['p', 'q'], 'p~q': ['p~q'] })
  })

  test('of a branch takes a name no input node has', () => {
    const result = fold(
      { a: 100, 'lead:a:500': 100, b: 100, x: 500, y: 500 },
      ['a lead:a:500 b', 'x a lead:a:500 b', 'a x lead:a:500 y b'],
      { threshold: 50 },
    )
    expect(sequences(result)).toEqual([
      'a lead:a:500 b',
      "lead:a:500' a lead:a:500 b",
      'a ins:a:500 lead:a:500 ins:lead:a:500:500 b',
    ])
  })

  test('of a branch is not a length-only node of that name', () => {
    const { nodes, tracks } = graph(
      { a: 100, b: 100, c: 100, x: 500, 'ins:a:500': 2000 },
      ['a b c', 'a x b c', 'a b ins:a:500 c'],
    )
    const marked = nodes.map(node =>
      node.name === 'ins:a:500' ? { ...node, lengthOnly: true } : node,
    )
    const result = foldGraph(marked, tracks, { threshold: 50 })
    expect(foldProblems(marked, tracks, result)).toEqual([])
    expect(sequences(result)).toEqual([
      'a b c',
      "a ins:a:500' b c",
      'a b ins:a:500 c',
    ])
    expect(
      result.folded ? result.nodes.filter(node => node.kind === 'branch') : [],
    ).toMatchObject([
      { name: "ins:a:500'", sequenceLength: 500 },
      { name: 'ins:a:500', sequenceLength: 2000, lengthOnly: true },
    ])
  })
})

describe('what a track hides', () => {
  test('a track states the spread of what was folded away, by haplotype', () => {
    const result = fold(
      { a: 100, b: 10, c: 100, x: 4, y: 30 },
      ['a b c', 'a c', 'a x b c', 'a b y c', 'a b c'],
      { threshold: 50 },
      [1, 5, 2, 1, 3],
    )
    expect(sequences(result)).toEqual(['a~c', 'a~c'])
    expect(result.tracks[0]!.variation).toEqual({
      foldedAwayBp: { min: 0, median: 0, max: 0 },
      insertedBp: { min: 0, median: 0, max: 0 },
      skippedBp: { min: 0, median: 0, max: 0 },
      lengthOnlyBp: { min: 0, median: 0, max: 0 },
    })
    expect(result.tracks[1]).toMatchObject({
      count: 11,
      variation: {
        foldedAwayBp: { min: 0, median: 10, max: 30 },
        insertedBp: { min: 0, median: 0, max: 30 },
        skippedBp: { min: 0, median: 0, max: 10 },
      },
    })
  })
})

describe('fragments of one haplotype', () => {
  function foldFragments(
    lengths: Record<string, number>,
    walks: [name: string, walk: string, haplotype?: string][],
    options: FoldOptions,
  ) {
    const nodes: InputNode[] = Object.entries(lengths).map(
      ([name, sequenceLength]) => ({ name, sequenceLength }),
    )
    const tracks: InputTrack[] = walks.map(([name, walk, haplotype]) => ({
      name,
      sequence: walk.split(' '),
      ...(haplotype === undefined ? {} : { haplotype }),
    }))
    const result = foldGraph(nodes, tracks, options)
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    if (!result.folded) {
      throw new Error(result.reason)
    }
    return result
  }

  test('two fragments on one route are one haplotype on two walk records', () => {
    const result = foldFragments(
      { a: 500, b: 500, c: 5000, d: 500, s: 5, t: 5 },
      [
        ['ref', 'a b c d'],
        ['S#1#contigA', 'a b s d', 'S#1'],
        ['S#1#contigB', 'a b t d', 'S#1'],
        ['T#1#contigA', 'a b c d', 'T#1'],
      ],
      { threshold: 1000 },
    )
    expect(result.haplotypes).toBe(3)
    expect(
      result.tracks.map(t => [t.label, t.count, t.haplotypes, t.names]),
    ).toEqual([
      ['ref', 1, 1, ['ref']],
      ['S#1', 2, 1, ['S#1#contigA', 'S#1#contigB']],
      ['T#1#contigA', 1, 1, ['T#1#contigA']],
    ])
    expect(
      result.branches.map(b => [b.kind, b.deletedBp, b.haplotypes]),
    ).toEqual([['deletion', 5000, 1]])
    expect(variationLabel(result.tracks[1]!)).toBe(
      '1 haplotype, 10 bp folded away in each',
    )
    expect(result.walks.map(w => w.count)).toEqual([1, 1, 1, 1])
  })

  test('two fragments on different routes count on each track and once in the total', () => {
    const result = foldFragments(
      { a: 500, b: 500, c: 5000, d: 500, e: 2000 },
      [
        ['ref', 'a b c d e'],
        ['S#1#contigA', 'a b d', 'S#1'],
        ['S#1#contigB', 'd e', 'S#1'],
        ['T#1#contigA', 'a b d e', 'T#1'],
      ],
      { threshold: 1000 },
    )
    expect(result.haplotypes).toBe(3)
    expect(result.tracks.map(t => [t.label, t.haplotypes])).toEqual([
      ['ref', 1],
      ['S#1#contigA', 1],
      ['S#1#contigB', 1],
      ['T#1#contigA', 1],
    ])
    const deletion = result.branches.find(b => b.kind === 'deletion')!
    expect([deletion.deletedBp, deletion.haplotypes]).toEqual([5000, 2])
    expect(deletion.tracks).toEqual([1, 3])
  })

  test('a fragment that alone carries a branch counts its haplotype once', () => {
    const result = foldFragments(
      { a: 500, b: 500, x: 2000 },
      [
        ['ref', 'a b'],
        ['S#1#contigA', 'a x b', 'S#1'],
        ['S#1#contigB', 'a b', 'S#1'],
        ['T#1#contigA', 'a b', 'T#1'],
      ],
      { threshold: 50 },
    )
    expect(result.branches).toMatchObject([
      { kind: 'insertion', haplotypes: 1, tracks: [1] },
    ])
    expect(result.branches[0]!.insertedBp).toBe(2000)
    expect(result.tracks.map(t => [t.label, t.count, t.haplotypes])).toEqual([
      ['ref', 1, 1],
      ['S#1#contigA', 1, 1],
      ['2 haplotypes', 2, 2],
    ])
  })

  test('without the field each walk record is a haplotype, whatever its name', () => {
    const result = foldFragments(
      { a: 500, b: 500, c: 5000, d: 500 },
      [
        ['ref', 'a b c d'],
        ['S#1#contigA', 'a b d'],
        ['S#1#contigB', 'a b d'],
      ],
      { threshold: 1000 },
    )
    expect(result.haplotypes).toBe(3)
    expect(result.tracks[1]).toMatchObject({
      label: '2 haplotypes',
      count: 2,
      haplotypes: 2,
    })
    expect(result.branches).toMatchObject([
      { kind: 'deletion', deletedBp: 5000, haplotypes: 2 },
    ])
  })

  test('a cluster counts haplotypes, and the allele most haplotypes carry is drawn', () => {
    const result = foldFragments(
      { a: 500, b: 500, x: 1000, y: 1010 },
      [
        ['ref', 'a b'],
        ['S#1#contigA', 'a x b', 'S#1'],
        ['S#1#contigB', 'a x b', 'S#1'],
        ['S#1#contigC', 'a x b', 'S#1'],
        ['T#1#contigA', 'a y b', 'T#1'],
        ['U#1#contigA', 'a y b', 'U#1'],
      ],
      { threshold: 50, cluster: true },
    )
    expect(result.haplotypes).toBe(4)
    expect(sequences(result)).toEqual(['a b', 'a ins:a:1010 b'])
    expect(result.branches).toMatchObject([
      {
        insertedBp: 1010,
        haplotypes: 3,
        cluster: { members: 2, haplotypes: 3 },
        alleles: [
          { insertedBp: 1010, haplotypes: 2 },
          { insertedBp: 1000, haplotypes: 1 },
        ],
      },
    ])
    expect(result.tracks[1]).toMatchObject({ count: 5, haplotypes: 3 })
    expect(variationLabel(result.tracks[1]!)).toBe(
      '3 haplotypes, 0 bp to 30 bp folded away in each',
    )
  })

  test('foldProblems finds a track whose haplotype count is not its walks', () => {
    const nodes = [
      { name: 'a', sequenceLength: 500 },
      { name: 'b', sequenceLength: 500 },
    ]
    const tracks = [
      { name: 'ref', sequence: ['a', 'b'] },
      { name: 'S#1#contigA', sequence: ['a', 'b'], haplotype: 'S#1' },
      { name: 'S#1#contigB', sequence: ['a', 'b'], haplotype: 'S#1' },
    ]
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    expect(result.folded && result.tracks[1]!.haplotypes).toBe(1)
    const miscounted =
      result.folded &&
      foldProblems(nodes, tracks, {
        ...result,
        haplotypes: 3,
        tracks: result.tracks.map(t => ({ ...t, haplotypes: t.count })),
      })
    expect(miscounted).toEqual([
      '2 haplotypes went in and the result counts 3',
      'S#1#contigA counts 2 haplotypes and its walks are 1',
    ])
  })
})

describe('what a walk hides between two reference steps it keeps', () => {
  const site = {
    a: 1000,
    r1: 10,
    r2: 5,
    r3: 5,
    r4: 5,
    r5: 12,
    r6: 10,
    b: 1000,
    x1: 453,
    x2: 1,
    x3: 1,
    x4: 1,
    x5: 2,
    x6: 27,
    x7: 1,
    y: 523,
  }
  const walks = [
    'a r1 r2 r3 r4 r5 r6 b',
    'a x1 r1 x2 r2 x3 r3 x4 r4 x5 r5 x6 r6 x7 b',
    'a y r1 r2 r3 r4 r5 r6 b',
  ]

  test('runs off the reference each under the threshold are not drawn, however much they add up to, and the largest is stated', () => {
    const result = fold(site, walks, { threshold: 472 })
    expect(sequences(result)).toEqual(['a r1~b', 'a r1~b', 'a ins:a:523 r1~b'])
    expect(result.walks[1]!.steps).toEqual([
      {
        step: 0,
        node: 'a',
        insertedBp: 453,
        skippedBp: 0,
        clippedBp: 0,
        largestInsertedBp: 453,
        largestSkippedBp: 0,
      },
      {
        step: 1,
        node: 'r1~b',
        insertedBp: 33,
        skippedBp: 0,
        clippedBp: 0,
        largestInsertedBp: 27,
        largestSkippedBp: 0,
      },
    ])
  })

  test('a skip under the threshold is stated as the largest skipped', () => {
    const result = fold(
      { a: 100, b: 30, c: 100, d: 10, e: 100 },
      ['a b c d e', 'a c e'],
      { threshold: 50 },
    )
    expect(result.walks[1]!.steps).toEqual([
      {
        step: 0,
        node: 'a~e',
        insertedBp: 0,
        skippedBp: 40,
        clippedBp: 0,
        largestInsertedBp: 0,
        largestSkippedBp: 30,
      },
    ])
  })

  test('foldProblems finds a run or a skip hidden at or over the threshold', () => {
    const { nodes, tracks } = graph(site, walks)
    const result = foldGraph(nodes, tracks, { threshold: 472 })
    const hiding = (largest: Partial<FoldedStep>) =>
      result.folded &&
      foldProblems(nodes, tracks, {
        ...result,
        walks: result.walks.map((walk, w) =>
          w === 1
            ? {
                ...walk,
                steps: walk.steps.map((step, s) =>
                  s === 0 ? { ...step, ...largest } : step,
                ),
              }
            : walk,
        ),
      })
    expect(hiding({})).toEqual([])
    expect(hiding({ largestInsertedBp: 472 })).toEqual([
      'hap1 hides 472 bp off the reference in a, not under the threshold of 472 bp',
    ])
    expect(hiding({ largestSkippedBp: 500 })).toEqual([
      'hap1 hides a skip of 500 bp of the reference in a, not under the threshold of 472 bp',
    ])
  })
})

describe('what foldProblems finds', () => {
  const folded = () => {
    const { nodes, tracks } = graph(
      { a: 100, b: 5, c: 100, d: 300, e: 100, x: 7, y: 200 },
      ['a b c d e', 'a c d e', 'a x b c d e', 'a b c y d e', 'a b c e'],
    )
    const result = foldGraph(nodes, tracks, { threshold: 50 })
    if (!result.folded) {
      throw new Error(result.reason)
    }
    return { nodes, tracks, result }
  }

  test('nothing in a fold of small and large variants', () => {
    const { nodes, tracks, result } = folded()
    expect(sequences(result)).toEqual([
      'a~c d e',
      'a~c d e',
      'a~c ins:c:200 d e',
      'a~c e',
    ])
    expect(foldProblems(nodes, tracks, result)).toEqual([])
  })

  test('a track whose variation is not that of its walks by haplotype, the median the lower where their weights split evenly', () => {
    const { nodes, tracks, result } = folded()
    expect(result.tracks[1]!.variation.foldedAwayBp).toEqual({
      min: 5,
      median: 5,
      max: 7,
    })
    const upper = { min: 5, median: 7, max: 7 }
    const stated = {
      ...result,
      tracks: result.tracks.map((track, id) =>
        id === 1
          ? {
              ...track,
              variation: { ...track.variation, foldedAwayBp: upper },
            }
          : track,
      ),
    }
    expect(foldProblems(nodes, tracks, stated)).toEqual([
      'hap1 states foldedAwayBp 5/7/7 and its walks 5/5/7',
    ])
  })

  test('reference nodes that do not tile the reference, or a reference track that does not step them in order', () => {
    const { nodes, tracks, result } = folded()
    const shifted = {
      ...result,
      nodes: result.nodes.map(node =>
        node.name === 'd' ? { ...node, refEnd: 509 } : node,
      ),
    }
    expect(foldProblems(nodes, tracks, shifted)).toEqual([
      'reference node d is 300 bp at 205-509, after reference to 205',
      'reference node e is 100 bp at 505-605, after reference to 509',
    ])
    const reordered = {
      ...result,
      tracks: result.tracks.map((track, id) =>
        id === 0 ? { ...track, sequence: ['d', 'a~c', 'e'] } : track,
      ),
    }
    expect(foldProblems(nodes, tracks, reordered)).toEqual([
      'reference node d is 300 bp at 205-505, after reference to 0',
      'reference node a~c is 205 bp at 0-205, after reference to 505',
      'reference node e is 100 bp at 505-605, after reference to 205',
      'hap1 jumps from d to e, which no branch it carries reports',
      'hap3 jumps from d to e, which no branch it carries reports',
    ])
  })

  test('a branch outside the reference, or one whose deletedBp is not the reference it spans', () => {
    const { nodes, tracks, result } = folded()
    const moved = (change: Partial<Branch>) =>
      foldProblems(nodes, tracks, {
        ...result,
        branches: result.branches.map(branch =>
          branch.kind === 'deletion' ? { ...branch, ...change } : branch,
        ),
      })
    expect(moved({ refEnd: 700 })).toEqual([
      'the detour at 205-700 is not inside the reference, 0-605',
      'the detour at 205-700 deletes 300 bp of reference',
    ])
    expect(moved({ deletedBp: 299 })).toEqual([
      'the detour at 205-505 deletes 299 bp of reference',
    ])
  })

  test('a track that steps a branch node no branch lists', () => {
    const { nodes, tracks, result } = folded()
    const unlisted = {
      ...result,
      branches: result.branches.map(branch => ({ ...branch, nodes: [] })),
    }
    expect(foldProblems(nodes, tracks, unlisted)).toEqual([
      'hap3 steps ins:c:200, which no branch lists',
    ])
  })

  test('a track that steps an inverted copy no branch lists', () => {
    const { nodes, tracks } = graph({ a: 100, b: 30, c: 40, d: 30, e: 100 }, [
      'a b c d e',
      'a -d -c -b e',
    ])
    const result = foldGraph(nodes, tracks, {
      threshold: 50,
      inversions: 'box',
    })
    expect(result.branches.map(branch => branch.nodes)).toEqual([['inv:b~d']])
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    const uncopied = {
      ...result,
      branches: result.branches.map(branch => ({ ...branch, nodes: ['b~d'] })),
    }
    expect(foldProblems(nodes, tracks, uncopied)).toEqual([
      'hap1 steps inv:b~d, which no branch lists',
    ])
  })

  test('a walk that states a difference on a node its track does not step there', () => {
    const { nodes, tracks, result } = folded()
    const misplaced = {
      ...result,
      walks: result.walks.map(walk => ({
        ...walk,
        steps: walk.steps.map(step => ({ ...step, node: 'e' })),
      })),
    }
    expect(foldProblems(nodes, tracks, misplaced)).toEqual([
      'hap1 differs at step 0 on e, and its track steps a~c there',
      'hap2 differs at step 0 on e, and its track steps a~c there',
    ])
  })

  test('two folded nodes of one name, and a node a walk steps that no folded node holds', () => {
    const { nodes, tracks, result } = folded()
    const twice = {
      ...result,
      nodes: [
        ...result.nodes,
        ...result.nodes.filter(n => n.kind === 'branch'),
      ],
    }
    expect(foldProblems(nodes, tracks, twice)).toEqual([
      'two folded nodes are named ins:c:200',
    ])
    const unheld = {
      ...result,
      members: { ...result.members, 'a~c': ['a', 'b', 'c'] },
    }
    expect(foldProblems(nodes, tracks, unheld)).toEqual([
      'hap2 steps x, which no folded node holds',
    ])
  })
})

describe('foldProblems on 3,000 seeded random graphs', () => {
  test.each([1209, 1804, 2346, 3246, 3588, 4330, 4865])(
    'finds nothing on seed %i, whose reference has a 0 bp node',
    seed => {
      const { nodes, tracks, options } = randomGraph(seed)
      const result = foldGraph(nodes, tracks, options)
      expect(foldProblems(nodes, tracks, result)).toEqual([])
    },
  )

  test.each([[], 'all'] as const)(
    'finds nothing, open sites %j, without ends and with ends whose departures hold the bp past each walk, where every reference node has a base',
    open => {
      const openSites = open === 'all' ? open : [...open]
      for (let seed = 1; seed <= 3000; seed++) {
        const { nodes, tracks, options } = randomGraph(seed, true)
        const plain = foldGraph(nodes, tracks, { ...options, openSites })
        const ends = randomEndsHolding(seed, nodes, tracks, options.reference)
        const read = foldGraph(nodes, tracks, { ...options, openSites, ends })
        expect([seed, foldProblems(nodes, tracks, plain)]).toEqual([seed, []])
        expect([seed, foldProblems(nodes, tracks, read, ends)]).toEqual([
          seed,
          [],
        ])
      }
    },
    300_000,
  )

  test.each([false, true])(
    'finds nothing with every inversion boxed, without ends and with ends, some nodes off the reference length only: %s',
    lengthOnly => {
      for (let seed = 1; seed <= 3000; seed++) {
        for (const placed of [false, true]) {
          const graph = randomGraph(seed, placed)
          const nodes = graph.nodes.map((node, i) =>
            lengthOnly && node.name.startsWith('x') && (i + seed) % 2 === 0
              ? { ...node, lengthOnly: true }
              : node,
          )
          const { tracks } = graph
          const options = { ...graph.options, inversions: 'box' as const }
          const plain = foldGraph(nodes, tracks, options)
          const ends = randomEndsHolding(seed, nodes, tracks, options.reference)
          const read = foldGraph(nodes, tracks, { ...options, ends })
          expect([seed, foldProblems(nodes, tracks, plain)]).toEqual([seed, []])
          expect([seed, foldProblems(nodes, tracks, read, ends)]).toEqual([
            seed,
            [],
          ])
        }
      }
    },
    300_000,
  )

  test('finds nothing where some nodes off the reference are length only, and draws each in a length-only node that holds no loaded sequence and is in no cluster, or states it on its walk as folded away', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const graph = randomGraph(seed, true)
      const nodes = graph.nodes.map((node, i) =>
        node.name.startsWith('x') && (i + seed) % 2 === 0
          ? { ...node, lengthOnly: true }
          : node,
      )
      const { tracks, options } = graph
      const result = foldGraph(nodes, tracks, options)
      expect([seed, foldProblems(nodes, tracks, result)]).toEqual([seed, []])
      const ends = randomEndsHolding(seed, nodes, tracks, options.reference)
      const read = foldGraph(nodes, tracks, { ...options, ends })
      expect([seed, foldProblems(nodes, tracks, read, ends)]).toEqual([
        seed,
        [],
      ])
      const lengths = new Map(
        nodes.map(node => [node.name, node.sequenceLength ?? 0]),
      )
      const hollow = new Map(
        nodes.flatMap(node =>
          node.lengthOnly === true
            ? [[node.name, node.sequenceLength ?? 0] as const]
            : [],
        ),
      )
      for (const fold of [result, read]) {
        if (fold.folded) {
          const boxes = fold.nodes.filter(node => node.lengthOnly === true)
          expect([
            seed,
            boxes.flatMap(box => {
              const held = fold.members[box.name] ?? []
              const own = held.filter(name => hollow.has(name))
              const ownBp = own.reduce((bp, name) => bp + hollow.get(name)!, 0)
              const loaded = held.filter(
                name => !hollow.has(name) && lengths.get(name) !== 0,
              )
              return box.cluster === undefined &&
                (own[0] === box.name
                  ? ownBp === box.sequenceLength
                  : ownBp <= box.sequenceLength) &&
                loaded.length === 0 &&
                own.length > 0
                ? []
                : [box.name]
            }),
          ]).toEqual([seed, []])
          expect([
            seed,
            fold.walks.flatMap((walk, w) => {
              const hollowBp = (tracks[w]?.sequence ?? []).reduce(
                (bp, step) => bp + (hollow.get(nodeName(step)) ?? 0),
                0,
              )
              const drawnBp = (fold.tracks[walk.track]?.sequence ?? []).reduce(
                (bp, step) =>
                  bp +
                  (boxes.find(box => box.name === nodeName(step))
                    ?.sequenceLength ?? 0),
                0,
              )
              return hollowBp === walk.lengthOnlyBp + drawnBp ? [] : [walk.name]
            }),
          ]).toEqual([seed, []])
        }
      }
    }
  }, 300_000)
})

describe('a track that states freq', () => {
  test('is refused, naming the track and count', () => {
    const { nodes, tracks } = graph({ a: 100, b: 100 }, ['a b', 'a b'])
    const stale = tracks.map(({ count, ...rest }) => ({ ...rest, freq: count }))
    expect(() => foldGraph(nodes, stale)).toThrow(
      'Track ref states freq, which is count since 4.0: the haplotypes a track stands for',
    )
  })

  test('is refused among the runs, the reference and a walk with no name too', () => {
    const { nodes, tracks } = graph({ a: 100, b: 100 }, ['a b', 'a b'])
    const { input } = stepsToRuns(nodes, tracks, 0)
    const { track, ...reference } = input.reference
    const stale = { freq: 7 }
    expect(() =>
      foldRuns({
        ...input,
        reference: { ...reference, track: { ...track, ...stale } },
      }),
    ).toThrow('Track ref states freq')
    expect(() =>
      foldRuns({ ...input, tracks: [{ count: 1, ...stale }] }),
    ).toThrow('Track track 1 states freq')
  })
})

describe('a run the fold drops is told from reference the walk skips', () => {
  // `kept` takes b's inversion with a long insertion beside it, which cuts the
  // backbone at b's ends
  const lengths = { a: 5000, b: 800, c: 5000, x: 3000, y: 780 }
  const stepOn = (walk: string, node: string) => {
    const result = fold(lengths, ['a b c', 'a x b c', 'a b x c', walk], {
      threshold: 1000,
    })
    const { track, steps } = result.walks[3]!
    const at = result.tracks[track]!.sequence.indexOf(node)
    expect(at).toBeGreaterThanOrEqual(0)
    return steps.find(step => step.step === at)
  }

  test('a short inversion is passed, and turned', () => {
    expect(stepOn('a -b c', 'b')).toMatchObject({
      skippedBp: 800,
      insertedBp: 0,
      passedBp: 800,
      turnedBp: 800,
    })
  })

  test('other sequence in its place, and a short deletion, are not', () => {
    for (const walk of ['a y c', 'a c']) {
      const step = stepOn(walk, 'b')
      expect(step).toMatchObject({ skippedBp: 800 })
      expect(step).not.toHaveProperty('passedBp')
      expect(step).not.toHaveProperty('turnedBp')
    }
  })

  test('the same walk stored back to front says the same', () => {
    expect(stepOn('-c b -a', '-b')).toMatchObject({
      skippedBp: 800,
      passedBp: 800,
      turnedBp: 800,
    })
  })

  // b is deleted where the reference has it, and an inverted copy of it sits
  // 10 kb on, between d and e: the walk reads b there, so it passes b, though
  // not between a and c
  describe('a copy the walk steps elsewhere is a pass of the node', () => {
    const far = { a: 5000, b: 800, c: 5000, d: 5000, e: 5000, x: 3000 }
    const stepsOf = (walk: string) => {
      const result = fold(
        far,
        ['a b c d e', 'a x b c d e', 'a b x c d e', walk],
        { threshold: 1000 },
      )
      const { track, steps } = result.walks[3]!
      const { sequence } = result.tracks[track]!
      return { sequence, steps, on: sequence.indexOf('b') }
    }

    test('an inversion in place is passed, and turned', () => {
      const { steps, on } = stepsOf('a -b c d e')
      expect(steps.find(step => step.step === on)).toMatchObject({
        skippedBp: 800,
        passedBp: 800,
        turnedBp: 800,
      })
    })

    for (const [stored, walk] of [
      ['as the reference runs', 'a c d -b e'],
      ['back to front', '-e b -d -c -a'],
    ] as const) {
      test(`a deletion with the inverted copy 10 kb on is too, its sequence inserted there, stored ${stored}`, () => {
        const { sequence, steps } = stepsOf(walk)
        const on = sequence.map(nodeName).indexOf('b')
        expect(on).toBeGreaterThanOrEqual(0)
        const step = steps.find(({ step }) => step === on)
        expect(step).toMatchObject({
          skippedBp: 800,
          passedBp: 800,
          turnedBp: 800,
        })
        expect(steps.reduce((bp, { insertedBp }) => bp + insertedBp, 0)).toBe(
          800,
        )
      })
    }
  })

  // on 3,000 random graphs, over the folded reference nodes a walk's track steps
  // once. The walk is chained here as the fold chains it, which gives the
  // stretches it keeps and the gaps between them. What a step says the walk
  // passes of its node is no more than the reference of the node the walk
  // reads in stretches it does not keep, wherever they fall, and the walk is on
  // the node exactly where it keeps or reads some of it
  test('a walk passes of a node what it reads of it outside the stretches it keeps', () => {
    let passing = 0
    let elsewhere = 0
    const wrong: string[] = []
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes, tracks, options } = randomGraph(seed, true)
      const result = foldGraph(nodes, tracks, {
        ...options,
        inversions: 'walk',
      })
      if (result.folded) {
        const reference = options.reference ?? 0
        const bp = new Map(
          nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
        )
        const refSteps = tracks[reference]!.sequence
        const refNames = refSteps.map(nodeName)
        const refOf = new Map(refNames.map((name, ref) => [name, ref]))
        const offsets = [0]
        for (const name of refNames) {
          offsets.push(offsets.at(-1)! + (bp.get(name) ?? 0))
        }
        const base = tracks[reference]!.indexOfFirstBase ?? 0
        const folded = new Map(result.nodes.map(n => [n.name, n]))
        result.walks.forEach((walk, w) => {
          const { sequence } = tracks[w]!
          const anchors: Anchor[] = []
          let walked = 0
          sequence.forEach((step, at) => {
            const ref = refOf.get(nodeName(step))
            if (ref !== undefined) {
              anchors.push({
                from: ref,
                to: ref + 1,
                reversed:
                  step.startsWith('-') !== refSteps[ref]!.startsWith('-'),
                at,
                bp: walked,
              })
            }
            walked += bp.get(nodeName(step)) ?? 0
          })
          const { runs } = chainWalk(
            { anchors, steps: sequence.length, bp: walked },
            offsets,
            options.threshold ?? 50,
            [false, false],
          )
          const kept = new Set<number>()
          const inGap = new Set<number>()
          const read = new Set(
            anchors.flatMap(anchor =>
              offsets[anchor.to]! > offsets[anchor.from]! ? [anchor.from] : [],
            ),
          )
          for (const run of runs) {
            run.anchors.forEach((anchor, k) => {
              for (let ref = anchor.from; ref < anchor.to; ref++) {
                kept.add(ref)
              }
              const before = run.anchors[k - 1]
              if (before !== undefined) {
                const low = Math.min(lastRef(before), firstRef(anchor))
                const high = Math.max(lastRef(before), firstRef(anchor))
                for (const step of sequence.slice(endStep(before), anchor.at)) {
                  const ref = refOf.get(nodeName(step))
                  if (ref !== undefined && ref > low && ref < high) {
                    inGap.add(ref)
                  }
                }
              }
            })
          }
          const names = result.tracks[walk.track]!.sequence.map(nodeName)
          const differs = new Map(walk.steps.map(s => [s.step, s]))
          names.forEach((name, s) => {
            const node = folded.get(name)!
            if (
              w !== reference &&
              node.kind === 'reference' &&
              names.indexOf(name) === names.lastIndexOf(name)
            ) {
              const held = refNames.flatMap((_, ref) =>
                offsets[ref]! + base >= node.refStart! &&
                offsets[ref]! + base < node.refEnd! &&
                offsets[ref + 1]! > offsets[ref]!
                  ? [ref]
                  : [],
              )
              const step = differs.get(s)
              const passed = step?.passedBp ?? 0
              const readBp = held.reduce(
                (sum, ref) =>
                  sum +
                  (read.has(ref) && !kept.has(ref)
                    ? offsets[ref + 1]! - offsets[ref]!
                    : 0),
                0,
              )
              passing += passed > 0 ? 1 : 0
              elsewhere +=
                passed > 0 && !held.some(ref => kept.has(ref) || inGap.has(ref))
                  ? 1
                  : 0
              const on =
                node.sequenceLength -
                  (step?.skippedBp ?? 0) -
                  (step?.clippedBp ?? 0) +
                  passed >
                0
              if (
                passed > readBp ||
                on !== held.some(ref => kept.has(ref) || read.has(ref))
              ) {
                wrong.push(
                  `${seed} ${walk.name} ${name} passes ${passed} of ${readBp}, on ${on}`,
                )
              }
            }
          })
        })
      }
    }
    expect(passing).toBeGreaterThan(100)
    expect(elsewhere).toBeGreaterThan(20)
    expect(wrong).toEqual([])
  })
})
