import { describe, expect, test } from 'vitest'

import {
  APART_BP,
  foldGraph,
  foldProblems,
  foldRuns,
  foldRunsProblems,
} from '../src/index.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type {
  EndTable,
  FoldOptions,
  InputNode,
  InputTrack,
  RunsInput,
} from '../src/index.ts'

function graph(lengths: Record<string, number>, walks: string[]) {
  const nodes: InputNode[] = Object.entries(lengths).map(
    ([name, sequenceLength]) => ({ name, sequenceLength }),
  )
  const tracks: InputTrack[] = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    sequence: walk.split(' '),
  }))
  return { nodes, tracks }
}

const UNREADABLE = [Number.NaN, Infinity, -Infinity, -1]

describe('a count that is no number of haplotypes', () => {
  // hap1 has a junction, x, whose lengths a clustered fold groups by count
  const { nodes, tracks } = graph(
    { a: 1000, b: 1000, c: 1000, d: 1000, x: 300 },
    ['a b c d', 'a b x -c d'],
  )
  const counted = (row: number, count: number) =>
    tracks.map((track, t) => (t === row ? { ...track, count } : track))
  const both = (row: number, count: number, options: FoldOptions) => {
    const given = counted(row, count)
    const { input } = stepsToRuns(nodes, given, 0)
    return [foldGraph(nodes, given, options), foldRuns(input, options)]
  }

  test.each([true, false])(
    'is refused, naming the track, with cluster %s',
    cluster => {
      for (const count of UNREADABLE) {
        for (const [row, name] of ['ref', 'hap1'].entries()) {
          for (const result of both(row, count, { threshold: 50, cluster })) {
            expect(result).toMatchObject({
              folded: false,
              reason: `${name} states a count of ${count}, which is no number of haplotypes`,
              branches: [],
            })
          }
        }
      }
    },
  )

  test('a track with no name is named by its place', () => {
    const unnamed = counted(1, Number.NaN).map(({ name: _, ...rest }) => rest)
    const { input } = stepsToRuns(nodes, unnamed, 0)
    for (const result of [foldGraph(nodes, unnamed), foldRuns(input)]) {
      expect(result).toMatchObject({
        folded: false,
        reason: expect.stringMatching(/^track 1 states a count of NaN/),
      })
    }
  })

  test('0 and a fraction still fold, on the reference as on a walk', () => {
    for (const count of [0, 0.5]) {
      for (const row of [0, 1]) {
        for (const result of both(row, count, {
          threshold: 50,
          cluster: true,
        })) {
          expect(result).toMatchObject({
            folded: true,
            haplotypes: 1 + count,
          })
          expect(result.branches).not.toEqual([])
        }
      }
    }
  })
})

describe('a node whose length is no number of bp', () => {
  test('is refused where a walk steps it, naming the track and node', () => {
    for (const x of UNREADABLE) {
      const { nodes, tracks } = graph({ a: 100, b: 100, c: 100, x }, [
        'a b c',
        'a b c',
        'a -x c',
      ])
      const result = foldGraph(nodes, tracks, { threshold: 50 })
      expect(result).toMatchObject({
        folded: false,
        reason: `hap2 steps node x, which is ${x} bp long`,
        haplotypes: 3,
      })
      expect(result.nodes).toBe(nodes)
      expect(result.tracks).toBe(tracks)
      expect(foldProblems(nodes, tracks, result)).toEqual([])
    }
  })

  test('is refused where the reference steps it', () => {
    for (const b of UNREADABLE) {
      const { nodes, tracks } = graph({ a: 100, b, c: 100 }, ['a b c', 'a c'])
      expect(foldGraph(nodes, tracks, { threshold: 50 })).toMatchObject({
        folded: false,
        reason: `ref steps node b, which is ${b} bp long`,
      })
    }
  })

  test('changes nothing where no track steps it', () => {
    const { nodes, tracks } = graph({ a: 100, b: 100, c: 100 }, [
      'a b c',
      'a c',
    ])
    const more = [...nodes, { name: 'x', sequenceLength: Number.NaN }]
    const result = foldGraph(more, tracks, { threshold: 50 })
    expect(result.folded).toBe(true)
    expect(result).toEqual(foldGraph(nodes, tracks, { threshold: 50 }))
  })

  test('a fraction of a bp and 0 bp still fold', () => {
    for (const x of [0, 0.5]) {
      const { nodes, tracks } = graph({ a: 100, b: 100, c: 100, x }, [
        'a b c',
        'a x c',
      ])
      expect(foldGraph(nodes, tracks, { threshold: 50 }).folded).toBe(true)
    }
  })

  test('is refused among the reference nodes of runs, the last one too', () => {
    for (const row of [0, 1, 2]) {
      for (const bp of UNREADABLE) {
        const { nodes, tracks } = graph({ a: 100, b: 100, c: 100 }, [
          'a b c',
          'a c',
        ])
        const { input } = stepsToRuns(nodes, tracks, 0)
        const { reference } = input
        const result = foldRuns({
          ...input,
          reference: {
            ...reference,
            nodes: reference.nodes.map((node, i) =>
              i === row ? { ...node, sequenceLength: bp } : node,
            ),
          },
        })
        expect(result).toMatchObject({
          folded: false,
          reason: `reference node ${'abc'[row]} is ${bp} bp long`,
        })
      }
    }
  })
})

