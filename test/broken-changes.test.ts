import { expect, test } from 'vitest'

import { foldGraph, foldProblems, foldRuns } from '../src/index.ts'
import { flip, nodeName, nodesOf, twinOf } from './helpers.ts'
import { randomGraph } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type { FoldOptions, InputNode, InputTrack } from '../src/index.ts'

function folded(
  nodes: InputNode[],
  tracks: InputTrack[],
  options: FoldOptions,
) {
  const fold = foldGraph(nodes, tracks, options)
  if (!fold.folded) {
    throw new Error(fold.reason)
  }
  expect(foldProblems(nodes, tracks, fold)).toEqual([])
  return fold
}

type Folded = ReturnType<typeof folded>

const branchesOf = ({ branches }: Pick<Folded, 'branches'>) =>
  branches
    .map(b =>
      [
        b.form,
        b.kind,
        b.refStart,
        b.refEnd,
        b.insertedBp,
        b.deletedBp,
        b.haplotypes,
        b.cluster?.minLength,
        b.cluster?.maxLength,
      ].join(' '),
    )
    .sort()

const detours = (fold: Folded) =>
  fold.branches.map(
    b => `${b.kind} +${b.insertedBp} -${b.deletedBp} at ${b.refStart}`,
  )

// a walk against a reference of 5 kb flanks: `d700 m2 i30` skips 700 bp, reads
// 2 and adds 30 of its own, `s1` puts 1 bp in place of 1, `h10` is length-only
function pieces(spec: string) {
  const nodes: InputNode[] = [{ name: 'A', sequenceLength: 5000 }]
  const reference = ['A']
  const walk = ['A']
  spec.split(' ').forEach((piece, k) => {
    const kind = piece[0]!
    const sequenceLength = Number(piece.slice(1))
    if ('mds'.includes(kind)) {
      nodes.push({ name: `r${k}`, sequenceLength })
      reference.push(`r${k}`)
    }
    if ('ish'.includes(kind)) {
      nodes.push({ name: `x${k}`, sequenceLength, lengthOnly: kind === 'h' })
      walk.push(`x${k}`)
    }
    if (kind === 'm') {
      walk.push(`r${k}`)
    }
  })
  nodes.push({ name: 'B', sequenceLength: 5000 })
  return { nodes, reference: [...reference, 'B'], walk: [...walk, 'B'] }
}

function foldPieces(spec: string, threshold: number) {
  const { nodes, reference, walk } = pieces(spec)
  const fold = (sequence: string[]) =>
    folded(nodes, [{ name: 'ref', sequence: reference }, { sequence }], {
      threshold,
    })
  const along = fold(walk)
  expect(branchesOf(fold(twinOf(walk)))).toEqual(branchesOf(along))
  return along
}

const times = (piece: string, n: number) =>
  Array.from({ length: n }, () => piece).join(' ')

test.each([
  [
    'a deletion in two pieces',
    'd700 m2 d700',
    1000,
    ['deletion +0 -1402 at 5000'],
  ],
  [
    'a gap under the threshold beside one over it',
    'd990 m2 d1010',
    1000,
    ['deletion +0 -1010 at 5992'],
  ],
  ['two changes apart', 'd700 m300 d700', 1000, []],
  [
    'two changes apart, with SNPs between',
    `d700 ${times('m40 s1', 7)} m20 d700`,
    1000,
    [],
  ],
  ['SNPs in every other base', `${times('s1 m1', 200)} s1`, 50, []],
  ['a gain and a loss of 30 bp', 'i30 m5 d30', 50, []],
  [
    'a SNP beside the change',
    's1 m30 d700 m2 d700 m30 s1',
    1000,
    ['deletion +0 -1402 at 5031'],
  ],
  [
    'a piece worth what the reference beside it is',
    'd10 m10 d60 m5 d60',
    100,
    ['deletion +0 -125 at 5020'],
  ],
  ['a length-only node inside', 'd700 m2 h10 m2 d700', 1000, []],
] as const)('%s, %s at %s bp', (_, spec, threshold, expected) => {
  expect(detours(foldPieces(spec, threshold))).toEqual(expected)
})

test('a change in pieces is the same branch forward and inside an inversion', () => {
  const { nodes, reference, walk } = pieces('m3000 d700 m2 i5 m1 d700 m3000')
  const inside = twinOf(walk.slice(1, -1))
  const { branches } = folded(
    nodes,
    [
      { sequence: reference },
      { sequence: walk },
      { sequence: ['A', ...inside, 'B'] },
    ],
    { threshold: 1000 },
  )
  expect(
    branches.map(({ kind, haplotypes }) => `${kind} ${haplotypes}`),
  ).toEqual(['inversion 1', 'deletion 2'])
})

