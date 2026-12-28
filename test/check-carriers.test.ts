import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'
import { nodesOf } from './helpers.ts'

import type { Branch, Folded, InputTrack } from '../src/index.ts'

const lengths = { a: 100, b: 100, c: 100, d: 100, x: 80, y: 30 }

function folded(walks: string[], extra: Record<string, number> = {}) {
  const nodes = nodesOf({ ...lengths, ...extra })
  const tracks: InputTrack[] = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    sequence: walk.split(' '),
  }))
  const result = foldGraph(nodes, tracks, { threshold: 50 })
  if (!result.folded) {
    throw new Error(result.reason)
  }
  const problems = (changed: Folded) => foldProblems(nodes, tracks, changed)
  expect(problems(result)).toEqual([])
  return {
    result,
    without: (form: Branch['form']) =>
      problems({
        ...result,
        branches: result.branches.filter(branch => branch.form !== form),
      }),
    // the problems where each branch of `form` has the fields `change` gives
    changed: (form: Branch['form'], change: Partial<Branch>) =>
      problems({
        ...result,
        branches: result.branches.map(branch =>
          branch.form === form ? { ...branch, ...change } : branch,
        ),
      }),
    problems,
  }
}

describe('foldProblems finds', () => {
  test('an inversion no branch lists', () => {
    const { without } = folded(['a b c d', 'a -c -b d'])
    expect(without('inversion')).toEqual([
      'hap1 turns over b~c, which no inversion it carries lists',
    ])
  })

  test('an inversion on a track that does not turn there', () => {
    const { changed } = folded(['a b c d', 'a -c -b d', 'a x b c d'])
    expect(changed('inversion', { tracks: [1, 2], haplotypes: 2 })).toEqual([
      'the inversion at 100-300 is on hap2, which does not turn there',
    ])
  })

  test('a deletion no branch the track carries reports, though another does', () => {
    const { changed } = folded(['a b c d', 'a d', 'a d x'])
    expect(changed('detour', { tracks: [1], haplotypes: 1 })).toEqual([
      'hap2 jumps from a to d, which no branch it carries reports',
    ])
  })

  test('a deletion on a track that does not jump it', () => {
    const { changed } = folded(['a b c d', 'a d', 'a b c d'])
    expect(changed('detour', { tracks: [1, 2], haplotypes: 2 })).toEqual([
      'the detour at 100-300 is on hap2, which does not jump it',
    ])
  })

  test('a count of haplotypes that is not that of its tracks, over or under', () => {
    const { changed } = folded(['a b c d', 'a d', 'a d'])
    expect(changed('detour', { haplotypes: 1 })).toEqual([
      'deletion at 100 counts 1 haplotypes and its tracks hold 2',
    ])
  })

  test('an insertion of another length than its node', () => {
    const { changed } = folded(['a b', 'a x b'])
    expect(changed('detour', { insertedBp: 1 })).toEqual([
      'the detour at 100-100 inserts 1 bp and its node ins:a:80 is 80 bp',
    ])
  })

  test('a junction its walks cross elsewhere, or hold other sequence at', () => {
    const { result, changed, problems } = folded(
      ['a b c d', 'a x -c', 'a y -c', 'a x -d'],
      { x: 300, y: 310 },
    )
    expect(changed('junction', { refStart: 200, refEnd: 200 })).toEqual(
      expect.arrayContaining([
        'the junction join:a:-c:300 is at 200-200, and its walks cross it at 100',
      ]),
    )
    expect(changed('junction', { insertedBp: 290 })).toEqual(
      expect.arrayContaining([
        'the junction join:a:-c:300 lists 290 bp on 1, and its walks hold 300 bp on 1',
      ]),
    )
    const merged = (step: string) =>
      step.replace('join:a:-d:300', 'join:a:-c:300')
    expect(
      problems({
        ...result,
        tracks: result.tracks.map(track => ({
          ...track,
          sequence: track.sequence.map(merged),
        })),
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^the junction join:a:-c:300 is crossed from /),
      ]),
    )
    const hap2 = result.walks[2]!
    expect(
      problems({
        ...result,
        walks: result.walks.map(walk =>
          walk === hap2 ? { ...walk, track: result.walks[1]!.track } : walk,
        ),
      }),
    ).toEqual(
      expect.arrayContaining([
        'hap2 is drawn with 300 bp on the junction join:a:-c:300, and has 310 there',
      ]),
    )
  })

  test('a repeat no branch lists, and copies that are not the passes the track makes', () => {
    const { result, without, changed } = folded(['a b c', 'a b b c'])
    expect(without('repeat')).toEqual([
      'hap1 passes b more than once, which no repeat it carries lists',
    ])
    const [repeat] = result.branches.filter(branch => branch.form === 'repeat')
    expect(
      changed('repeat', {
        copies: repeat!.copies!.map(copy => ({ ...copy, passes: 3 })),
      }),
    ).toEqual([
      'the repeat at 100-200 has no copies of the 2 passes hap1 makes of b, 0 of them reversed',
    ])
  })

  test('a site listed as merged where a branch is, and one as partly merged where none is', () => {
    const { result, problems } = folded(['a b', 'a x b', 'a y b'])
    expect(result.partlyMergedSites).toHaveLength(1)
    expect(
      problems({ ...result, mergedSites: result.partlyMergedSites ?? [] }),
    ).toEqual(['a branch is at 100-100, listed as merged'])
    expect(
      problems({
        ...result,
        partlyMergedSites: [{ leaves: 50, rejoins: 50, haplotypes: 1 }],
      }),
    ).toEqual(['no branch is at 50-50, listed as partly merged'])
  })
})

