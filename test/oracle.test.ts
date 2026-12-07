import { describe, expect, test } from 'vitest'

import { chainWalk } from '../src/chain.ts'
import { foldGraph } from '../src/index.ts'
import { firstDifference } from './compare.ts'
import {
  chain as oracleChain,
  runBounds as oracleRunBounds,
  runsOf as oracleRunsOf,
} from './oracle/chain.ts'
import { foldGraph as oracleFold } from './oracle/fold.ts'
import { randomEnds, randomGraph } from './random.ts'
import { readWindow, windowFiles } from './windows.ts'

import type { Anchor } from '../src/chain.ts'
import type {
  FoldOptions,
  InputNode,
  InputTrack,
  WalkEnds,
} from '../src/index.ts'
import type { Run as OracleRun } from './oracle/chain.ts'
import type { RandomEnds } from './random.ts'

interface Window {
  nodes: InputNode[]
  tracks: InputTrack[]
  revisited: number
}

interface Graph {
  nodes: InputNode[]
  tracks: InputTrack[]
  options: FoldOptions
}

interface Allowance {
  input?: (graph: Graph, endsRead: boolean) => Graph | undefined
  oracleInput?: (graph: Graph) => Graph
  results?: (found: Shape, expected: Shape) => [Shape, Shape]
}

interface Shape {
  folded: boolean
  threshold: number
  members?: Record<string, string[]>
  tracks: {
    sequence: string[]
    variation?: { walks?: number; lengthOnlyBp?: unknown }
  }[]
  branches: {
    description?: string
    length?: number
    refStart: number
    refEnd: number
    insertedBp: number
    alleles?: { refStart: number; refEnd: number; insertedBp: number }[]
    site?: unknown
    kind?: string
    form?: string
    deletedBp?: number
    copies?: unknown
    nodes?: string[]
    tracks?: number[]
    haplotypes?: number
  }[]
  walks: { outerBp?: number; lengthOnlyBp?: number; track?: number }[]
  nodes?: {
    name: string
    kind?: string
    refStart?: number
    refEnd?: number
    replaces?: unknown
    site?: unknown
  }[]
}

const nameOf = (step: string) => step.replace(/^-/, '')

