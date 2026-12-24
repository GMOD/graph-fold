import { describe, expect, test } from 'vitest'

import {
  bpLabel,
  branchGroups,
  branchLabels,
  foldGraph,
  foldProblems,
} from '../src/index.ts'
import { nodesOf } from './helpers.ts'
import { randomCases } from './random-cases.ts'

import type {
  Branch,
  FoldOptions,
  FoldResult,
  InputTrack,
} from '../src/index.ts'

function grouped(
  lengths: Record<string, number>,
  walks: (string | Omit<InputTrack, 'name'>)[],
  options: FoldOptions = { threshold: 50 },
  within?: number,
) {
  const nodes = nodesOf(lengths)
  const tracks: InputTrack[] = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    ...(typeof walk === 'string' ? { sequence: walk.split(' ') } : walk),
  }))
  const fold = foldGraph(nodes, tracks, options)
  expect(foldProblems(nodes, tracks, fold, options.ends)).toEqual([])
  return branchGroups(fold, tracks, within === undefined ? {} : { within })
}

const labels = (...given: Parameters<typeof grouped>) =>
  grouped(...given).map(group => group.label)

describe('branchGroups', () => {
  // three deletions of about 1 kb whose breakpoints lie a few bp apart
  const near = { a: 500, b: 5, c: 1000, d: 5, e: 500 }
  const deletions = ['a b c d e', 'a e', 'a e', 'a b e', 'a d e']

  test('puts deletions of near breakpoints under one label, with the range of their sizes', () => {
    const [group, ...rest] = grouped(near, deletions)
    expect(rest).toEqual([])
    expect(group?.label).toBe(
      'deletion about 1 kb (3 nearby alleles), 4 haplotypes',
    )
    expect(group?.branches.map(b => b.haplotypes)).toEqual([2, 1, 1])
    expect(group).toMatchObject({ alleles: 3, haplotypes: 4 })
  })

  test('takes breakpoints up to `within` bp apart', () => {
    expect(labels(near, deletions, undefined, 4)).toEqual([
      'deletion 1 kb, 1 haplotype',
      'deletion 1 kb, 2 haplotypes',
      'deletion 1 kb, 1 haplotype',
    ])
    expect(labels(near, deletions, undefined, 5)).toHaveLength(1)
  })

  test('keeps insertions at one base apart where their sizes are not near', () => {
    expect(
      labels({ a: 500, x: 60, y: 1800, z: 1700, e: 500 }, [
        'a e',
        'a x e',
        'a y e',
        'a y e',
        'a z e',
      ]),
    ).toEqual([
      'insertion 60 bp, 1 haplotype',
      'insertion 1.7 kb to 1.8 kb (2 nearby alleles), 3 haplotypes',
    ])
  })

  test('gives the ranges of both sizes of a replacement, and never puts one with an insertion', () => {
    expect(
      labels({ a: 500, b: 10, c: 10, x: 1000, y: 1040, e: 500 }, [
        'a b c e',
        'a x e',
        'a x e',
        'a y c e',
        'a b c x e',
      ]),
    ).toEqual([
      'about 1 kb in place of 10 bp to 20 bp (2 nearby alleles), 3 haplotypes',
      'insertion 1 kb, 1 haplotype',
    ])
  })

  test('sizes a replacement by what it inserts, where what it deletes is longer', () => {
    expect(
      labels({ a: 500, b: 400, x: 300, y: 320, e: 500 }, [
        'a b e',
        'a x e',
        'a y e',
      ]),
    ).toEqual([
      '300 bp to 320 bp in place of 400 bp (2 nearby alleles), 2 haplotypes',
    ])
  })

  test('measures each branch against the most carried, so a row of near sites is not one group', () => {
    const row = { a: 500, b: 40, c: 40, d: 1000, e: 500 }
    expect(
      grouped(row, ['a b c d e', 'a e', 'a e', 'a b e', 'a b c e']).map(g =>
        g.branches.map(b => b.refStart),
      ),
    ).toEqual([[500, 540], [580]])
  })

  test('counts a haplotype of two walks in a group once', () => {
    const [group] = grouped(near, [
      'a b c d e',
      { sequence: ['a', 'e'], haplotype: 'x' },
      { sequence: ['a', 'b', 'e'], haplotype: 'x' },
    ])
    expect(group).toMatchObject({ alleles: 2, haplotypes: 1 })
  })

  test('counts carriers among the haplotypes that cross any of its sites, where some do not', () => {
    expect(labels(near, [...deletions, 'a b c d e', 'a'])).toContain(
      'deletion about 1 kb (3 nearby alleles), 4 of 5 spanning haplotypes',
    )
  })

  test('gives walk ends the range of their places', () => {
    expect(labels({ a: 500, b: 10, c: 500 }, ['a b c', 'a', 'a b'])).toEqual([
      'walk end at 501 to 511 (2 nearby places), 2 haplotypes',
    ])
  })

  test('keeps a departure apart from one whose far end is elsewhere', () => {
    const departing = (far: number) => ({
      threshold: 50,
      ends: {
        before: {
          kinds: ['edge', 'edge', 'edge'] as const,
          pos: [0, 0, 0],
          reversed: [0, 0, 0],
          ownBp: [0, 0, 0],
          missingBp: [0, 0, 0],
        },
        after: {
          kinds: ['edge', 'beyond', 'beyond'] as const,
          pos: [1000, 5000, far],
          reversed: [0, 0, 0],
          ownBp: [0, 100, 100],
          missingBp: [0, 0, 0],
        },
      },
    })
    const walks = ['a b', 'a x', 'a y']
    const lengths = { a: 500, b: 500, x: 100, y: 100 }
    expect(labels(lengths, walks, departing(9000))).toHaveLength(2)
    expect(labels(lengths, walks, departing(5020))).toHaveLength(1)
  })

  test('is empty for a window the fold refused, and refuses a distance that is none', () => {
    expect(branchGroups(foldGraph([], []), [])).toEqual([])
    expect(() => grouped(near, deletions, undefined, -1)).toThrow('within')
    expect(() => grouped(near, deletions, undefined, Number.NaN)).toThrow(
      'within',
    )
  })

  test('holds each branch of 60 seeds of random graphs once, and counts one alone as the fold does', () => {
    let several = 0
    const wrong: string[] = []
    for (let seed = 1; seed <= 60; seed++) {
      for (const { name, fold, read } of randomCases(seed)) {
        const result = fold() as FoldResult
        if (result.folded && result.walks.length === read.tracks.length) {
          const groups = branchGroups(result, read.tracks)
          const alone = branchLabels(result, read.tracks)
          const held = groups.flatMap(g => g.branches)
          if (
            held.length !== result.branches.length ||
            result.branches.some(b => !held.includes(b))
          ) {
            wrong.push(`${name}: not each branch once`)
          }
          for (const { branches, haplotypes, label } of groups) {
            const each = branches.map(b => b.haplotypes)
            const sum = each.reduce((a, b) => a + b, 0)
            if (haplotypes < Math.max(...each) || haplotypes > sum) {
              wrong.push(`${name}: ${label} of branches of ${each.join(', ')}`)
            }
            if (branches.length > 1) {
              several++
              const [{ insertedBp, deletedBp }] = branches as [Branch]
              const own = branches.flatMap(b =>
                b.cluster
                  ? [b.cluster.minLength, b.cluster.maxLength]
                  : [b.insertedBp],
              )
              const ends = [Math.min(...own), Math.max(...own)].map(bpLabel)
              if (
                insertedBp > 0 &&
                deletedBp > 0 &&
                !ends.every(end =>
                  label.split(' in place of ')[0]!.includes(end),
                )
              ) {
                wrong.push(`${name}: ${label} inserts ${ends.join(' to ')}`)
              }
            } else if (label !== alone[result.branches.indexOf(branches[0]!)]) {
              wrong.push(`${name}: ${label} is not the branch's own label`)
            }
          }
        }
      }
    }
    expect(wrong).toEqual([])
    expect(several).toBeGreaterThan(100)
  })
})
