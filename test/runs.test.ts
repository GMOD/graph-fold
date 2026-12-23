import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import {
  foldGraph,
  foldProblems,
  foldRuns,
  foldRunsProblems,
} from '../src/index.ts'
import { firstDifference, nodeName, sortedKeys } from './helpers.ts'
import { holding, randomEnds, randomGraph } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'
import { readWindow, windowFiles } from './windows.ts'

import type {
  FoldOptions,
  InputNode,
  InputTrack,
  RunsInput,
} from '../src/index.ts'
import type { RandomEnds } from './random.ts'

function outsideIdentity(result: unknown) {
  const { members: _, ...rest } = JSON.parse(JSON.stringify(result))
  return sortedKeys(rest)
}

function referenceMembers(
  members: Record<string, string[]>,
  reference: Set<string>,
) {
  return Object.fromEntries(
    Object.entries(members).map(([node, held]) => [
      node,
      held.filter(name => reference.has(name)),
    ]),
  )
}

function agrees(
  nodes: InputNode[],
  tracks: InputTrack[],
  options: FoldOptions,
  ends?: RandomEnds,
) {
  const reference = options.reference ?? 0
  const { input, tracks: ordered } = stepsToRuns(nodes, tracks, reference)
  const { reference: _, ...rest } = options
  const withReference = (table: RandomEnds['before']) => ({
    kinds: ['nowhere' as const, ...table.kinds],
    pos: [0, ...Array.from(table.pos)],
    reversed: [0, ...Array.from(table.reversed)],
    ownBp: [0, ...Array.from(table.ownBp)],
    missingBp: [0, ...Array.from(table.missingBp)],
  })
  const stepEnds =
    ends === undefined
      ? undefined
      : { before: withReference(ends.before), after: withReference(ends.after) }
  const steps = foldGraph(nodes, ordered, {
    ...rest,
    reference: 0,
    ...(stepEnds === undefined ? {} : { ends: stepEnds }),
  })
  const given = ends === undefined ? input : { ...input, ends }
  const runs = foldRuns(given, rest)
  if (runs.folded || steps.folded) {
    expect(firstDifference(outsideIdentity(runs), outsideIdentity(steps))).toBe(
      '',
    )
    const named = new Set(input.reference.nodes.map(node => node.name))
    expect(
      firstDifference(runs.members, referenceMembers(steps.members, named)),
    ).toBe('')
  } else {
    expect([runs.reason, runs.haplotypes]).toEqual([
      steps.reason,
      steps.haplotypes,
    ])
  }
  expect([
    foldRunsProblems(given, runs),
    foldProblems(nodes, ordered, steps, stepEnds),
  ]).toEqual([[], []])
  return { input, runs }
}

const fixtures = windowFiles

