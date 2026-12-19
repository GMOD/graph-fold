import {
  chainWalk,
  droppedFrom,
  endStep,
  firstRef,
  lastRef,
  runBounds,
  runBp,
} from './chain.ts'
import { endKind } from './ends.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { bpOf } from './steps.ts'

import type { Anchor, Run, WalkedStretch } from './chain.ts'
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
  // of `own`, the bp the walk's file lacks
  missing: number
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
  const kind = table === undefined ? undefined : endKind(table, row)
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
    missing: table?.missingBp[row] ?? 0,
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
  const kind = table === undefined ? undefined : endKind(table, row)
  return (
    kind === 'nowhere' || (kind === 'elsewhere' && table?.missingBp[row] === 0)
  )
}

function endState(
  table: EndTable | undefined,
  row: number,
  { shortRun, open }: { shortRun: boolean; open: OpenEnd | undefined },
) {
  const kind = table === undefined ? undefined : endKind(table, row)
  return {
    read: kind !== undefined,
    endsHere: kind === undefined || kind === 'nowhere',
    nowhere: kind === 'nowhere',
    shortRun,
    open,
  }
}

export type EndState = ReturnType<typeof endState>

function detourOf(
  walk: CoreWalk,
  { before, anchor, pair }: { before: Anchor; anchor: Anchor; pair: number },
  { refBp, endBp }: ReferenceFrame,
  threshold: number,
): Detour | undefined {
  const inserted = anchor.bp - endBp(before)
  const left = Math.min(lastRef(before), firstRef(anchor)) + 1
  const right = Math.max(lastRef(before), firstRef(anchor))
  const deleted = refBp(left, right)
  const held = { from: endStep(before), to: anchor.at }
  const lengthOnly = walk.lengthOnly(held.from, held.to)
  const loaded = inserted - bpOf(lengthOnly)
  const groups = lengthOnlyGroups(lengthOnly, threshold, {
    keepShort: false,
  })
  const isAllele =
    loaded >= threshold || (deleted >= threshold && groups.length === 0)
  return isAllele || groups.length > 0
    ? {
        pair,
        left,
        right,
        inserted: loaded >= threshold ? loaded : 0,
        held,
        lengthOnly: groups,
        isAllele,
      }
    : undefined
}

function detoursOf(
  walk: CoreWalk,
  run: Run,
  frame: ReferenceFrame,
  threshold: number,
) {
  const detours: Detour[] = []
  run.anchors.forEach((anchor, pair) => {
    const before = run.anchors[pair - 1]
    const detour =
      before === undefined
        ? undefined
        : detourOf(walk, { before, anchor, pair }, frame, threshold)
    if (detour !== undefined) {
      detours.push(detour)
    }
  })
  return detours
}

// `stretches`, in walk order, with each run of them the walk reads on from
// one to the next as one stretch, however its steps were stored
function joinedStretches(stretches: readonly WalkedStretch[]) {
  const joined: WalkedStretch[] = []
  for (const stretch of stretches) {
    const last = joined.at(-1)
    if (
      last !== undefined &&
      last.reversed === stretch.reversed &&
      stretch.at === last.at + last.to - last.from &&
      (stretch.reversed ? stretch.to === last.from : stretch.from === last.to)
    ) {
      joined[joined.length - 1] = {
        ...last,
        from: Math.min(last.from, stretch.from),
        to: Math.max(last.to, stretch.to),
      }
    } else {
      joined.push(stretch)
    }
  }
  return joined
}

// the walk's bp before its step `at`
function bpAt(walk: CoreWalk, at: number, offsets: number[]) {
  const source = walk.anchors.find(a => a.at <= at && at < endStep(a))!
  const steps = at - source.at
  return (
    source.bp +
    (source.reversed
      ? offsets[source.to]! - offsets[source.to - steps]!
      : offsets[source.from + steps]! - offsets[source.from]!)
  )
}

// what the walk reads between `before` and `anchor` of the reference strictly
// between them, 1 bp or more, in runs the fold dropped: in walk order, each
// stretch its own way with the walk's bp before it
function readsBetween(
  walk: CoreWalk,
  dropped: readonly WalkedStretch[],
  { before, anchor }: { before: Anchor; anchor: Anchor },
  offsets: number[],
) {
  const left = Math.min(lastRef(before), firstRef(anchor)) + 1
  const right = Math.max(lastRef(before), firstRef(anchor))
  return dropped.flatMap(stretch => {
    const from = Math.max(left, stretch.from)
    const to = Math.min(right, stretch.to)
    const at = stretch.reversed
      ? stretch.at + stretch.to - to
      : stretch.at + from - stretch.from
    return stretch.at >= endStep(before) &&
      stretch.at < anchor.at &&
      from < to &&
      offsets[to]! > offsets[from]!
      ? [
          {
            from,
            to,
            reversed: stretch.reversed,
            at,
            bp: bpAt(walk, at, offsets),
          } satisfies Anchor,
        ]
      : []
  })
}

const goesOn = (reversed: boolean, from: number, to: number, reached: number) =>
  reversed ? to <= reached : from >= reached

// `reads` in runs, each read going on one way from the one before it
function readRuns(reads: Anchor[]) {
  const runs: Anchor[][] = []
  for (const read of reads) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (
      run !== undefined &&
      last !== undefined &&
      last.reversed === read.reversed &&
      goesOn(
        read.reversed,
        read.from,
        read.to,
        read.reversed ? last.from : last.to,
      )
    ) {
      run.push(read)
    } else {
      runs.push([read])
    }
  }
  return runs
}

