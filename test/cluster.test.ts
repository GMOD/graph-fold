import { describe, expect, test } from 'vitest'

import {
  foldGraph,
  foldProblems,
  foldRuns,
  foldRunsProblems,
} from '../src/index.ts'
import { clusterProblems } from './cluster-check.ts'
import { nodesOf, twinOf } from './helpers.ts'
import { randomGraph, randomSiblings } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'
import { readWindow, windowFiles } from './windows.ts'

import type {
  Branch,
  FoldOptions,
  InputNode,
  InputTrack,
} from '../src/index.ts'

function problems(
  nodes: InputNode[],
  tracks: InputTrack[],
  options: FoldOptions,
  clustered: Parameters<typeof clusterProblems>[1] = foldGraph(nodes, tracks, {
    ...options,
    cluster: true,
  }),
) {
  const threshold = options.threshold ?? 50
  return clusterProblems(
    foldGraph(nodes, tracks, { ...options, cluster: false }),
    clustered,
    tracks.length,
    threshold,
    options.openSites,
  )
}

const fixtures = windowFiles

const reference = (name: string, refStart: number, refEnd: number) => ({
  name,
  kind: 'reference' as const,
  refStart,
  refEnd,
})

const deletion = (
  refStart: number,
  refEnd: number,
  tracks: number[],
  shorter: [number, number],
) => ({
  kind: 'deletion' as const,
  refStart,
  refEnd,
  insertedBp: 0,
  tracks,
  cluster: { members: 2, minLength: 30_000, maxLength: 30_999, haplotypes: 4 },
  alleles: [
    { refStart, refEnd, insertedBp: 0, deletedBp: 30_999, haplotypes: 3 },
    {
      refStart: shorter[0],
      refEnd: shorter[1],
      insertedBp: 0,
      deletedBp: 30_000,
      haplotypes: 1,
    },
  ],
})

const releasedSeven = {
  nodes: [
    reference('a', 0, 5000),
    reference('b~c', 5000, 35_999),
    reference('d~e', 35_999, 66_998),
    reference('f', 66_998, 71_998),
  ],
  tracks: ['a b~c d~e f', 'a f', 'a d~e f', 'a b~c f'].map(walk => ({
    sequence: walk.split(' '),
  })),
  walks: [0, 1, 2, 2, 2, 3, 3, 3].map(track => ({ track })),
  branches: [
    deletion(5000, 35_999, [1, 2], [5000, 35_000]),
    deletion(35_999, 66_998, [1, 3], [36_998, 66_998]),
  ],
}

const seven = {
  nodes: Object.entries({
    a: 5000,
    b: 30_000,
    c: 999,
    d: 999,
    e: 30_000,
    f: 5000,
  }).map(([name, sequenceLength]) => ({ name, sequenceLength })),
  tracks: [
    'a b c d e f',
    'a c d f',
    'a d e f',
    'a d e f',
    'a d e f',
    'a b c f',
    'a b c f',
    'a b c f',
  ].map((walk, i) => ({ name: `walk${i}`, sequence: walk.split(' ') })),
}

describe('a clustered fold draws each walk where its own fold does', () => {
  describe.each(fixtures)('%s', file => {
    const window: { nodes: InputNode[]; tracks: InputTrack[] } =
      readWindow(file)
    test.each([50, 236, 1000, 5000].map(threshold => ({ threshold })))(
      'at $threshold bp',
      options => {
        expect(problems(window.nodes, window.tracks, options)).toEqual([])
      },
      60_000,
    )
  })

  test.each([[], 'all'] as const)(
    'on 3,000 seeded random graphs, open sites %j',
    openSites => {
      for (let seed = 1; seed <= 3000; seed++) {
        const { nodes, tracks, options } = randomGraph(seed)
        expect([
          seed,
          problems(nodes, tracks, {
            ...options,
            openSites: openSites === 'all' ? openSites : [...openSites],
          }),
        ]).toEqual([seed, []])
      }
    },
    60_000,
  )

  test('the seven-walk window, which 1.2.0 drew clustered with a walk off reference it walks', () => {
    expect(problems(seven.nodes, seven.tracks, { threshold: 1000 })).toEqual([])
    expect(
      problems(seven.nodes, seven.tracks, { threshold: 1000 }, releasedSeven),
    ).toEqual(
      expect.arrayContaining([expect.stringMatching(/^walk 1 is drawn on /)]),
    )
  })

  test('alleles at one pair of breakpoints are one node at any lengths, and with the site open two where their lengths differ by the threshold or more', () => {
    const nodes = Object.entries({
      a: 500,
      b: 500,
      x: 1000,
      y: 1049,
      z: 1050,
    }).map(([name, sequenceLength]) => ({ name, sequenceLength }))
    const fold = (other: string, openSites: 'all' | [] = 'all') => {
      const result = foldGraph(
        nodes,
        [
          { name: 'ref', sequence: ['a', 'b'] },
          { name: 'h1', sequence: ['a', 'x', 'b'] },
          { name: 'h2', sequence: ['a', other, 'b'] },
        ],
        { threshold: 50, cluster: true, openSites },
      )
      return result.folded
        ? result.nodes.filter(node => node.kind === 'branch')
        : []
    }
    expect(fold('y')).toHaveLength(1)
    expect(fold('z')).toHaveLength(2)
    expect(fold('z', [])).toHaveLength(1)
  })
})

