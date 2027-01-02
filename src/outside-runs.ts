import { endStep, firstRef, lastRef } from './chain.ts'
import { alleleKey } from './cluster.ts'
import { junctionBetween } from './junctions.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { entryOf, exitOf } from './prepare-walks.ts'
import { bpOf } from './steps.ts'
import { inWalkOrder, lengthOnlyVisits, ownVisit } from './visits.ts'
import {
  reportLengthOnlyAt,
  reportOpen,
  reportOutOfOrder,
  reportOutsideRun,
  reportStrandSwitch,
  reportWalkEnd,
} from './walk-branches.ts'

import type { Allele } from './cluster.ts'
import type { Fold } from './fold-window.ts'
import type { OpenEnd, PlacedRun, Side } from './prepare-walks.ts'
import type { ReferenceFrame } from './reference.ts'
import type { Visit, WalkScope } from './visits.ts'
import type { InvertedSpan } from './walk-branches.ts'

export interface Place {
  label: string
  flipped: boolean
}

interface Unanchored {
  place: Place
  from: number
  to: number
  bp: number
  boundary: number
  allele?: Allele | undefined
}

function endPlace({ refNameAt }: ReferenceFrame, run: PlacedRun, side: Side) {
  const ref =
    side === 'lead' ? firstRef(run.anchors[0]!) : lastRef(run.anchors.at(-1)!)
  const onRight = (side === 'tail') !== run.reversed
  return {
    label: `${onRight ? 'tail' : 'lead'}:${refNameAt(ref)}`,
    flipped: run.reversed,
  } satisfies Place
}

function unanchoredEnd(
  { frame }: Fold,
  { walk }: WalkScope,
  run: PlacedRun,
  side: Side,
) {
  const first = run.anchors[0]!
  const last = run.anchors.at(-1)!
  const place = endPlace(frame, run, side)
  return side === 'lead'
    ? { place, from: 0, to: first.at, bp: first.bp, boundary: entryOf(run) }
    : {
        place,
        from: endStep(last),
        to: walk.steps,
        bp: walk.bp - frame.endBp(last),
        boundary: exitOf(run),
      }
}

function foldUnanchored(
  fold: Fold,
  scope: WalkScope,
  {
    place,
    from,
    to,
    bp,
    boundary,
    allele,
    hideIn,
    form,
  }: Unanchored & { hideIn?: Visit | undefined; form: 'overhang' | 'junction' },
) {
  const { threshold, nodes, leaderOf } = fold
  const { walk, visits, absorbAround, hide, hideLengthOnly } = scope
  const lengthOnly = walk.lengthOnly(from, to)
  const loadedBp = bp - bpOf(lengthOnly)
  const groups = lengthOnlyVisits(
    fold,
    scope,
    lengthOnlyGroups(lengthOnly, threshold, {
      keepShort: hideIn === undefined,
    }),
  )
  const own = groups.map(({ visit }) => visit)
  const groupBp = bpOf(own)
  const skipped = groups.flatMap(group => group.steps)
  const drawnBp =
    (allele === undefined ? undefined : leaderOf.get(alleleKey(allele)))
      ?.inserted ?? loadedBp
  const node =
    loadedBp >= threshold || (hideIn === undefined && loadedBp > 0)
      ? nodes.branchNode(`${place.label}:${drawnBp}`, drawnBp)
      : undefined
  const loaded =
    node === undefined ? undefined : ownVisit(node, drawnBp, place.flipped)
  hideLengthOnly(bpOf(lengthOnly) - groupBp)
  if (loaded !== undefined) {
    absorbAround(loaded, from, to, skipped, bp - groupBp)
  } else if (hideIn !== undefined && to > from) {
    hide(hideIn, from, to, skipped, bp - groupBp, loadedBp)
  } else if (own[0] !== undefined) {
    absorbAround(own[0], from, to, skipped, bp - groupBp)
  }
  visits.push(
    ...inWalkOrder(
      groups,
      loaded === undefined
        ? undefined
        : { visit: loaded, from, to, lengthOnly },
      walk.backward,
    ),
  )
  if (node !== undefined) {
    reportOutsideRun(fold, scope, {
      node,
      form,
      insertedBp: drawnBp,
      boundary,
      allele,
    })
  }
  if (own.length > 0) {
    reportLengthOnlyAt(fold, scope, own, place, boundary)
  }
}

function foldEndLengthOnly(
  fold: Fold,
  scope: WalkScope,
  { place, from, to, boundary }: Unanchored,
) {
  const groups = lengthOnlyVisits(
    fold,
    scope,
    lengthOnlyGroups(scope.walk.lengthOnly(from, to), fold.threshold, {
      keepShort: true,
    }),
  )
  const own = groups.map(({ visit }) => visit)
  scope.visits.push(...own)
  if (own.length > 0) {
    reportLengthOnlyAt(fold, scope, own, place, boundary)
  }
  return bpOf(own)
}

function openVisit(
  { nodes }: Fold,
  { visits, absorb }: WalkScope,
  { open, node, reversed }: { open: OpenEnd; node: string; reversed: boolean },
  { from, to, bp }: Unanchored,
) {
  const visit = ownVisit(node, nodes.lengthOf(node), reversed)
  absorb(visit, from, to, bp)
  visit.clipped = Math.max(0, open.own - bp)
  visits.push(visit)
}

export function foldWalkEnd(
  fold: Fold,
  scope: WalkScope,
  run: PlacedRun,
  side: Side,
  inverted: InvertedSpan | undefined,
) {
  const { walk, leave } = scope
  const { read, nowhere, open, turns } = walk[side]
  const overhang = unanchoredEnd(fold, scope, run, side)
  const node = open === undefined ? undefined : reportOpen(fold, scope, open)
  if (!read) {
    if (side === 'lead') {
      reportWalkEnd(fold, scope, run, side)
    }
    foldUnanchored(fold, scope, { ...overhang, form: 'overhang' })
    if (side === 'tail') {
      reportWalkEnd(fold, scope, run, side)
    }
  } else if (open !== undefined && node !== undefined) {
    openVisit(fold, scope, { open, node, reversed: run.reversed }, overhang)
  } else {
    if (nowhere) {
      reportWalkEnd(fold, scope, run, side)
    }
    // an inversion up to this end of the run has a branch that shows the turn
    const at = side === 'lead' ? entryOf(run) : exitOf(run)
    if (turns && inverted?.start !== at && inverted?.end !== at) {
      reportStrandSwitch(fold, scope, run, side)
    }
    const lengthOnlyBp =
      open === undefined ? foldEndLengthOnly(fold, scope, overhang) : 0
    if (overhang.to > overhang.from) {
      leave(overhang.bp - lengthOnlyBp)
    }
  }
}

export function foldJunction(
  fold: Fold,
  scope: WalkScope,
  before: PlacedRun,
  run: PlacedRun,
) {
  const { walk, visits } = scope
  const { allele, ...held } = junctionBetween(
    fold.frame,
    walk,
    before,
    run,
    fold.threshold,
  )
  foldUnanchored(fold, scope, {
    ...held,
    allele: fold.clusterJunctions ? allele : undefined,
    hideIn: visits.at(-1),
    form: 'junction',
  })
  reportOutOfOrder(fold, scope, before, run)
}
