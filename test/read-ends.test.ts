import { describe, expect, test } from 'vitest'

import { settle } from '../src/chain.ts'
import { foldGraph, foldProblems } from '../src/index.ts'
import { branchNodes, nodeName, nodesOf } from './helpers.ts'

import type { EndKind, InputTrack, WalkEnds } from '../src/index.ts'

const ends = (
  rows: { kind: EndKind; pos?: number; reversed?: boolean; ownBp?: number }[][],
): WalkEnds => {
  const table = (side: 0 | 1) => ({
    kinds: rows.map(row => row[side]!.kind),
    pos: rows.map(row => row[side]!.pos ?? Number.NaN),
    reversed: rows.map(row => Number(row[side]!.reversed ?? false)),
    ownBp: rows.map(row => row[side]!.ownBp ?? 0),
    missingBp: rows.map(() => 0),
  })
  return { before: table(0), after: table(1) }
}

const edge = { kind: 'edge' as const }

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

  test('is stated for each of two carriers that leave out different reference, as they are two nodes', () => {
    const fold = foldGraph(
      nodes,
      [
        reference,
        { name: 'h1', sequence: ['a', 'x', 'c'] },
        { name: 'h2', sequence: ['a', 'z', 'b', 'c'] },
      ],
      { threshold: 1000, cluster: true },
    )
    expect(branchNodes(fold).map(node => node.replaces)).toEqual([
      { refStart: 20_767_157, refEnd: 20_767_325 },
      { refStart: 20_767_157, refEnd: 20_767_157 },
    ])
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
          [edge, { kind: 'beyond', pos: 13_000, ownBp: 2040 }],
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

  test('is kept at the end of a piece that goes on along the reference past the read, which cannot tell how far its run goes (A)', () => {
    const narrow = read(5, 'beyond')
    expect(narrow.problems).toEqual([])
    expect(narrow.route.join(' ')).toMatch(/r2.*r2/)
  })

  test('is dropped between two runs of a wider read (A wide)', () => {
    const wide = read(9, 'edge')
    expect(wide.problems).toEqual([])
    expect(wide.route.join(' ')).not.toMatch(/r2.*r2/)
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

describe('a branch node between two reference stretches under the threshold', () => {
  const nodes = nodesOf({ a: 100, b: 10, c: 10, d: 100, x: 200, y: 60 })
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: ['a', 'b', 'c', 'd'] },
    { name: 'h1', sequence: ['a', 'x', 'd'] },
    { name: 'h2', sequence: ['a', 'b', 'y', 'c', 'd'] },
  ]
  const fold = foldGraph(nodes, tracks, { threshold: 50 })

  test('leaves the reference where its walk leaves it and rejoins it where its walk rejoins it', () => {
    const route = fold.tracks[fold.walks[1]!.track]!.sequence
    expect(route).toEqual(['a', 'ins:a:200:d', 'd'])
    const branch = branchNodes(fold).find(node => node.name === route[1])
    expect(branch?.replaces).toEqual({ refStart: 100, refEnd: 120 })
    expect(branch?.site).toEqual({ leaves: 100, rejoins: 120 })
  })

  test('is stepped to and from by walks with a base on both sides of each step, as foldProblems holds', () => {
    expect(foldProblems(nodes, tracks, fold)).toEqual([])
  })
})

// a walk that comes into a read reversed over its last 600 bp, read narrow (a
// to c, the piece starting -c and departing to -d past the read) and wide (a
// to e, the walk starting -e -d -c)
describe('a run under the threshold at the edge of a read where the walk goes on along the reference', () => {
  const lengths = { a: 2000, b: 2000, c: 600, d: 1000, e: 1000 }
  const shared = new Set(['a', 'b', 'c'])
  const nowhere = { kind: 'nowhere' as const }
  const read = (names: string[], hap: string[], walkEnds: WalkEnds) => {
    const nodes = nodesOf(lengths).filter(node => names.includes(node.name))
    const tracks = [
      { name: 'ref', sequence: names },
      { name: 'hap', sequence: hap },
    ]
    const fold = foldGraph(nodes, tracks, { threshold: 1000, ends: walkEnds })
    expect(foldProblems(nodes, tracks, fold, walkEnds)).toEqual([])
    const members = fold.members
    return fold.tracks[fold.walks[1]!.track]!.sequence.flatMap(step => {
      const on = (members[step.replace('-', '')] ?? []).filter(name =>
        shared.has(name),
      )
      return on.length === 0
        ? []
        : [`${step.startsWith('-') ? '-' : ''}${on.join(',')}`]
    })
  }

  test('is drawn as the wider read draws it on the nodes both hold', () => {
    const narrow = read(
      ['a', 'b', 'c'],
      ['-c', 'a', 'b'],
      ends([
        [edge, edge],
        [{ kind: 'beyond', pos: 4600, reversed: true }, nowhere],
      ]),
    )
    const wide = read(
      ['a', 'b', 'c', 'd', 'e'],
      ['-e', '-d', '-c', 'a', 'b'],
      ends([
        [edge, edge],
        [nowhere, nowhere],
      ]),
    )
    expect(narrow).toEqual(wide)
    expect(narrow).toEqual(['-c', 'a,b'])
  })
})

// HG03942#1 at AMY1, chr1:103.73 Mb: its contig starts on the reference, walks
// 2,099 bp of it, 74,997 bp of its own and turns back over the same 2,099 bp
// against the reference, a run under a 2,500 bp threshold at an end the walk
// starts at
describe('a run under the threshold at an end the walk starts at, before a turn through its own sequence', () => {
  const nowhere = { kind: 'nowhere' as const }
  const nodes = nodesOf({ p: 5000, q: 5000, r: 300, x: 5000 })
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: ['p', 'q', 'r'] },
    { name: 'hap', sequence: ['r', 'x', '-r', '-q', '-p'] },
  ]
  const walkEnds = ends([
    [edge, edge],
    [nowhere, edge],
  ])
  const fold = (threshold: number) =>
    foldGraph(nodes, tracks, { threshold, ends: walkEnds })

  test('keeps the walk through its own sequence over the threshold, as a lower threshold draws it', () => {
    for (const threshold of [200, 1000]) {
      const folded = fold(threshold)
      expect(foldProblems(nodes, tracks, folded, walkEnds)).toEqual([])
      const route = folded.tracks[folded.walks[1]!.track]!.sequence
      const own = branchNodes(folded).filter(node =>
        route.some(step => nodeName(step) === node.name),
      )
      expect(own.map(node => node.sequenceLength)).toEqual([5000])
      expect(folded.walks[1]!.outerBp).toBe(0)
    }
  })
})

