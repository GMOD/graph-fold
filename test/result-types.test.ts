import { expect, test } from 'vitest'

import {
  branchGroups,
  branchLabels,
  crossingHaplotypes,
  foldGraph,
  foldProblems,
  foldRuns,
  foldRunsProblems,
  haplotypesBesideReference,
  mostCommonTracks,
} from '../src/index.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type {
  Folded,
  FoldedChanges,
  FoldedTotals,
  FoldedWalk,
  InputTrack,
  MergedSite,
  RunsFoldedAway,
  RunsInput,
  TotalsFolded,
  WalkFields,
} from '../src/index.ts'

// `pnpm typecheck` is what tests these: each `@ts-expect-error` is an error
// where the line under it compiles

const nodes = [
  { name: 'a', sequenceLength: 100 },
  { name: 'b', sequenceLength: 20 },
  { name: 'c', sequenceLength: 100 },
]
const tracks: InputTrack[] = [
  { name: 'ref', sequence: ['a', 'b', 'c'] },
  { name: 'hap', sequence: ['a', 'c'] },
]
const { input } = stepsToRuns(nodes, tracks, 0)
const by = { threshold: 50, apart: 50 }

// one stretch over the 20 bp the walk skips
const spanning = {
  offsets: [0, 1],
  stretches: { starts: [0], bp: [220], against: [0], offBefore: [0] },
}
const changes: FoldedChanges = {
  ...by,
  kind: 'changes',
  from: [0],
  to: [1],
  order: [0],
  starts: [100],
  skippedBp: [20],
  addedBp: [0],
}
const totals: FoldedTotals = {
  ...by,
  kind: 'totals',
  skippedBp: [20],
  addedBp: [0],
}

// what a program written for 6.2.1 does with a fold
function hiddenSites(fold: Folded<WalkFields>): MergedSite[] {
  return [...fold.mergedSites, ...fold.partlyMergedSites]
}
const readOf = ({ steps, passedNodes = [] }: FoldedWalk): number[] => [
  ...steps.map(
    step =>
      step.insertedBp -
      step.skippedBp +
      Math.max(step.largestInsertedBp, step.largestSkippedBp),
  ),
  ...passedNodes.map((passed): number =>
    (passed.reversed satisfies boolean) ? 1 : 0,
  ),
]

test('folds without totals have the types they had in 6.2.1', () => {
  const typed: RunsInput = input
  const results = [
    foldRuns(typed),
    foldRuns({ ...typed, ...spanning, foldedAway: changes }),
    foldRuns<WalkFields>(typed, { threshold: 50 }),
    foldGraph(nodes, tracks),
  ]
  const named: ReturnType<typeof foldRuns> = foldRuns(typed)
  expect(named.folded).toBe(true)
  for (const fold of results) {
    if (fold.folded) {
      expect(hiddenSites(fold)).toEqual([
        { leaves: 100, rejoins: 120, haplotypes: 1 },
      ])
      expect(fold.walks.flatMap(readOf)).toEqual([0])
    }
  }
  expect(foldProblems(nodes, tracks, foldGraph(nodes, tracks))).toEqual([])
})

test('a fold of totals, or of either form, has to be checked for what it can’t know', () => {
  const runs = { ...input, ...spanning, foldedAway: totals }
  const either: RunsInput<WalkFields, RunsFoldedAway> = runs
  const fold = foldRuns(runs)
  const other = foldRuns(either)
  if (!fold.folded || !other.folded) {
    throw new Error('unfolded')
  }
  // @ts-expect-error mergedSites can be absent
  expect(() => fold.mergedSites.length).toThrow(TypeError)
  // @ts-expect-error of an input of either form too
  expect(() => other.mergedSites.length).toThrow(TypeError)
  // @ts-expect-error a step's skippedBp can be absent
  const skipped: number[] = fold.walks[1]!.steps.map(step => step.skippedBp)
  expect(skipped).toEqual([20])
  // @ts-expect-error a program for 6.2.1's folds does not take it
  expect(() => hiddenSites(fold)).toThrow(TypeError)
  // @ts-expect-error nor does foldProblems, whose folds are foldGraph's
  foldProblems(nodes, tracks, fold)
  const checked: TotalsFolded<WalkFields> = fold
  expect(checked.mergedSites ?? []).toEqual([])
})

test('what reads a fold and needs none of that takes both', () => {
  const full = foldRuns(input)
  const known = foldRuns({ ...input, ...spanning, foldedAway: totals })
  const all = [input.reference.track, ...input.tracks]
  for (const fold of [full, known]) {
    if (!fold.folded) {
      throw new Error(fold.reason)
    }
    expect(haplotypesBesideReference(fold, all)).toBe(1)
    expect(branchGroups(fold, all)).toEqual([])
    expect(branchLabels(fold, all)).toEqual([])
    expect(crossingHaplotypes(fold, all)).toEqual([])
    expect(mostCommonTracks(fold, all).tracks.length).toBe(2)
  }
  expect(foldRunsProblems(input, full)).toEqual([])
  expect(
    foldRunsProblems({ ...input, ...spanning, foldedAway: totals }, known),
  ).toEqual([])
})
