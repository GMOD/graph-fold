import { endStep, firstRef, lastRef } from './chain.ts'
import { foldJunction, foldWalkEnd } from './outside-runs.ts'
import { inRefOrder, piecesOf } from './prepare-walks.ts'
import { bpOf } from './steps.ts'
import {
  inWalkOrder,
  lengthOnlyVisits,
  ownVisit,
  segmentVisit,
} from './visits.ts'
import {
  invertedSpan,
  reportInversion,
  reportRunDetours,
} from './walk-branches.ts'

import type { Anchor, WalkedStretch } from './chain.ts'
import type { Fold } from './fold-window.ts'
import type { DrawnDetour, DrawnRun } from './prepare-walks.ts'
import type { LengthOnlyVisit, Visit, WalkScope } from './visits.ts'
import type { InvertedSpan } from './walk-branches.ts'

function insertionVisit(
  { frame, nodes }: Fold,
  { walk }: WalkScope,
  run: DrawnRun,
  detour: DrawnDetour,
  boxing: boolean,
) {
  const { refNameAt, refPos } = frame
  const name =
    detour.right > detour.left
      ? `ins:${refNameAt(detour.left - 1)}:${detour.inserted}:${refNameAt(detour.right)}`
      : `ins:${refNameAt(detour.left - 1)}:${detour.inserted}`
  const node = boxing
    ? nodes.insideInversion(name, detour.inserted, detour)
    : nodes.branchNode(name, detour.inserted, detour)
  nodes.replaces(node, refPos(detour.left), refPos(detour.right))
  return ownVisit(
    node,
    detour.inserted,
    boxing ? walk.mostlyReversed : run.reversed,
  )
}

function runElements(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  pieces: ReturnType<typeof piecesOf>,
  inverted: InvertedSpan | undefined,
) {
  const { frame, backbone, nodes } = fold
  const { walk } = scope
  const inBox = scope.boxesIn(run, inverted)
  const bySegment = new Map<number, Visit>()
  const byPair = new Map<number, Visit>()
  const lengthOnlyAt = new Map<number, LengthOnlyVisit[]>()
  const elements: Visit[] = []
  for (const { from, to, detour } of pieces) {
    for (const s of backbone.segmentsIn(from, to)) {
      const segment = backbone.segments[s]!
      const visit = {
        ...segmentVisit(
          inBox(s) ? nodes.invertedCopy(segment.name) : segment.name,
          segment.length,
          inBox(s) ? walk.mostlyReversed : run.reversed,
        ),
        clipped:
          segment.length -
          frame.refBp(Math.max(from, segment.start), Math.min(to, segment.end)),
      }
      bySegment.set(s, visit)
      elements.push(visit)
    }
    if (detour !== undefined) {
      const groups = lengthOnlyVisits(fold, scope, detour.lengthOnly, detour)
      lengthOnlyAt.set(detour.pair, groups)
      const allele =
        detour.inserted > 0
          ? insertionVisit(
              fold,
              scope,
              run,
              detour,
              inBox(backbone.segmentOf[detour.left - 1]!) &&
                inBox(backbone.segmentOf[detour.right]!),
            )
          : undefined
      if (allele !== undefined) {
        byPair.set(detour.pair, allele)
      }
      elements.push(
        ...inRefOrder(
          run,
          inWalkOrder(
            groups,
            allele === undefined
              ? undefined
              : {
                  visit: allele,
                  ...detour.held,
                  lengthOnly: walk.lengthOnly(detour.held.from, detour.held.to),
                },
            walk.backward,
          ),
        ),
      )
    }
  }
  return {
    bySegment,
    byPair,
    lengthOnlyAt,
    jumps: new Set(run.drawn.flatMap(d => (d.right > d.left ? [d.pair] : []))),
    runVisits: inRefOrder(run, elements),
  }
}

type RunElements = ReturnType<typeof runElements>

// the reference steps the walk skips from `before` to `anchor` and passes on
// its way between them in a run the fold dropped, each with whether it only
// reads it the other way than `run`. A dropped run elsewhere in the walk that
// steps the same reference is another copy of it, and no pass of this one
function passedBetween(
  dropped: readonly WalkedStretch[],
  run: DrawnRun,
  before: Anchor,
  anchor: Anchor,
) {
  const left = Math.min(lastRef(before), firstRef(anchor)) + 1
  const right = Math.max(lastRef(before), firstRef(anchor))
  const leaves = endStep(before)
  const turnedAt = new Map<number, boolean>()
  for (const { from, to, reversed, at } of dropped) {
    if (at >= leaves && at < anchor.at) {
      const turned = reversed !== run.reversed
      for (let ref = Math.max(left, from); ref < Math.min(right, to); ref++) {
        turnedAt.set(ref, turned && turnedAt.get(ref) !== false)
      }
    }
  }
  return turnedAt
}

