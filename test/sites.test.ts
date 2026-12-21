import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'
import { groupProblems } from './cluster-check.ts'
import { branchNodes, nodesOf } from './helpers.ts'
import { randomGraph } from './random.ts'

import type {
  EndKind,
  FoldOptions,
  FoldResult,
  InputTrack,
  WalkEnds,
} from '../src/index.ts'

const ref = (sequence: string[]): InputTrack => ({ name: 'ref', sequence })
const walk = (haplotype: string, sequence: string[]): InputTrack => ({
  name: `${haplotype}#c`,
  haplotype,
  sequence,
})

// chr7:102,503,825: one site whose alleles carry 206 to 216 kb, which a
// fold with the site open draws as four nodes
const lengths = {
  a: 5000,
  b: 5000,
  c: 5000,
  x1: 1000,
  x2: 1010,
  y1: 2000,
  y2: 2020,
  z: 3000,
  w: 4000,
}
const reference: InputTrack = { name: 'ref', sequence: ['a', 'b', 'c'] }
const fourGroups: InputTrack[] = [
  reference,
  ...(
    [
      ['h1#1', 'x1'],
      ['h2#1', 'x1'],
      ['h3#1', 'x2'],
      ['h4#1', 'y1'],
      ['h5#1', 'y2'],
      ['h6#1', 'z'],
      ['h7#1', 'w'],
    ] as const
  ).map(([name, own]) => ({
    name: `${name}#chr`,
    haplotype: name,
    sequence: ['a', own, 'b', 'c'],
  })),
]
const fold = (tracks: InputTrack[], options: FoldOptions = {}) =>
  foldGraph(nodesOf(lengths), tracks, {
    threshold: 500,
    cluster: true,
    ...options,
  })

