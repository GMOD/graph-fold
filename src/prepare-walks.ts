import {
  joinBrokenChanges,
  openedAnchors,
  withChangesOpened,
} from './broken-changes.ts'
import {
  alongBp,
  chainWalk,
  endStep,
  gapBetween,
  runBounds,
  runBp,
} from './chain.ts'
import { endKind } from './ends.ts'
import {
  changeAt,
  changesIn,
  holdsChanges,
  withLargeOpened,
} from './folded-away.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { bpOf } from './steps.ts'

import type { Run, Stretch } from './chain.ts'
import type { Allele } from './cluster.ts'
import type { CoreWalk } from './fold-window.ts'
import type { LengthOnlyGroup } from './length-only.ts'
import type { ReferenceFrame } from './reference.ts'
import type { EndTable, WalkEnds } from './types.ts'

export interface Detour extends Allele {
  pair: number
  held: { from: number; to: number }
  lengthOnly: LengthOnlyGroup[]
  isAllele: boolean
  // a jump under the threshold over reference the walk reads in another run
  moved?: true
}

export interface PlacedRun extends Run {
  start: number
  end: number
}

export interface ChainedRun extends PlacedRun {
  detours: Detour[]
}

export interface DrawnDetour extends Detour {
  original: Detour
}

export interface DrawnRun extends PlacedRun {
  drawn: DrawnDetour[]
}

export interface OpenEnd {
  boundary: number
  outsideLeft: boolean
  own: number
  beyond: number
  replaced: number
  site: Allele
  emitted: boolean
}

export type Side = 'lead' | 'tail'

export function entryOf(run: PlacedRun) {
  return run.reversed ? run.end : run.start
}

export function exitOf(run: PlacedRun) {
  return run.reversed ? run.start : run.end
}

function openEnd(
  { refPos, refNames }: ReferenceFrame,
  threshold: number,
  {
    table,
    row,
    side,
    run,
    held,
  }: {
    table: EndTable | undefined
    row: number
    side: Side
    run: PlacedRun
    held: number
  },
) {
  const pos = table?.pos[row] ?? Number.NaN
  const outside = pos <= refPos(0) || pos >= refPos(refNames.length)
  const kind = endKind(table, row)
  const outsideLeft = (side === 'lead') !== run.reversed
  const boundary = outsideLeft ? run.start : run.end
  const at = refPos(boundary)
  const own = table?.ownBp[row] ?? held
  const replaced = Math.abs(at - pos)
  const farReversed = (table?.reversed[row] !== 0) !== run.reversed
  const inOrder = outsideLeft ? pos <= at : pos >= at
  const inserted = own >= threshold ? own : 0
  const end = {
    boundary,
    outsideLeft,
    own,
    beyond: pos,
    replaced,
    emitted: own >= threshold || replaced >= threshold,
    site: { left: boundary, right: boundary, inserted, beyond: pos },
  } satisfies OpenEnd
  return kind === 'beyond' && outside && inOrder && !farReversed
    ? end
    : undefined
}

function wholeEnd(table: EndTable | undefined, row: number) {
  const kind = endKind(table, row)
  return (
    kind === 'nowhere' || (kind === 'elsewhere' && table?.missingBp[row] === 0)
  )
}

function endState(
  table: EndTable | undefined,
  row: number,
  { shortRun, open }: { shortRun: boolean; open: OpenEnd | undefined },
) {
  const kind = endKind(table, row)
  return {
    read: kind !== undefined,
    nowhere: kind === 'nowhere',
    shortRun,
    open,
  }
}

export type EndState = ReturnType<typeof endState>

const meets =
  (left: number, right: number) =>
  ({ from, to }: Pick<Stretch, 'from' | 'to'>) =>
    from < right && left < to

// the bp of reference where stretches of `a` and `b` meet, each in
// reference order and apart, counted up to `cap`
function meetBp(
  a: readonly Stretch[],
  b: readonly Stretch[],
  refBp: ReferenceFrame['refBp'],
  cap: number,
) {
  let bp = 0
  let i = 0
  let j = 0
  while (i < a.length && j < b.length && bp < cap) {
    const x = a[i]!
    const y = b[j]!
    const from = Math.max(x.from, y.from)
    const to = Math.min(x.to, y.to)
    if (from < to) {
      bp += refBp(from, to)
    }
    if (x.to < y.to) {
      i += 1
    } else {
      j += 1
    }
  }
  return bp
}

