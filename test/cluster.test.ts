import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'
import { clusterProblems } from './cluster-check.ts'
import { nodesOf, twinOf } from './helpers.ts'
import { randomGraph, randomSiblings } from './random.ts'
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
  const nodes = nodesOf({ r0: 100, r1: 100, r2: 100, r3: 100, x: 300, y: 900 })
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
      expect.arrayContaining([300, 900]),
    )
    expect(apart).toEqual(
      junctions({ cluster: false, clusterJunctions: false }),
    )
  })

  test('joins at any length where it leaves and enters the reference by the same nodes, each walk keeping its own bp', () => {
    const fold = foldGraph(nodes, tracks, { threshold: 100, cluster: true })
    const [joined, apart] = junctions({ cluster: true })
    // two walks of 300 bp and two of 900: the shorter leads
    expect(joined).toMatchObject({
      nodes: ['join:r1:-r3:300'],
      insertedBp: 300,
      haplotypes: 4,
      cluster: {
        members: 2,
        minLength: 300,
        maxLength: 900,
        haplotypes: 4,
        groups: [
          { length: 300, minLength: 300, maxLength: 300 },
          { length: 900, minLength: 900, maxLength: 900 },
        ],
      },
    })
    expect(joined?.alleles?.map(a => [a.insertedBp, a.haplotypes])).toEqual([
      [300, 2],
      [900, 2],
    ])
    expect(apart).toMatchObject({ nodes: ['join:r1:-r2:900'], haplotypes: 1 })
    expect(apart).not.toHaveProperty('cluster')
    expect(
      fold.walks.map(({ name, insertedBp }) => [name, insertedBp]),
    ).toEqual([
      ['ref', 0],
      ['h1', 0],
      ['h2', 0],
      ['h3', 600],
      ['twin', 600],
      ['elsewhere', 0],
    ])
  })

  test('is a node for each length without clustering and with every site open, which naming a site does not open', () => {
    const lengths = (options: FoldOptions) =>
      junctions(options).map(branch => branch.insertedBp)
    const at = { leaves: 200, rejoins: 200 }
    expect(lengths({})).toEqual([300, 900, 900])
    expect(lengths({ cluster: true, openSites: 'all' })).toEqual([
      300, 900, 900,
    ])
    expect(lengths({ cluster: true, openSites: [at] })).toEqual([300, 900])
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
      for (const branch of closed.branches) {
        if (branch.form === 'junction' && branch.cluster !== undefined) {
          checked += 1
          expect([
            seed,
            branch.cluster.groups?.map(group => group.length),
          ]).toEqual([seed, lengthsAt(open.branches, placeOf(branch))])
        }
      }
    }
    expect(checked).toBeGreaterThan(300)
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