describe('a site folded by its breakpoints', () => {
  test('is one node of every allele that carries sequence, counting the union of their haplotypes, ranging over their lengths, drawn at the most carried, and open is a node per run of lengths within the threshold', () => {
    const byLength = fold(fourGroups, { openSites: 'all' })
    expect(branchNodes(byLength)).toHaveLength(4)
    const bySite = fold(fourGroups)
    const [band, ...rest] = branchNodes(bySite)
    expect(rest).toEqual([])
    expect(band!.sequenceLength).toBe(1000)
    expect(band!.cluster).toEqual({
      members: 6,
      minLength: 1000,
      maxLength: 4000,
      haplotypes: 7,
      groups: [
        { length: 1000, minLength: 1000, maxLength: 1010 },
        { length: 2000, minLength: 2000, maxLength: 2020 },
        { length: 3000, minLength: 3000, maxLength: 3000 },
        { length: 4000, minLength: 4000, maxLength: 4000 },
      ],
    })
    expect(band!.site).toEqual({ leaves: 5000, rejoins: 5000 })
    expect(foldProblems(nodesOf(lengths), fourGroups, bySite)).toEqual([])
  })

  test('draws every walk on the reference where its own fold does', () => {
    const route = (result: FoldResult, walk: number) =>
      result.folded
        ? result.tracks[result.walks[walk]!.track]!.sequence.filter(step =>
            ['a', 'b', 'c'].includes(step),
          )
        : []
    const plain = fold(fourGroups, { cluster: false })
    const bySite = fold(fourGroups)
    for (let walk = 0; walk < fourGroups.length; walk++) {
      expect(route(bySite, walk)).toEqual(route(plain, walk))
    }
  })

  test('opened, joins only lengths within the threshold of each other, and only that site changes', () => {
    const tracks: InputTrack[] = [
      reference,
      ...fourGroups.slice(1).map(track => ({
        ...track,
        sequence: ['a', track.sequence[1]!, 'b', track.sequence[1]!, 'c'],
      })),
    ]
    const sites = [
      { leaves: 5000, rejoins: 5000 },
      { leaves: 10_000, rejoins: 10_000 },
    ]
    expect(fold(tracks, { openSites: sites })).toEqual(
      fold(tracks, { openSites: 'all' }),
    )
    const one = fold(tracks, { openSites: [sites[0]!] })
    const bands = branchNodes(one).map(node => node.site?.leaves)
    expect(bands.filter(leaves => leaves === 5000)).toHaveLength(4)
    expect(bands.filter(leaves => leaves === 10_000)).toHaveLength(1)
  })

  test('keeps an allele that carries no sequence of its own, a deletion, apart from the band', () => {
    const tracks = [
      ...fourGroups,
      { name: 'h8#1#chr', haplotype: 'h8#1', sequence: ['a', 'c'] },
      { name: 'h9#1#chr', haplotype: 'h9#1', sequence: ['a', 'w', 'c'] },
    ]
    const bySite = fold(tracks)
    const sites = bySite.branches.map(b => [
      b.site?.leaves,
      b.site?.rejoins,
      b.insertedBp,
      b.haplotypes,
    ])
    expect(sites).toEqual([
      [5000, 5000, 1000, 7],
      [5000, 10_000, 0, 1],
      [5000, 10_000, 4000, 1],
    ])
  })

  test('counts a haplotype in two pieces once, and foldProblems finds a band counted by summing its pieces', () => {
    const tracks = [
      ...fourGroups,
      { name: 'h1#1#other', haplotype: 'h1#1', sequence: ['a', 'w', 'b', 'c'] },
    ]
    const bySite = fold(tracks)
    const band = bySite.branches.find(b => b.cluster !== undefined)!
    expect(band.haplotypes).toBe(7)
    expect(foldProblems(nodesOf(lengths), tracks, bySite)).toEqual([])
    const summed = bySite.folded
      ? {
          ...bySite,
          branches: bySite.branches.map(b =>
            b === band
              ? {
                  ...b,
                  haplotypes: 8,
                  ...(b.cluster
                    ? { cluster: { ...b.cluster, haplotypes: 8 } }
                    : {}),
                }
              : b,
          ),
        }
      : bySite
    expect(foldProblems(nodesOf(lengths), tracks, summed)).toEqual([
      'insertion at 5000 counts 8 haplotypes and its tracks hold 7',
    ])
    expect(fold(tracks, { referenceRevisits: 1 }).folded).toBe(false)
  })

  test('finds a band whose range is wider than its alleles', () => {
    const bySite = fold(fourGroups)
    const widened = bySite.folded
      ? {
          ...bySite,
          branches: bySite.branches.map(b =>
            b.cluster
              ? { ...b, cluster: { ...b.cluster, maxLength: 4001 } }
              : b,
          ),
        }
      : bySite
    expect(foldProblems(nodesOf(lengths), fourGroups, widened)).toEqual([
      'the branch at 5000-5000 spans 1000-4001 bp and its alleles 1000-4000 bp',
    ])
  })
})

describe("a closed site's groups", () => {
  const nodes = nodesOf({
    a: 5000,
    b: 5000,
    p: 1000,
    q: 1400,
    r: 1800,
    s: 2200,
  })
  const carriers = [
    ...Array.from({ length: 10 }, () => 'p'),
    'q',
    'r',
    ...Array.from({ length: 5 }, () => 's'),
  ]
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: ['a', 'b'] },
    ...carriers.map((own, i) => ({
      name: `h${i}#1#chr`,
      haplotype: `h${i}#1`,
      sequence: ['a', own, 'b'],
    })),
  ]

  test('join each length to the most carried one within the threshold, not to its neighbour', () => {
    const [band] = branchNodes(
      foldGraph(nodes, tracks, { threshold: 500, cluster: true }),
    )
    expect(band?.cluster?.groups).toEqual([
      { length: 1000, minLength: 1000, maxLength: 1400 },
      { length: 2200, minLength: 1800, maxLength: 2200 },
    ])
    expect(
      groupProblems(nodes, tracks, { threshold: 500, cluster: true }),
    ).toEqual([])
  })

  test('are the nodes the site draws open, on 3,000 seeded random graphs', () => {
    let checked = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes: random, tracks: walks, options } = randomGraph(seed)
      const closed = { ...options, cluster: true, inversions: 'walk' as const }
      const folded = foldGraph(random, walks, closed)
      checked += folded.folded
        ? folded.nodes.filter(node => node.cluster?.groups !== undefined).length
        : 0
      expect([seed, groupProblems(random, walks, closed)]).toEqual([seed, []])
    }
    expect(checked).toBeGreaterThan(100)
  }, 120_000)
})

