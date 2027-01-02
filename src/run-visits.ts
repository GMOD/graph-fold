import { endStep, gapBetween } from './chain.ts'
import {
  changeAt,
  changesIn,
  eachRead,
  shareOf,
  skipsUnplaced,
} from './folded-away.ts'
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
import type { Totals } from './folded-away.ts'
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
  const { left, right } = detour.original
  nodes.replaces(node, refPos(left), refPos(right))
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
      const boxed = inBox(s)
      const visit = segmentVisit(
        boxed ? nodes.invertedCopy(segment.name) : segment.name,
        segment.length,
        boxed ? walk.mostlyReversed : run.reversed,
      )
      visit.clipped =
        segment.length -
        frame.refBp(Math.max(from, segment.start), Math.min(to, segment.end))
      bySegment.set(s, visit)
      const there = scope.onSegment.get(s)
      if (there === undefined) {
        scope.onSegment.set(s, [visit])
      } else {
        there.push(visit)
      }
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
// steps the same reference is another copy of it, and no pass of this one.
// `unsure` are the stretches of them that skip some of what they span, no one
// knows where
function passedBetween(
  dropped: readonly WalkedStretch[],
  run: DrawnRun,
  before: Anchor,
  anchor: Anchor,
) {
  const { left, right } = gapBetween(before, anchor)
  const leaves = endStep(before)
  const turnedAt = new Map<number, boolean>()
  const unsure: { from: number; to: number }[] = []
  // they are in the walk's order, so those between the two are found at once
  let first = 0
  let past = dropped.length
  while (first < past) {
    const mid = (first + past) >>> 1
    if (dropped[mid]!.at < leaves) {
      first = mid + 1
    } else {
      past = mid
    }
  }
  for (let d = first; d < dropped.length && dropped[d]!.at < anchor.at; d++) {
    const stretch = dropped[d]!
    const turned = stretch.reversed !== run.reversed
    const low = Math.max(left, stretch.from)
    const high = Math.min(right, stretch.to)
    eachRead(stretch, low, high, (from, to) => {
      for (let ref = from; ref < to; ref++) {
        turnedAt.set(ref, turned && turnedAt.get(ref) !== false)
      }
    })
    if (high > low && skipsUnplaced(stretch)) {
      unsure.push({ from: low, to: high })
    }
  }
  return { turnedAt, unsure }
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
  const { left, right } = gapBetween(before, anchor)
  // reference a snapped detour of the run jumps has no visit here, and what the
  // walk skips or passes of it is on no step of its track
  if (!jumps.has(pair) && right > left) {
    for (const s of backbone.segmentsIn(left, right)) {
      const visit = bySegment.get(s)
      if (visit !== undefined) {
        visit.largestSkipped = Math.max(
          visit.largestSkipped,
          refBp(left, right),
        )
      }
    }
    const { turnedAt, unsure } = passedBetween(dropped, run, before, anchor)
    for (const [ref, turned] of turnedAt) {
      const visit = bySegment.get(backbone.segmentOf[ref]!)
      if (visit !== undefined) {
        const bp = refBp(ref, ref + 1)
        visit.passed += bp
        visit.turned += turned ? bp : 0
      }
    }
    for (const { from: low, to: high } of unsure) {
      for (const s of backbone.segmentsIn(low, high)) {
        const visit = bySegment.get(s)
        if (visit !== undefined) {
          visit.passesTotals = true
        }
      }
    }
  }
}

// follows a stretch the walk reads whole. Returns the last visit it is on
function followStretch(
  { frame, backbone }: Fold,
  { absorb }: WalkScope,
  { bySegment }: RunElements,
  anchor: WalkedStretch,
  home: Visit,
) {
  const { segments, segmentOf } = backbone
  const lowest = segmentOf[anchor.from]!
  const highest = segmentOf[anchor.to - 1]!
  let reached = home
  for (let k = 0; k <= highest - lowest; k++) {
    const s = anchor.reversed ? highest - k : lowest + k
    const from = Math.max(anchor.from, segments[s]!.start)
    const to = Math.min(anchor.to, segments[s]!.end)
    const visit = bySegment.get(s)
    if (visit === undefined) {
      const at = anchor.reversed
        ? anchor.at + anchor.to - to
        : anchor.at + from - anchor.from
      absorb(reached, at, at + to - from, frame.refBp(from, to))
    } else {
      visit.walked += frame.refBp(from, to)
      reached = visit
    }
  }
  return reached
}

