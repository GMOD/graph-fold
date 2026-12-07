import {
  chainWalk,
  endStep,
  firstRef,
  lastRef,
  runBounds,
  runBp,
} from './chain.ts'
import { endKind } from './ends.ts'
import { hollowBoxes } from './length-only.ts'
import { bpOf } from './steps.ts'

import type { Anchor, Run } from './chain.ts'
import type { Allele } from './cluster.ts'
import type { CoreWalk } from './fold-window.ts'
import type { HollowBox } from './length-only.ts'
import type { ReferenceFrame } from './reference.ts'
import type { EndTable, WalkEnds } from './types.ts'

export interface Detour extends Allele {
  pair: number
  rejoins: number
  held: { from: number; to: number }
  boxes: HollowBox[]
  hollowOnly: boolean
}

export interface ChainedRun {
  reversed: boolean
  anchors: Anchor[]
  start: number
  end: number
  detours: Detour[]
}

export type DrawnRun = ChainedRun & { drawn: Detour[] }

export interface OpenEnd {
  boundary: number
  outsideLeft: boolean
  own: number
  beyond: number
  replaced: number
  site: Allele
  emitted: boolean
}

function openEnd(
  { refPos, refNames }: ReferenceFrame,
  threshold: number,
  table: EndTable | undefined,
  index: number,
  starts: boolean,
  run: ChainedRun,
  held: number,
) {
  const pos = table?.pos[index] ?? Number.NaN
  const outside = pos <= refPos(0) || pos >= refPos(refNames.length)
  const kind = table === undefined ? undefined : endKind(table, index)
  const departs = kind === 'beyond' && table?.missingBp[index] === 0
  const outsideLeft = starts !== run.reversed
  const boundary = outsideLeft ? run.start : run.end
  const at = refPos(boundary)
  const own = table?.ownBp[index] ?? held
  const replaced = Math.abs(at - pos)
  const farReversed = (table?.reversed[index] !== 0) !== run.reversed
  const inOrder = outsideLeft ? pos <= at : pos >= at
  const inserted = own >= threshold ? own : 0
  const end: OpenEnd = {
    boundary,
    outsideLeft,
    own,
    beyond: pos,
    replaced,
    emitted: own >= threshold || replaced >= threshold,
    site: { left: boundary, right: boundary, inserted, beyond: pos },
  }
  return departs && outside && inOrder && !farReversed ? end : undefined
}

function wholeEnd(table: EndTable | undefined, row: number) {
  const kind = table === undefined ? undefined : endKind(table, row)
  return (
    kind === 'nowhere' || (kind === 'elsewhere' && table?.missingBp[row] === 0)
  )
}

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
      const hollow = walk.lengthOnly(held.from, held.to)
      const loaded = inserted - bpOf(hollow)
      const boxes = hollowBoxes(hollow, threshold, false)
      const allele =
        loaded >= threshold || (deleted >= threshold && boxes.length === 0)
      if (allele || boxes.length > 0) {
        detours.push({
          pair,
          rejoins: right,
          left,
          right,
          inserted: loaded >= threshold ? loaded : 0,
          held,
          boxes,
          hollowOnly: !allele,
        })
      }
    }
  })
  return detours
}

export function prepareWalks(
  walks: CoreWalk[],
  frame: ReferenceFrame,
  threshold: number,
  ends: WalkEnds | undefined,
) {
  const { offsets, endBp } = frame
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
    const shortAtEdge = [
      !whole[0] &&
        chained[0] !== undefined &&
        runBp(chained[0], offsets) < threshold,
      !whole[1] &&
        chained.at(-1) !== undefined &&
        runBp(chained.at(-1)!, offsets) < threshold,
    ]
    const runs = chained.map(run => {
      const prepared: ChainedRun = {
        ...run,
        ...runBounds(run),
        detours: detoursOf(walk, run, frame, threshold),
      }
      return prepared
    })
    const firstRun = runs[0]
    const lastRun = runs.at(-1)
    const lastAnchor = lastRun?.anchors.at(-1)
    const kinds = [
      ends === undefined ? undefined : endKind(ends.before, walk.row),
      ends === undefined ? undefined : endKind(ends.after, walk.row),
    ]
    return {
      ...walk,
      backward,
      runs,
      shortAtEdge,
      told: kinds.map(kind => kind === undefined || kind === 'nowhere'),
      read: kinds.map(kind => kind !== undefined),
      nowhere: kinds.map(kind => kind === 'nowhere'),
      opens: [
        firstRun === undefined ||
        walk.lengthOnly(0, firstRun.anchors[0]?.at ?? 0).length > 0
          ? undefined
          : openEnd(
              frame,
              threshold,
              ends?.before,
              walk.row,
              true,
              firstRun,
              firstRun.anchors[0]!.bp,
            ),
        lastRun === undefined ||
        lastAnchor === undefined ||
        walk.lengthOnly(endStep(lastAnchor), walk.steps).length > 0
          ? undefined
          : openEnd(
              frame,
              threshold,
              ends?.after,
              walk.row,
              false,
              lastRun,
              walk.bp - endBp(lastRun.anchors.at(-1)!),
            ),
      ],
    }
  })
}

export type PreparedWalk = ReturnType<typeof prepareWalks>[number]

export function inRefOrder<T>(run: ChainedRun, items: T[]) {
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
