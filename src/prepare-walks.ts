import {
  chainWalk,
  endStep,
  firstRef,
  lastRef,
  runBounds,
  runBp,
} from './chain.ts'
import { endKind } from './ends.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { bpOf } from './steps.ts'

import type { Run } from './chain.ts'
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
  const departs = kind === 'beyond' && table?.missingBp[row] === 0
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
  return departs && outside && inOrder && !farReversed ? end : undefined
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

function detoursOf(
  walk: CoreWalk,
  run: Run,
  { refBp, endBp }: ReferenceFrame,
  threshold: number,
) {
  const detours: Detour[] = []
  run.anchors.forEach((anchor, pair) => {
    if (pair > 0) {
      const before = run.anchors[pair - 1]!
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
      }
    }
  })
  return detours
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
    const runs = chained.map(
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
      mostlyReversed: mostlyReversedOf(runs, backward, refBp),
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
