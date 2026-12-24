import { describe, expect, test } from 'vitest'

import {
  branchLabel,
  branchLabels,
  crossingHaplotypes,
  foldGraph,
  haplotypesBesideReference,
  foldProblems,
} from '../src/index.ts'

import type { FoldOptions, InputTrack } from '../src/index.ts'

function fold(
  lengths: Record<string, number>,
  walks: (string | Omit<InputTrack, 'name'>)[],
  options: FoldOptions = { threshold: 50 },
  lengthOnly: string[] = [],
) {
  const nodes = Object.entries(lengths).map(([name, sequenceLength]) => ({
    name,
    sequenceLength,
    ...(lengthOnly.includes(name) ? { lengthOnly: true } : {}),
  }))
  const tracks: InputTrack[] = walks.map((walk, i) => ({
    name: i === 0 ? 'ref' : `hap${i}`,
    ...(typeof walk === 'string' ? { sequence: walk.split(' ') } : walk),
  }))
  const result = foldGraph(nodes, tracks, options)
  expect(foldProblems(nodes, tracks, result)).toEqual([])
  if (!result.folded) {
    throw new Error(result.reason)
  }
  return {
    result,
    crossing: crossingHaplotypes(result, tracks),
    labels: branchLabels(result, tracks),
    tracks,
  }
}

