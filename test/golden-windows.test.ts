import { basename } from 'node:path'

import { expect, test } from 'vitest'

import { foldGraph } from '../src/index.ts'
import { goldenDirectory, goldenFailure } from './golden.ts'
import { firstDifference } from './helpers.ts'
import { committedWindows, readWindow } from './windows.ts'

import type { FoldOptions, InputNode, InputTrack } from '../src/index.ts'
import type { Case } from './golden.ts'

const panSN = (name: string | undefined) =>
  name?.split('#', 2).join('#') ?? 'unnamed'

function windowCases(file: string) {
  const window: {
    nodes: InputNode[]
    tracks: InputTrack[]
    revisited: number
  } = readWindow(file)
  const named = window.tracks.map(track => ({
    ...track,
    haplotype: panSN(track.name),
  }))
  const fold = (tracks: InputTrack[], options: FoldOptions) =>
    foldGraph(window.nodes, tracks, {
      ...options,
      referenceRevisits: window.revisited,
    })
  const cases: Case[] = [50, 236, 1000, 5000].flatMap(threshold =>
    [false, true].flatMap(cluster =>
      (['walk', 'box'] as const).flatMap(inversions => {
        const options = { threshold, cluster, inversions }
        const at = `${threshold} bp, cluster ${cluster}, inversions ${inversions}`
        return [
          { name: at, fold: () => fold(window.tracks, options) },
          { name: `${at}, haplotypes`, fold: () => fold(named, options) },
        ]
      }),
    ),
  )
  const open: Case[] = [false, true].map(cluster => ({
    name: `1000 bp, cluster ${cluster}, inversions walk, open sites all`,
    fold: () =>
      fold(window.tracks, {
        threshold: 1000,
        cluster,
        inversions: 'walk',
        openSites: 'all',
      }),
  }))
  return [...cases, ...open]
}

test.each(committedWindows)(
  '%s folds as the golden corpus stores it at 50, 236, 1000 and 5000 bp, clustered or not, boxed or not, with haplotypes or not, and with every site open at 1000 bp',
  file => {
    const window = basename(file).replace(/\.json(\.gz)?$/, '')
    const found = Object.fromEntries(
      windowCases(file).map(({ name, fold }) => [name, fold()]),
    )
    expect(
      goldenFailure(
        `${goldenDirectory}/${window}.json.br`,
        found,
        () => window,
        ([first = ''], stored) =>
          `${first}${firstDifference(JSON.parse(JSON.stringify(found[first] ?? null)), stored[first])}`,
      ),
    ).toBe('')
  },
  60_000,
)