function foldGap(
  { frame, backbone }: Fold,
  { walk, dropped, absorbAround, hide, hideLengthOnly }: WalkScope,
  { bySegment, byPair, lengthOnlyAt, jumps }: RunElements,
  run: DrawnRun,
  {
    before,
    anchor,
    pair,
    home,
  }: {
    before: Anchor
    anchor: Anchor
    pair: number
    home: Visit
  },
) {
  const { refBp, endBp } = frame
  const drawnAs = byPair.get(pair)
  const gapBp = anchor.bp - endBp(before)
  const from = endStep(before)
  const lengthOnlyBp = bpOf(walk.lengthOnly(from, anchor.at))
  const groups = lengthOnlyAt.get(pair) ?? []
  const groupBp = bpOf(groups.map(({ visit }) => visit))
  const skipped = groups.flatMap(group => group.steps)
  hideLengthOnly(lengthOnlyBp - groupBp)
  if (drawnAs === undefined) {
    hide(home, from, anchor.at, skipped, gapBp - groupBp, gapBp - lengthOnlyBp)
  } else {
    absorbAround(drawnAs, from, anchor.at, skipped, gapBp - groupBp)
  }
  const left = Math.min(lastRef(before), firstRef(anchor)) + 1
  const right = Math.max(lastRef(before), firstRef(anchor))
  if (!jumps.has(pair) && right > left) {
    for (const s of backbone.segmentsIn(left, right)) {
      const visit = bySegment.get(s) ?? home
      visit.largestSkipped = Math.max(visit.largestSkipped, refBp(left, right))
    }
    for (const [ref, turned] of passedBetween(dropped, run, before, anchor)) {
      const visit = bySegment.get(backbone.segmentOf[ref]!) ?? home
      const bp = refBp(ref, ref + 1)
      visit.passed += bp
      visit.turned += turned ? bp : 0
    }
  }
}

// a run of reads the other way than the run that takes it in: the reference
// each read passes, its bp the walk's own on the step it passes, and what the
// walk holds between two reads its own on the step it reached
function followTurned(
  { frame, backbone }: Fold,
  { absorb }: WalkScope,
  { bySegment }: RunElements,
  reads: Anchor[],
  home: Visit,
) {
  const { segments, segmentsIn } = backbone
  const held = new Map<Visit, number>()
  const hold = (visit: Visit, from: number, to: number, bp: number) => {
    absorb(visit, from, to, bp)
    held.set(visit, (held.get(visit) ?? 0) + bp)
  }
  let reached = home
  reads.forEach((read, k) => {
    const passed = segmentsIn(read.from, read.to)
    for (const s of read.reversed ? passed.reverse() : passed) {
      const from = Math.max(read.from, segments[s]!.start)
      const to = Math.min(read.to, segments[s]!.end)
      const bp = frame.refBp(from, to)
      const at = read.reversed
        ? read.at + read.to - to
        : read.at + from - read.from
      const visit = bySegment.get(s)
      if (visit !== undefined) {
        visit.passed += bp
        visit.turned += bp
        reached = visit
      }
      hold(reached, at, at + to - from, bp)
    }
    const next = reads[k + 1]
    if (next !== undefined) {
      hold(reached, endStep(read), next.at, next.bp - frame.endBp(read))
    }
  })
  for (const [visit, bp] of held) {
    visit.largestHidden = Math.max(visit.largestHidden, bp)
  }
  return reached
}

function followAnchor(
  fold: Fold,
  scope: WalkScope,
  elements: RunElements,
  anchor: Anchor,
  home: Visit,
) {
  const { frame, backbone } = fold
  const { segments, segmentOf } = backbone
  if (anchor.reads !== undefined) {
    return followTurned(fold, scope, elements, anchor.reads, home)
  }
  const lowest = segmentOf[anchor.from]!
  const highest = segmentOf[anchor.to - 1]!
  let reached = home
  for (let k = 0; k <= highest - lowest; k++) {
    const s = anchor.reversed ? highest - k : lowest + k
    const from = Math.max(anchor.from, segments[s]!.start)
    const to = Math.min(anchor.to, segments[s]!.end)
    const visit = elements.bySegment.get(s)
    if (visit === undefined) {
      const at = anchor.reversed
        ? anchor.at + anchor.to - to
        : anchor.at + from - anchor.from
      scope.absorb(reached, at, at + to - from, frame.refBp(from, to))
    } else {
      visit.walked += frame.refBp(from, to)
      reached = visit
    }
  }
  return reached
}

function followAnchors(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  elements: RunElements,
) {
  let home = elements.runVisits[0]!
  run.anchors.forEach((anchor, pair) => {
    const before = run.anchors[pair - 1]
    if (before !== undefined) {
      foldGap(fold, scope, elements, run, { before, anchor, pair, home })
    }
    home = followAnchor(fold, scope, elements, anchor, home)
  })
}

export function foldRun(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  r: number,
) {
  const { walk, visits } = scope
  const before = walk.runs[r - 1]
  if (before === undefined) {
    foldWalkEnd(fold, scope, run, 'lead')
  } else {
    foldJunction(fold, scope, before, run)
  }
  const pieces = piecesOf(run)
  const inverted = invertedSpan(fold, scope, run, pieces)
  reportInversion(fold, scope, r, inverted)
  const elements = runElements(fold, scope, run, pieces, inverted)
  for (const visit of elements.runVisits) {
    visits.push(visit)
  }
  followAnchors(fold, scope, run, elements)
  reportRunDetours(fold, scope, run, elements)
  if (r === walk.runs.length - 1) {
    foldWalkEnd(fold, scope, run, 'tail')
  }
}