const allowances: Record<string, Allowance> = {
  'a walk stored back to front folds as its twin stored forward, where the oracle chained or turned the two apart, so each such walk is given to both folds as its twin; a graph where one has as many reference bp each way, so that which way it is stored is told by a tie-break, is not compared':
    { input: asForwardTwins },
  'a run that steps back less than the threshold to reference wholly before the run before it takes that reference out of order and is judged as any run, where the oracle took it for a repeat and dropped it, so a graph where the fold keeps such a run is not compared':
    { input: jumpsBackShort },
  'a branch has no description or length, as the fold writes no sentence and its sizes are insertedBp, deletedBp, refStart and refEnd':
    {
      results: (found, expected) => [
        found,
        {
          ...expected,
          branches: expected.branches.map(
            ({ description: _, length: __, ...branch }) => branch,
          ),
        },
      ],
    },
  "a walk's own bp before its first reference step and after its last are its outerBp, which the oracle does not have, and 0 wherever it is compared":
    {
      results: (found, expected) => [
        {
          ...found,
          walks: found.walks.map(({ outerBp, ...walk }) =>
            outerBp === 0 || outerBp === undefined
              ? walk
              : { outerBp, ...walk },
          ),
        },
        expected,
      ],
    },
  "a walk's lengthOnlyBp and its track's spread of them, which the oracle does not have, as it is given no length-only node":
    {
      results: (found, expected) => [
        {
          ...found,
          tracks: found.tracks.map(({ variation, ...track }) => {
            const { lengthOnlyBp: _, ...rest } = variation ?? {}
            return variation === undefined
              ? track
              : { ...track, variation: rest }
          }),
          walks: found.walks.map(({ lengthOnlyBp: _, ...walk }) => walk),
        },
        expected,
      ],
    },
  "a branch node's replaces, the reference every carrier leaves out, which the oracle does not have":
    {
      results: (found, expected) => [
        found.nodes === undefined
          ? found
          : {
              ...found,
              nodes: found.nodes.map(
                ({ replaces: _, site: __, ...node }) => node,
              ),
            },
        expected,
      ],
    },
  "a branch's site, where its walks leave and rejoin the reference, which the oracle does not have":
    {
      results: (found, expected) => [
        {
          ...found,
          branches: found.branches.map(({ site: _, ...branch }) => branch),
        },
        expected,
      ],
    },
  "a branch's form, which names what it is, a detour, a repeat or a walk end among them, which the oracle does not have":
    {
      results: (found, expected) => [
        {
          ...found,
          branches: found.branches.map(({ form: _, ...branch }) => branch),
        },
        expected,
      ],
    },
  'a lead:, tail: or join: node is named by its place on the reference and stepped reversed by a walk that reaches it back to front, where the oracle named it in walk order and stepped it forward, so such a node is compared under the name the oracle gave it, and a join: branch is placed where the name starts, where the oracle placed it where the walk left the reference, so branches at one place are compared in any order; a graph where a walk and its twin share one such node, or where walks that enter or leave one reference node at its two ends draw two, is not compared':
    {
      results: (found, expected) => {
        const renamed = inWalkOrder(found)
        const moved = new Map(
          [...renamed].flatMap(([name, names]) =>
            name.startsWith('join:') && !names.has(name)
              ? [[name, joinEnd(found, name)] as const]
              : [],
          ),
        )
        const placed = found.branches.map(branch => {
          const at = branch.nodes
            ?.map(node => moved.get(node))
            .find(end => end !== undefined)
          return at === undefined
            ? branch
            : { ...branch, refStart: at, refEnd: at }
        })
        const inPlaceOrder = (shape: Shape) =>
          moved.size === 0
            ? shape
            : {
                ...shape,
                branches: [...shape.branches].sort(
                  (a, b) =>
                    a.refStart - b.refStart ||
                    a.refEnd - b.refEnd ||
                    JSON.stringify(a).localeCompare(JSON.stringify(b)),
                ),
              }
        return [
          inPlaceOrder(
            JSON.parse(
              JSON.stringify({ ...found, branches: placed }).replaceAll(
                /"-?((?:lead|tail|join):[^"]*)"/g,
                (text, name: string) => {
                  const names = renamed.get(name)
                  return names === undefined ? text : `"${[...names][0]}"`
                },
              ),
            ),
          ),
          inPlaceOrder(expected),
        ]
      },
    },
  'a walk end, and reference a walk takes out of order, is one branch whichever way the walk is stored, where the oracle made one for each way, so such branches at one place are compared by the tracks that take them':
    {
      results: (found, expected) => {
        const ends = (shape: Shape) => {
          const merged = new Map<string, Shape['branches'][number]>()
          const branches = shape.branches.flatMap(branch => {
            const key = `${branch.refStart}:${branch.refEnd}:${branch.nodes?.join(' ')}`
            const end =
              branch.kind === 'other' &&
              branch.insertedBp === 0 &&
              branch.deletedBp === 0 &&
              branch.copies === undefined
            const seen = end ? merged.get(key) : undefined
            const { haplotypes: _, ...rest } = branch
            if (seen !== undefined) {
              seen.tracks = [
                ...new Set([...(seen.tracks ?? []), ...(branch.tracks ?? [])]),
              ].sort((a, b) => a - b)
            } else if (end) {
              merged.set(key, rest)
            }
            return seen !== undefined ? [] : end ? [merged.get(key)!] : [branch]
          })
          return { ...shape, branches }
        }
        return [ends(found), ends(expected)]
      },
    },
  "the distinct-walk count is dropped from each track's variation": {
    results: (found, expected) => [
      found,
      {
        ...expected,
        tracks: expected.tracks.map(({ variation, ...track }) => {
          const { walks: _, ...rest } = variation ?? {}
          return variation === undefined ? track : { ...track, variation: rest }
        }),
      },
    ],
  },
  "a walk with no step on the reference is one node of its own bp, off:<walk>:<bp>, which the oracle is given in its place, so such walks share no track even where their steps are the same, a walk of 0 bp off the reference steps nothing, and that node holds the walk's nodes and not the stand-in":
    {
      oracleInput: ({ nodes, tracks, options }) => {
        const lengths = new Map(
          nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
        )
        const reference = new Set(
          tracks[options.reference ?? 0]?.sequence.map(nameOf),
        )
        const standIns: InputNode[] = []
        const rewritten = tracks.map((track, index) => {
          const bp = track.sequence.reduce(
            (sum, step) => sum + (lengths.get(nameOf(step)) ?? 0),
            0,
          )
          const off =
            index !== (options.reference ?? 0) &&
            track.sequence.every(step => !reference.has(nameOf(step)))
          const name = `off:${index}:${bp}`
          if (off && bp > 0) {
            standIns.push({ name, sequenceLength: bp })
          }
          return off ? { ...track, sequence: bp > 0 ? [name] : [] } : track
        })
        return { nodes: [...nodes, ...standIns], tracks: rewritten, options }
      },
      results: (found, expected) => {
        const standIn = (members: Record<string, string[]> | undefined) =>
          Object.fromEntries(
            Object.entries(members ?? {}).map(([node, held]) => [
              node,
              node.startsWith('off:') ? [] : held,
            ]),
          )
        return found.folded
          ? [
              { ...found, members: standIn(found.members) },
              { ...expected, members: standIn(expected.members) },
            ]
          : [found, expected]
      },
    },
}

