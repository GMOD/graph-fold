import { describe, expect, test } from 'vitest'

import {
  branchGroups,
  branchLabels,
  END_KINDS,
  foldGraph,
  foldProblems,
  variationLabel,
} from '../src/index.ts'
import { flip, twinOf } from './helpers.ts'
import { seeded } from './random.ts'

import type {
  Branch,
  EndKind,
  EndTable,
  FoldOptions,
  InputNode,
  InputTrack,
} from '../src/index.ts'

interface End {
  kind: EndKind
  pos: number
  reversed?: boolean
  ownBp?: number
  missingBp?: number
}

const lengths = { a: 1000, b: 1000, c: 1000, d: 1000, x: 500, y: 5 }
const nodes: InputNode[] = Object.entries(lengths).map(
  ([name, sequenceLength]) => ({ name, sequenceLength }),
)
const reference: InputTrack = {
  name: 'ref',
  sequence: ['a', 'b', 'c', 'd'],
  indexOfFirstBase: 10_000,
}

function table(ends: (End | undefined)[]) {
  const result: EndTable = {
    kinds: ends.map(end => end?.kind ?? 'nowhere'),
    pos: ends.map(end => end?.pos ?? Number.NaN),
    reversed: ends.map(end => Number(end?.reversed ?? false)),
    ownBp: ends.map(end => end?.ownBp ?? 0),
    missingBp: ends.map(end => end?.missingBp ?? 0),
  }
  return result
}

function summary(b: Branch) {
  const open = b.open === true ? ' open' : ''
  const cluster = b.cluster ? ` cluster of ${b.cluster.members}` : ''
  return `${b.kind} (+${b.insertedBp} -${b.deletedBp}) x${b.haplotypes}${open}${cluster}`
}

function foldEnds(
  walks: { sequence: string; haplotype?: string; before?: End; after?: End }[],
  options: FoldOptions = {},
) {
  const tracks = [
    reference,
    ...walks.map((walk, i) => ({
      name: `hap${i + 1}`,
      ...(walk.haplotype !== undefined && { haplotype: walk.haplotype }),
      sequence: walk.sequence.split(' '),
    })),
  ]
  const ends = {
    before: table([undefined, ...walks.map(walk => walk.before)]),
    after: table([undefined, ...walks.map(walk => walk.after)]),
  }
  const result = foldGraph(nodes, tracks, {
    threshold: 50,
    ...options,
    ends,
  })
  expect(foldProblems(nodes, tracks, result, ends)).toEqual([])
  if (!result.folded) {
    throw new Error(result.reason)
  }
  return {
    result,
    bare: foldGraph(nodes, tracks, { threshold: 50, ...options }),
    labels: result.branches.map(summary),
    words: branchLabels(result, tracks),
    groups: branchGroups(result, tracks).map(group => group.label),
    sequences: result.tracks.map(track => track.sequence.join(' ')),
  }
}

