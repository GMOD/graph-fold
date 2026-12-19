import { describe, expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'
import { nodesOf } from './helpers.ts'
import { randomCases, seeds } from './random-cases.ts'
import { walkersWrong } from './walkers.ts'

import type { FoldResult, InputTrack, PassedNode } from '../src/index.ts'

describe('a walk is among the walkers of every reference node it reads and of no other', () => {
  const lengths = { a: 1000, b: 1000, c: 100, d: 1000 }
  const fold = (
    sizes: Record<string, number>,
    walks: string[],
    threshold: number,
  ) => {
    const nodes = nodesOf(sizes)
    const tracks: InputTrack[] = walks.map((walk, i) => ({
      name: i === 0 ? 'ref' : `h${i}`,
      sequence: walk.split(' '),
    }))
    const result = foldGraph(nodes, tracks, { threshold })
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    return {
      result,
      wrong: walkersWrong(result, { nodes, tracks, reference: 0 }),
    }
  }

  // the walk's route and its bp are those it has without the read: the read
  // is in `passedNodes`, not a step of its track
  test('where it reads one backwards between two runs it keeps', () => {
    const { result, wrong } = fold(lengths, ['a b c d', 'a -b -c d'], 200)
    expect(wrong).toEqual([])
    expect(result.tracks[1]!.sequence).toEqual(['a', '-b', 'd'])
    expect(result.walks[1]).toMatchObject({
      foldedBp: 3000,
      skippedBp: 0,
      passedNodes: [{ node: 'c', passedBp: 100, reversedBp: 100 }],
    })
  })

  test('where it reads one past where it ends', () => {
    const { result, wrong } = fold(
      { ...lengths, e: 100, g: 1000, x: 500 },
      ['a b c d e g', 'a -e d', 'a b c d x g'],
      200,
    )
    expect(wrong).toEqual([])
    expect(result.tracks[1]!.sequence).toEqual(['a', 'd'])
    expect(result.walks[1]).toMatchObject({
      skippedBp: 0,
      passedNodes: [{ node: 'e', passedBp: 100, reversedBp: 100 }],
    })
  })

  // the inversion of b is boxed, so h1's track steps b's inverted copy, inv:b
  test('foldProblems finds a passed node that is no reference node, that its track steps, or that it passes none or more of than it holds', () => {
    const nodes = nodesOf(lengths)
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'b', 'c', 'd'] },
      { name: 'h1', sequence: ['a', '-b', '-c', 'd'] },
    ]
    const result = foldGraph(nodes, tracks, {
      threshold: 200,
      inversions: 'box',
    })
    expect(result.tracks[1]!.sequence).toEqual(['a', 'inv:b', 'd'])
    expect(foldProblems(nodes, tracks, result)).toEqual([])
    const passing = (passedNodes: PassedNode[]) => ({
      ...result,
      walks: result.walks.map((walk, w) =>
        w === 1 ? { ...walk, passedNodes } : walk,
      ),
    })
    expect(
      foldProblems(
        nodes,
        tracks,
        passing([
          { node: 'e', passedBp: 10, reversedBp: 0 },
          { node: 'inv:b', passedBp: 10, reversedBp: 0 },
          { node: 'b', passedBp: 100, reversedBp: 100 },
          { node: 'c', passedBp: 0, reversedBp: 0 },
          { node: 'c', passedBp: 101, reversedBp: 0 },
          { node: 'c', passedBp: 50, reversedBp: 60 },
          { node: 'c', passedBp: 50, reversedBp: -1 },
        ]),
      ),
    ).toEqual([
      'h1 passes 10 bp of e with no step on it, 0 of them reversed',
      'h1 passes 10 bp of inv:b with no step on it, 0 of them reversed',
      'h1 passes 100 bp of b with no step on it, 100 of them reversed',
      'h1 passes 0 bp of c with no step on it, 0 of them reversed',
      'h1 passes 101 bp of c with no step on it, 0 of them reversed',
      'h1 passes 50 bp of c with no step on it, 60 of them reversed',
      'h1 passes 50 bp of c with no step on it, -1 of them reversed',
    ])
  })

  // reference a s t z, the walk reads t and s back to front with 400 bp of its
  // own between them: the detour the fold draws for it holds 570 bp, over the
  // threshold of 500, and the walk still reads the 170 bp of s~t it jumps
  test('where it reads one back to front inside a detour it draws', () => {
    const { result, wrong } = fold(
      { a: 1000, s: 160, t: 10, z: 1000, x: 400 },
      ['a s t z', 'a -t x -s z'],
      500,
    )
    expect(wrong).toEqual([])
    expect(result.tracks[1]!.sequence).toEqual(['a', 'ins:a:570:z', 'z'])
    expect(result.walks[1]!.passedNodes).toEqual([
      { node: 's~t', passedBp: 170, reversedBp: 170 },
    ])
  })

  // reference a m b n c, the walk reads only b, back to front, between 800 bp
  // of its own on each side: the fold draws one detour of the threshold or
  // more, which the read of b does not split
  test('where it reads 10 bp back to front inside a detour of the threshold or more', () => {
    const { result, wrong } = fold(
      { a: 1000, m: 600, b: 10, n: 600, c: 1000, x: 800, y: 800 },
      ['a m b n c', 'a x -b y c'],
      1000,
    )
    expect(wrong).toEqual([])
    expect(
      result.branches.map(({ refStart, refEnd, insertedBp, deletedBp }) => ({
        refStart,
        refEnd,
        insertedBp,
        deletedBp,
      })),
    ).toEqual([
      { refStart: 1000, refEnd: 2210, insertedBp: 1610, deletedBp: 1210 },
    ])
    expect(result.walks[1]!.passedNodes).toEqual([
      { node: 'm~n', passedBp: 10, reversedBp: 10 },
    ])
  })

  test('where another walk splits the node it reads from one it walks', () => {
    const { wrong } = fold(
      { a: 1000, b: 1000, c: 100, e: 50, f: 100, d: 1000 },
      ['a b c e f d', 'a -c d', 'a b f e d', 'f'],
      200,
    )
    expect(wrong).toEqual([])
  })

  test(`on the ${seeds.toLocaleString('en')} seeds of the random golden corpus`, () => {
    const wrong: string[] = []
    let read = 0
    for (let seed = 1; seed <= seeds; seed++) {
      for (const { name, read: input, fold: folded } of randomCases(seed)) {
        const result = folded() as FoldResult
        read += result.walks.length
        for (const miss of walkersWrong(result, input)) {
          wrong.push(`${name}: ${miss}`)
        }
      }
    }
    const missed = wrong.filter(text => text.includes('is not among'))
    const extra = wrong.filter(text => text.includes('reads none'))
    expect(read).toBeGreaterThan(50_000)
    expect({
      missed: missed.length,
      extra: extra.length,
      first: [...missed.slice(0, 5), ...extra.slice(0, 5)],
    }).toEqual({ missed: 0, extra: 0, first: [] })
  }, 120_000)
})
