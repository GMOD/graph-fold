import { createHash } from 'node:crypto'

import { expect, test } from 'vitest'

import { foldGraph, foldRuns } from '../src/index.ts'
import {
  goldenDirectory,
  goldenFailure,
  readGolden,
  seedGroup,
  update,
} from './golden.ts'
import { firstDifference, nodeName } from './helpers.ts'
import {
  holding,
  randomEnds,
  randomEndsHolding,
  randomGraph,
  seeded,
} from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type { FoldResult, InputNode } from '../src/index.ts'
import type { Case, Results } from './golden.ts'

const seeds = 3000
const runSeeds = 1000
const sampleSeeds = 100
const hashes = `${goldenDirectory}/random.json.br`
const sampled = `${goldenDirectory}/random-sample.json.br`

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
  const cases: Case[] =
    seed <= runSeeds && readable
      ? [
          { name: `runs ${seed}`, fold: () => foldRuns(input, rest) },
          {
            name: `runs ends ${seed}`,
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
  const own = owned.length > 0 ? random.pick(owned) : undefined
  const gap = gaps.length > 0 ? random.pick(gaps) : undefined
  const atOwn: Case[] =
    own === undefined
      ? []
      : [
          {
            name: `edge own ${seed}`,
            fold: () =>
              foldGraph(nodes, tracks, { ...options, threshold: own, ends }),
          },
        ]
  const atGap: Case[] =
    gap === undefined
      ? []
      : [
          {
            name: `edge allele ${seed}`,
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

function randomCases(seed: number) {
  const graph = randomGraph(seed)
  const placed = randomGraph(seed, true)
  const withEnds = (
    group: string,
    { nodes, tracks, options }: typeof graph,
  ): Case[] => [
    { name: `${group} ${seed}`, fold: () => foldGraph(nodes, tracks, options) },
    {
      name: `${group} ends ${seed}`,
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
  ]
}

const seedOf = (name: string) => Number(name.split(' ').at(-1))

const hashOf = (result: unknown) =>
  createHash('sha256').update(JSON.stringify(result)).digest('hex').slice(0, 16)

function refolded(name: string) {
  const result = randomCases(seedOf(name))
    .find(fold => fold.name === name)
    ?.fold()
  const plain: unknown = JSON.parse(JSON.stringify(result ?? null))
  return plain
}

function shown(differing: string[]) {
  const name = differing.find(name => seedOf(name) <= sampleSeeds)
  return name === undefined
    ? `none of them is among the first ${sampleSeeds} seeds, whose results ${sampled} stores whole`
    : `${name}${firstDifference(refolded(name), readGolden(sampled)[name])}`
}

test(`${seeds.toLocaleString('en')} seeded random graphs fold as the golden corpus stores them: plain, with ends, every site open, some nodes length only, at a threshold an end's own bp or two alleles' difference makes, and the first ${runSeeds.toLocaleString('en')} read as runs`, () => {
  const found: Results = {}
  const sample: Results = {}
  for (let seed = 1; seed <= seeds; seed++) {
    for (const { name, fold } of randomCases(seed)) {
      const result = fold()
      found[name] = hashOf(result)
      if (seed <= sampleSeeds) {
        sample[name] = result
      }
    }
  }
  if (update) {
    goldenFailure(sampled, sample, seedGroup, () => '')
  }
  expect(goldenFailure(hashes, found, seedGroup, shown)).toBe('')
}, 60_000)