describe('foldRuns equals foldGraph on the same walks read as runs', () => {
  test.each(fixtures)(
    '%s at 50, 236, 1000 and 5000 bp, clustered or not, boxed or not',
    file => {
      const window: {
        nodes: InputNode[]
        tracks: InputTrack[]
        revisited: number
      } = readWindow(file)
      for (const threshold of [50, 236, 1000, 5000]) {
        for (const cluster of [false, true]) {
          for (const inversions of ['walk', 'box'] as const) {
            agrees(window.nodes, window.tracks, {
              threshold,
              cluster,
              inversions,
              referenceRevisits: window.revisited,
            })
          }
        }
      }
    },
    120_000,
  )

  test('a walk across an inversion through two stretches known only by their length, and through the same stretches loaded', () => {
    const lengths = { a: 1000, b: 1000, c: 1000, d: 1000, e: 1000, f: 1000 }
    const more = { g: 1000, h: 1000, i: 1000, u: 1670, v: 1760 }
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: 'a b c d e f g h i'.split(' ') },
      { name: 'hap1', sequence: 'a b u -f -e -d v h i'.split(' ') },
    ]
    for (const marked of [true, false]) {
      const nodes: InputNode[] = Object.entries({ ...lengths, ...more }).map(
        ([name, sequenceLength]) => ({
          name,
          sequenceLength,
          ...(marked && (name === 'u' || name === 'v')
            ? { lengthOnly: true }
            : {}),
        }),
      )
      const { input, runs } = agrees(nodes, tracks, { threshold: 50 })
      expect(input.stretches.lengthOnlyBefore).toEqual(
        marked ? [undefined, 'u', 'v'] : undefined,
      )
      expect(
        runs.folded &&
          runs.nodes
            .filter(node => node.lengthOnly)
            .map(node => `${node.name} ${node.sequenceLength}`),
      ).toEqual(marked ? ['u 1670', 'v 1760'] : [])
    }
  })

  test('a walk through several length-only stretches between two stretches, each its own node in walk order, some under the threshold, as foldGraph folds them as steps', () => {
    const lengths = { a: 1000, b: 1000, c: 1000, d: 1000, e: 1000 }
    // 9,050 bp held, 14,378 bp left out and 10,354 bp held, as a host splits
    // a departure its records part across; s and t short ones side by side
    const more = { u: 9050, w: 14_378, v: 10_354, s: 600, t: 700, y: 1200 }
    const nodes: InputNode[] = Object.entries({ ...lengths, ...more }).map(
      ([name, sequenceLength]) => ({
        name,
        sequenceLength,
        ...(name in more ? { lengthOnly: true } : {}),
      }),
    )
    const tracks: InputTrack[] = [
      { name: 'ref', sequence: 'a b c d e'.split(' ') },
      { name: 'hap1', sequence: 'a u w v c d e'.split(' ') },
      { name: 'hap2', sequence: 'a b c s t y e'.split(' ') },
      { name: 'hap3', sequence: '-e -d -c v w u -a'.split(' ') },
      { name: 'hap4', sequence: 'a b c d e'.split(' ') },
    ]
    for (const threshold of [50, 1000, 5000, 12_000]) {
      for (const cluster of [false, true]) {
        const { input, runs } = agrees(nodes, tracks, { threshold, cluster })
        expect(input.stretches.lengthOnlyBefore).toEqual([
          undefined,
          [
            { name: 'u', bp: 9050 },
            { name: 'w', bp: 14_378 },
            { name: 'v', bp: 10_354 },
          ],
          undefined,
          [
            { name: 's', bp: 600 },
            { name: 't', bp: 700 },
            { name: 'y', bp: 1200 },
          ],
          undefined,
          [
            { name: 'v', bp: 10_354 },
            { name: 'w', bp: 14_378 },
            { name: 'u', bp: 9050 },
          ],
          undefined,
        ])
        const drawn =
          runs.folded &&
          runs.nodes
            .filter(node => node.lengthOnly)
            .map(node => `${node.name} ${node.sequenceLength}`)
        expect(drawn).toEqual(
          threshold <= 50
            ? ['u 9050', 'w 14378', 'v 10354', 's 600', 't 700', 'y 1200']
            : threshold <= 1000
              ? ['u 9050', 'w 14378', 'v 10354', 's~t 1300', 'y 1200']
              : threshold <= 5000
                ? ['u 9050', 'w 14378', 'v 10354']
                : ['w 14378'],
        )
      }
    }
  })

  test('on 3,000 seeded random graphs, each walk read back as runs', () => {
    let compared = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes, tracks, options } = randomGraph(seed, true)
      const known = new Set(nodes.map(node => node.name))
      const readable = tracks.every(track =>
        track.sequence.every(step => known.has(nodeName(step))),
      )
      const reference = tracks[options.reference ?? 0]!.sequence
      const lengths = new Map(nodes.map(n => [n.name, n.sequenceLength]))
      const placed = reference.every(
        step => (lengths.get(nodeName(step)) ?? 0) > 0,
      )
      if (readable && placed) {
        const start = tracks[options.reference ?? 0]!.indexOfFirstBase ?? 0
        const { input } = stepsToRuns(nodes, tracks, options.reference ?? 0)
        const ends = holding(
          randomEnds(seed, tracks.length - 1, start, start + 5000),
          input.leadBp,
          input.tailBp,
        )
        try {
          agrees(nodes, tracks, options)
          agrees(nodes, tracks, options, ends)
        } catch (error) {
          throw new Error(`seed ${seed}: ${String(error)}`, { cause: error })
        }
        compared += 1
      }
    }
    expect(compared).toBeGreaterThan(2000)
  }, 180_000)
})