// graph-fold-end-runs-left-undrawn: the end rule keeps a short run at an end
// the walk is read to where the threshold or more of its own sequence lies
// between it and the next run, which drops of shorter runs beside it widen
describe('a run under the threshold at an end the walk starts at, beside a shorter run the fold drops', () => {
  const nowhere = { kind: 'nowhere' as const }
  const walkEnds = ends([
    [edge, edge],
    [nowhere, edge],
  ])
  const fold = (
    lengths: Record<string, number>,
    refSteps: string[],
    hap: string[],
  ) => {
    const nodes = nodesOf(lengths)
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: refSteps },
      { name: 'hap', sequence: hap },
    ]
    const folded = foldGraph(nodes, tracks, { threshold: 2500, ends: walkEnds })
    expect(foldProblems(nodes, tracks, folded, walkEnds)).toEqual([])
    const walk = folded.walks[1]!
    return {
      route: folded.tracks[walk.track]!.sequence.join(' '),
      outerBp: walk.outerBp,
      insertedBp: walk.insertedBp,
    }
  }

  test('keeps its own sequence in the fold whichever run is shorter, where the gap the drops leave holds the threshold or more of it', () => {
    const hap = ['a', 'x', '-b', 'y', 'p', 'q']
    const at = (a: number) =>
      fold(
        { a, b: 200, p: 5000, q: 5000, x: 1500, y: 1500 },
        ['a', 'b', 'p', 'q'],
        hap,
      )
    expect(at(100)).toEqual({
      route: 'a ins:a:3200:p p~q',
      outerBp: 0,
      insertedBp: 0,
    })
    expect(at(300)).toEqual(at(100))
  })

  test('draws the gap the drops leave, where no run reads reference inside it', () => {
    const hap = ['a', 'x', '-r', 'y', 'p', 'q']
    const at = (a: number) =>
      fold(
        { a, b: 200, p: 5000, q: 5000, r: 200, x: 1500, y: 1500 },
        ['a', 'b', 'p', 'q', 'r'],
        hap,
      )
    expect(at(100)).toEqual({
      route: 'a ins:a:3200:p p~r',
      outerBp: 0,
      insertedBp: 0,
    })
    expect(at(300)).toEqual(at(100))
  })
})

describe('a run under the threshold at an end the walk ends at, beside a shorter run the fold drops', () => {
  const walkEnds = ends([
    [edge, edge],
    [edge, { kind: 'nowhere' }],
  ])
  const fold = (lengths: Record<string, number>, hap: string[]) => {
    const nodes = nodesOf(lengths)
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'b', 'c', 'p', 'q'] },
      { name: 'hap', sequence: hap },
    ]
    const folded = foldGraph(nodes, tracks, { threshold: 2500, ends: walkEnds })
    expect(foldProblems(nodes, tracks, folded, walkEnds)).toEqual([])
    const walk = folded.walks[1]!
    return {
      route: folded.tracks[walk.track]!.sequence.join(' '),
      outerBp: walk.outerBp,
    }
  }

  test('comes back whichever run is shorter, where the gap the drops leave holds the threshold or more of its own sequence', () => {
    const at = (a: number) =>
      fold({ a, b: 200, c: 10, p: 5000, q: 5000, x: 1500, y: 1500 }, [
        'p',
        'q',
        'y',
        '-b',
        'x',
        'a',
      ])
    expect(at(100)).toEqual({ route: 'b~q join:q:a:3200 a', outerBp: 0 })
    expect(at(300)).toEqual(at(100))
  })
})