const cases = Array.from({ length: 1500 }, (_, k) => k + 1).flatMap(seed =>
  [40, 65, 120, 250].map(threshold => {
    const { nodes, tracks, options } = randomGraph(seed, true)
    return {
      nodes,
      tracks,
      reference: options.reference ?? 0,
      options: { ...options, threshold },
    }
  }),
)

function sameBranches(
  change: (input: (typeof cases)[number]) => ReturnType<typeof foldGraph>,
) {
  for (const input of cases) {
    const fold = foldGraph(input.nodes, input.tracks, input.options)
    if (fold.folded) {
      expect(branchesOf(change(input))).toEqual(branchesOf(fold))
    }
  }
}

test('branches do not depend on how the graph splits its nodes', () => {
  sameBranches(({ nodes, tracks, options }) => {
    const halves = (step: string) => [`${step}.a`, `${step}.b`]
    const split = new Set(
      nodes.filter(n => n.sequenceLength! > 1).map(n => n.name),
    )
    return foldGraph(
      nodes.flatMap(node => {
        const { name, sequenceLength } = node
        const first = Math.floor(sequenceLength! / 3) + 1
        return split.has(name)
          ? nodesOf({
              [`${name}.a`]: first,
              [`${name}.b`]: sequenceLength! - first,
            })
          : [node]
      }),
      tracks.map(track => ({
        ...track,
        sequence: track.sequence.flatMap(step =>
          !split.has(nodeName(step))
            ? [step]
            : step.startsWith('-')
              ? halves(nodeName(step)).reverse().map(flip)
              : halves(step),
        ),
      })),
      options,
    )
  })
}, 300_000)

test('branches do not depend on which way a walk is stored', () => {
  sameBranches(({ nodes, tracks, reference, options }) =>
    foldGraph(
      nodes,
      tracks.map((track, t) =>
        t === reference
          ? track
          : { ...track, sequence: twinOf(track.sequence) },
      ),
      options,
    ),
  )
}, 300_000)

test('branches do not depend on the order of the walks', () => {
  sameBranches(({ nodes, tracks, reference, options }) =>
    foldGraph(nodes, [...tracks].reverse(), {
      ...options,
      reference: tracks.length - 1 - reference,
    }),
  )
}, 300_000)

test('runs, which name no nodes, give the branches the steps give', () => {
  sameBranches(({ nodes, tracks, reference, options }) => {
    const { reference: _, ...rest } = options
    return foldRuns(stepsToRuns(nodes, tracks, reference).input, rest) as Folded
  })
}, 300_000)

test.each([
  ['long matches', 'd30 m1 d30 m100', 20_000],
  ['short matches, no one of which parts them', 'd35 m1 d35 m30 s1 m30', 9000],
])(
  'a walk of thousands of joined changes with %s between them folds, each its own branch',
  (_, unit, changes) => {
    const { nodes, reference, walk } = pieces(times(unit, changes))
    const fold = foldGraph(
      nodes,
      [{ sequence: reference }, { sequence: walk }],
      { threshold: 50 },
    )
    expect(fold.branches).toHaveLength(changes)
  },
  300_000,
)

test('the reference read between the pieces counts in which way a walk runs', () => {
  const nodes = nodesOf({ a: 500, p: 700, m: 40, q: 700, b: 500, c: 1020 })
  const tracks = [
    { name: 'ref', sequence: ['a', 'p', 'm', 'q', 'b', 'c'] },
    // 1,040 bp forward, 40 of them `m`, and 1,020 reversed
    { name: 'h1', sequence: ['a', 'm', 'b', '-c'] },
  ]
  const { branches } = folded(nodes, tracks, { threshold: 1000 })
  expect(branches.map(b => [b.form, b.refStart, b.refEnd])).toEqual([
    ['detour', 500, 1940],
    ['inversion', 2440, 3460],
  ])
})

test('joinPieces: false folds each piece away, from steps as from runs', () => {
  const { nodes, reference, walk } = pieces('d700 m2 d700')
  const tracks = [{ name: 'ref', sequence: reference }, { sequence: walk }]
  const options = { threshold: 1000, joinPieces: false }
  const fold = folded(nodes, tracks, options)
  expect(detours(fold)).toEqual([])
  expect(fold.mergedSites).toHaveLength(2)
  const runs = foldRuns(stepsToRuns(nodes, tracks, 0).input, options)
  expect(runs.branches).toEqual([])
  expect(detours(folded(nodes, tracks, { threshold: 1000 }))).toEqual([
    'deletion +0 -1402 at 5000',
  ])
})