describe('a walk that leaves the reference outside the window', () => {
  test('before it, rejoining inside it, is a deletion that continues past the window, its walk stepping a node of 0 bp where it leaves', () => {
    const { result, labels, sequences } = foldEnds([
      {
        sequence: 'c d',
        before: { kind: 'beyond', pos: 8000, ownBp: 0 },
      },
    ])
    expect(labels).toEqual(['deletion (+0 -4000) x1 open'])
    expect(result.branches[0]).toMatchObject({
      kind: 'deletion',
      insertedBp: 0,
      deletedBp: 4000,
      refStart: 10_000,
      refEnd: 12_000,
      open: true,
      beyond: 8000,
      nodes: ['open:c:left:0:8000'],
      to: 'c~d',
      anchored: true,
    })
    expect(sequences).toEqual(['a~b c~d', 'open:c:left:0:8000 c~d'])
    expect(
      result.nodes.find(node => node.name === 'open:c:left:0:8000'),
    ).toMatchObject({ kind: 'branch', sequenceLength: 0 })
  })

  test('after it, with sequence of its own, is a replacement that hangs a node of its true bp from the breakpoint', () => {
    const { result, labels, sequences } = foldEnds([
      {
        sequence: 'a b',
        after: { kind: 'beyond', pos: 15_000, ownBp: 2363 },
      },
      {
        sequence: 'a b x',
        after: { kind: 'beyond', pos: 15_000, ownBp: 2363 },
      },
    ])
    expect(labels).toEqual(['other (+2363 -3000) x2 open'])
    expect(result.branches[0]).toMatchObject({
      kind: 'other',
      insertedBp: 2363,
      deletedBp: 3000,
      refStart: 12_000,
      refEnd: 14_000,
      beyond: 15_000,
      nodes: ['open:b:right:2363:15000'],
      from: 'a~b',
      anchored: true,
    })
    expect(sequences).toEqual(['a~b c~d', 'a~b open:b:right:2363:15000'])
    expect(result.walks.slice(1).map(walk => walk.steps)).toEqual([
      [
        {
          step: 1,
          node: 'open:b:right:2363:15000',
          insertedBp: 0,
          skippedBp: 0,
          clippedBp: 2363,
          largestInsertedBp: 0,
          largestSkippedBp: 0,
        },
      ],
      [
        {
          step: 1,
          node: 'open:b:right:2363:15000',
          insertedBp: 0,
          skippedBp: 0,
          clippedBp: 1863,
          largestInsertedBp: 0,
          largestSkippedBp: 0,
        },
      ],
    ])
  })

  test('walked against the reference, in both directions', () => {
    const { result, labels, sequences } = foldEnds([
      {
        sequence: '-b -a',
        before: { kind: 'beyond', pos: 15_000, reversed: true, ownBp: 0 },
      },
      {
        sequence: '-d -c',
        after: { kind: 'beyond', pos: 9000, reversed: true, ownBp: 600 },
      },
    ])
    expect(labels).toEqual([
      'other (+600 -3000) x1 open',
      'deletion (+0 -3000) x1 open',
    ])
    expect(result.branches.map(b => [b.refStart, b.refEnd, b.beyond])).toEqual([
      [10_000, 12_000, 9000],
      [12_000, 14_000, 15_000],
    ])
    expect(sequences).toEqual([
      'a~b c~d',
      '-open:b:right:0:15000 -a~b',
      '-c~d -open:c:left:600:9000',
    ])
  })

  test('an open end walked on both strands is one node its carriers enter by one link', () => {
    const { labels, sequences } = foldEnds([
      {
        sequence: 'a b',
        before: { kind: 'beyond', pos: 8000, ownBp: 600 },
      },
      {
        sequence: '-b -a',
        after: { kind: 'beyond', pos: 8000, reversed: true, ownBp: 600 },
      },
    ])
    const links = new Set(
      sequences.slice(1).flatMap(sequence => {
        const steps = sequence.split(' ')
        return steps.slice(1).flatMap((to, i) => {
          const from = steps[i]!
          const forward = `${from} ${to}`
          const backward = `${flip(to)} ${flip(from)}`
          return from.includes('open:') || to.includes('open:')
            ? [forward < backward ? forward : backward]
            : []
        })
      }),
    )
    expect([
      labels.filter(label => label.endsWith(' open')),
      sequences.slice(1),
    ]).toEqual([
      ['other (+600 -2000) x2 open'],
      ['open:a:left:600:8000 a~b', '-a~b -open:a:left:600:8000'],
    ])
    expect([...links]).toHaveLength(1)
  })

  test('a beyond end whose far end lies past the window on the other side draws and says nothing', () => {
    const { result, labels, sequences } = foldEnds([
      { sequence: 'a b', after: { kind: 'beyond', pos: 8000, ownBp: 600 } },
      { sequence: 'c d', before: { kind: 'beyond', pos: 15_000, ownBp: 600 } },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a~b c~d', 'a~b', 'c~d'])
    expect(result.walks.slice(1).map(walk => walk.steps)).toEqual([[], []])
  })

  test('a beyond end whose far end lies inside the window draws and says nothing', () => {
    const { result, labels, sequences } = foldEnds([
      { sequence: 'c d', before: { kind: 'beyond', pos: 11_000, ownBp: 600 } },
      { sequence: 'a b', after: { kind: 'beyond', pos: 13_000, ownBp: 600 } },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a~b c~d', 'c~d', 'a~b'])
    expect(result.walks.slice(1).map(walk => walk.steps)).toEqual([[], []])
  })

  test('a far step against the walk, or on the wrong side, draws and says nothing', () => {
    const { labels, sequences } = foldEnds([
      {
        sequence: 'a b',
        after: { kind: 'beyond', pos: 15_000, reversed: true, ownBp: 0 },
      },
      {
        sequence: 'c d',
        before: { kind: 'elsewhere', pos: 15_000, ownBp: 800 },
      },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a~b c~d', 'a~b', 'c~d'])
  })

  test('alleles near in size cluster when clustering is on, and not with an allele inside the window', () => {
    const walks = [
      {
        sequence: 'a b',
        after: { kind: 'beyond' as const, pos: 15_000, ownBp: 935 },
      },
      {
        sequence: 'a b',
        after: { kind: 'beyond' as const, pos: 15_000, ownBp: 935 },
      },
      {
        sequence: 'a b',
        after: { kind: 'beyond' as const, pos: 15_000, ownBp: 927 },
      },
      {
        sequence: 'a b',
        after: { kind: 'beyond' as const, pos: 16_000, ownBp: 935 },
      },
    ]
    expect(foldEnds(walks).labels).toEqual([
      'other (+935 -3000) x2 open',
      'other (+927 -3000) x1 open',
      'other (+935 -4000) x1 open',
    ])
    const clustered = foldEnds(walks, { cluster: true })
    expect(clustered.labels).toEqual([
      'other (+935 -3000) x3 open cluster of 2',
      'other (+935 -4000) x1 open',
    ])
    expect(clustered.sequences.slice(1)).toEqual([
      'a~b open:b:right:935:15000',
      'a~b open:b:right:935:16000',
    ])
  })
})

describe('ends the fold does not draw', () => {
  const starts = (before: End) => foldEnds([{ sequence: 'c d', before }]).labels

  test('a walk with no step on the reference before its piece is said to start inside the window', () => {
    expect(starts({ kind: 'nowhere', pos: Number.NaN })).toEqual([
      'other (+0 -0) x1',
    ])
  })

  test('an end on the edge of what was read and one whose far end is inside the window say nothing', () => {
    for (const end of [
      { kind: 'edge' as const, pos: Number.NaN },
      { kind: 'elsewhere' as const, pos: 11_000 },
    ]) {
      const { result, labels, sequences } = foldEnds([
        { sequence: 'c d', before: end },
      ])
      expect(labels).toEqual([])
      expect(sequences).toEqual(['a~b c~d', 'c~d'])
      expect(result.walks[1]!.steps).toEqual([])
    }
  })

  test('an end of any kind but beyond draws no stub of the bp past it and says nothing', () => {
    for (const kind of ['edge', 'nowhere', 'elsewhere'] as const) {
      const far = kind === 'elsewhere' ? 15_000 : Number.NaN
      const { result, labels, sequences } = foldEnds([
        { sequence: 'x c d', before: { kind, pos: far, ownBp: 500 } },
        { sequence: 'a b x', after: { kind, pos: far, ownBp: 500 } },
      ])
      expect(sequences).toEqual(['a~b c~d', 'c~d', 'a~b'])
      expect(labels).toEqual(
        kind === 'nowhere' ? ['other (+0 -0) x1', 'other (+0 -0) x1'] : [],
      )
      expect(
        result.walks
          .slice(1)
          .map(walk => [walk.outerBp, walk.insertedBp, walk.steps]),
      ).toEqual([
        [500, 0, []],
        [500, 0, []],
      ])
    }
  })

  test('the two ends of one departure back on the reference 902 bp on draw no stub', () => {
    const { labels, sequences } = foldEnds([
      {
        sequence: 'a b x',
        after: { kind: 'elsewhere', pos: 12_902, ownBp: 1000 },
      },
      {
        sequence: 'x c d',
        before: { kind: 'elsewhere', pos: 12_000, ownBp: 1000 },
      },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a~b c~d', 'a~b', 'c~d'])
  })

  test('a departure under the threshold draws nothing, and its few bp in the window are left out, as the read holds only so many of them', () => {
    const { result, bare, labels, sequences } = foldEnds([
      {
        sequence: 'y a b c d',
        before: { kind: 'beyond', pos: 9995, ownBp: 5 },
      },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a~d', 'a~d'])
    expect(result.walks[1]).toMatchObject({
      insertedBp: 0,
      outerBp: 5,
      steps: [],
    })
    expect(bare.tracks.map(track => track.sequence.join(' '))).toEqual([
      'a~d',
      'lead:a:5 a~d',
    ])
  })
})

describe('what the fold reads past an end keeps its counts true', () => {
  test('walks that start at one breakpoint for different reasons are not one track', () => {
    const { result } = foldEnds([
      { sequence: 'c d', before: { kind: 'beyond', pos: 8000, ownBp: 0 } },
      { sequence: 'c d', before: { kind: 'beyond', pos: 2000, ownBp: 0 } },
      { sequence: 'c d', before: { kind: 'nowhere', pos: Number.NaN } },
    ])
    expect(result.branches).toHaveLength(3)
    for (const branch of result.branches) {
      expect(
        branch.tracks.reduce(
          (sum, id) => sum + result.tracks[id]!.haplotypes,
          0,
        ),
      ).toBe(branch.haplotypes)
    }
  })

  // chr18:20,761,246 read 2 kb, 4.1 kb and 11 kb folded away in each for one
  // thread at 1, 3 and 10 kb of context, the piece's own bp before its first
  // reference step
  test("a piece's own bp past its first and last reference steps, which the read's context sets, are not folded away", () => {
    const read = (context: number) => {
      const sized = [
        ...nodes,
        { name: 'lead', sequenceLength: context },
        { name: 'tail', sequenceLength: context },
      ]
      const tracks = [
        reference,
        { name: 'hap1', sequence: ['lead', 'c', 'y', 'd', 'tail'] },
        { name: 'hap2', sequence: ['c', 'y', 'd'] },
      ]
      const edge = { kind: 'edge' as const, pos: Number.NaN }
      const ends = {
        before: table([undefined, edge, edge]),
        after: table([
          undefined,
          { kind: 'elsewhere', pos: 20_000, ownBp: context },
          edge,
        ]),
      }
      const result = foldGraph(sized, tracks, { threshold: 50, ends })
      expect(foldProblems(sized, tracks, result, ends)).toEqual([])
      return result.folded
        ? [
            result.tracks.slice(1).map(variationLabel),
            result.walks.slice(1).map(walk => [walk.insertedBp, walk.outerBp]),
          ]
        : result.reason
    }
    const expected = [
      ['2 haplotypes, 5 bp folded away in each'],
      [
        [5, 2000],
        [5, 0],
      ],
    ]
    expect(read(1000)).toEqual(expected)
    expect(read(3000)).toEqual([
      expected[0],
      [
        [5, 6000],
        [5, 0],
      ],
    ])
    expect(read(10_000)).toEqual([
      expected[0],
      [
        [5, 20_000],
        [5, 0],
      ],
    ])
  })

  // the reviewer's case: with lead nodes the context reads, c~d held them
  test("a piece's own nodes past its first reference step are no node's members, however many the read holds", () => {
    const members = (count: number) => {
      const lead = Array.from({ length: count }, (_, i) => ({
        name: `lead${i}`,
        sequenceLength: 100,
      }))
      const sized = [
        ...Object.entries({
          a: 1000,
          b: 2000,
          c: 3000,
          d: 1000,
          e: 1000,
          x: 500,
        }).map(([name, sequenceLength]) => ({ name, sequenceLength })),
        ...lead,
      ]
      const tracks = [
        { name: 'ref', sequence: ['a', 'b', 'c', 'd', 'e'] },
        { name: 'hap1', sequence: [...lead.map(n => n.name), 'c', 'd', 'e'] },
        { name: 'hap2', sequence: ['a', 'b', 'c', 'd', 'x', 'e'] },
      ]
      const edge = { kind: 'edge' as const, pos: Number.NaN }
      const ends = {
        before: table([undefined, edge, edge]),
        after: table([undefined, edge, edge]),
      }
      const result = foldGraph(sized, tracks, { threshold: 50, ends })
      expect(foldProblems(sized, tracks, result, ends)).toEqual([])
      return [result.members['c~d'], result.walks[1]?.outerBp]
    }
    expect(members(2)).toEqual([['c', 'd'], 200])
    expect(members(9)).toEqual([['c', 'd'], 900])
  })

  test('a departure under the threshold past the read leaves its bp in the read out of the folded-away amount, whatever the context', () => {
    const read = (context: number) => {
      const sized = [
        ...nodes,
        { name: 'lead', sequenceLength: Math.min(context, 30) },
      ]
      const tracks = [
        reference,
        { name: 'hap1', sequence: ['lead', 'a', 'b', 'c', 'y', 'd'] },
        { name: 'hap2', sequence: ['a', 'b', 'c', 'y', 'd'] },
      ]
      const edge = { kind: 'edge' as const, pos: Number.NaN }
      const ends = {
        before: table([
          undefined,
          { kind: 'beyond', pos: 9990, ownBp: 30 },
          edge,
        ]),
        after: table([undefined, edge, edge]),
      }
      const result = foldGraph(sized, tracks, { threshold: 50, ends })
      expect(foldProblems(sized, tracks, result, ends)).toEqual([])
      return result.folded
        ? result.tracks.slice(1).map(variationLabel)
        : result.reason
    }
    expect(read(10)).toEqual(['2 haplotypes, 5 bp folded away in each'])
    expect(read(200)).toEqual(read(10))
  })

  test("foldProblems finds a piece's own bp past an end the fold draws nothing past counted as folded away", () => {
    const sized = [...nodes, { name: 'lead', sequenceLength: 1000 }]
    const tracks = [reference, { name: 'hap1', sequence: ['lead', 'c', 'd'] }]
    const edge = { kind: 'edge' as const, pos: Number.NaN }
    const ends = {
      before: table([undefined, edge]),
      after: table([undefined, edge]),
    }
    const result = foldGraph(sized, tracks, { threshold: 50, ends })
    const counted = result.folded
      ? {
          ...result,
          walks: result.walks.map((walk, i) =>
            i === 1
              ? {
                  ...walk,
                  insertedBp: walk.insertedBp + walk.outerBp,
                  outerBp: 0,
                }
              : walk,
          ),
        }
      : result
    expect(foldProblems(sized, tracks, result, ends)).toEqual([])
    expect(foldProblems(sized, tracks, counted, ends)).toEqual([
      'hap1 states foldedAwayBp 0/0/0 and its walks 1000/1000/1000',
      'hap1 states insertedBp 0/0/0 and its walks 1000/1000/1000',
      'hap1 steps lead, which no folded node holds',
      'hap1 has 0 bp past its first and last reference steps left out, and 1000 to 3000 bp are',
    ])
    expect(foldProblems(sized, tracks, result)).toEqual([
      'hap1 has 1000 bp past its first and last reference steps left out, and 0 to 0 bp are',
    ])
  })

  test('foldProblems finds a departure of fewer own bp than its walk holds past that end', () => {
    const tracks = [reference, { name: 'hap1', sequence: ['a', 'b', 'x'] }]
    const problems = (after: End) => {
      const ends = {
        before: table([undefined, undefined]),
        after: table([undefined, after]),
      }
      return foldProblems(
        nodes,
        tracks,
        foldGraph(nodes, tracks, { threshold: 50, ends }),
        ends,
      )
    }
    expect(problems({ kind: 'beyond', pos: 15_000, ownBp: 500 })).toEqual([])
    expect(problems({ kind: 'beyond', pos: 15_000, ownBp: 100 })).toEqual([
      'hap1 holds 500 bp of its own past its last reference step, and its departure there is 100 bp',
    ])
    expect(problems({ kind: 'elsewhere', pos: 15_000, ownBp: 100 })).toEqual([
      'hap1 holds 500 bp of its own past its last reference step, and its departure there is 100 bp',
    ])
  })

  test('foldProblems finds a departure whose own bp the file lacks more of than leaves the loaded sequence its walk holds past that end', () => {
    const problems = (after: End, lengthOnly = false) => {
      const sized = lengthOnly
        ? nodes.map(node =>
            node.name === 'x' ? { ...node, lengthOnly: true } : node,
          )
        : nodes
      const tracks = [reference, { name: 'hap1', sequence: ['a', 'b', 'x'] }]
      const ends = {
        before: table([undefined, undefined]),
        after: table([undefined, after]),
      }
      return foldProblems(
        sized,
        tracks,
        foldGraph(sized, tracks, { threshold: 50, ends }),
        ends,
      )
    }
    const leaving = (missingBp: number) => ({
      kind: 'beyond' as const,
      pos: 15_000,
      ownBp: 600,
      missingBp,
    })
    expect(problems(leaving(100))).toEqual([])
    expect(problems(leaving(600))).toEqual([
      'hap1 holds 500 bp of loaded sequence of its own past its last reference step, and its departure there is 600 bp of which the file lacks 600',
    ])
    expect(problems(leaving(101))).toEqual([
      'hap1 holds 500 bp of loaded sequence of its own past its last reference step, and its departure there is 600 bp of which the file lacks 101',
    ])
    // a length-only step may stand for the bp the file lacks
    expect(problems(leaving(600), true)).toEqual([])
  })

  test('an inversion at an end past which the walk has no step on the reference does not continue past the window', () => {
    const { labels } = foldEnds([
      { sequence: 'a b -d -c', after: { kind: 'nowhere', pos: Number.NaN } },
    ])
    expect(labels).toEqual(['inversion (+0 -0) x1'])
  })

  test('one departure read from a contig written either way is one branch', () => {
    const { labels } = foldEnds([
      { sequence: 'a b', after: { kind: 'beyond', pos: 15_000, ownBp: 0 } },
      {
        sequence: '-b -a',
        before: { kind: 'beyond', pos: 15_000, reversed: true, ownBp: 0 },
      },
    ])
    expect(labels).toEqual(['deletion (+0 -3000) x2 open'])
  })

  test('kinds may be the numbers of END_KINDS', () => {
    const tracks = [
      { name: 'ref', sequence: ['a', 'b', 'c', 'd'], indexOfFirstBase: 10_000 },
      { name: 'hap1', sequence: ['c', 'd'] },
    ]
    const row = (kind: number, pos: number) => ({
      kinds: Uint8Array.of(3, kind),
      pos: [Number.NaN, pos],
      reversed: [0, 0],
      ownBp: [0, 0],
      missingBp: [0, 0],
    })
    const result = foldGraph(nodes, tracks, {
      ends: {
        before: row(END_KINDS.indexOf('beyond'), 8000),
        after: row(3, Number.NaN),
      },
    })
    expect(result.branches.map(b => b.kind)).toEqual(['deletion'])
  })

  test('ends the fold cannot read are refused, with the reason', () => {
    const tracks = [reference, { name: 'hap1', sequence: ['c', 'd'] }]
    const reason = (before: EndTable) => {
      const result = foldGraph(nodes, tracks, {
        ends: { before, after: table([undefined, undefined]) },
      })
      return result.folded ? undefined : result.reason
    }
    expect(reason(table([undefined]))).toBe(
      'ends.before has 1 kinds for 2 walks',
    )
    expect(reason({ ...table([undefined, undefined]), kinds: [3, 9] })).toBe(
      'ends.before gives hap1 the end kind 9',
    )
    expect(
      reason(table([undefined, { kind: 'beyond', pos: Number.NaN }])),
    ).toBe(
      'ends.before gives hap1 a departure without a finite position and own bp',
    )
    expect(
      reason(
        table([
          undefined,
          { kind: 'beyond', pos: 8000, ownBp: 600, missingBp: 601 },
        ]),
      ),
    ).toBe('ends.before gives hap1 601 bp missing of 600 bp of its own')
    expect(
      reason(
        table([
          undefined,
          { kind: 'elsewhere', pos: 8000, ownBp: 0, missingBp: 1 },
        ]),
      ),
    ).toBe('ends.before gives hap1 1 bp missing of 0 bp of its own')
    expect(
      reason(
        table([
          undefined,
          { kind: 'beyond', pos: 8000, ownBp: 600, missingBp: 600 },
        ]),
      ),
    ).toBeUndefined()
  })

  test("the reference's own entry is unread, whatever it holds and wherever its track is", () => {
    const hap = { name: 'hap1', sequence: ['c', 'd'] }
    const entries = [
      { kind: 9, pos: 0 },
      { kind: END_KINDS.indexOf('beyond'), pos: Number.NaN },
      // more missing than its own bp
      { kind: END_KINDS.indexOf('beyond'), pos: 0, ownBp: 0, missingBp: 5 },
    ]
    const nowhere = END_KINDS.indexOf('nowhere')
    const fold = (
      {
        kind,
        pos,
        ownBp = Number.NaN,
        missingBp = Number.NaN,
      }: { kind: number; pos: number; ownBp?: number; missingBp?: number },
      at: 0 | 1,
    ) => {
      const row = <T>(own: T, other: T) =>
        at === 0 ? [own, other] : [other, own]
      const side: EndTable = {
        kinds: row(kind, nowhere),
        pos: row(pos, 0),
        reversed: [0, 0],
        ownBp: row(ownBp, 0),
        missingBp: row(missingBp, 0),
      }
      const tracks = row<InputTrack>(reference, hap)
      const ends = { before: side, after: side }
      const result = foldGraph(nodes, tracks, { reference: at, ends })
      return [result.folded, foldProblems(nodes, tracks, result, ends)]
    }
    for (const entry of entries) {
      expect([fold(entry, 0), fold(entry, 1)]).toEqual([
        [true, []],
        [true, []],
      ])
    }
  })
})

// Departures past the window's edge at three HPRC v2.1 windows on GRCh38, at
// the page's threshold of 1 kb, the window here 10,000 to 14,000 and each far
// end as far past its edge as there
describe('departures past the window as the HPRC graph holds them', () => {
  const options = { threshold: 1000, cluster: true }

  // chr1:2,632,022-2,672,022: HG02559#1 and HG02818#1 leave at 2,651,987 for
  // 2,749,513 and 2,753,478 through 210,524 bp and 297,519 bp of their own, of
  // which their file lacks 73,482 bp and 282,597 bp
  test('whose own bp the file partly lacks each hang a node of all their own bp', () => {
    const { result, labels, sequences } = foldEnds(
      [
        {
          sequence: 'a b',
          after: {
            kind: 'beyond',
            pos: 91_491,
            ownBp: 210_524,
            missingBp: 73_482,
          },
        },
        {
          sequence: 'a b',
          after: {
            kind: 'beyond',
            pos: 95_456,
            ownBp: 297_519,
            missingBp: 282_597,
          },
        },
      ],
      options,
    )
    expect(labels).toEqual([
      'other (+210524 -79491) x1 open',
      'other (+297519 -83456) x1 open',
    ])
    expect(sequences.slice(1)).toEqual([
      'a~b open:b:right:210524:91491',
      'a~b open:b:right:297519:95456',
    ])
    // the fold states nothing of what the file lacks: the host reads `ends`
    expect(
      result.nodes.flatMap(node =>
        node.name.startsWith('open:')
          ? [Object.keys(node).sort().join(' ')]
          : [],
      ),
    ).toEqual([
      'kind name replaces sequenceLength site',
      'kind name replaces sequenceLength site',
    ])
  })

  // chr10:46,799,218-46,839,218: 70 haplotypes leave at 46,829,440 and rejoin
  // at 46,841,268, past the window, with nothing of their own between
  test('a deletion with none of its own steps a node of 0 bp where it leaves, for the arrow that it goes on', () => {
    const deleting = {
      sequence: 'a b c',
      after: { kind: 'beyond' as const, pos: 24_828, ownBp: 0 },
    }
    const { result, labels, sequences } = foldEnds(
      [deleting, deleting],
      options,
    )
    expect(labels).toEqual(['deletion (+0 -11828) x2 open'])
    expect(result.branches[0]).toMatchObject({
      refStart: 13_000,
      refEnd: 14_000,
      beyond: 24_828,
      nodes: ['open:c:right:0:24828'],
      from: 'a~c',
      anchored: true,
    })
    expect(sequences).toEqual(['a~c d', 'a~c open:c:right:0:24828'])
    expect(
      result.nodes.find(node => node.name === 'open:c:right:0:24828'),
    ).toEqual({
      name: 'open:c:right:0:24828',
      sequenceLength: 0,
      kind: 'branch',
      site: { leaves: 13_000, rejoins: 24_828 },
      replaces: { refStart: 13_000, refEnd: 24_828 },
    })
    expect(result.walks[1]).toMatchObject({ outerBp: 0, steps: [] })
  })

  // chr15:20,290,432-20,330,432: ten haplotypes leave at 20,310,431 for
  // 20,343,821 or 20,343,827, 13 kb past the window, through 29 to 54 kb of
  // their own that their files lack some or all of, five read forward and five
  // back
  test('through own bp the file lacks some or all of, on both strands, each draw', () => {
    const forward = (ownBp: number, missingBp: number, pos: number) => ({
      sequence: 'a b',
      after: { kind: 'beyond' as const, pos, ownBp, missingBp },
    })
    const back = (ownBp: number, missingBp: number, pos: number) => ({
      sequence: '-b -a',
      before: {
        kind: 'beyond' as const,
        pos,
        reversed: true,
        ownBp,
        missingBp,
      },
    })
    const walks = [
      forward(29_810, 29_810, 27_389),
      back(53_590, 44_075, 27_395),
      back(42_664, 12_650, 27_395),
      back(29_130, 29_130, 27_389),
      back(34_999, 28_900, 27_395),
      back(28_931, 28_931, 27_389),
      forward(53_705, 44_504, 27_395),
      back(31_900, 31_288, 27_395),
      forward(42_638, 33_149, 27_395),
      forward(49_988, 19_872, 27_395),
    ]
    const { result, labels } = foldEnds(walks, options)
    expect(labels).toEqual([
      'other (+28931 -15389) x3 open cluster of 3',
      'other (+31900 -15395) x7 open cluster of 7',
    ])
    expect(
      result.nodes.flatMap(node =>
        node.name.startsWith('open:') ? [[node.name, node.sequenceLength]] : [],
      ),
    ).toEqual([
      ['open:b:right:28931:27389', 28_931],
      ['open:b:right:31900:27395', 31_900],
    ])
    expect(result.walks.slice(1).map(walk => walk.outerBp)).toEqual(
      walks.map(() => 0),
    )
    expect(foldEnds(walks, { threshold: 1000 }).labels).toHaveLength(10)
  })
})

// A contig that carries an inversion a cut splits into three records, forward,
// reversed and forward, the middle one's two ends departing to the other two
// with bp the file lacks between them
describe('a record its contig enters and leaves on the other strand', () => {
  const far = (pos: number, reversed: boolean): End => ({
    kind: 'elsewhere',
    pos,
    reversed,
    ownBp: 600,
    missingBp: 600,
  })

  test('wholly reversed, both far steps forward, is an inversion from the reference before it to the reference after it', () => {
    const { result, labels, sequences } = foldEnds([
      {
        sequence: '-c -b',
        before: far(10_999, false),
        after: far(13_000, false),
      },
    ])
    expect(labels).toEqual(['inversion (+0 -0) x1'])
    expect(result.branches[0]).toMatchObject({
      kind: 'inversion',
      refStart: 11_000,
      refEnd: 13_000,
      from: 'a',
      to: 'd',
      anchored: true,
    })
    expect(sequences).toEqual(['a b~c d', '-b~c'])
  })

  test('wholly forward, both far steps reversed, the same record stored back to front, is the same inversion', () => {
    const { result, labels, sequences } = foldEnds([
      {
        sequence: 'b c',
        before: far(13_000, true),
        after: far(10_999, true),
      },
    ])
    expect(labels).toEqual(['inversion (+0 -0) x1'])
    expect(result.branches[0]).toMatchObject({
      kind: 'inversion',
      refStart: 11_000,
      refEnd: 13_000,
      from: 'a',
      to: 'd',
    })
    expect(sequences).toEqual(['a b~c d', 'b~c'])
  })

  test('wholly reversed, both far steps reversed, is a contig on the reverse strand with no event', () => {
    const { labels, sequences } = foldEnds([
      {
        sequence: '-c -b',
        before: far(13_000, true),
        after: far(10_999, true),
      },
    ])
    expect(labels).toEqual([])
    expect(sequences).toEqual(['a b~c d', '-b~c'])
  })

  test('turning at one end only, a flank of the turn, folds as in 4.2.1, a contig on the reverse strand with no inversion', () => {
    for (const [after, endLabels] of [
      [far(13_000, true), []],
      [{ kind: 'nowhere', pos: Number.NaN }, ['walk-end at 11000']],
    ] as const) {
      const { result, sequences } = foldEnds([
        { sequence: '-c -b', before: far(10_999, false), after },
      ])
      expect(result.branches.map(b => `${b.form} at ${b.refStart}`)).toEqual(
        endLabels,
      )
      expect(sequences).toEqual(['a b~c d', '-b~c'])
    }
  })
})

// The window a to d, and an inversion from the start of c to past the window:
// a contig with it reads a b, turns past the window, comes back over d and c
// and turns again to go on forward past the window
describe('a walk that turns onto the other strand past the window', () => {
  const past = (reversed: boolean): End => ({
    kind: 'elsewhere',
    pos: 20_000,
    reversed,
  })
  const edge: End = { kind: 'edge', pos: Number.NaN }
  const flank = { sequence: 'a b', before: edge, after: past(true) }
  const inverted = { sequence: '-d -c', before: edge, after: past(false) }

  test('is a strand switch where it leaves the reference, with no node, no size and no claim to an inversion', () => {
    const { result, words, sequences } = foldEnds([flank])
    expect(result.branches).toEqual([
      expect.objectContaining({
        form: 'strand-switch',
        kind: 'other',
        insertedBp: 0,
        deletedBp: 0,
        refStart: 12_000,
        refEnd: 12_000,
        nodes: [],
        anchored: false,
      }),
    ])
    expect(words).toEqual(['strand switch at 12,001, 1 haplotype'])
    expect(sequences).toEqual(['a~b c~d', 'a~b'])
  })

  test('is one branch for the walks on either side of the breakpoint, and counts a haplotype read on both once', () => {
    expect(
      foldEnds([
        { ...flank, haplotype: 'one' },
        { ...inverted, haplotype: 'one' },
        { ...flank, haplotype: 'two' },
      ]).words,
    ).toEqual(['strand switch at 12,001, 2 haplotypes'])
  })

  test('is the same branch for a contig written the other way', () => {
    expect(
      foldEnds([
        flank,
        { sequence: '-b -a', before: past(false), after: edge },
        { sequence: 'c d', before: past(true), after: edge },
      ]).words,
    ).toEqual(['strand switch at 12,001, 3 haplotypes'])
  })

  test('is no strand switch where it goes on along its own strand, or its end is not known to turn', () => {
    for (const after of [past(false), edge]) {
      expect(foldEnds([{ ...flank, after }]).words).toEqual([])
    }
    expect(foldEnds([{ sequence: 'a b' }]).words).not.toContainEqual(
      expect.stringContaining('strand switch'),
    )
  })

  test('is not listed beside the inversion where the window holds all three pieces a cut makes of it', () => {
    const at = (pos: number, reversed: boolean): End => ({
      kind: 'elsewhere',
      pos,
      reversed,
    })
    const pieces = [
      { sequence: 'a', before: edge, after: at(13_000, true) },
      {
        sequence: '-c -b',
        before: at(11_000, false),
        after: at(13_000, false),
      },
      { sequence: 'd', before: at(11_000, true), after: edge },
    ].map(piece => ({ ...piece, haplotype: 'one' }))
    expect(foldEnds(pieces).words).toEqual(['inversion 2 kb, 1 haplotype'])
  })

  test('is not listed at an end whose run is listed as an inversion', () => {
    for (const walk of [
      { sequence: 'a b -d -c', before: edge, after: past(false) },
      { sequence: 'c d -b -a', before: past(true), after: edge },
    ]) {
      expect(foldEnds([walk]).result.branches.map(b => b.form)).toEqual([
        'inversion',
      ])
    }
  })

  test('is listed at an end run that walks back over reference the walk reads forward, which is no inversion, whichever way the contig is written', () => {
    for (const walk of [
      { sequence: 'a b c -c', before: edge, after: past(false) },
      { sequence: 'c -c -b -a', before: past(true), after: edge },
    ]) {
      expect(foldEnds([walk]).words.toSorted()).toEqual([
        'repeat 1 kb, 1 haplotype',
        'strand switch at 12,001, 1 haplotype',
      ])
    }
  })

  test('is listed beside an inversion that stops short of the turn', () => {
    const wide = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(name => ({
      name,
      sequenceLength: 1000,
    }))
    const walk = ['a', 'b', 'c', 'd', '-f', '-e', '-d', '-c']
    const forms = [walk, twinOf(walk)].map((sequence, stored) => {
      const tracks = [
        {
          name: 'ref',
          sequence: wide.map(({ name }) => name),
          indexOfFirstBase: 10_000,
        },
        { name: 'hap', sequence },
      ]
      const far = past(stored === 1)
      const ends = {
        before: table([undefined, stored === 1 ? far : edge]),
        after: table([undefined, stored === 1 ? edge : far]),
      }
      const result = foldGraph(wide, tracks, { threshold: 50, ends })
      expect(foldProblems(wide, tracks, result, ends)).toEqual([])
      return result.branches
        .map(b => `${b.form} ${b.refStart}-${b.refEnd}`)
        .toSorted()
    })
    expect(forms[0]).toEqual([
      'inversion 14000-16000',
      'repeat 12000-14000',
      'strand-switch 12000-12000',
    ])
    expect(forms[1]).toEqual(forms[0])
  })

  test('counts a far step at the edge of the reference read as on the side its bp are', () => {
    const turn = (pos: number): End => ({
      kind: 'elsewhere',
      pos,
      reversed: true,
    })
    // the far step ends at 14,000, in the window, or at 14,001, past it
    expect(foldEnds([{ ...flank, after: turn(14_000) }]).words).toEqual([])
    expect(foldEnds([{ ...flank, after: turn(14_001) }]).words).toEqual([
      'strand switch at 12,001, 1 haplotype',
    ])
  })

  test('shares a label with those a few bp away, by their places', () => {
    const near: InputNode[] = [
      { name: 'p', sequenceLength: 1000 },
      { name: 'q', sequenceLength: 10 },
      { name: 'r', sequenceLength: 1000 },
    ]
    const tracks = [
      { name: 'ref', sequence: ['p', 'q', 'r'], indexOfFirstBase: 0 },
      { name: 'hap1', sequence: ['p'] },
      { name: 'hap2', sequence: ['p', 'q'] },
    ]
    const ends = {
      before: table([undefined, edge, edge]),
      after: table([undefined, past(true), past(true)]),
    }
    const result = foldGraph(near, tracks, { threshold: 50, ends })
    expect(foldProblems(near, tracks, result, ends)).toEqual([])
    expect(branchGroups(result, tracks).map(group => group.label)).toEqual([
      'strand switch at 1,001 to 1,011 (2 nearby places), 2 haplotypes',
    ])
  })

  test('is at the breakpoint of the inversion the whole graph shows, on 500 seeded random graphs cut between its two', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const random = seeded(seed)
      const count = 12 + random.below(20)
      const names = Array.from({ length: count }, (_, i) => `r${i}`)
      const all: InputNode[] = names.map(name => ({
        name,
        sequenceLength: 50 + random.below(2000),
      }))
      const at = [10_000]
      for (const node of all) {
        at.push(at.at(-1)! + node.sequenceLength!)
      }
      const threshold = 50 + random.below(200)
      const left = 3 + random.below(3)
      const right = count - 3 - random.below(3)
      // the window holds the left breakpoint, or the right one
      const holdsLeft = random.below(2) === 0
      const middle = left + 1 + random.below(right - left - 1)
      const from = holdsLeft ? 1 : middle
      const to = holdsLeft ? middle : count - 1
      const back = (steps: string[]) => steps.map(s => `-${s}`).reverse()
      const twin = ({
        sequence,
        before,
        after,
      }: {
        sequence: string[]
        before: End
        after: End
      }) => {
        const turned = (end: End) =>
          end.kind === 'edge'
            ? end
            : { ...end, reversed: end.reversed !== true }
        return {
          sequence: sequence
            .map(s => (s.startsWith('-') ? s.slice(1) : `-${s}`))
            .reverse(),
          before: turned(after),
          after: turned(before),
        }
      }
      // the far step starts or ends at the inversion's other breakpoint
      const beyond = (node: number, reversed: boolean): End => ({
        kind: 'elsewhere',
        pos: at[node]!,
        reversed,
      })
      const pieces = holdsLeft
        ? [
            {
              sequence: names.slice(from, left),
              before: edge,
              after: beyond(right, true),
            },
            {
              sequence: back(names.slice(left, to)),
              before: edge,
              after: beyond(right, false),
            },
          ]
        : [
            {
              sequence: back(names.slice(from, right)),
              before: beyond(left, false),
              after: edge,
            },
            {
              sequence: names.slice(right, to),
              before: beyond(left, true),
              after: edge,
            },
          ]
      const carriers = 1 + random.below(5)
      const walks = Array.from({ length: carriers }, (_, w) =>
        pieces.map(piece => ({
          haplotype: `hap${w}`,
          ...(random.below(2) === 0 ? piece : twin(piece)),
        })),
      ).flat()
      const tracks = [
        {
          name: 'ref',
          sequence: names.slice(from, to),
          indexOfFirstBase: at[from]!,
        },
        ...walks.map(({ haplotype, sequence }, i) => ({
          name: `walk${i}`,
          haplotype,
          sequence,
        })),
      ]
      const ends = {
        before: table([undefined, ...walks.map(walk => walk.before)]),
        after: table([undefined, ...walks.map(walk => walk.after)]),
      }
      const window = foldGraph(all, tracks, { threshold, ends })
      expect(foldProblems(all, tracks, window, ends)).toEqual([])
      const whole = foldGraph(
        all,
        [
          { name: 'ref', sequence: names, indexOfFirstBase: 10_000 },
          {
            name: 'hap',
            sequence: [
              ...names.slice(0, left),
              ...back(names.slice(left, right)),
              ...names.slice(right),
            ],
          },
        ],
        { threshold },
      )
      if (!whole.folded || !window.folded) {
        throw new Error(`seed ${seed} did not fold`)
      }
      const [inversion] = whole.branches
      expect(whole.branches.map(b => b.form)).toEqual(['inversion'])
      expect(
        window.branches.map(b => [b.form, b.refStart, b.haplotypes]),
        `seed ${seed}`,
      ).toEqual([
        [
          'strand-switch',
          holdsLeft ? inversion!.refStart : inversion!.refEnd,
          carriers,
        ],
      ])
    }
  })
})

describe("an open branch is the whole graph's branch, cut by the window", () => {
  test('on 500 seeded random graphs, for each departure across a window edge', () => {
    let matched = 0
    for (let seed = 1; seed <= 500; seed++) {
      const random = seeded(seed)
      const count = 12 + random.below(20)
      const names = Array.from({ length: count }, (_, i) => `r${i}`)
      const all: InputNode[] = names.map(name => ({
        name,
        sequenceLength: 50 + random.below(2000),
      }))
      const walks = Array.from({ length: 6 }, (_, w) => {
        const sequence: string[] = []
        let i = 0
        while (i < count) {
          const roll = random.next()
          if (roll < 0.15) {
            i += 1 + random.below(6)
          } else if (roll < 0.25) {
            const name = `x${w}:${i}`
            all.push({ name, sequenceLength: random.below(3000) })
            sequence.push(name)
            i += random.below(3)
          } else {
            sequence.push(names[i]!)
            i += 1
          }
        }
        return sequence
      })
      const threshold = 50 + random.below(2000)
      const lengths = new Map(all.map(n => [n.name, n.sequenceLength ?? 0]))
      const at = [10_000]
      for (const name of names) {
        at.push(at.at(-1)! + lengths.get(name)!)
      }
      const index = new Map(names.map((name, i) => [name, i]))
      const whole = foldGraph(
        all,
        [
          { name: 'ref', sequence: names, indexOfFirstBase: 10_000 },
          ...walks.map((sequence, w) => ({ name: `hap${w}`, sequence })),
        ],
        { threshold },
      )
      const from = 2 + random.below(4)
      const to = count - 2 - random.below(4)
      const inside = (step: string) => {
        const i = index.get(step)
        return i !== undefined && i >= from && i < to
      }
      const pieces = walks.flatMap(sequence => {
        const first = sequence.findIndex(inside)
        const last = sequence.findLastIndex(inside)
        const end = (side: 'before' | 'after') => {
          const outward =
            side === 'before'
              ? sequence.slice(0, first).reverse()
              : sequence.slice(last + 1)
          const far = outward.findIndex(step => index.has(step))
          const ownBp = outward
            .slice(0, far < 0 ? outward.length : far)
            .reduce((bp, step) => bp + lengths.get(step)!, 0)
          const ref = far < 0 ? undefined : index.get(outward[far]!)!
          return ref === undefined
            ? { kind: 'nowhere' as const, pos: Number.NaN, ownBp }
            : {
                kind: 'beyond' as const,
                pos: side === 'before' ? at[ref + 1]! : at[ref]!,
                ownBp,
              }
        }
        return first < 0
          ? []
          : [
              {
                sequence: sequence.slice(first, last + 1).join(' '),
                before: end('before'),
                after: end('after'),
              },
            ]
      })
      const window = foldGraph(
        all,
        [
          {
            name: 'ref',
            sequence: names.slice(from, to),
            indexOfFirstBase: at[from]!,
          },
          ...pieces.map((piece, w) => ({
            name: `hap${w}`,
            sequence: piece.sequence.split(' '),
          })),
        ],
        {
          threshold,
          ends: {
            before: table([undefined, ...pieces.map(piece => piece.before)]),
            after: table([undefined, ...pieces.map(piece => piece.after)]),
          },
        },
      )
      if (!whole.folded || !window.folded) {
        throw new Error(`seed ${seed} did not fold`)
      }
      const crossing = whole.branches.filter(
        b =>
          b.kind !== 'inversion' &&
          b.refEnd > b.refStart &&
          ((b.refStart <= at[from]! &&
            b.refEnd >= at[from]! &&
            b.refEnd < at[to]!) ||
            (b.refStart > at[from]! &&
              b.refStart <= at[to]! &&
              b.refEnd >= at[to]!)),
      )
      const open = window.branches.filter(
        b => b.beyond !== undefined && b.deletedBp > 0,
      )
      const shape = (b: Branch, left: number, right: number) =>
        [b.kind, b.insertedBp, b.deletedBp, left, right, b.haplotypes].join()
      expect(
        open
          .map(b =>
            b.beyond! <= at[from]!
              ? shape(b, b.beyond!, b.refEnd)
              : shape(b, b.refStart, b.beyond!),
          )
          .sort(),
      ).toEqual(crossing.map(b => shape(b, b.refStart, b.refEnd)).sort())
      matched += open.length
    }
    expect(matched).toBeGreaterThan(200)
  })
})
