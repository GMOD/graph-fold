import { createHash } from 'node:crypto'

import { expect, test } from 'vitest'

import {
  goldenDirectory,
  goldenFailure,
  readGolden,
  seedGroup,
  update,
} from './golden.ts'
import { firstDifference } from './helpers.ts'
import { randomCases, runSeeds, seeds, siblingSeeds } from './random-cases.ts'

import type { Results } from './golden.ts'

const sampleSeeds = 100
const hashes = `${goldenDirectory}/random.json.br`
const sampled = `${goldenDirectory}/random-sample.json.br`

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

test(`${seeds.toLocaleString('en')} seeded random graphs fold as the golden corpus stores them: plain, with ends, every site open, some nodes length only, at a threshold an end's own bp or two alleles' difference makes, the first ${runSeeds.toLocaleString('en')} read as runs, and the first ${siblingSeeds.toLocaleString('en')} with siblings of each walk, clustered`, () => {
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
}, 300_000)