describe('the haplotypes that cross a site', () => {
  test('a deletion: those that carry it, walk the reference across it or read both sides of it, and not those that read one side', () => {
    const { crossing, labels } = fold({ a: 100, b: 1000, c: 100 }, [
      'a b c',
      'a c',
      'a b c',
      'a b',
      'b c',
    ])
    // hap1 carries it and hap2 walks the reference across it; the reference
    // itself is no haplotype it is counted of, as a VCF's AN leaves it out
    expect(crossing).toEqual([undefined, 2, undefined])
    expect(labels).toEqual([
      'walk end at 101, 1 haplotype',
      'deletion 1 kb, 1 of 2 spanning haplotypes',
      'walk end at 1,101, 1 haplotype',
    ])
  })

  test('an insertion: a walk stored back to front carries it, and one that ends before it has no data', () => {
    const { crossing, labels } = fold({ a: 100, b: 100, x: 1000 }, [
      'a b',
      'a x b',
      '-b -x -a',
      'a b',
      'a',
    ])
    expect(crossing).toEqual([3, undefined])
    expect(labels).toEqual([
      'insertion 1 kb, 2 of 3 spanning haplotypes',
      'walk end at 101, 1 haplotype',
    ])
  })

  test('an inversion: a walk wholly inside it has no data there', () => {
    const { crossing, labels } = fold(
      { a: 100, b: 100, c: 100, d: 100, e: 100 },
      ['a b c d e', 'a -d -c -b e', 'a b c d e', 'b c'],
    )
    expect(crossing).toEqual([undefined, 2, undefined])
    expect(labels).toEqual([
      'walk end at 101, 1 haplotype',
      'inversion 300 bp, 1 of 2 spanning haplotypes',
      'walk end at 301, 1 haplotype',
    ])
  })

  test('counts a track by its count and the walks of one haplotype once, as the fold counts carriers', () => {
    const { result, crossing, labels } = fold({ a: 100, b: 1000, c: 100 }, [
      'a b c',
      { sequence: ['a', 'c'], count: 4 },
      { sequence: ['a', 'b', 'c'], haplotype: 'h' },
      { sequence: ['a', 'b', 'c'], haplotype: 'h' },
      { sequence: ['a'], count: 2 },
    ])
    expect(result.haplotypes).toBe(8)
    expect(crossing).toEqual([undefined, 5])
    expect(labels).toEqual([
      'walk end at 101, 2 haplotypes',
      'deletion 1 kb, 4 of 5 spanning haplotypes',
    ])
  })

  test('says nothing of the haplotypes that cross where every haplotype does', () => {
    const { result, tracks, crossing, labels } = fold(
      { a: 100, b: 1000, c: 100 },
      ['a b c', 'a c'],
    )
    expect(crossing).toEqual([1])
    expect(haplotypesBesideReference(result, tracks)).toBe(1)
    expect(labels).toEqual(['deletion 1 kb, 1 haplotype'])
  })

  test("counts the haplotypes a reference track stands for beside the reference, as where a caller merged walks of the reference's steps into it", () => {
    const { result, tracks, crossing, labels } = fold(
      { a: 100, b: 1000, c: 100 },
      [{ sequence: ['a', 'b', 'c'], count: 3 }, 'a c', 'a'],
    )
    // two haplotypes take the reference's steps and one carries the
    // deletion; the one that reads only its left side has no data there
    expect(crossing).toEqual([undefined, 3])
    expect(haplotypesBesideReference(result, tracks)).toBe(4)
    expect(result.tracks[0]!.label).toBe('ref and 2 identical haplotypes')
    expect(labels[1]).toBe('deletion 1 kb, 1 of 3 spanning haplotypes')
  })

  test("leaves out another walk of the reference's haplotype, as a second fragment of it in the window", () => {
    const { result, tracks, crossing, labels } = fold(
      { a: 100, b: 1000, c: 100 },
      [
        { sequence: ['a', 'b', 'c'], haplotype: 'GRCh38#0' },
        { sequence: ['a', 'b', 'c'], haplotype: 'GRCh38#0' },
        { sequence: ['a', 'c'], haplotype: 'HG1#1' },
        { sequence: ['a', 'b', 'c'], haplotype: 'HG1#2' },
        { sequence: ['a'], haplotype: 'HG2#1' },
      ],
    )
    expect(crossing).toEqual([undefined, 2])
    expect(haplotypesBesideReference(result, tracks)).toBe(3)
    expect(labels[1]).toBe('deletion 1 kb, 1 of 2 spanning haplotypes')
  })

  test('leaves out the reference wherever among the tracks the fold takes it', () => {
    const { result, tracks, crossing, labels } = fold(
      { a: 100, b: 1000, c: 100 },
      ['a c', 'a b c', 'a b c'],
      { threshold: 50, reference: 1 },
    )
    expect(crossing).toEqual([2])
    expect(haplotypesBesideReference(result, tracks)).toBe(2)
    expect(labels).toEqual(['deletion 1 kb, 1 haplotype'])
  })

  test('takes no read of reference in a run the fold dropped, which may lie anywhere in the walk', () => {
    const lengths = { a: 100, b: 100, c: 100, d: 100, e: 100, f: 100, x: 500 }
    const { result, crossing } = fold(
      lengths,
      ['a b c d e f', 'a b x c d e f', 'd e -b f', 'd e f'],
      { threshold: 150 },
    )
    const insertion = result.branches.findIndex(b => b.kind === 'insertion')
    expect(crossing[insertion]).toBe(1)
  })

  test('counts the haplotypes across a length-only stretch between two reference steps', () => {
    const { result, crossing } = fold(
      { a: 100, b: 100, p: 2000 },
      ['a b', 'a p b', 'a b', 'a'],
      { threshold: 50 },
      ['p'],
    )
    const stretch = result.branches.findIndex(b => b.form === 'length-only')
    expect(stretch).toBeGreaterThanOrEqual(0)
    expect(crossing[stretch]).toBe(2)
  })

  test('takes a track per walk of the result, and refuses another count', () => {
    const { result } = fold({ a: 100, b: 1000, c: 100 }, ['a b c', 'a c'])
    expect(() => crossingHaplotypes(result, [])).toThrow(
      'crossingHaplotypes takes a track per walk of the result, 2, and was given 0',
    )
  })

  test('has no site for a walk end', () => {
    const { crossing, labels } = fold({ a: 100, b: 100, c: 7000 }, [
      'a b c',
      'a b',
    ])
    expect(crossing).toEqual([undefined])
    expect(labels).toEqual(['walk end at 201, 1 haplotype'])
  })
})

describe('branchLabel', () => {
  const branch = {
    kind: 'other' as const,
    form: 'detour' as const,
    insertedBp: 15_683,
    deletedBp: 6341,
    refStart: 100,
    refEnd: 6441,
    haplotypes: 1,
    tracks: [1],
    anchored: true,
    nodes: [],
  }
  test('names a replacement by its sizes, and counts its carriers among those that cross where given', () => {
    expect(branchLabel(branch)).toBe('15.7 kb in place of 6.3 kb, 1 haplotype')
    expect(branchLabel(branch, 420)).toBe(
      '15.7 kb in place of 6.3 kb, 1 of 420 spanning haplotypes',
    )
  })

  test('says where a branch continues past the window', () => {
    expect(
      branchLabel({
        ...branch,
        kind: 'inversion',
        form: 'inversion',
        insertedBp: 0,
        deletedBp: 0,
        haplotypes: 37,
        open: true,
      }),
    ).toBe('inversion 6.3 kb, continues past the window, 37 haplotypes')
  })
})
