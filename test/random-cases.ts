// the cases of the random golden corpus, each with the input it folds
import { foldGraph, foldRuns } from '../src/index.ts'
import { nodeName } from './helpers.ts'
import {
  holding,
  randomEnds,
  randomEndsHolding,
  randomGraph,
  randomSiblings,
  seeded,
} from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type { FoldResult, InputNode, InputTrack } from '../src/index.ts'
import type { Case } from './golden.ts'

export const seeds = 3000
export const runSeeds = 1000
export const siblingSeeds = 1000

export interface RandomCase extends Case {
  read: { nodes: InputNode[]; tracks: InputTrack[]; reference: number }
}

function lengthOnly(nodes: InputNode[], seed: number) {
  return nodes.map((node, i) =>
    node.name.startsWith('x') && (i + seed) % 2 === 0
      ? { ...node, lengthOnly: true }
      : node,
  )
}

function runsCases(seed: number) {
  const { nodes, tracks, options } = randomGraph(seed, true)
  const known = new Set(nodes.map(node => node.name))
  const readable = tracks.every(track =>
    track.sequence.every(step => known.has(nodeName(step))),
  )
  const reference = options.reference ?? 0
  const { input } = stepsToRuns(nodes, tracks, reference)
  const { reference: _, ...rest } = options
  const start = tracks[reference]?.indexOfFirstBase ?? 0
  const ends = holding(
    randomEnds(seed, tracks.length - 1, start, start + 5000),
    input.leadBp,
    input.tailBp,
  )
  // foldRuns puts the reference track first
  const read = {
    nodes,
    tracks: [tracks[reference]!, ...tracks.filter((_, t) => t !== reference)],
    reference: 0,
  }
  const cases: RandomCase[] =
    seed <= runSeeds && readable
      ? [
          { name: `runs ${seed}`, read, fold: () => foldRuns(input, rest) },
          {
            name: `runs ends ${seed}`,
            read,
            fold: () => foldRuns({ ...input, ends }, rest),
          },
        ]
      : []
  return cases
}

function alleleGaps(fold: FoldResult) {
  return fold.folded
    ? fold.branches.flatMap(branch => {
        const sizes = [
          ...new Set((branch.alleles ?? []).map(allele => allele.insertedBp)),
        ].sort((a, b) => a - b)
        return sizes.flatMap((size, i) => {
          const gap = (sizes[i + 1] ?? size) - size
          return gap > 0 && gap <= size ? [gap] : []
        })
      })
    : []
}

function edgeCases(seed: number) {
  const { nodes, tracks, options } = randomGraph(seed, true)
  const random = seeded(seed * 104_729 + 1)
  const ends = randomEndsHolding(seed, nodes, tracks, options.reference)
  const owned = [ends.before, ends.after].flatMap(table =>
    table.ownBp.filter((bp, row) => bp > 0 && table.kinds[row] === 'beyond'),
  )
  const gaps = alleleGaps(
    foldGraph(nodes, tracks, {
      ...options,
      threshold: 1,
      cluster: true,
      openSites: [],
    }),
  )
  const read = { nodes, tracks, reference: options.reference ?? 0 }
  const own = owned.length > 0 ? random.pick(owned) : undefined
  const gap = gaps.length > 0 ? random.pick(gaps) : undefined
  const atOwn: RandomCase[] =
    own === undefined
      ? []
      : [
          {
            name: `edge own ${seed}`,
            read,
            fold: () =>
              foldGraph(nodes, tracks, { ...options, threshold: own, ends }),
          },
        ]
  const atGap: RandomCase[] =
    gap === undefined
      ? []
      : [
          {
            name: `edge allele ${seed}`,
            read,
            fold: () =>
              foldGraph(nodes, tracks, {
                ...options,
                threshold: gap,
                cluster: true,
                openSites: 'all',
              }),
          },
        ]
  return [...atOwn, ...atGap]
}

function siblingCases(seed: number) {
  const { nodes, tracks, options } = randomSiblings(seed)
  const shifted = randomSiblings(seed, 0.2)
  const cases: RandomCase[] =
    seed <= siblingSeeds
      ? [
          {
            name: `siblings ${seed}`,
            read: { nodes, tracks, reference: options.reference ?? 0 },
            fold: () => foldGraph(nodes, tracks, options),
          },
          {
            name: `snapped ${seed}`,
            read: {
              nodes: shifted.nodes,
              tracks: shifted.tracks,
              reference: shifted.options.reference ?? 0,
            },
            fold: () =>
              foldGraph(shifted.nodes, shifted.tracks, {
                ...shifted.options,
                snap: 20,
              }),
          },
        ]
      : []
  return cases
}

export function randomCases(seed: number): RandomCase[] {
  const graph = randomGraph(seed)
  const placed = randomGraph(seed, true)
  const withEnds = (
    group: string,
    { nodes, tracks, options }: typeof graph,
  ): RandomCase[] => [
    {
      name: `${group} ${seed}`,
      read: { nodes, tracks, reference: options.reference ?? 0 },
      fold: () => foldGraph(nodes, tracks, options),
    },
    {
      name: `${group} ends ${seed}`,
      read: { nodes, tracks, reference: options.reference ?? 0 },
      fold: () =>
        foldGraph(nodes, tracks, {
          ...options,
          ends: randomEndsHolding(seed, nodes, tracks, options.reference),
        }),
    },
  ]
  return [
    ...withEnds('graph', graph),
    {
      name: `graph open ${seed}`,
      read: {
        nodes: graph.nodes,
        tracks: graph.tracks,
        reference: graph.options.reference ?? 0,
      },
      fold: () =>
        foldGraph(graph.nodes, graph.tracks, {
          ...graph.options,
          openSites: 'all',
        }),
    },
    ...withEnds('placed', placed),
    ...withEnds('length-only', {
      ...placed,
      nodes: lengthOnly(placed.nodes, seed),
    }),
    ...runsCases(seed),
    ...edgeCases(seed),
    ...siblingCases(seed),
  ]
}