describe('a site past the window', () => {
  const nodes = nodesOf({ a: 500, b: 500, x: 2040, y: 2900, z: 2045 })
  const edge = { kind: 'edge' as EndKind }
  const read = (
    tracks: InputTrack[],
    after: { kind: EndKind; pos?: number; ownBp?: number }[],
  ): WalkEnds => {
    const table = (side: 'before' | 'after') => ({
      kinds: tracks.map((_, i) =>
        side === 'after' && i > 0 ? after[i - 1]!.kind : edge.kind,
      ),
      pos: tracks.map((_, i) =>
        side === 'after' && i > 0
          ? (after[i - 1]!.pos ?? Number.NaN)
          : Number.NaN,
      ),
      reversed: tracks.map(() => 0),
      ownBp: tracks.map((_, i) =>
        side === 'after' && i > 0 ? (after[i - 1]!.ownBp ?? 0) : 0,
      ),
      missingBp: tracks.map(() => 0),
    })
    return { before: table('before'), after: table('after') }
  }

  test('joins only alleles of one far position, and names the site by it in a narrow read as a wide read names it by its rejoin', () => {
    const narrow: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'b'], indexOfFirstBase: 10_000 },
      { name: 'h1#1#c', haplotype: 'h1#1', sequence: ['a', 'x'] },
      { name: 'h2#1#c', haplotype: 'h2#1', sequence: ['a', 'y'] },
      { name: 'h3#1#c', haplotype: 'h3#1', sequence: ['a', 'z'] },
    ]
    const ends = read(narrow, [
      { kind: 'beyond', pos: 13_000, ownBp: 2040 },
      { kind: 'beyond', pos: 13_000, ownBp: 2900 },
      { kind: 'beyond', pos: 14_000, ownBp: 2045 },
    ])
    const open = foldGraph(nodes, narrow, {
      threshold: 50,
      cluster: true,
      ends,
    })
    expect(
      branchNodes(open).map(node => [node.site, node.cluster?.haplotypes ?? 1]),
    ).toEqual([
      [{ leaves: 10_500, rejoins: 13_000 }, 2],
      [{ leaves: 10_500, rejoins: 14_000 }, 1],
    ])
    expect(foldProblems(nodes, narrow, open, ends)).toEqual([])
    const wideNodes = [
      ...nodesOf({ a: 500, b: 500, c: 2000, d: 1000, e: 500 }),
      ...nodes.slice(2),
    ]
    const wide = foldGraph(
      wideNodes,
      [
        {
          name: 'ref',
          sequence: ['a', 'b', 'c', 'd', 'e'],
          indexOfFirstBase: 10_000,
        },
        { name: 'h1#1#c', haplotype: 'h1#1', sequence: ['a', 'x', 'd', 'e'] },
        { name: 'h2#1#c', haplotype: 'h2#1', sequence: ['a', 'y', 'd', 'e'] },
        { name: 'h3#1#c', haplotype: 'h3#1', sequence: ['a', 'z', 'e'] },
      ],
      { threshold: 50, cluster: true },
    )
    expect(branchNodes(wide).map(node => node.site)).toEqual([
      { leaves: 10_500, rejoins: 13_000 },
      { leaves: 10_500, rejoins: 14_000 },
    ])
  })
})