// The oracle clusters alleles whose breakpoints or lengths differ by up to
// a share of the larger; the fold clusters only alleles of identical
// breakpoints whose lengths differ by less than the threshold, so a clustered
// graph is compared only where neither fold clusters anything
function clustersAny({ branches }: Shape) {
  return branches.some(branch => (branch.alleles ?? []).length > 0)
}

function walkOrderName(name: string) {
  const flip = (step: string) =>
    step.startsWith('-') ? step.slice(1) : `-${step}`
  const [kind, ...rest] = name.split(':')
  const bp = rest.pop()
  return kind === 'join'
    ? ['join', ...rest.reverse().map(flip), bp].join(':')
    : [kind === 'lead' ? 'tail' : 'lead', ...rest, bp].join(':')
}

function inWalkOrder({ tracks }: Shape) {
  const renamed = new Map<string, Set<string>>()
  for (const { sequence } of tracks) {
    for (const step of sequence) {
      const name = nameOf(step)
      if (/^(lead|tail|join):/.test(name)) {
        renamed.set(
          name,
          (renamed.get(name) ?? new Set()).add(
            step.startsWith('-') ? walkOrderName(name) : name,
          ),
        )
      }
    }
  }
  return renamed
}

function joinEnd({ nodes }: Shape, name: string) {
  const end = name.split(':')[2] ?? ''
  const node = nameOf(end)
  const reference = (nodes ?? []).filter(n => n.kind === 'reference')
  return end.startsWith('-')
    ? reference.find(n => n.name === node || n.name.endsWith(`~${node}`))
        ?.refEnd
    : reference.find(n => n.name === node || n.name.startsWith(`${node}~`))
        ?.refStart
}

function sharedByTwins(shape: Shape) {
  const renamed = [...inWalkOrder(shape).values()]
  const names = renamed.flatMap(names => [...names])
  return (
    renamed.some(names => names.size > 1) || new Set(names).size < names.length
  )
}

const twinOf = (sequence: string[]) =>
  [...sequence]
    .reverse()
    .map(step => (step.startsWith('-') ? step.slice(1) : `-${step}`))

function oracleAnchors(
  sequence: string[],
  reference: Map<string, { ref: number; reversed: boolean }>,
) {
  return sequence.flatMap((step, at) => {
    const placed = reference.get(nameOf(step))
    return placed === undefined
      ? []
      : [
          {
            ref: placed.ref,
            reversed: step.startsWith('-') !== placed.reversed,
            step: at,
          },
        ]
  })
}

function referenceOf({ nodes, tracks, options }: Graph) {
  const referenceIndex = options.reference ?? 0
  const refSteps = tracks[referenceIndex]?.sequence ?? []
  const reference = new Map(
    refSteps.map((step, ref) => [
      nameOf(step),
      { ref, reversed: step.startsWith('-') },
    ]),
  )
  const lengths = new Map(
    nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
  )
  const offsets = [0]
  for (const step of refSteps) {
    offsets.push(offsets.at(-1)! + (lengths.get(nameOf(step)) ?? 0))
  }
  return {
    referenceIndex,
    reference,
    lengths,
    offsets,
    threshold: options.threshold ?? 50,
  }
}