describe('sequence between two runs of a walk', () => {
  const nodes = nodesOf({ r0: 100, r1: 100, r2: 100, r3: 100, x: 300, y: 399 })
  const walks = {
    ref: 'r0 r1 r2 r3',
    h1: 'r0 r1 x -r3 -r2',
    h2: 'r0 r1 x -r3 -r2',
    h3: 'r0 r1 y -r3 -r2',
    twin: 'r2 r3 -y -r1 -r0',
    // leaves r2, not r3, so it lies at another place
    elsewhere: 'r0 r1 y -r2',
  }
  const tracks: InputTrack[] = Object.entries(walks).map(([name, walk]) => ({
    name,
    sequence: walk.split(' '),
  }))
  const junctions = (options: FoldOptions) => {
    const fold = foldGraph(nodes, tracks, { threshold: 100, ...options })
    expect(foldProblems(nodes, tracks, fold)).toEqual([])
    return fold.branches.filter(branch => branch.form === 'junction')
  }

  test('unless clusterJunctions is false, which draws a branch for each length, with no cluster', () => {
    const apart = junctions({ cluster: true, clusterJunctions: false })
    expect(apart.map(b => b.cluster)).toEqual(apart.map(() => undefined))
    expect(apart.map(b => b.insertedBp).filter(bp => bp < 1000)).toEqual(
      expect.arrayContaining([300, 399]),
    )
    expect(apart).toEqual(
      junctions({ cluster: false, clusterJunctions: false }),
    )
  })

  test('joins where it leaves and enters the reference by the same nodes and the fold hides the difference in length, each walk keeping its own bp', () => {
    const fold = foldGraph(nodes, tracks, { threshold: 100, cluster: true })
    const [joined, apart] = junctions({ cluster: true })
    // two walks of 300 bp and two of 399: the shorter leads
    expect(joined).toMatchObject({
      nodes: ['join:r1:-r3:300'],
      insertedBp: 300,
      haplotypes: 4,
      cluster: {
        members: 2,
        minLength: 300,
        maxLength: 399,
        haplotypes: 4,
        groups: [{ length: 300, minLength: 300, maxLength: 399 }],
      },
    })
    expect(joined?.alleles?.map(a => [a.insertedBp, a.haplotypes])).toEqual([
      [300, 2],
      [399, 2],
    ])
    expect(apart).toMatchObject({ nodes: ['join:r1:-r2:399'], haplotypes: 1 })
    expect(apart).not.toHaveProperty('cluster')
    expect(
      fold.walks.map(({ name, insertedBp }) => [name, insertedBp]),
    ).toEqual([
      ['ref', 0],
      ['h1', 0],
      ['h2', 0],
      ['h3', 99],
      ['twin', 99],
      ['elsewhere', 0],
    ])
  })

  // the lengths drawn at one place, of walks that each hold one of `lengths`
  const drawnOf = (lengths: number[], options: FoldOptions) => {
    const some = nodesOf({
      r0: 100,
      r1: 100,
      r2: 100,
      r3: 100,
      ...Object.fromEntries(lengths.map((bp, i) => [`s${i}`, bp])),
    })
    const walked = ['r0 r1 r2 r3', ...lengths.map((_, i) => `r0 r1 s${i} -r3`)]
      .map((walk, i) => ({ name: `w${i}`, sequence: walk.split(' ') }))
      .map(walk => ({ ...walk, haplotype: walk.name }))
    const fold = foldGraph(some, walked, { cluster: true, ...options })
    expect(foldProblems(some, walked, fold)).toEqual([])
    const { input } = stepsToRuns(some, walked, 0)
    const runs = foldRuns(input, { cluster: true, ...options })
    expect(foldRunsProblems(input, runs)).toEqual([])
    const found = [fold, runs].map(({ branches }) =>
      branches
        .filter(b => b.form === 'junction')
        .map(b => [b.insertedBp, b.haplotypes])
        .sort(([a], [b]) => a! - b!),
    )
    expect(found[1]).toEqual(found[0])
    return found[0]
  }

  test('of lengths the threshold or more apart joins within a tenth of the longer, and with every site open does not, which naming a site does not open', () => {
    const at = { leaves: 200, rejoins: 200 }
    const lengths = [9000, 10_000, 415, 49_000]
    const closed = [
      [415, 1],
      [9000, 2],
      [49_000, 1],
    ]
    expect(drawnOf(lengths, { threshold: 100 })).toEqual(closed)
    expect(drawnOf(lengths, { threshold: 100, openSites: [at] })).toEqual(
      closed,
    )
    expect(drawnOf([8999, 10_000], { threshold: 100 })).toHaveLength(2)
    const apart = [
      [415, 1],
      [9000, 1],
      [10_000, 1],
      [49_000, 1],
    ]
    expect(drawnOf(lengths, { threshold: 100, openSites: 'all' })).toEqual(
      apart,
    )
    expect(drawnOf(lengths, { threshold: 100, cluster: false })).toEqual(apart)
    expect(
      drawnOf(lengths, { threshold: 100, clusterJunctions: false }),
    ).toEqual(apart)
  })

  test('is drawn at the length most haplotypes are near, not at one that more share to the base', () => {
    // AMY1's, where 72,431 led at any length for the two that share it
    expect(
      drawnOf([72_431, 72_431, 94_100, 94_128, 94_140, 94_151, 101_000], {
        threshold: 50,
      }),
    ).toEqual([
      [72_431, 2],
      [94_100, 5],
    ])
    // 8000 has all five near it, and 7400, which two share, has four
    expect(drawnOf([7400, 7400, 8000, 8200, 8800], { threshold: 50 })).toEqual([
      [8000, 5],
    ])
  })

  test('lists as groups the nodes it is drawn as with every site open, and breaks nothing foldProblems checks, on 1,000 seeded random graphs of walks and their siblings', () => {
    const placeOf = (branch: Branch) =>
      `${branch.refStart} ${branch.nodes[0]!.replace(/:\d+'*$/, '')}`
    const lengthsAt = (branches: Branch[], place: string) =>
      branches
        .filter(b => b.form === 'junction' && placeOf(b) === place)
        .map(b => b.insertedBp)
        .sort((a, b) => a - b)
    let checked = 0
    for (let seed = 1; seed <= 1000; seed++) {
      const { nodes: some, tracks: walks, options } = randomSiblings(seed)
      const closed = foldGraph(some, walks, options)
      const open = foldGraph(some, walks, { ...options, openSites: 'all' })
      expect([
        seed,
        foldProblems(some, walks, closed),
        foldProblems(some, walks, open),
        problems(some, walks, options, closed),
      ]).toEqual([seed, [], [], []])
      const groupsAt = new Map<string, number[]>()
      for (const branch of closed.branches) {
        if (branch.form === 'junction') {
          checked += Number(branch.cluster !== undefined)
          const place = placeOf(branch)
          groupsAt.set(place, [
            ...(groupsAt.get(place) ?? []),
            ...(branch.cluster?.groups?.map(group => group.length) ?? [
              branch.insertedBp,
            ]),
          ])
        }
      }
      for (const [place, lengths] of groupsAt) {
        expect([seed, lengths.sort((x, y) => x - y)]).toEqual([
          seed,
          lengthsAt(open.branches, place),
        ])
      }
    }
    expect(checked).toBeGreaterThan(100)
  }, 300_000)

  test('is the same branches whatever the order of the walks and whichever way each is stored, on 500 of those graphs', () => {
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
    for (let seed = 1; seed <= 500; seed++) {
      const { nodes: some, tracks: walks, options } = randomSiblings(seed)
      const reference = options.reference ?? 0
      const fold = (given: InputTrack[], at: number) =>
        facts(foldGraph(some, given, { ...options, reference: at }).branches)
      const stored = walks.map((walk, t) =>
        t === reference ? walk : { ...walk, sequence: twinOf(walk.sequence) },
      )
      const once = fold(walks, reference)
      expect([seed, fold(stored, reference)]).toEqual([seed, once])
      expect([
        seed,
        fold([...walks].reverse(), walks.length - 1 - reference),
      ]).toEqual([seed, once])
    }
  }, 300_000)
})

test('a length that only a walk of count 0 takes does not loop for ever', () => {
  const nodes = [
    { name: 'r', sequenceLength: 107 },
    { name: 'x', sequenceLength: 1212 },
  ]
  const tracks = [
    { name: 'ref', sequence: ['r'] },
    { name: 'w', sequence: ['r', 'x', 'r'], count: 0 },
  ]
  const names = (cluster: boolean) =>
    foldGraph(nodes, tracks, { threshold: 1, cluster }).nodes.map(n => n.name)
  expect(names(true)).toEqual(names(false))
})