describe('the merged sites', () => {
  const merged = (
    lengths: Record<string, number>,
    tracks: InputTrack[],
    threshold = 1000,
  ) => {
    const result = foldGraph(nodesOf(lengths), tracks, { threshold })
    return result.folded ? result.mergedSites : undefined
  }

  test('are each site whose every walk leaves the reference by less than the threshold, with the haplotypes that walk it', () => {
    expect(
      merged({ a: 1000, b: 1000, c: 1000, x: 10, y: 20, z: 2000 }, [
        ref(['a', 'b', 'c']),
        walk('h1', ['a', 'x', 'b', 'c']),
        walk('h2', ['a', 'y', 'b', 'c']),
        walk('h3', ['a', 'b', 'z', 'c']),
        walk('h4', ['a', 'b', 'x', 'c']),
        walk('h5', ['a', 'c']),
      ]),
    ).toEqual([{ leaves: 1000, rejoins: 1000, haplotypes: 2 }])
  })

  test('hold none of a reversed run the fold draws as one inversion', () => {
    expect(
      merged({ a: 1000, b1: 4900, b2: 50, c: 1000 }, [
        ref(['a', 'b1', 'b2', 'c']),
        walk('h1', ['a', '-b2', '-b1', 'c']),
      ]),
    ).toEqual([])
  })

  test('hold none of a short reversed run the fold drops inside a longer detour', () => {
    expect(
      merged({ a: 1000, m: 600, b: 10, n: 600, c: 1000, x: 800, y: 800 }, [
        ref(['a', 'm', 'b', 'n', 'c']),
        walk('h1', ['a', 'x', '-b', 'y', 'c']),
      ]),
    ).toEqual([])
  })
})

describe('sites where some walks draw a branch and others fold', () => {
  const partly = (
    lengths: Record<string, number>,
    tracks: InputTrack[],
    options: FoldOptions = {},
  ) => {
    const result = foldGraph(nodesOf(lengths), tracks, {
      threshold: 50,
      ...options,
    })
    expect(foldProblems(nodesOf(lengths), tracks, result)).toEqual([])
    return result.folded
      ? { merged: result.mergedSites, partly: result.partlyMergedSites }
      : undefined
  }
  const alleles = { a: 100, b: 100, x: 80, y: 30, z: 90 }

  test('are listed with the haplotypes that fold there, clustered or not', () => {
    const tracks = [
      ref(['a', 'b']),
      walk('h1', ['a', 'x', 'b']),
      walk('h2', ['a', 'z', 'b']),
      walk('h3', ['a', 'y', 'b']),
      walk('h4', ['a', 'y', 'b']),
      walk('h5', ['a', 'b']),
    ]
    const listed = {
      merged: [],
      partly: [{ leaves: 100, rejoins: 100, haplotypes: 2 }],
    }
    expect(partly(alleles, tracks)).toEqual(listed)
    expect(partly(alleles, tracks, { cluster: true })).toEqual(listed)
    expect(
      partly(alleles, tracks, { cluster: true, openSites: 'all' }),
    ).toEqual(listed)
  })

  test('leave out a haplotype another of whose walks draws a branch there', () => {
    expect(
      partly(alleles, [
        ref(['a', 'b']),
        { ...walk('h1', ['a', 'x', 'b']), haplotype: 'H' },
        { ...walk('h2', ['a', 'y', 'b']), haplotype: 'H' },
      ]),
    ).toEqual({ merged: [], partly: [] })
  })

  test('are of the exact breakpoints: one base off is a merged site of its own', () => {
    expect(
      partly({ ...alleles, m: 1 }, [
        ref(['a', 'm', 'b']),
        walk('h1', ['a', 'x', 'm', 'b']),
        walk('h2', ['a', 'm', 'y', 'b']),
      ]),
    ).toEqual({
      merged: [{ leaves: 101, rejoins: 101, haplotypes: 1 }],
      partly: [],
    })
  })
})
