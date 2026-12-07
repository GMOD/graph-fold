import { endStep, firstRef, lastRef } from './chain.ts'
import { firstLoaded } from './length-only.ts'
import { bpOf } from './steps.ts'
import {
  boxVisits,
  endBoxes,
  endPlace,
  inWalkOrder,
  joinPlace,
  stretch,
} from './stretches.ts'
import { ownVisit } from './visits.ts'
import {
  openVisit,
  reportInversion,
  reportOpen,
  reportOutOfOrder,
  reportRunDetours,
  walkEnd,
} from './walk-branches.ts'
import { inRefOrder, piecesOf } from './walk-runs.ts'

import type { Fold } from './fold-state.ts'
import type { BoxedVisit } from './stretches.ts'
import type { Visit, WalkScope } from './visits.ts'
import type { Detour, DrawnRun } from './walk-runs.ts'

function insertionVisit(
  { frame, nodes }: Fold,
  { mostlyReversed }: WalkScope,
  detour: Detour,
  boxing: boolean,
  reversed: boolean,
) {
  const { refNameAt, refPos } = frame
  const name =
    detour.right > detour.left
      ? `ins:${refNameAt(detour.left - 1)}:${detour.inserted}:${refNameAt(detour.right)}`
      : `ins:${refNameAt(detour.left - 1)}:${detour.inserted}`
  const node = boxing
    ? nodes.insideInversion(name, detour.inserted, detour)
    : nodes.branchNode(name, detour.inserted, detour)
  nodes.replaces(node, refPos(detour.left), refPos(detour.rejoins))
  return ownVisit(node, detour.inserted, boxing ? mostlyReversed : reversed)
}

function enterRun(fold: Fold, scope: WalkScope, run: DrawnRun, r: number) {
  const { frame } = fold
  const { walk, visits, leave } = scope
  const first = run.anchors[0]!
  const before = walk.runs[r - 1]
  const entered = run.reversed ? run.end : run.start
  const leadOpen = before === undefined ? walk.opens[0] : undefined
  const leadNode =
    leadOpen === undefined ? undefined : reportOpen(fold, scope, leadOpen)
  const leadPlace = endPlace(frame, firstRef(first), run.reversed, run.reversed)
  let leadBoxBp = 0
  if (before === undefined) {
    if (leadOpen === undefined && walk.told[0] === true) {
      walkEnd(fold, scope, entered, !run.reversed, true)
    }
    if (walk.read[0] !== true) {
      stretch(
        fold,
        scope,
        leadPlace,
        0,
        first.at,
        first.bp,
        entered,
        undefined,
        'overhang',
      )
    } else if (leadOpen !== undefined && leadNode !== undefined) {
      openVisit(
        fold,
        scope,
        leadOpen,
        leadNode,
        run.reversed,
        0,
        first.at,
        first.bp,
      )
    } else if (leadOpen === undefined) {
      leadBoxBp = endBoxes(fold, scope, leadPlace, 0, first.at, entered)
    }
  } else {
    const reached = before.reversed ? before.start : before.end
    const left = before.anchors.at(-1)!
    const joined = joinPlace(
      frame,
      lastRef(left),
      before.reversed,
      firstRef(first),
      run.reversed,
    )
    stretch(
      fold,
      scope,
      joined,
      endStep(left),
      first.at,
      first.bp - frame.endBp(left),
      joined.flipped ? entered : reached,
      visits.at(-1),
      'junction',
    )
    if (before.reversed === run.reversed) {
      reportOutOfOrder(fold, scope, run, entered, reached)
    }
  }
  if (
    before === undefined &&
    walk.read[0] === true &&
    leadNode === undefined &&
    first.at > 0
  ) {
    leave(first.bp - leadBoxBp)
  }
}

function runElements(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  pieces: ReturnType<typeof piecesOf>,
) {
  const { frame, boxed, backbone, nodes } = fold
  const { walk, mostlyReversed, against } = scope
  const boxing = boxed && against(run)
  const bySegment = new Map<number, Visit>()
  const byPair = new Map<number, Visit>()
  const elements: Visit[] = []
  const boxedAt = new Map<number, BoxedVisit[]>()
  for (const { from, to, detour } of pieces) {
    for (const s of backbone.segmentsIn(from, to)) {
      const segment = backbone.segments[s]!
      const visit: Visit = {
        node: boxing ? nodes.invertedCopy(segment.name) : segment.name,
        reversed: boxing ? mostlyReversed : run.reversed,
        length: segment.length,
        walked: 0,
        extra: 0,
        clipped:
          segment.length -
          frame.refBp(Math.max(from, segment.start), Math.min(to, segment.end)),
        largestHidden: 0,
        largestSkipped: 0,
      }
      bySegment.set(s, visit)
      elements.push(visit)
    }
    if (detour !== undefined) {
      const boxes = boxVisits(fold, scope, detour.boxes, detour)
      boxedAt.set(detour.pair, boxes)
      const allele =
        detour.inserted > 0
          ? insertionVisit(fold, scope, detour, boxing, run.reversed)
          : undefined
      if (allele !== undefined) {
        byPair.set(detour.pair, allele)
      }
      const hollow = walk.lengthOnly(detour.held.from, detour.held.to)
      elements.push(
        ...inRefOrder(
          run,
          inWalkOrder([
            ...boxes,
            ...(allele === undefined
              ? []
              : [
                  {
                    at: firstLoaded(detour.held.from, hollow),
                    visit: allele,
                  },
                ]),
          ]),
        ),
      )
    }
  }
  return { bySegment, byPair, boxedAt, runVisits: inRefOrder(run, elements) }
}

