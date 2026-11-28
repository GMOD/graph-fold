import { describe, expect, test } from 'vitest'

import { foldGraph } from '../src/index.ts'
import { clusterProblems } from './cluster-check.ts'
import { foldGraph as releasedFold } from './oracle/fold.ts'
import { randomGraph } from './random.ts'
import { readWindow, windowFiles } from './windows.ts'

import type { FoldOptions, InputNode, InputTrack } from '../src/index.ts'

function problems(
  nodes: InputNode[],
  tracks: InputTrack[],
  options: FoldOptions,
  fold: (
    n: InputNode[],
    t: InputTrack[],
    o: FoldOptions,
  ) => Parameters<typeof clusterProblems>[1] = foldGraph,
) {
  const threshold = options.threshold ?? 50
  return clusterProblems(
    foldGraph(nodes, tracks, { ...options, cluster: false }),
    fold(nodes, tracks, { ...options, cluster: true }),
    tracks.length,
    threshold,
    options.openSites,
  )
}

const fixtures = windowFiles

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

  test('the seven-walk window, which the released rule draws a walk off reference it walks', () => {
    expect(problems(seven.nodes, seven.tracks, { threshold: 1000 })).toEqual([])
    expect(
      problems(seven.nodes, seven.tracks, { threshold: 1000 }, releasedFold),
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