describe('a broken reading of the runs fails the equality', () => {
  const window: {
    nodes: InputNode[]
    tracks: InputTrack[]
    revisited: number
  } = JSON.parse(
    readFileSync('test/fixtures/chr15-92768150-92768700.json', 'utf8'),
  )
  const { input, tracks } = stepsToRuns(window.nodes, window.tracks, 0)
  const steps = outsideIdentity(
    foldGraph(window.nodes, tracks, { threshold: 50 }),
  )
  const differs = (broken: RunsInput) =>
    firstDifference(
      outsideIdentity(foldRuns(broken, { threshold: 50 })),
      steps,
    ) !== ''
  const inner = Array.from(input.stretches.offBefore).findIndex(bp => bp >= 50)

  test('unbroken, it agrees', () => {
    expect(differs(input)).toBe(false)
    expect(inner).toBeGreaterThan(0)
  })

  test('a run off the reference 1 bp longer', () => {
    const offBefore = Array.from(input.stretches.offBefore)
    offBefore[inner]! += 1
    expect(
      differs({ ...input, stretches: { ...input.stretches, offBefore } }),
    ).toBe(true)
  })

  test('a stretch walked the other way', () => {
    const against = Array.from(input.stretches.against)
    against[inner] = 1 - against[inner]!
    expect(
      differs({ ...input, stretches: { ...input.stretches, against } }),
    ).toBe(true)
  })

  test('a run off the reference dropped', () => {
    const offBefore = Array.from(input.stretches.offBefore)
    offBefore[inner] = 0
    expect(
      differs({ ...input, stretches: { ...input.stretches, offBefore } }),
    ).toBe(true)
  })
})

