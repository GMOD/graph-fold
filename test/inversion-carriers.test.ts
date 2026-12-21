import { describe, expect, test } from 'vitest'

import { branchLabels, foldGraph, foldProblems } from '../src/index.ts'
import { nodesOf } from './helpers.ts'

import type { EndKind, FoldOptions, WalkEnds } from '../src/index.ts'

function fold(
  lengths: Record<string, number>,
  walks: string[],
  options: FoldOptions = { threshold: 1000 },
) {
  const nodes = nodesOf(lengths)
  const tracks = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    sequence: walk.split(' '),
  }))
  const result = foldGraph(nodes, tracks, options)
  expect(foldProblems(nodes, tracks, result, options.ends)).toEqual([])
  if (!result.folded) {
    throw new Error(result.reason)
  }
  return {
    result,
    labels: branchLabels(result, tracks),
    inversions: result.branches
      .filter(branch => branch.form === 'inversion')
      .map(({ haplotypes, open, tracks: on }) => ({
        haplotypes,
        open: open === true,
        tracks: on,
      })),
  }
}

// `kinds` per walk before its first step and after its last, no end holding or
// lacking any bp
function endsOf(before: EndKind[], after: EndKind[]): WalkEnds {
  const table = (kinds: EndKind[]) => {
    const none = kinds.map(() => 0)
    return { kinds, pos: none, reversed: none, ownBp: none, missingBp: none }
  }
  return { before: table(before), after: table(after) }
}

describe('the walks that carry one inversion', () => {
  const lengths = { a0: 600, a: 600, b: 3000, c: 2000 }

  test('are one branch where some read less than the threshold beside it, past both its breakpoints', () => {
    const { inversions, labels } = fold(lengths, [
      'a0 a b c',
      'a0 a -b c',
      'a -b c',
      'a0 a b c',
    ])
    expect(inversions).toEqual([{ haplotypes: 2, open: false, tracks: [1] }])
    expect(labels).toEqual(['inversion 3 kb, 2 haplotypes'])
  })

  test('are one open branch where every one reads less than the threshold beside it', () => {
    const { inversions, labels } = fold(lengths, ['a0 a b c', 'a -b c'])
    expect(inversions).toEqual([{ haplotypes: 1, open: true, tracks: [1] }])
    expect(labels).toEqual([
      'inversion 3 kb, continues past the window, 1 haplotype',
    ])
  })

  test('are apart, in an open branch, where they stop at a breakpoint and read nothing past it', () => {
    const { inversions } = fold({ ...lengths, a: 6000 }, [
      'a0 a b c',
      'a0 a -b c',
      'a0 a -b',
    ])
    expect(inversions).toEqual([
      { haplotypes: 1, open: false, tracks: [1] },
      { haplotypes: 1, open: true, tracks: [2] },
    ])
  })

  test('are one branch where the short stretch one reads beside it is dropped, as its contig departs whole there', () => {
    const { inversions } = fold(
      { ...lengths, c: 9000 },
      ['a0 a b c', 'a0 a -b c', 'a -b c'],
      {
        threshold: 1000,
        ends: endsOf(['edge', 'edge', 'elsewhere'], ['edge', 'edge', 'edge']),
      },
    )
    expect(
      inversions.map(({ haplotypes, open }) => ({ haplotypes, open })),
    ).toEqual([{ haplotypes: 2, open: false }])
  })
})

describe('a track', () => {
  test('holds walks that carry the same branches, so a branch counts every haplotype of its tracks', () => {
    const { result, inversions } = fold(
      { a: 6000, b: 3000 },
      ['a b', 'a -b', 'a -b'],
      {
        threshold: 1000,
        ends: endsOf(['edge', 'edge', 'edge'], ['edge', 'nowhere', 'edge']),
      },
    )
    expect(inversions).toEqual([
      { haplotypes: 1, open: false, tracks: [1] },
      { haplotypes: 1, open: true, tracks: [2] },
    ])
    expect(result.tracks.map(track => track.haplotypes)).toEqual([1, 1, 1])
  })

  test('is apart from one of the same steps that carries no inversion', () => {
    const { result } = fold(
      { a: 200, b: 200, c: 300 },
      ['a b c', 'a b -c', 'b -c'],
      { threshold: 250 },
    )
    for (const branch of result.branches) {
      expect(branch.haplotypes).toBe(
        branch.tracks.reduce((n, id) => n + result.tracks[id]!.haplotypes, 0),
      )
    }
  })
})