describe('length-only nodes of runs sent as JSON', () => {
  const lengths = { a: 1000, b: 1000, c: 1000, d: 1000 }
  const unread = { u: 900, v: 700, w: 20 }
  const { nodes, tracks } = graph({ ...lengths, ...unread, x: 300 }, [
    'a b c d',
    'a u b v w c d',
    'a x b c d',
    'a b u -c d',
    'a b x -c d',
  ])
  const { input } = stepsToRuns(
    nodes.map(node =>
      node.name in unread ? { ...node, lengthOnly: true } : node,
    ),
    tracks,
    0,
  )

  test('fold to the same result, with null for each entry left undefined', () => {
    const sent: RunsInput = JSON.parse(JSON.stringify(input))
    expect(input.stretches.lengthOnlyBefore).toContain(undefined)
    expect(sent.stretches.lengthOnlyBefore).toContain(null)
    for (const cluster of [false, true]) {
      const options = { threshold: 50, cluster }
      const result = foldRuns(sent, options)
      expect(result.folded).toBe(true)
      expect(result).toEqual(foldRuns(input, options))
      expect(foldRunsProblems(sent, result)).toEqual([])
    }
  })

  test('so do runs with a change folded away after a named entry and after a null', () => {
    // hap1's `c d` and hap2's `b c d` each go on over 10 bp added at 3000
    const holders = [2, 4]
    const stretches = Array.from(input.stretches.bp, (_, k) => k)
    const from = stretches.map(k => holders.filter(h => h < k).length)
    const given = {
      ...input,
      foldedAway: {
        kind: 'changes' as const,
        threshold: 50,
        apart: APART_BP,
        from,
        to: stretches.map(k => from[k]! + Number(holders.includes(k))),
        order: [0, 0],
        starts: [3000],
        skippedBp: [0],
        addedBp: [10],
      },
    }
    const sent: typeof given = JSON.parse(JSON.stringify(given))
    expect(sent.stretches.lengthOnlyBefore?.[2]).toHaveLength(2)
    expect(sent.stretches.lengthOnlyBefore?.[4]).toBeNull()
    const result = foldRuns(sent)
    expect(result.folded).toBe(true)
    expect(result).toEqual(foldRuns(given))
    expect(foldRunsProblems(sent, result)).toEqual([])
  })

  test('an entry that is neither a name nor a list of nodes is refused, naming the walk', () => {
    const entries: unknown[] = [
      7,
      false,
      {},
      { name: 'u', bp: 900 },
      ['u'],
      [null],
      [{ name: 'u' }],
      [{ bp: 900 }],
      [{ name: 'u', bp: '900' }],
      Array.from({ length: 1 }),
    ]
    for (const entry of entries) {
      const changed: RunsInput = JSON.parse(JSON.stringify(input))
      Object.assign(changed.stretches.lengthOnlyBefore!, { 1: entry })
      expect(foldRuns(changed)).toMatchObject({
        folded: false,
        reason:
          'hap1 has a stretch at 1000 whose lengthOnlyBefore is neither a name nor a list of { name, bp }',
      })
    }
  })
})

test('a departure whose own bp, or those missing, are not finite is refused', () => {
  const { nodes, tracks } = graph({ a: 1000, b: 1000 }, ['a b', 'a b'])
  const { input } = stepsToRuns(nodes, tracks, 0)
  const table = (rows: number, ownBp: number, missingBp: number): EndTable => ({
    kinds: Array.from({ length: rows }, () => 'beyond' as const),
    pos: Array.from({ length: rows }, () => 6000),
    reversed: Array.from({ length: rows }, () => 0),
    ownBp: Array.from({ length: rows }, () => ownBp),
    missingBp: Array.from({ length: rows }, () => missingBp),
  })
  const nowhere = (rows: number): EndTable => ({
    ...table(rows, 0, 0),
    kinds: Array.from({ length: rows }, () => 'nowhere' as const),
  })
  const both = (ownBp: number, missingBp: number) => {
    const ends = (rows: number) => ({
      before: nowhere(rows),
      after: table(rows, ownBp, missingBp),
    })
    return [
      foldGraph(nodes, tracks, { ends: ends(2) }),
      foldRuns({ ...input, ends: ends(1) }),
    ]
  }
  for (const [ownBp, missingBp] of [
    [Infinity, 0],
    [Infinity, Infinity],
    [Number.NaN, 0],
    [600, Infinity],
    [600, Number.NaN],
  ] as const) {
    for (const result of both(ownBp, missingBp)) {
      expect(result).toMatchObject({
        folded: false,
        reason:
          'ends.after gives hap1 a departure without a finite position and own bp',
      })
    }
  }
  for (const result of both(600, 600)) {
    expect(result.folded).toBe(true)
  }
})
