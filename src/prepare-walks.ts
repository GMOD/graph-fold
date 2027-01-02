import {
  joinBrokenChanges,
  openedAnchors,
  withChangesOpened,
} from './broken-changes.ts'
import {
  chainWalk,
  endStep,
  gapBetween,
  readBp,
  runBounds,
  runBp,
} from './chain.ts'
import { endKind } from './ends.ts'
import { changeAt, changesIn, holdsChanges } from './folded-away.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { countWhile } from './search.ts'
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

// Whether the walk goes on past the reference read, on the other strand from
// `run`. A far step on the reference read is in another piece of the contig,
// which the fold draws
function turnsPast(
  table: EndTable | undefined,
  row: number,
  side: Side,
  run: Run | undefined,
  { refPos, refNames }: ReferenceFrame,
) {
  if (
    table === undefined ||
    run === undefined ||
    endKind(table, row) !== 'elsewhere'
  ) {
    return false
  }
  const pos = table.pos[row]!
  const farReversed = table.reversed[row] !== 0
  const [start, end] = [refPos(0), refPos(refNames.length)]
  // the far step is the bp from `pos` on, or those up to it
  const isOnRead =
    (side === 'tail') !== farReversed
      ? start <= pos && pos < end
      : start < pos && pos <= end
  return farReversed !== run.reversed && !isOnRead
}

function endState(
  table: EndTable | undefined,
  row: number,
  {
    shortRun,
    open,
    turns,
  }: {
    shortRun: boolean
    open: OpenEnd | undefined
    turns: boolean
  },
) {
  const kind = endKind(table, row)
  return {
    read: kind !== undefined,
    nowhere: kind === 'nowhere',
    turns,
    shortRun,
    open,
  }
}

export type EndState = ReturnType<typeof endState>

const meets =
  (left: number, right: number) =>
  ({ from, to }: Pick<Stretch, 'from' | 'to'>) =>
    from < right && left < to

// calls `visit` with each piece of reference where stretches of `a` and `b`
// meet, each list in reference order and apart, until it returns false. It
// starts where the later of the two does, so that a short list costs little
// beside a long one
function eachMeeting<T extends Stretch>(
  a: readonly T[],
  b: readonly Stretch[],
  visit: (from: number, to: number, ofA: T) => boolean,
) {
  const start = Math.max(a[0]?.from ?? 0, b[0]?.from ?? 0)
  let i = countWhile(a.length, k => a[k]!.to <= start)
  let j = countWhile(b.length, k => b[k]!.to <= start)
  while (i < a.length && j < b.length) {
    const x = a[i]!
    const y = b[j]!
    const from = Math.max(x.from, y.from)
    const to = Math.min(x.to, y.to)
    if (from < to && !visit(from, to, x)) {
      return
    }
    if (x.to < y.to) {
      i += 1
    } else {
      j += 1
    }
  }
}