// a run of reads the other way than `run`, as one anchor of it over the
// reference they span; none where, between two of them, the walk holds a
// length-only step or the threshold or more of its own, or skips the
// threshold or more of reference, which one anchor would hide
function turnedAnchor(
  walk: CoreWalk,
  reads: Anchor[],
  run: Run,
  { refBp, endBp }: ReferenceFrame,
  threshold: number,
) {
  const first = reads[0]!
  const last = reads.at(-1)!
  const steps = endStep(last) - first.at
  const anchor: Anchor = {
    from: Math.min(first.from, last.from),
    to: Math.max(first.to, last.to),
    reversed: run.reversed,
    at: first.at,
    bp: first.bp,
    steps,
    ownBp: endBp(last) - first.bp,
    reads,
  }
  const hides = reads.some((read, k) => {
    const before = reads[k - 1]
    return (
      before !== undefined &&
      (read.bp - endBp(before) >= threshold ||
        (read.reversed
          ? refBp(read.to, before.from)
          : refBp(before.to, read.from)) >= threshold)
    )
  })
  return hides || walk.lengthOnly(first.at, first.at + steps).length > 0
    ? undefined
    : anchor
}

// what the walk reads of the reference strictly between `before` and
// `anchor`, between the two, in runs the fold dropped, as anchors of `run`: a
// read the run's way as itself, and each run of reads the other way as one
// anchor. None where the walk reads them out of the run's order, which a walk
// and its twin would each take in a different part of, or where a run of
// reads the other way holds what one anchor would hide
function passedAnchors(
  walk: CoreWalk,
  dropped: readonly WalkedStretch[],
  { run, before, anchor }: { run: Run; before: Anchor; anchor: Anchor },
  frame: ReferenceFrame,
  threshold: number,
) {
  const passed = readRuns(
    readsBetween(walk, dropped, { before, anchor }, frame.offsets),
  ).flatMap(reads =>
    reads[0]!.reversed === run.reversed
      ? reads
      : [turnedAnchor(walk, reads, run, frame, threshold)],
  )
  const taken = passed.filter(a => a !== undefined)
  let reached = lastRef(before) + (run.reversed ? 0 : 1)
  const inOrder = taken.every(({ from, to }) => {
    const goes = goesOn(run.reversed, from, to, reached)
    reached = run.reversed ? from : to
    return goes
  })
  return inOrder && taken.length === passed.length ? taken : []
}

// a run the fold dropped beside a jump reads reference the jump would
// otherwise cover, so the walk would lose its step there and its bp would be
// counted as inserted: the jumping run takes in what such a dropped run reads
// between its two anchors, which splits the gap around it
function withPassedAnchors(
  walk: CoreWalk,
  runs: Run[],
  frame: ReferenceFrame,
  threshold: number,
) {
  const dropped = joinedStretches(droppedFrom(walk.anchors, runs))
  return runs.map(run => {
    const anchors: Anchor[] = []
    run.anchors.forEach((anchor, pair) => {
      const before = run.anchors[pair - 1]
      const jumps =
        before !== undefined &&
        detourOf(walk, { before, anchor, pair }, frame, threshold) !== undefined
      if (jumps) {
        const passed = passedAnchors(
          walk,
          dropped,
          { run, before, anchor },
          frame,
          threshold,
        )
        for (const taken of passed) {
          anchors.push(taken)
        }
      }
      anchors.push(anchor)
    })
    return { ...run, anchors } satisfies Run
  })
}

function mostlyReversedOf(
  runs: Run[],
  backward: boolean,
  refBp: ReferenceFrame['refBp'],
) {
  const strandBp = [0, 0]
  for (const run of runs) {
    strandBp[Number(run.reversed)]! += run.anchors.reduce(
      (bp, a) => bp + refBp(a.from, a.to),
      0,
    )
  }
  const flanksAgree = runs[0]?.reversed === runs.at(-1)?.reversed
  return flanksAgree
    ? runs[0]?.reversed === true
    : strandBp[1] === strandBp[0]
      ? backward
      : strandBp[1]! > strandBp[0]!
}

export function prepareWalks(
  walks: CoreWalk[],
  frame: ReferenceFrame,
  threshold: number,
  ends: WalkEnds | undefined,
) {
  const { offsets, endBp, refBp } = frame
  return walks.map(walk => {
    const whole = [
      wholeEnd(ends?.before, walk.row),
      wholeEnd(ends?.after, walk.row),
    ] as const
    const { runs: chained, backward } = chainWalk(
      walk,
      offsets,
      threshold,
      whole,
    )
    const runs = withPassedAnchors(walk, chained, frame, threshold).map(
      run =>
        ({
          ...run,
          ...runBounds(run),
          detours: detoursOf(walk, run, frame, threshold),
        }) satisfies ChainedRun,
    )
    const firstRun = runs[0]
    const lastRun = runs.at(-1)
    const firstAnchor = firstRun?.anchors[0]
    const lastAnchor = lastRun?.anchors.at(-1)
    return {
      ...walk,
      backward,
      runs,
      mostlyReversed: mostlyReversedOf(chained, backward, refBp),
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