// a walk that reads a, -b and -c, each under the threshold, beside p q: the
// drops take -b, then a, then -c, after which both a and -b lie the threshold
// or more of the walk's own sequence from p q, and -c does not
describe('of two runs an end rule would keep once the drops are done', () => {
  const lengths = { a: 100, b: 50, c: 200, p: 5000, q: 5000 }
  const own = { x: 300, y: 1500, z: 1000 }
  const fold = (hap: string[], walkEnds: WalkEnds) => {
    const nodes = nodesOf({ ...lengths, ...own })
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'b', 'c', 'p', 'q'] },
      { name: 'hap', sequence: hap },
    ]
    const folded = foldGraph(nodes, tracks, { threshold: 2500, ends: walkEnds })
    expect(foldProblems(nodes, tracks, folded, walkEnds)).toEqual([])
    return folded.tracks[folded.walks[1]!.track]!.sequence.join(' ')
  }
  const nowhere = { kind: 'nowhere' as const }

  test('the outermost comes back at the end the walk starts at', () => {
    expect(
      fold(
        ['a', 'x', '-b', 'y', '-c', 'z', 'p', 'q'],
        ends([
          [edge, edge],
          [nowhere, edge],
        ]),
      ),
    ).toBe('a ins:a:3050:p p~q')
  })

  test('the outermost comes back at the end the walk ends at', () => {
    expect(
      fold(
        ['p', 'q', 'z', 'c', 'y', '-b', 'x', 'a'],
        ends([
          [edge, edge],
          [edge, nowhere],
        ]),
      ),
    ).toBe('b~q join:q:a:3050 a')
  })
})

describe('a walk that steps its first reference node again past the threshold of its own sequence, its two ends ones it starts and ends at', () => {
  test('draws that sequence, which the repeat trim took to the end of the walk and left out', () => {
    const nodes = nodesOf({ a: 100, p: 5000, x: 3000 })
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'p'] },
      { name: 'hap', sequence: ['a', 'x', 'a'] },
    ]
    const nowhere = { kind: 'nowhere' as const }
    const walkEnds = ends([
      [edge, edge],
      [nowhere, nowhere],
    ])
    const folded = foldGraph(nodes, tracks, { threshold: 2500, ends: walkEnds })
    expect(foldProblems(nodes, tracks, folded, walkEnds)).toEqual([])
    const walk = folded.walks[1]!
    expect(folded.tracks[walk.track]!.sequence).toEqual([
      'a',
      'join:a:a:3000',
      'a',
    ])
    expect(walk.outerBp).toBe(0)
  })
})

describe('a run a walk takes again under the threshold, its own sequence before it of the threshold or more', () => {
  // the end rule's three parts, the drop, the trim and the return of a run
  // the drops left, ask the same `read` flags, so no run comes back that the
  // trim takes again
  test('is trimmed as a repeat where the walk is not read to its ends, and the fold settles', () => {
    const nodes = nodesOf({ a: 100, p: 5000, x: 3000 })
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['a', 'p'] },
      { name: 'hap', sequence: ['a', 'x', 'a'] },
    ]
    const folded = foldGraph(nodes, tracks, { threshold: 2500 })
    expect(foldProblems(nodes, tracks, folded)).toEqual([])
    expect(folded.tracks[folded.walks[1]!.track]!.sequence).toEqual([
      'a',
      'tail:a:3100',
    ])
  })

  // the trimmed run, kept, would have been the last once the short run
  // after it went, and the end rule would keep it in place of that one
  test('is trimmed away where the walk goes on past it, and the end rule keeps the run after it', () => {
    const lengths = { t: 50, p: 5000, q: 100, x: 3000, y: 10 }
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: ['t', 'p', 'q'] },
      { name: 'hap', sequence: ['p', 'q', 'x', 'q', 'y', '-t'] },
    ]
    const walkEnds = ends([
      [edge, edge],
      [edge, { kind: 'nowhere' }],
    ])
    const folded = foldGraph(nodesOf(lengths), tracks, {
      threshold: 2500,
      ends: walkEnds,
    })
    expect(foldProblems(nodesOf(lengths), tracks, folded, walkEnds)).toEqual([])
    const walk = folded.walks[1]!
    expect(folded.tracks[walk.track]!.sequence.join(' ')).toBe(
      'p~q -join:t:-q:3110 -t',
    )
    expect(walk.outerBp).toBe(0)
  })
})

describe('the passes that drop, trim and bring back runs', () => {
  test('stop where a pass changes nothing', () => {
    expect(settle(5, n => (n > 0 ? n - 1 : undefined), 6)).toBe(0)
  })

  // two passes that undo each other, as a return of a run the trim takes
  // again would, throw once the bound is reached in place of looping on
  test('throw where they would drift on without end', () => {
    let passes = 0
    expect(() =>
      settle(
        0,
        n => {
          passes += 1
          return 1 - n
        },
        40,
      ),
    ).toThrow('the runs of a walk did not settle in 40 passes')
    expect(passes).toBe(40)
  })
})