// the bp of reference where they meet, counted up to `cap`
function meetBp(
  a: readonly Stretch[],
  b: readonly Stretch[],
  refBp: ReferenceFrame['refBp'],
  cap: number,
) {
  let bp = 0
  eachMeeting(a, b, (from, to) => {
    bp += refBp(from, to)
    return bp < cap
  })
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

// calls `visit` with each two of `runs` that read one way and whose spans share
// reference, once and in no order that matters to a caller. The runs of a
// strand are taken as they start along the reference, beside those that started
// before and have not ended, so runs apart cost nothing
function eachOverlap(
  runs: readonly Run[],
  visit: (j: number, k: number) => void,
) {
  const bounds = runs.map(runBounds)
  for (const reversed of [false, true]) {
    const alongRef = runs
      .flatMap((run, k) => (run.reversed === reversed ? [k] : []))
      .sort((a, b) => bounds[a]!.start - bounds[b]!.start)
    let reaching: number[] = []
    for (const k of alongRef) {
      const { start } = bounds[k]!
      reaching = reaching.filter(j => bounds[j]!.end > start)
      for (const j of reaching) {
        visit(j, k)
      }
      reaching.push(k)
    }
  }
}

interface Skip extends Stretch {
  pair: number
}

// the reference a run skips and is drawn passing, in reference order: between
// anchor `pair` and the one before, where no detour is kept
function skipsOf(run: Run, kept: Detour[]) {
  const detours = new Set(kept.map(detour => detour.pair))
  const skips = run.anchors.flatMap((anchor, pair): Skip[] => {
    const before = run.anchors[pair - 1]
    if (before === undefined || detours.has(pair)) {
      return []
    }
    const { left, right } = gapBetween(before, anchor)
    return left < right
      ? [{ from: left, to: right, reversed: run.reversed, pair }]
      : []
  })
  return run.reversed ? skips.reverse() : skips
}

// how many bp of each of `skips` lie in `read`, what another run reads, by its
// `pair`. One it reads none of is left out
function readInSkips(
  skips: readonly Skip[],
  read: readonly Stretch[],
  refBp: ReferenceFrame['refBp'],
) {
  const readBp = new Map<number, number>()
  eachMeeting(skips, read, (from, to, { pair }) => {
    readBp.set(pair, (readBp.get(pair) ?? 0) + refBp(from, to))
    return true
  })
  return readBp
}

// the size of the smallest skip two runs jump. A skip is as large as what the
// other run reads of it, one of `readBp`, and the largest are jumped, those of
// one size together, until the rest are no more bp than the two read in common
function leastJumped(readBp: number[], bothBp: number) {
  let aloneBp = readBp.reduce((sum, bp) => sum + bp, 0)
  let least = Infinity
  for (const bp of readBp.sort((a, b) => b - a)) {
    if (aloneBp > bothBp) {
      least = bp
      aloneBp -= bp
    }
  }
  return least
}

// for each run, the skips under the threshold it jumps, by their `pair`,
// because the walk reads that reference in another run the same way, as in
// `r0 r2 r1 r3`: merged, they would draw the walk passing `r1 r2` twice, a
// repeat of reference it reads once. Two runs are judged where they pass the
// threshold or more of the same reference and read less than that of it in
// common. Where that is still as much as they read of each other's skips, or
// more, it is a repeat whose copies differ, and they jump none of it
function movedSkips(
  runs: Run[],
  kept: Detour[][],
  refBp: ReferenceFrame['refBp'],
  threshold: number,
) {
  const passed = runs.map((run, k) => passedBy(run, kept[k]!))
  const read = runs.map(run =>
    run.reversed ? [...run.anchors].reverse() : run.anchors,
  )
  const skips = runs.map((run, k) => skipsOf(run, kept[k]!))
  const moved = runs.map(() => new Set<number>())
  eachOverlap(runs, (j, k) => {
    if (meetBp(passed[j]!, passed[k]!, refBp, threshold) >= threshold) {
      const bothBp = meetBp(read[j]!, read[k]!, refBp, threshold)
      if (bothBp < threshold) {
        const alone = [
          { by: j, readBp: readInSkips(skips[j]!, read[k]!, refBp) },
          { by: k, readBp: readInSkips(skips[k]!, read[j]!, refBp) },
        ]
        const least = leastJumped(
          alone.flatMap(({ readBp }) => [...readBp.values()]),
          bothBp,
        )
        for (const { by, readBp } of alone) {
          for (const [pair, bp] of readBp) {
            if (bp >= least) {
              moved[by]!.add(pair)
            }
          }
        }
      }
    }
  })
  return moved
}

// `runs` with the changes folded away in the reference two of them pass the same
// way opened, for movedSkips and detoursOf to read each stretch and each
// skip there
function withSharedOpened(runs: Run[], { offsets }: ReferenceFrame): Run[] {
  if (!runs.some(run => run.anchors.some(holdsChanges))) {
    return runs
  }
  const sharedBy = runs.map((): Pick<Stretch, 'from' | 'to'>[] => [])
  eachOverlap(runs, (j, k) => {
    const one = runBounds(runs[j]!)
    const other = runBounds(runs[k]!)
    const both = {
      from: Math.max(one.start, other.start),
      to: Math.min(one.end, other.end),
    }
    sharedBy[j]!.push(both)
    sharedBy[k]!.push(both)
  })
  return runs.map((run, k) => {
    const shared = sharedBy[k]!
    if (shared.length === 0 || !run.anchors.some(holdsChanges)) {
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
  moved: ReadonlySet<number> = new Set(),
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
      } else if (moved.has(pair)) {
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

function mostlyReversedOf(runs: Run[], backward: boolean, offsets: number[]) {
  const strandBp = [0, 0]
  for (const run of runs) {
    strandBp[Number(run.reversed)]! += readBp(run.anchors, offsets)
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
  return walks.map(walk => {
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
    const moved = movedSkips(chained, kept, refBp, threshold)
    const runs = chained.map(
      (run, k) =>
        ({
          ...run,
          ...runBounds(run),
          detours:
            moved[k]!.size === 0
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
        : mostlyReversedOf(read, backward, offsets),
      lead: endState(ends?.before, walk.row, {
        turns: turnsPast(ends?.before, walk.row, 'lead', firstRun, frame),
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
        turns: turnsPast(ends?.after, walk.row, 'tail', lastRun, frame),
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
