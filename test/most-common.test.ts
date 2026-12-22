import { describe, expect, test } from 'vitest'

import { foldGraph, mostCommonTracks } from '../src/index.ts'
import { nodeName, nodesOf } from './helpers.ts'
import { randomCases } from './random-cases.ts'

import type { FoldResult, InputTrack } from '../src/index.ts'

const nodes = nodesOf({ a: 500, b: 100, c: 500, d: 100, e: 500, x: 200 })

function common(walks: Omit<InputTrack, 'name'>[], most?: number) {
  const tracks = walks.map((walk, i) => ({ name: `w${i}`, ...walk }))
  const fold = foldGraph(nodes, tracks)
  if (!fold.folded) {
    throw new Error(fold.reason)
  }
  return mostCommonTracks(fold, tracks, most)
}

const reference = { sequence: ['a', 'b', 'c', 'd', 'e'] }
const noB = { sequence: ['a', 'c', 'd', 'e'] }
const noD = { sequence: ['a', 'b', 'c', 'e'] }
const withX = { sequence: ['a', 'b', 'c', 'x', 'd', 'e'] }

describe('mostCommonTracks', () => {
  test('keeps the reference and the most carried tracks, with the nodes and branches they take', () => {
    const shown = common(
      [reference, { ...noB, count: 2 }, withX, { ...noD, count: 5 }],
      2,
    )
    expect(shown.tracks.map(t => [t.id, t.haplotypes])).toEqual([
      [0, 1],
      [3, 5],
      [1, 2],
    ])
    expect(shown.branches.map(b => b.kind)).toEqual(['deletion', 'deletion'])
    expect(shown.nodes.every(n => n.kind === 'reference')).toBe(true)
    expect(shown.hidden).toEqual({ tracks: 1, haplotypes: 1, branches: 1 })
    expect(shown.label).toBe(
      'the reference and the 2 most common of 3 other walks: 7 of 8 haplotypes; 1 of 3 changes not shown',
    )
  })

  test('says so where it hides nothing', () => {
    expect(common([reference, noB, noD])).toMatchObject({
      hidden: { tracks: 0, haplotypes: 0, branches: 0 },
      label: 'the reference and all 2 other walks: 2 haplotypes',
    })
  })

  test('counts a haplotype with one walk drawn and one hidden as hidden', () => {
    const shown = common(
      [
        reference,
        { ...noB, haplotype: 'x' },
        { ...noB, haplotype: 'y' },
        { ...noD, haplotype: 'x' },
      ],
      1,
    )
    expect(shown.hidden).toEqual({ tracks: 1, haplotypes: 1, branches: 1 })
    expect(shown.label).toContain('1 of 2 haplotypes')
  })

  test('counts no hidden walk of the reference haplotype', () => {
    const shown = common(
      [
        { ...reference, haplotype: 'ref' },
        { ...noB, count: 2 },
        { ...noD, haplotype: 'ref' },
      ],
      1,
    )
    expect(shown.hidden).toEqual({ tracks: 1, haplotypes: 0, branches: 1 })
  })

  test('says the reference is drawn alone, with the haplotypes that walk as it does', () => {
    expect(common([{ ...reference, count: 5 }]).label).toBe(
      'the reference alone: 4 haplotypes',
    )
    expect(common([{ ...reference, count: 5 }, noB], 0).label).toBe(
      'the reference alone: 4 of 5 haplotypes; 1 of 1 change not shown',
    )
  })

  test('keeps a node a branch lists and no track steps, as the copy of reference a boxed inversion jumps', () => {
    const boxed = nodesOf({ a: 50, b: 1160, c: 48, d: 53, e: 9, f: 6, g: 44 })
    const tracks = ['a b c d e f g', 'd e f g -c -a'].map((walk, i) => ({
      name: `w${i}`,
      sequence: walk.split(' '),
    }))
    const fold = foldGraph(boxed, tracks, { threshold: 300, inversions: 'box' })
    if (!fold.folded) {
      throw new Error(fold.reason)
    }
    expect(fold.branches.flatMap(b => b.nodes)).toContain('inv:b')
    expect(mostCommonTracks(fold, tracks).nodes).toEqual(fold.nodes)
  })

  test('refuses a number of tracks that is none', () => {
    expect(() => common([reference, noB], -1)).toThrow('most')
    expect(() => common([reference, noB], 1.5)).toThrow('most')
  })

  test('steps no node it leaves out, over 60 seeds of random graphs', () => {
    let cut = 0
    const wrong: string[] = []
    for (let seed = 1; seed <= 60; seed++) {
      for (const { name, fold, read } of randomCases(seed)) {
        const result = fold() as FoldResult
        if (result.folded && result.walks.length === read.tracks.length) {
          const { nodes, tracks, branches, hidden } = mostCommonTracks(
            result,
            read.tracks,
            2,
          )
          const held = new Set(nodes.map(n => n.name))
          const named = [
            ...tracks.flatMap(t => t.sequence.map(nodeName)),
            ...branches.flatMap(b => [
              ...b.nodes,
              ...[b.from, b.to].filter(end => end !== undefined),
            ]),
          ]
          wrong.push(
            ...named
              .filter(node => !held.has(node))
              .map(node => `${name}: ${node} is left out`),
          )
          if (hidden.haplotypes < 0) {
            wrong.push(`${name}: ${hidden.haplotypes} haplotypes hidden`)
          }
          cut += hidden.tracks
        }
      }
    }
    expect(wrong).toEqual([])
    expect(cut).toBeGreaterThan(100)
  })
})