describe('runs the fold cannot read are refused, with the reason', () => {
  const input: RunsInput = {
    reference: {
      track: { name: 'ref' },
      nodes: [
        { name: 'a', sequenceLength: 100 },
        { name: 'b', sequenceLength: 10 },
        { name: 'c', sequenceLength: 100 },
      ],
      starts: [1000, 1100, 1110],
    },
    tracks: [{ name: 'hap1' }],
    offsets: [0, 2],
    stretches: {
      starts: [1000, 1110],
      bp: [100, 100],
      against: [0, 0],
      offBefore: [0, 12],
    },
    leadBp: [0],
    tailBp: [0],
  }
  const reason = (broken: RunsInput) => {
    const result = foldRuns(broken)
    return result.folded ? undefined : result.reason
  }

  test('readable runs fold', () => {
    const result = foldRuns(input, { threshold: 10 })
    expect(result.folded).toBe(true)
    expect(foldRunsProblems(input, result)).toEqual([])
  })

  test('a column of the stretches shorter than the stretches', () => {
    const short = (column: 'starts' | 'bp' | 'against' | 'offBefore') =>
      reason({
        ...input,
        stretches: {
          ...input.stretches,
          [column]: Array.from(input.stretches[column]).slice(0, 1),
        },
      })
    expect(
      (['starts', 'bp', 'against', 'offBefore'] as const).map(short),
    ).toEqual([
      'the input has 1 stretches.starts for 2 stretches',
      'the input has 1 stretches.bp for 2 stretches',
      'the input has 1 stretches.against for 2 stretches',
      'the input has 1 stretches.offBefore for 2 stretches',
    ])
  })

  test('own bp that are no number of bp', () => {
    for (const bp of [Number.NaN, -5, Infinity]) {
      expect(
        reason({
          ...input,
          stretches: { ...input.stretches, offBefore: [0, bp] },
        }),
      ).toBe(`hap1 has ${bp} bp before its stretch at 1110`)
      expect(reason({ ...input, leadBp: [bp] })).toBe(
        `hap1 has leadBp of ${bp}`,
      )
      expect(reason({ ...input, tailBp: [bp] })).toBe(
        `hap1 has tailBp of ${bp}`,
      )
    }
  })

  test('offsets that run backwards', () => {
    expect(
      reason({
        ...input,
        tracks: [{ name: 'hap1' }, { name: 'hap2' }],
        offsets: [0, 2, 1],
        leadBp: [0, 0],
        tailBp: [0, 0],
      }),
    ).toBe('hap2 has stretches from 2 to 1')
  })

  test('a stretch that does not start and end on reference nodes', () => {
    expect(
      reason({
        ...input,
        stretches: { ...input.stretches, bp: [100, 99] },
      }),
    ).toBe(
      "hap1 has a stretch of 99 bp at 1110 that does not start and end on the reference's nodes",
    )
  })

  test('own bp before the first stretch given outside leadBp', () => {
    expect(
      reason({
        ...input,
        stretches: { ...input.stretches, offBefore: [5, 12] },
      }),
    ).toBe('hap1 has 5 bp before its first stretch outside leadBp')
  })

  test('a reference node of no bp', () => {
    expect(
      reason({
        ...input,
        reference: {
          ...input.reference,
          nodes: [
            { name: 'a', sequenceLength: 100 },
            { name: 'b', sequenceLength: 0 },
            { name: 'c', sequenceLength: 110 },
          ],
        },
      }),
    ).toBe(
      'reference node b has no bp, so no stretch can say whether it holds it',
    )
  })

  test('tables of the wrong length', () => {
    expect(reason({ ...input, leadBp: [] })).toBe(
      'the input has 0 leadBp for 1',
    )
  })

  test('a reference whose nodes leave a gap, or that starts where its first node does not', () => {
    expect(
      reason({
        ...input,
        reference: { ...input.reference, starts: [1000, 1100, 1111] },
      }),
    ).toBe('reference node b ends at 1110 and the next starts at 1111')
    expect(
      reason({
        ...input,
        reference: {
          ...input.reference,
          track: { name: 'ref', indexOfFirstBase: 0 },
        },
      }),
    ).toBe('the reference track starts at 0 and its first node at 1000')
  })

  test('positions are the reference starts when its track gives none', () => {
    const result = foldRuns(input, { threshold: 10 })
    expect(result.branches.map(b => [b.refStart, b.refEnd])).toEqual([
      [1100, 1110],
    ])
  })

  test('a threshold under 1 bp', () => {
    expect(reason({ ...input })).toBeUndefined()
    const result = foldRuns(input, { threshold: 0 })
    expect(result.folded ? undefined : result.reason).toBe(
      'the threshold is 0 bp, and a fold needs 1 bp or more',
    )
  })

  test('length-only nodes that are not all of the own bp before their stretch, or one of no bp', () => {
    const listed = (bp: number[]) => ({
      ...input,
      stretches: {
        ...input.stretches,
        lengthOnlyBefore: [
          undefined,
          bp.map((n, i) => ({ name: `p${i}`, bp: n })),
        ],
      },
    })
    expect(reason(listed([5, 7]))).toBeUndefined()
    expect(reason(listed([5, 6]))).toBe(
      'hap1 has length-only nodes of 11 bp before a stretch with 12 bp of its own before it',
    )
    expect(reason(listed([12, 0]))).toBe(
      'hap1 has length-only node p1 of 0 bp, where each is 1 bp or more',
    )
    const result = foldRuns(listed([5, 7]), { threshold: 5 })
    expect(
      result.folded &&
        result.nodes
          .filter(node => node.lengthOnly)
          .map(node => `${node.name} ${node.sequenceLength}`),
    ).toEqual(['p0 5', 'p1 7'])
  })

  test('a reference that passes a node twice', () => {
    expect(
      reason({
        ...input,
        reference: {
          ...input.reference,
          nodes: [
            { name: 'a', sequenceLength: 100 },
            { name: 'b', sequenceLength: 10 },
            { name: 'a', sequenceLength: 100 },
          ],
        },
      }),
    ).toMatch(/^the reference passes 1 nodes of this window more than once/)
    expect(foldRuns(input, { referenceRevisits: 2 }).folded).toBe(false)
  })
})

