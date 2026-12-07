import { lengthOnlyGroups } from './length-only.ts'
import { foldRun } from './run-visits.ts'
import { bpOf, stepText } from './steps.ts'
import {
  foldedSteps,
  inWalkOrder,
  lengthOnlyVisits,
  ownVisit,
  walkScope,
} from './visits.ts'
import { reportRepeats, reportUnwalked } from './walk-branches.ts'

import type { Fold } from './fold-window.ts'
import type { DrawnWalk } from './sites.ts'
import type { FoldedStep } from './types.ts'
import type { WalkScope } from './visits.ts'

function offReference(fold: Fold, scope: WalkScope) {
  const { walk, visits, absorbAround } = scope
  const lengthOnly = walk.lengthOnly(0, walk.steps)
  const loadedBp = walk.bp - bpOf(lengthOnly)
  const groups = lengthOnlyVisits(
    fold,
    scope,
    lengthOnlyGroups(lengthOnly, fold.threshold, { keepShort: true }),
  )
  const skipped = groups.flatMap(group => group.steps)
  const loaded =
    loadedBp > 0
      ? ownVisit(
          fold.nodes.branchNode(`off:${walk.index}:${loadedBp}`, loadedBp),
          loadedBp,
          false,
        )
      : undefined
  const holder = loaded ?? groups[0]?.visit
  if (holder !== undefined) {
    absorbAround(holder, 0, walk.steps, skipped, loadedBp)
  }
  visits.push(
    ...inWalkOrder(
      groups,
      loaded === undefined
        ? undefined
        : { visit: loaded, from: 0, to: walk.steps, lengthOnly },
      walk.backward,
    ),
  )
}

export function foldWalk(fold: Fold, walk: DrawnWalk) {
  const scope = walkScope(fold, walk)
  const { visits, totals } = scope
  reportRepeats(fold, scope)
  reportUnwalked(fold, scope)
  walk.runs.forEach((run, r) => {
    foldRun(fold, scope, run, r)
  })
  if (walk.runs.length === 0) {
    offReference(fold, scope)
  }
  const steps = foldedSteps(visits)
  const total = (pick: (step: FoldedStep) => number) =>
    steps.reduce((sum, step) => sum + pick(step), 0)
  return {
    walk,
    sequence: visits.map(v => stepText(v.node, v.reversed)),
    originalBp: walk.bp,
    foldedBp: visits.reduce((sum, v) => sum + v.length, 0),
    insertedBp: total(s => s.insertedBp),
    skippedBp: total(s => s.skippedBp),
    clippedBp: total(s => s.clippedBp),
    outerBp: totals.outerBp,
    lengthOnlyBp: totals.lengthOnlyBp,
    steps,
  }
}

export type FoldedWalkDraft = ReturnType<typeof foldWalk>
