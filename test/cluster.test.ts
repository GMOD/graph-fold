import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { foldGraph } from '../src/index.ts'
import { clusterProblems } from './cluster-check.ts'
import { foldGraph as releasedFold } from './oracle/fold.ts'
import { randomGraph } from './random.ts'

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
  )
}

const fixtures = [
  'test/fixtures/chr15-92768150-92768700.json',
  'test/fixtures/ecoli-pggb.json',
  'data/chr1-72298000-72349000.json',
  'data/chr16-75204000-75225000.json',
  'data/chr14-34543000-34562000.json',
  'data/chr6-31970000-32050000.json',
  'data/chr1-103550000-103800000.json',
].filter(file => existsSync(file))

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
    const window: { nodes: InputNode[]; tracks: InputTrack[] } = JSON.parse(
      readFileSync(file, 'utf8'),
    )
    test.each([50, 236, 1000, 5000].map(threshold => ({ threshold })))(
      'at $threshold bp',
      options => {
        expect(problems(window.nodes, window.tracks, options)).toEqual([])
      },
      60_000,
    )
  })

  test('on 3,000 seeded random graphs', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes, tracks, options } = randomGraph(seed)
      expect([seed, problems(nodes, tracks, options)]).toEqual([seed, []])
    }
  }, 60_000)

  test('the seven-walk window, which the released rule draws a walk off reference it walks', () => {
    expect(problems(seven.nodes, seven.tracks, { threshold: 1000 })).toEqual([])
    expect(
      problems(seven.nodes, seven.tracks, { threshold: 1000 }, releasedFold),
    ).toEqual(
      expect.arrayContaining([expect.stringMatching(/^walk 1 is drawn on /)]),
    )
  })
})
