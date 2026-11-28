import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'

import type { EndKind, FoldResult, InputTrack, WalkEnds } from '../src/index.ts'

const nodesOf = (lengths: Record<string, number>) =>
  Object.entries(lengths).map(([name, sequenceLength]) => ({
    name,
    sequenceLength,
  }))

const ends = (
  rows: { kind: EndKind; pos?: number; reversed?: boolean }[][],
): WalkEnds => {
  const table = (side: 0 | 1) => ({
    kinds: rows.map(row => row[side]!.kind),
    pos: rows.map(row => row[side]!.pos ?? Number.NaN),
    reversed: rows.map(row => Number(row[side]!.reversed ?? false)),
    ownBp: rows.map(() => 0),
    missingBp: rows.map(() => 0),
  })
  return { before: table(0), after: table(1) }
}

const edge = { kind: 'edge' as const }

const branchNodes = (fold: FoldResult) =>
  fold.folded ? fold.nodes.filter(node => node.kind === 'branch') : []

describe('the reference a branch node stands in place of', () => {
  const nodes = nodesOf({ a: 500, b: 168, c: 500, x: 2040, y: 2040, z: 2050 })
  const reference: InputTrack = {
    name: 'ref',
    sequence: ['a', 'b', 'c'],
    indexOfFirstBase: 20_766_657,
  }

  test('is what every carrier leaves out between leaving and rejoining the reference, though it is under the threshold', () => {
    const fold = foldGraph(
      nodes,
      [
        reference,
        { name: 'h1', sequence: ['a', 'x', 'c'] },
        { name: 'h2', sequence: ['a', 'y', 'c'] },
      ],
      { threshold: 1000, cluster: true },
    )
    const branch = branchNodes(fold)
    expect(branch).toHaveLength(1)
    expect(branch[0]!.replaces).toEqual({
      refStart: 20_767_157,
      refEnd: 20_767_325,
    })
  })

  test('is a point where every carrier rejoins the reference where it left it', () => {
    const fold = foldGraph(
      nodes,
      [
        reference,
        { name: 'h1', sequence: ['a', 'x', 'b', 'c'] },
        { name: 'h2', sequence: ['a', 'y', 'b', 'c'] },
      ],
      { threshold: 1000, cluster: true },
    )
    const branch = branchNodes(fold)[0]
    expect(branch?.replaces).toEqual({
      refStart: 20_767_157,
      refEnd: 20_767_157,
    })
  })

  test('is not stated where the carriers of one node leave out different reference', () => {
    const fold = foldGraph(
      nodes,
      [
        reference,
        { name: 'h1', sequence: ['a', 'x', 'c'] },
        { name: 'h2', sequence: ['a', 'z', 'b', 'c'] },
      ],
      { threshold: 1000, cluster: true },
    )
    const branch = branchNodes(fold)
    expect(branch).toHaveLength(1)
    expect(branch[0]!.cluster?.haplotypes).toBe(2)
    expect(branch[0]!.replaces).toBeUndefined()
  })

  test('of a branch past the window runs from its breakpoint to its far end', () => {
    const fold = foldGraph(
      nodesOf({ a: 500, b: 500, x: 2040 }),
      [
        { name: 'ref', sequence: ['a', 'b'], indexOfFirstBase: 10_000 },
        { name: 'h1', sequence: ['a', 'x'] },
      ],
      {
        threshold: 1000,
        ends: ends([
          [edge, edge],
          [edge, { kind: 'beyond', pos: 13_000 }],
        ]),
      },
    )
    const branch = branchNodes(fold)[0]
    expect(branch?.replaces).toEqual({ refStart: 10_500, refEnd: 13_000 })
  })
})

// a 30 bp second visit to r2 at the end of a walk's piece, read narrow (r0
// to r5, where the piece ends) and wide (r0 to r9, the walk going on to -r9
// -r8)
describe('a run of a walk under the threshold', () => {
  const lengths = Object.fromEntries(
    ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9'].map(name => [
      name,
      name === 'r2' ? 30 : 500,
    ]),
  )
  const revisit = ['r0', 'r1', 'r2', 'r3', 'r4', 'r2', '-r9', '-r8']
  const read = (last: number, after: EndKind) => {
    const nodes = nodesOf(lengths).slice(0, last + 1)
    const held = new Set(nodes.map(node => node.name))
    const tracks = [
      { name: 'ref', sequence: nodes.map(node => node.name) },
      {
        name: 'hap',
        sequence: revisit.filter(step => held.has(step.replace('-', ''))),
      },
    ]
    const table = ends([
      [edge, edge],
      [
        edge,
        after === 'beyond'
          ? { kind: 'beyond', pos: 4530, reversed: true }
          : { kind: after },
      ],
    ])
    const fold = foldGraph(nodes, tracks, {
      threshold: 50,
      cluster: true,
      ends: table,
    })
    return {
      problems: foldProblems(nodes, tracks, fold, table),
      route: fold.tracks[fold.walks[1]!.track]!.sequence,
      fold,
    }
  }

  test('is dropped at the end of a piece that departs there, as it is between two runs of a wider read (A)', () => {
    const narrow = read(5, 'beyond')
    const wide = read(9, 'edge')
    expect(narrow.problems).toEqual([])
    expect(wide.problems).toEqual([])
    const onNarrow = (route: string[]) =>
      route.filter(step => !step.includes('r5') && !/r[6-9]/.test(step))
    expect(narrow.route).toEqual(onNarrow(wide.route))
    expect(narrow.route.join(' ')).not.toMatch(/r2.*r2/)
  })

  test('is kept where it ends at the edge of what was read', () => {
    const narrow = read(5, 'edge')
    expect(narrow.problems).toEqual([])
    expect(narrow.route.join(' ')).toMatch(/r2.*r2/)
  })

  const inversion = (
    lengthsOf: Record<string, number>,
    hap: string[],
    walkEnds = ends([
      [edge, edge],
      [edge, edge],
    ]),
  ) => {
    const nodes = nodesOf(lengthsOf)
    const tracks = [
      { name: 'ref', sequence: nodes.map(node => node.name) },
      { name: 'hap', sequence: hap },
    ]
    const fold = foldGraph(nodes, tracks, { threshold: 5000, ends: walkEnds })
    expect(foldProblems(nodes, tracks, fold, walkEnds)).toEqual([])
    return fold.branches.filter(b => b.kind === 'inversion')
  }

  test('at the edge of what was read keeps the inversion beside it, marked open (B, C)', () => {
    const narrow = inversion({ a: 20, b: 6000, c: 20 }, ['a', '-b', 'c'])
    expect(narrow).toHaveLength(1)
    expect(narrow[0]!.open).toBe(true)
  })

  test('with long flanks read leaves the inversion closed (B wide)', () => {
    const wide = inversion({ z: 5980, a: 20, b: 6000, c: 20, d: 5980 }, [
      'z',
      'a',
      '-b',
      'c',
      'd',
    ])
    expect(wide).toHaveLength(1)
    expect(wide[0]!.open).toBeUndefined()
  })

  test('is dropped where the walk ends there, so the walk is its one long run, which no inversion marks (C wide)', () => {
    const nowhere = { kind: 'nowhere' as const }
    const ended = inversion(
      { a: 20, b: 6000, c: 20 },
      ['a', '-b', 'c'],
      ends([
        [edge, edge],
        [nowhere, nowhere],
      ]),
    )
    expect(ended).toEqual([])
  })
})