function jumpsBackShort(graph: Graph, endsRead: boolean) {
  const { referenceIndex, reference, lengths, offsets, threshold } =
    referenceOf(graph)
  const short = (before: OracleRun, run: OracleRun) => {
    const reached = before.anchors.at(-1)!.ref
    const first = run.anchors[0]!.ref
    const jumpedBp = run.reversed
      ? offsets[first + 1]! - offsets[reached]!
      : offsets[reached + 1]! - offsets[first]!
    const later = oracleRunBounds(run)
    const earlier = oracleRunBounds(before)
    return (
      (run.reversed ? first >= reached : first <= reached) &&
      jumpedBp < threshold &&
      (later.end <= earlier.start || earlier.end <= later.start)
    )
  }
  const jumps = (sequence: string[]) => {
    const runs = oracleRunsOf(oracleAnchors(sequence, reference))
    return runs.some((run, r) => {
      const before = runs
        .slice(0, r)
        .findLast(earlier => earlier.reversed === run.reversed)
      return before !== undefined && short(before, run)
    })
  }
  const keptApart = (sequence: string[]) => {
    const anchors: Anchor[] = []
    let bp = 0
    sequence.forEach((step, at) => {
      const placed = reference.get(nameOf(step))
      if (placed !== undefined) {
        anchors.push({
          from: placed.ref,
          to: placed.ref + 1,
          reversed: step.startsWith('-') !== placed.reversed,
          at,
          bp,
        })
      }
      bp += lengths.get(nameOf(step)) ?? 0
    })
    const kept = chainWalk(
      { anchors, steps: sequence.length, bp },
      offsets,
      threshold,
      [endsRead, endsRead],
    ).runs.flatMap(run => run.anchors.map(anchor => anchor.at))
    const oracleKept = oracleChain(
      oracleAnchors(sequence, reference),
      offsets,
      threshold,
      endsRead,
    ).flatMap(run => run.anchors.map(anchor => anchor.step))
    return kept.join() !== oracleKept.join()
  }
  return graph.tracks.some(
    ({ sequence }, index) =>
      index !== referenceIndex && jumps(sequence) && keptApart(sequence),
  )
    ? undefined
    : graph
}

function asForwardTwins(graph: Graph, endsRead: boolean) {
  const { nodes, tracks, options } = graph
  const { referenceIndex, reference, offsets, threshold } = referenceOf(graph)
  const refBp = (ref: number) => offsets[ref + 1]! - offsets[ref]!
  const strandBp = (anchors: { ref: number; reversed: boolean }[]) => {
    const bp = [0, 0]
    for (const { ref, reversed } of anchors) {
      bp[Number(reversed)]! += refBp(ref)
    }
    return bp
  }
  const runsOf = (sequence: string[]) =>
    oracleChain(
      oracleAnchors(sequence, reference),
      offsets,
      threshold,
      endsRead,
    )
  const keptSteps = (sequence: string[]) =>
    runsOf(sequence).flatMap(run => run.anchors.map(anchor => anchor.step))
  const chainedApart = (sequence: string[]) => {
    const last = sequence.length - 1
    const mirrored = keptSteps(twinOf(sequence))
      .map(step => last - step)
      .reverse()
    return keptSteps(sequence).join() !== mirrored.join()
  }
  const turnsOnATie = (sequence: string[]) => {
    const runs = runsOf(sequence)
    const [forward, reversed] = strandBp(
      runs.flatMap(run =>
        run.anchors.map(({ ref }) => ({ ref, reversed: run.reversed })),
      ),
    )
    const hairpin = runs.some(
      (run, r) =>
        r > 0 &&
        runs[r - 1]!.reversed !== run.reversed &&
        runs[r - 1]!.anchors.at(-1)!.ref === run.anchors[0]!.ref,
    )
    return (
      hairpin ||
      (runs[0]?.reversed !== runs.at(-1)?.reversed && forward === reversed)
    )
  }
  const orientation = (sequence: string[]) => {
    const anchors = oracleAnchors(sequence, reference)
    const first = anchors[0]?.reversed
    const [forward, reversed] = strandBp(anchors)
    return first === anchors.at(-1)?.reversed
      ? first === true
        ? 'backward'
        : 'forward'
      : forward === reversed
        ? 'tied'
        : forward! < reversed!
          ? 'backward'
          : 'forward'
  }
  const read = tracks.map(({ sequence }, index) =>
    index !== referenceIndex &&
    (chainedApart(sequence) || turnsOnATie(sequence))
      ? orientation(sequence)
      : 'forward',
  )
  return read.includes('tied')
    ? undefined
    : {
        nodes,
        options,
        tracks: tracks.map((track, index) =>
          read[index] === 'backward'
            ? { ...track, sequence: twinOf(track.sequence) }
            : track,
        ),
      }
}

function allowedInput(graph: Graph, endsRead: boolean) {
  return Object.values(allowances).reduce<Graph | undefined>(
    (input, allowance) =>
      input === undefined || allowance.input === undefined
        ? input
        : allowance.input(input, endsRead),
    graph,
  )
}

function agrees(
  nodes: InputNode[],
  tracks: InputTrack[],
  options: FoldOptions,
  ends?: WalkEnds,
) {
  const given = allowedInput({ nodes, tracks, options }, ends !== undefined)
  return given === undefined ? false : agreesOn(given, ends)
}