function followAnchors(
  { frame, backbone }: Fold,
  { walk, absorb, absorbAround, hide, hideLengthOnly }: WalkScope,
  run: DrawnRun,
  { bySegment, byPair, boxedAt, runVisits }: ReturnType<typeof runElements>,
) {
  const { refBp, endBp } = frame
  const { segments, segmentOf, segmentsIn } = backbone
  const skips = new Set(
    run.drawn.flatMap(d => (d.right > d.left ? [d.pair] : [])),
  )
  let home = runVisits[0]!
  run.anchors.forEach((anchor, pair) => {
    if (pair > 0) {
      const before = run.anchors[pair - 1]!
      const drawnAs = byPair.get(pair)
      const gapBp = anchor.bp - endBp(before)
      const from = endStep(before)
      const hollowBp = bpOf(walk.lengthOnly(from, anchor.at))
      const boxes = boxedAt.get(pair) ?? []
      const boxBp = bpOf(boxes.map(({ visit }) => visit))
      const skipped = boxes.flatMap(box => box.steps)
      hideLengthOnly(hollowBp - boxBp)
      if (drawnAs === undefined) {
        hide(home, from, anchor.at, skipped, gapBp - boxBp, gapBp - hollowBp)
      } else {
        absorbAround(drawnAs, from, anchor.at, skipped, gapBp - boxBp)
      }
      const left = Math.min(lastRef(before), firstRef(anchor)) + 1
      const right = Math.max(lastRef(before), firstRef(anchor))
      if (!skips.has(pair) && right > left) {
        for (const s of segmentsIn(left, right)) {
          const visit = bySegment.get(s) ?? home
          visit.largestSkipped = Math.max(
            visit.largestSkipped,
            refBp(left, right),
          )
        }
      }
    }
    const lowest = segmentOf[anchor.from]!
    const highest = segmentOf[anchor.to - 1]!
    for (let k = 0; k <= highest - lowest; k++) {
      const s = anchor.reversed ? highest - k : lowest + k
      const from = Math.max(anchor.from, segments[s]!.start)
      const to = Math.min(anchor.to, segments[s]!.end)
      const visit = bySegment.get(s)
      if (visit === undefined) {
        const at = anchor.reversed
          ? anchor.at + anchor.to - to
          : anchor.at + from - anchor.from
        absorb(home, at, at + to - from, refBp(from, to))
      } else {
        visit.walked += refBp(from, to)
        home = visit
      }
    }
  })
}

function leaveWalk(fold: Fold, scope: WalkScope, run: DrawnRun) {
  const { frame } = fold
  const { walk, leave } = scope
  const last = run.anchors.at(-1)!
  const left = run.reversed ? run.start : run.end
  const tailOpen = walk.opens[1]
  const tailNode =
    tailOpen === undefined ? undefined : reportOpen(fold, scope, tailOpen)
  const tailPlace = endPlace(frame, lastRef(last), !run.reversed, run.reversed)
  if (tailOpen === undefined && walk.read[1] !== true) {
    stretch(
      fold,
      scope,
      tailPlace,
      endStep(last),
      walk.steps,
      walk.bp - frame.endBp(last),
      left,
      undefined,
      'overhang',
    )
    if (walk.told[1] === true) {
      walkEnd(fold, scope, left, run.reversed, false)
    }
  } else if (tailOpen !== undefined && tailNode !== undefined) {
    openVisit(
      fold,
      scope,
      tailOpen,
      tailNode,
      run.reversed,
      endStep(last),
      walk.steps,
      walk.bp - frame.endBp(last),
    )
  } else {
    if (tailOpen === undefined && walk.told[1] === true) {
      walkEnd(fold, scope, left, run.reversed, false)
    }
    const tailBoxBp =
      tailOpen === undefined
        ? endBoxes(fold, scope, tailPlace, endStep(last), walk.steps, left)
        : 0
    if (walk.steps > endStep(last)) {
      leave(walk.bp - frame.endBp(last) - tailBoxBp)
    }
  }
}

export function foldRun(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  r: number,
) {
  enterRun(fold, scope, run, r)
  const pieces = piecesOf(run)
  reportInversion(fold, scope, run, r, pieces)
  const elements = runElements(fold, scope, run, pieces)
  for (const visit of elements.runVisits) {
    scope.visits.push(visit)
  }
  followAnchors(fold, scope, run, elements)
  reportRunDetours(fold, scope, run, elements.boxedAt, elements.byPair)
  if (r === scope.walk.runs.length - 1) {
    leaveWalk(fold, scope, run)
  }
}