test('a departure beside a zero-length edge node is no branch at the merged site there', () => {
  const nodes = nodesOf({ a: 200, b: 0, x: 10 })
  const tracks = ['a b', 'a x b', 'a'].map(walk => ({
    sequence: walk.split(' '),
  }))
  const table = (last: 'edge' | 'beyond') => ({
    kinds: ['edge', 'edge', last] as const,
    pos: [0, 0, 200],
    reversed: [0, 0, 0],
    ownBp: [0, 0, 150],
    missingBp: [0, 0, 0],
  })
  const ends = { before: table('edge'), after: table('beyond') }
  const fold = foldGraph(nodes, tracks, { threshold: 100, ends })
  expect(foldProblems(nodes, tracks, fold, ends)).toEqual([])
})

test('a run that starts on the node the run before it ends on is not one stretch of reference turned', () => {
  // `b` is a repeat, `c` an inversion, and `a`, turned beside the repeat, is
  // under the threshold
  const nodes = nodesOf({ a: 3, b: 60, c: 500, d: 5, e: 900 })
  const tracks = [
    { name: 'ref', sequence: ['a', 'b', 'c', 'd', 'e'] },
    { name: 'hap1', sequence: ['e', '-c', '-b', '-b', '-a'] },
  ]
  const fold = foldGraph(nodes, tracks, { threshold: 50 })
  expect(fold.branches.map(b => [b.form, b.nodes])).toContainEqual([
    'inversion',
    ['c'],
  ])
  expect(foldProblems(nodes, tracks, fold)).toEqual([])
})

test.each(['walk', 'box'] as const)(
  'foldProblems finds a step between two nodes no walk has a base on both of, inversions drawn as %s',
  inversions => {
    const nodes = nodesOf(lengths)
    const tracks = ['a b c d', 'a d', 'a -c -b d'].map((walk, i) => ({
      name: i === 0 ? 'ref' : `hap${i}`,
      sequence: walk.split(' '),
    }))
    const fold = foldGraph(nodes, tracks, { threshold: 50, inversions })
    if (!fold.folded) {
      throw new Error(fold.reason)
    }
    expect(foldProblems(nodes, tracks, fold)).toEqual([])
    // the deletion's one carrier no longer reads `d`
    const step = {
      step: 1,
      node: 'd',
      insertedBp: 0,
      skippedBp: 100,
      clippedBp: 0,
      largestInsertedBp: 0,
      largestSkippedBp: 0,
    }
    const walks = fold.walks.map(walk =>
      walk.name === 'hap1' ? { ...walk, steps: [step] } : walk,
    )
    expect(foldProblems(nodes, tracks, { ...fold, walks })).toContain(
      'hap1 steps from a to d, and no walk has a base on both',
    )
  },
)