// counts what a run hides of a change folded away inside a stretch: its own bp
// where the walk leaves the reference, and the reference it skips where that is
function hideChange(
  { frame, backbone }: Fold,
  { bySegment }: RunElements,
  { left, right, own }: { left: number; right: number; own: number },
  home: Visit,
) {
  home.absorbed += own
  home.largestHidden = Math.max(home.largestHidden, own)
  if (right > left) {
    const bp = frame.refBp(left, right)
    const last = backbone.segmentOf[right - 1]!
    for (let s = backbone.segmentOf[left]!; s <= last; s++) {
      const visit = bySegment.get(s)
      if (visit !== undefined) {
        visit.largestSkipped = Math.max(visit.largestSkipped, bp)
      }
    }
  }
}

// follows a stretch whose changes folded away have no places, each segment it
// is on counting its share of them by its bp, and read for 1 bp or more where
// the rest can take what that leaves. A segment it is on no step of is reference
// a snapped detour jumps beside the change it draws. A snap jumps `APART_BP` at
// most here, and the caller keeps the changes there, so it has no share
function followTotals(
  { frame, backbone }: Fold,
  { absorb }: WalkScope,
  { bySegment }: RunElements,
  anchor: Anchor & { totals: Totals },
  home: Visit,
) {
  const { from, to, reversed, totals } = anchor
  const segments = backbone.segmentsIn(from, to).map(s => {
    const low = Math.max(from, backbone.segments[s]!.start)
    const high = Math.min(to, backbone.segments[s]!.end)
    return { low, high, bp: frame.refBp(low, high), visit: bySegment.get(s) }
  })
  const on = segments.filter(({ visit }) => visit !== undefined)
  const ofBp = on.reduce((sum, { bp }) => sum + bp, 0)
  // what the segments ahead can skip with 1 bp of each read
  let ahead = ofBp - on.length
  let reached = home
  let passed = 0
  let added = 0
  let skipped = 0
  for (const { low, high, bp, visit } of reversed
    ? segments.reverse()
    : segments) {
    if (visit === undefined) {
      const at = anchor.at + (reversed ? to - high : low - from)
      absorb(reached, at, at + high - low, bp)
    } else {
      passed += bp
      ahead -= bp - 1
      const share = shareOf(totals, passed, ofBp)
      const skips = Math.min(
        bp,
        Math.max(
          Math.min(share.skippedBp - skipped, bp - 1),
          totals.skippedBp - skipped - ahead,
        ),
      )
      visit.walked += bp - skips
      visit.absorbed += share.addedBp - added
      const held = on.length > 1 ? 'shared' : 'alone'
      if (totals.addedBp > 0 && visit.added !== 'shared') {
        visit.added = held
      }
      if (totals.skippedBp > 0 && visit.skipped !== 'shared') {
        visit.skipped = held
      }
      reached = visit
      added = share.addedBp
      skipped += skips
    }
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
  const { folded, totals, from, to, reversed } = anchor
  if (totals !== undefined) {
    return followTotals(fold, scope, elements, { ...anchor, totals }, home)
  }
  if (folded === undefined) {
    return followStretch(fold, scope, elements, anchor, home)
  }
  const { left, right, own } = folded.table
  const { segmentOf } = fold.backbone
  const n = changesIn(anchor)
  const only =
    segmentOf[from] === segmentOf[to - 1]
      ? elements.bySegment.get(segmentOf[from]!)
      : undefined
  let reached = only ?? home
  // where the stretch before the next change starts, in the walk's order
  let start = reversed ? to : from
  const follow = (end: number) => {
    const [low, high] = reversed ? [end, start] : [start, end]
    if (only === undefined) {
      reached = followStretch(
        fold,
        scope,
        elements,
        {
          from: low,
          to: high,
          reversed,
          at: anchor.at + (reversed ? to - high : low - from),
        },
        reached,
      )
    } else {
      only.walked += fold.frame.refBp(low, high)
    }
  }
  for (let k = 0; k < n; k++) {
    const c = changeAt(folded, reversed ? n - 1 - k : k)
    const change = { left: left[c]!, right: right[c]!, own: own[c]! }
    follow(reversed ? change.right : change.left)
    hideChange(fold, elements, change, reached)
    start = reversed ? change.left : change.right
  }
  follow(reversed ? from : to)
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
  const pieces = piecesOf(run)
  const inverted = invertedSpan(fold, scope, run, pieces)
  if (before === undefined) {
    foldWalkEnd(fold, scope, run, 'lead', inverted)
  } else {
    foldJunction(fold, scope, before, run)
  }
  reportInversion(fold, scope, r, inverted)
  const elements = runElements(fold, scope, run, pieces, inverted)
  for (const visit of elements.runVisits) {
    visits.push(visit)
  }
  followAnchors(fold, scope, run, elements)
  reportRunDetours(fold, scope, run, elements)
  if (r === walk.runs.length - 1) {
    foldWalkEnd(fold, scope, run, 'tail', inverted)
  }
}