describe('a walk with no stretch on the reference', () => {
  test('is one node of its own bp, named by the walk, as foldGraph draws it', () => {
    const input: RunsInput = {
      reference: {
        track: { name: 'ref' },
        nodes: [
          { name: 'a', sequenceLength: 100 },
          { name: 'b', sequenceLength: 100 },
        ],
        starts: [0, 100],
      },
      tracks: [{ name: 'hap1' }, { name: 'hap2' }, { name: 'hap3' }],
      offsets: [0, 2, 2, 2],
      stretches: {
        starts: [0, 100],
        bp: [100, 100],
        against: [0, 0],
        offBefore: [0, 5000],
      },
      leadBp: [0, 5000, 3000],
      tailBp: [0, 0, 2000],
    }
    const result = foldRuns(input, { threshold: 50 })
    expect(foldRunsProblems(input, result)).toEqual([])
    if (!result.folded) {
      throw new Error(result.reason)
    }
    expect(result.tracks.map(track => track.sequence.join(' '))).toEqual([
      'a b',
      'a ins:a:5000 b',
      'off:2:5000',
      'off:3:5000',
    ])
    expect(result.members['off:2:5000']).toEqual([])
    expect(result.walks.slice(2).map(walk => walk.steps)).toEqual([[], []])
  })
})

describe('stretches split into single nodes fold the same', () => {
  test('on 3,000 seeded random graphs, with ends', () => {
    let compared = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes, tracks, options } = randomGraph(seed, true)
      const known = new Set(nodes.map(node => node.name))
      const readable = tracks.every(track =>
        track.sequence.every(step => known.has(nodeName(step))),
      )
      if (readable) {
        const { input } = stepsToRuns(nodes, tracks, options.reference ?? 0)
        const start = input.reference.starts[0] ?? 0
        const ends = randomEnds(seed, input.tracks.length, start, start + 5000)
        const { reference: _, ...rest } = options
        const starts: number[] = []
        const bp: number[] = []
        const against: number[] = []
        const offBefore: number[] = []
        const offsets = [0]
        const nodeStarts = Array.from(input.reference.starts)
        const lengths = input.reference.nodes.map(n => n.sequenceLength)
        input.tracks.forEach((_track, t) => {
          for (let k = input.offsets[t]!; k < input.offsets[t + 1]!; k++) {
            const from = nodeStarts.indexOf(input.stretches.starts[k]!)
            let covered = 0
            const nodesIn: number[] = []
            for (let i = from; covered < input.stretches.bp[k]!; i++) {
              nodesIn.push(i)
              covered += lengths[i]!
            }
            const reversed = input.stretches.against[k] !== 0
            const walked = reversed ? nodesIn.reverse() : nodesIn
            walked.forEach((i, j) => {
              starts.push(nodeStarts[i]!)
              bp.push(lengths[i]!)
              against.push(Number(reversed))
              offBefore.push(j === 0 ? input.stretches.offBefore[k]! : 0)
            })
          }
          offsets.push(starts.length)
        })
        const split: RunsInput = {
          ...input,
          offsets,
          stretches: { starts, bp, against, offBefore },
        }
        try {
          expect(
            firstDifference(
              foldRuns({ ...split, ends }, rest),
              foldRuns({ ...input, ends }, rest),
            ),
          ).toBe('')
        } catch (error) {
          throw new Error(`seed ${seed}: ${String(error)}`, { cause: error })
        }
        compared += 1
      }
    }
    expect(compared).toBeGreaterThan(2500)
  }, 180_000)
})