// the reference a run is drawn passing: from its first reference step to its
// last, but for the reference its kept detours leave
function passedBy(run: Run, detours: Detour[]) {
  const { start, end } = runBounds(run)
  const cuts = detours
    .filter(d => d.right > d.left)
    .map(d => [d.left, d.right] as const)
    .sort((a, b) => a[0] - b[0])
  const passed: Stretch[] = []
  let at = start
  for (const [left, right] of cuts) {
    if (left > at) {
      passed.push({ from: at, to: left, reversed: run.reversed })
    }
    at = Math.max(at, right)
  }
  if (end > at) {
    passed.push({ from: at, to: end, reversed: run.reversed })
  }
  return passed
}

// the reference a run's skips under the threshold leave that the walk reads
// in another run the same way, where the two runs are drawn passing the
// threshold or more of the same reference but read less than that of it in
// common, as `r0 r2 r1 r3` does: merged, such a skip would draw the walk
// passing that reference twice, a repeat of reference it reads once
function movedReference(
  runs: Run[],
  passed: Stretch[][],
  refBp: ReferenceFrame['refBp'],
  threshold: number,
) {
  const bounds = runs.map(runBounds)
  const read = runs.map(run =>
    run.reversed ? [...run.anchors].reverse() : run.anchors,
  )
  return runs.map((run, k) =>
    runs.flatMap((other, j) =>
      j !== k &&
      other.reversed === run.reversed &&
      bounds[j]!.start < bounds[k]!.end &&
      bounds[k]!.start < bounds[j]!.end &&
      meetBp(passed[k]!, passed[j]!, refBp, threshold) >= threshold &&
      meetBp(read[k]!, read[j]!, refBp, threshold) < threshold
        ? other.anchors
        : [],
    ),
  )
}

// `runs` with the changes folded away in the reference two of them pass the same
// way opened, for movedReference and detoursOf to read each stretch and each
// skip there
function withSharedOpened(runs: Run[], { offsets }: ReferenceFrame): Run[] {
  const bounds = runs.map(runBounds)
  return runs.map((run, k) => {
    const shared = run.anchors.some(holdsChanges)
      ? bounds.flatMap((other, j) => {
          const start = Math.max(other.start, bounds[k]!.start)
          const end = Math.min(other.end, bounds[k]!.end)
          return j !== k && runs[j]!.reversed === run.reversed && start < end
            ? [{ from: start, to: end }]
            : []
        })
      : []
    if (shared.length === 0) {
      return run
    }
    const alongRef = run.reversed ? [...run.anchors].reverse() : run.anchors
    const opened = alongRef.map(({ folded, from, to }) => {
      const here = shared.filter(meets(from, to))
      if (folded === undefined || here.length === 0) {
        return undefined
      }
      const { left, right } = folded.table
      const held = new Set<number>()
      for (let i = 0; i < changesIn({ folded }); i++) {
        const c = changeAt(folded, i)
        if (left[c]! < right[c]! && here.some(meets(left[c]!, right[c]!))) {
          held.add(i)
        }
      }
      return held
    })
    return { ...run, anchors: openedAnchors(run, opened, offsets) }
  })
}

function detoursOf(
  walk: CoreWalk,
  run: Run,
  { refBp, endBp }: ReferenceFrame,
  threshold: number,
  moved: Stretch[] = [],
) {
  const detours: Detour[] = []
  run.anchors.forEach((anchor, pair) => {
    if (pair > 0) {
      const before = run.anchors[pair - 1]!
      const inserted = anchor.bp - endBp(before)
      const { left, right } = gapBetween(before, anchor)
      const deleted = refBp(left, right)
      const held = { from: endStep(before), to: anchor.at }
      const lengthOnly = walk.lengthOnly(held.from, held.to)
      const loaded = inserted - bpOf(lengthOnly)
      const groups = lengthOnlyGroups(lengthOnly, threshold, {
        keepShort: false,
      })
      const isAllele =
        loaded >= threshold || (deleted >= threshold && groups.length === 0)
      if (isAllele || groups.length > 0) {
        detours.push({
          pair,
          left,
          right,
          inserted: loaded >= threshold ? loaded : 0,
          held,
          lengthOnly: groups,
          isAllele,
        })
      } else if (left < right && moved.some(meets(left, right))) {
        // the walk jumps the reference it reads elsewhere, and does not pass
        // it twice
        detours.push({
          pair,
          left,
          right,
          inserted: 0,
          held,
          lengthOnly: [],
          isAllele: false,
          moved: true,
        })
      }
    }
  })
  return detours
}

function mostlyReversedOf(
  runs: Run[],
  backward: boolean,
  offsets: number[],
  threshold: number,
) {
  const strandBp = [0, 0]
  for (const run of runs) {
    strandBp[Number(run.reversed)]! += alongBp(run, offsets, threshold)
  }
  const flanksAgree = runs[0]?.reversed === runs.at(-1)?.reversed
  return flanksAgree
    ? runs[0]?.reversed === true
    : strandBp[1] === strandBp[0]
      ? backward
      : strandBp[1]! > strandBp[0]!
}

