import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'

import type {
  EndKind,
  FoldOptions,
  FoldResult,
  InputTrack,
  WalkEnds,
} from '../src/index.ts'

const nodesOf = (lengths: Record<string, number>) =>
  Object.entries(lengths).map(([name, sequenceLength]) => ({
    name,
    sequenceLength,
  }))

const branchNodes = (fold: FoldResult) =>
  fold.folded ? fold.nodes.filter(node => node.kind === 'branch') : []

// chr7:102,503,825: one site whose arms carry 206 to 216 kb, which clustering
// by length draws as four nodes
const arms = {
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
  foldGraph(nodesOf(arms), tracks, {
    threshold: 500,
    cluster: true,
    ...options,
  })

describe('a site folded by its breakpoints', () => {
  test('is one node of every arm, counting the union of their haplotypes, ranging over their lengths, drawn at the most carried', () => {
    const byLength = fold(fourGroups)
    expect(branchNodes(byLength)).toHaveLength(4)
    const bySite = fold(fourGroups, { clusterBy: 'breakpoints' })
    const [band, ...rest] = branchNodes(bySite)
    expect(rest).toEqual([])
    expect(band!.sequenceLength).toBe(1000)
    expect(band!.cluster).toEqual({
      members: 6,
      minLength: 1000,
      maxLength: 4000,
      haplotypes: 7,
    })
    expect(band!.site).toEqual({ leaves: 5000, rejoins: 5000 })
    expect(
      band!.arms?.map(arm => [arm.minLength, arm.maxLength, arm.haplotypes]),
    ).toEqual([
      [1000, 1010, 3],
      [2000, 2020, 2],
      [3000, 3000, 1],
      [4000, 4000, 1],
    ])
    expect(foldProblems(nodesOf(arms), fourGroups, bySite)).toEqual([])
  })

  test('draws every walk on the reference where its own fold does', () => {
    const route = (result: FoldResult, walk: number) =>
      result.folded
        ? result.tracks[result.walks[walk]!.track]!.sequence.filter(step =>
            ['a', 'b', 'c'].includes(step),
          )
        : []
    const plain = fold(fourGroups, { cluster: false })
    const bySite = fold(fourGroups, { clusterBy: 'breakpoints' })
    for (let walk = 0; walk < fourGroups.length; walk++) {
      expect(route(bySite, walk)).toEqual(route(plain, walk))
    }
  })

  test('opened, folds as by length, and only that site changes', () => {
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
    expect(
      fold(tracks, { clusterBy: 'breakpoints', openSites: sites }),
    ).toEqual(fold(tracks))
    const one = fold(tracks, {
      clusterBy: 'breakpoints',
      openSites: [sites[0]!],
    })
    const bands = branchNodes(one).map(node => [
      node.site?.leaves,
      node.arms?.length ?? 1,
    ])
    expect(bands.filter(([leaves]) => leaves === 5000)).toHaveLength(4)
    expect(bands.filter(([leaves]) => leaves === 10_000)).toEqual([[10_000, 4]])
  })

  test('keeps an allele that carries no sequence of its own, a deletion, apart from the arms', () => {
    const tracks = [
      ...fourGroups,
      { name: 'h8#1#chr', haplotype: 'h8#1', sequence: ['a', 'c'] },
      { name: 'h9#1#chr', haplotype: 'h9#1', sequence: ['a', 'w', 'c'] },
    ]
    const bySite = fold(tracks, { clusterBy: 'breakpoints' })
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

  test('counts a haplotype on two of its arms once, in two pieces, and foldProblems finds a band counted by summing its arms', () => {
    const tracks = [
      ...fourGroups,
      { name: 'h1#1#other', haplotype: 'h1#1', sequence: ['a', 'w', 'b', 'c'] },
    ]
    const bySite = fold(tracks, { clusterBy: 'breakpoints' })
    const band = bySite.branches.find(b => b.arms !== undefined)!
    expect(band.haplotypes).toBe(7)
    expect(band.arms?.reduce((sum, arm) => sum + arm.haplotypes, 0)).toBe(8)
    expect(foldProblems(nodesOf(arms), tracks, bySite)).toEqual([])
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
    expect(foldProblems(nodesOf(arms), tracks, summed)).toEqual([
      'the branch at 5000-5000 counts 8 haplotypes and its arms hold 7',
      'insertion at 5000 counts 8 haplotypes and its tracks hold 7',
    ])
    expect(
      fold(tracks, { clusterBy: 'breakpoints', referenceRevisits: 1 }).folded,
    ).toBe(false)
  })

  test('finds a band whose range is wider than its alleles', () => {
    const bySite = fold(fourGroups, { clusterBy: 'breakpoints' })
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
    expect(foldProblems(nodesOf(arms), fourGroups, widened)).toEqual([
      'the branch at 5000-5000 spans 1000-4001 bp and its arms 1000-4000 bp',
      'the branch at 5000-5000 spans 1000-4001 bp and its alleles 1000-4000 bp',
    ])
  })
})

describe('a site past the window', () => {
  const nodes = nodesOf({ a: 500, b: 500, x: 2040, y: 2900, z: 2045 })
  const edge = { kind: 'edge' as EndKind }
  const read = (
    tracks: InputTrack[],
    after: { kind: EndKind; pos?: number }[],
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
      ownBp: tracks.map(() => 0),
      missingBp: tracks.map(() => 0),
    })
    return { before: table('before'), after: table('after') }
  }

  test('joins only arms of one far position, and names the site by it in a narrow read as a wide read names it by its rejoin', () => {
    const narrow: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'b'], indexOfFirstBase: 10_000 },
      { name: 'h1#1#c', haplotype: 'h1#1', sequence: ['a', 'x'] },
      { name: 'h2#1#c', haplotype: 'h2#1', sequence: ['a', 'y'] },
      { name: 'h3#1#c', haplotype: 'h3#1', sequence: ['a', 'z'] },
    ]
    const ends = read(narrow, [
      { kind: 'beyond', pos: 13_000 },
      { kind: 'beyond', pos: 13_000 },
      { kind: 'beyond', pos: 14_000 },
    ])
    const open = foldGraph(nodes, narrow, {
      threshold: 50,
      cluster: true,
      clusterBy: 'breakpoints',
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
      { threshold: 50, cluster: true, clusterBy: 'breakpoints' },
    )
    expect(branchNodes(wide).map(node => node.site)).toEqual([
      { leaves: 10_500, rejoins: 13_000 },
      { leaves: 10_500, rejoins: 14_000 },
    ])
  })
})