function agreesOn(given: Graph, ends?: WalkEnds) {
  const { nodes, tracks, options } = given
  const original: Shape = JSON.parse(
    JSON.stringify(
      oracleFold(nodes, tracks, { ...options, endsRead: ends !== undefined }),
    ),
  )
  const found: Shape = JSON.parse(
    JSON.stringify(
      foldGraph(nodes, tracks, {
        ...options,
        ...(ends === undefined ? {} : { ends }),
      }),
    ),
  )
  return clustersAny(original) || clustersAny(found) || sharedByTwins(found)
    ? false
    : compared(given, original, ends)
}

function compared(given: Graph, original: Shape, ends?: WalkEnds) {
  const { nodes, tracks, options } = given
  const oracleInput = original.folded
    ? Object.values(allowances).reduce(
        (graph, allowance) => allowance.oracleInput?.(graph) ?? graph,
        given,
      )
    : given
  const plain: [Shape, Shape] = [
    JSON.parse(
      JSON.stringify(
        foldGraph(nodes, tracks, {
          ...options,
          ...(ends === undefined ? {} : { ends }),
        }),
      ),
    ),
    original.folded
      ? JSON.parse(
          JSON.stringify(
            oracleFold(oracleInput.nodes, oracleInput.tracks, {
              ...oracleInput.options,
              endsRead: ends !== undefined,
            }),
          ),
        )
      : original,
  ]
  const [found, expected] = Object.values(allowances).reduce(
    (pair, allowance) => allowance.results?.(pair[0], pair[1]) ?? pair,
    plain,
  )
  expect(firstDifference(found, expected)).toBe('')
  return true
}

const fixtures = windowFiles

const panSN = (name: string | undefined) =>
  name?.split('#', 2).join('#') ?? 'unnamed'

const COMPARED_AT_LEAST = 2800

const variants = [50, 236, 1000, 5000].flatMap(threshold =>
  [false, true].flatMap(cluster =>
    (['walk', 'box'] as const).map(inversions => ({
      threshold,
      cluster,
      inversions,
    })),
  ),
)

describe('foldGraph agrees with the 1.2.0 oracle', () => {
  describe.each(fixtures)('%s', file => {
    const window: Window = readWindow(file)
    const named = window.tracks.map(track => ({
      ...track,
      haplotype: panSN(track.name),
    }))
    test.each(variants)(
      'at $threshold bp, cluster $cluster, inversions $inversions',
      options => {
        const withRevisits = { ...options, referenceRevisits: window.revisited }
        agrees(window.nodes, window.tracks, withRevisits)
        agrees(window.nodes, named, withRevisits)
      },
      60_000,
    )
  })

  test('on 3,000 seeded random graphs', () => {
    let compared = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const { nodes, tracks, options } = randomGraph(seed)
      try {
        compared += Number(agrees(nodes, tracks, options))
      } catch (error) {
        throw new Error(`seed ${seed}: ${String(error)}`, { cause: error })
      }
    }
    expect(compared).toBeGreaterThan(COMPARED_AT_LEAST)
  }, 60_000)

  test('on 3,000 seeded random graphs given every end as nowhere, where no inversion is open and no walk has sequence off the reference past its first or last step', () => {
    let compared = 0
    for (let seed = 1; seed <= 3000; seed++) {
      const graph = randomGraph(seed)
      const ends = randomEnds(seed, graph.tracks.length, 0, 100_000)
      const unread = (table: RandomEnds['before']) => ({
        ...table,
        kinds: table.kinds.map(() => 'nowhere' as const),
      })
      const { nodes, tracks, options } = allowedInput(graph, true) ?? graph
      const oracle = oracleFold(nodes, tracks, { ...options, endsRead: true })
      const openInversion = oracle.branches.some(
        branch => branch.kind === 'inversion' && branch.open === true,
      )
      const onReference = new Set(
        tracks[options.reference ?? 0]?.sequence.map(nameOf),
      )
      const stub =
        oracle.nodes.some(
          node =>
            node.name.startsWith('lead:') || node.name.startsWith('tail:'),
        ) ||
        tracks.some(({ sequence }) => {
          const stepsOn = sequence.map(step => onReference.has(nameOf(step)))
          return stepsOn.includes(true) && !(stepsOn[0] && stepsOn.at(-1))
        })
      if (!openInversion && !stub) {
        try {
          compared += Number(
            agrees(nodes, tracks, options, {
              before: unread(ends.before),
              after: unread(ends.after),
            }),
          )
        } catch (error) {
          throw new Error(`seed ${seed}: ${String(error)}`, { cause: error })
        }
      }
    }
    expect(compared).toBeGreaterThan(500)
  }, 60_000)
})