// Whether the walk lies on one strand and both its ends depart to far steps on
// the other: a piece of a contig the contig enters and leaves on the other
// strand, as a cut cuts an inverted stretch into a record of its own. It is
// then read the way its contig runs, so its runs stand against it as an
// inversion that ends where the walk turns, not past the window. Where only one
// end turns, the piece is a flank of the turn and reads as before
function turnedBothEnds(runs: Run[], ends: WalkEnds | undefined, row: number) {
  const strand = runs[0]?.reversed
  const turned = (table: EndTable | undefined) =>
    endKind(table, row) === 'elsewhere' &&
    (table?.reversed[row] !== 0) !== strand
  return (
    strand !== undefined &&
    runs.every(run => run.reversed === strand) &&
    turned(ends?.before) &&
    turned(ends?.after)
  )
}

export function prepareWalks(
  walks: CoreWalk[],
  frame: ReferenceFrame,
  threshold: number,
  ends: WalkEnds | undefined,
  joinPieces: boolean,
) {
  const { offsets, endBp, refBp } = frame
  return walks.map(input => {
    const walk = {
      ...input,
      anchors: withLargeOpened(input.anchors, offsets, threshold),
    }
    const whole = [
      wholeEnd(ends?.before, walk.row),
      wholeEnd(ends?.after, walk.row),
    ] as const
    const { runs: read, backward } = chainWalk(walk, offsets, threshold, whole)
    const opened = withSharedOpened(read, frame).map(run =>
      withChangesOpened(run, frame, threshold, joinPieces),
    )
    const chained = joinPieces
      ? opened.map(run =>
          joinBrokenChanges(
            run,
            (from, to) => walk.lengthOnly(from, to).length > 0,
            frame,
            threshold,
          ),
        )
      : opened
    const kept = chained.map(run => detoursOf(walk, run, frame, threshold))
    const moved = movedReference(
      chained,
      chained.map((run, k) => passedBy(run, kept[k]!)),
      refBp,
      threshold,
    )
    const runs = chained.map(
      (run, k) =>
        ({
          ...run,
          ...runBounds(run),
          detours:
            moved[k]!.length === 0
              ? kept[k]!
              : detoursOf(walk, run, frame, threshold, moved[k]),
        }) satisfies ChainedRun,
    )
    const firstRun = runs[0]
    const lastRun = runs.at(-1)
    const firstAnchor = firstRun?.anchors[0]
    const lastAnchor = lastRun?.anchors.at(-1)
    const turned = turnedBothEnds(runs, ends, walk.row)
    return {
      ...walk,
      backward,
      runs,
      turned,
      // of all the reference the walk reads, that inside a joined change too
      mostlyReversed: turned
        ? firstRun?.reversed !== true
        : mostlyReversedOf(read, backward, offsets, threshold),
      lead: endState(ends?.before, walk.row, {
        shortRun:
          !whole[0] &&
          firstRun !== undefined &&
          runBp(firstRun, offsets) < threshold,
        open:
          firstRun === undefined ||
          firstAnchor === undefined ||
          walk.lengthOnly(0, firstAnchor.at).length > 0
            ? undefined
            : openEnd(frame, threshold, {
                table: ends?.before,
                row: walk.row,
                side: 'lead',
                run: firstRun,
                held: firstAnchor.bp,
              }),
      }),
      tail: endState(ends?.after, walk.row, {
        shortRun:
          !whole[1] &&
          lastRun !== undefined &&
          runBp(lastRun, offsets) < threshold,
        open:
          lastRun === undefined ||
          lastAnchor === undefined ||
          walk.lengthOnly(endStep(lastAnchor), walk.steps).length > 0
            ? undefined
            : openEnd(frame, threshold, {
                table: ends?.after,
                row: walk.row,
                side: 'tail',
                run: lastRun,
                held: walk.bp - endBp(lastAnchor),
              }),
      }),
    }
  })
}

export type PreparedWalk = ReturnType<typeof prepareWalks>[number]

export function inRefOrder<T>(run: PlacedRun, items: T[]) {
  return run.reversed ? [...items].reverse() : items
}

export function piecesOf(run: DrawnRun) {
  const detours = inRefOrder(run, run.drawn)
  const cuts = [run.start, ...detours.flatMap(d => [d.left, d.right]), run.end]
  return detours
    .map((_, k) => k)
    .concat(detours.length)
    .map(k => ({
      from: cuts[2 * k]!,
      to: cuts[2 * k + 1]!,
      detour: detours[k],
    }))
}
