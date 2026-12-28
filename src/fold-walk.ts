import { eachRead, skipsUnplaced } from './folded-away.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { foldRun } from './run-visits.ts'
import { bpOf, stepText } from './steps.ts'
import {
  foldedSteps,
  inWalkOrder,
  lengthOnlyVisits,
  ownVisit,
  visitBp,
  walkScope,
} from './visits.ts'
import { reportMoved, reportRepeats, reportUnwalked } from './walk-branches.ts'

import type { Fold } from './fold-window.ts'
import type { DrawnWalk } from './sites.ts'
import type { TotalsPassedNode } from './types.ts'
import type { Visit, WalkScope } from './visits.ts'

// a walk is on the node a visit steps on where it walks or passes 1 bp or
// more of it: bp past the walk's end, clipped, are none it reads
const onNode = (visit: Visit) => visit.walked + visit.passed > 0

// the bp of `ranges` of the reference, each counted once
function unionBp(
  ranges: [number, number][],
  refBp: (a: number, b: number) => number,
) {
  let bp = 0
  let reached = -1
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const start = Math.max(from, reached)
    if (to > start) {
      bp += refBp(start, to)
      reached = to
    }
  }
  return bp
}

// every backbone segment the walk reads 1 bp or more of, wherever in the walk,
// and is on none of the steps it has there, reads only in a run the fold
// dropped: the walk passes it, on its step there where its track has one, and
// in `passedNodes` where it has none. A zero-length segment has no bp to read:
// the walk lists each one its input steps, in a run kept or dropped, whatever
// its track steps there. So a walk is among the walkers of every reference
// node it reads, and its route and its bp are left as they are. A listed node
// is read against the reference where more of its bp are read reverse
// complemented than along it, or, of a zero-length one, where every step on it
// is reversed
function creditReads(
  { frame, backbone }: Fold,
  { walk, onSegment }: WalkScope,
) {
  const { segments, segmentsIn } = backbone
  // what the walk reads of each segment it is on none of the steps of
  const reads = new Map<
    number,
    {
      along: [number, number][]
      against: [number, number][]
      isUnsure: boolean
    }
  >()
  for (const anchor of walk.anchors) {
    for (const s of segmentsIn(anchor.from, anchor.to)) {
      const { start, end, length } = segments[s]!
      if (length === 0 || onSegment.get(s)?.some(onNode) !== true) {
        const from = Math.max(anchor.from, start)
        const to = Math.min(anchor.to, end)
        eachRead(anchor, from, to, (first, past) => {
          if (frame.refBp(first, past) > 0 || length === 0) {
            const read = reads.get(s) ?? {
              along: [],
              against: [],
              isUnsure: false,
            }
            ;(anchor.reversed ? read.against : read.along).push([first, past])
            read.isUnsure ||= skipsUnplaced(anchor)
            reads.set(s, read)
          }
        })
      }
    }
  }
  const passedNodes: TotalsPassedNode[] = []
  const inRefOrder = [...reads].sort((a, b) => a[0] - b[0])
  for (const [s, { along, against, isUnsure }] of inRefOrder) {
    const { name, length } = segments[s]!
    const on = onSegment.get(s) ?? []
    // which way it reads more of is not known where a run may read less
    const isEitherWay = isUnsure && along.length > 0 && against.length > 0
    if (isEitherWay && on.length === 0) {
      passedNodes.push({ node: name })
    } else if (length === 0) {
      passedNodes.push({ node: name, reversed: along.length === 0 })
    } else {
      const againstBp = unionBp(against, frame.refBp)
      const visit = on[0]
      if (visit === undefined) {
        passedNodes.push({
          node: name,
          reversed: againstBp > unionBp(along, frame.refBp),
        })
      } else {
        const passedBp = unionBp([...along, ...against], frame.refBp)
        visit.passed += passedBp
        visit.passesTotals ||= isUnsure
        visit.turned += visit.reversed ? passedBp - againstBp : againstBp
      }
    }
  }
  return passedNodes
}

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
  reportMoved(fold, scope)
  walk.runs.forEach((run, r) => {
    foldRun(fold, scope, run, r)
  })
  if (walk.runs.length === 0) {
    offReference(fold, scope)
  }
  const passedNodes = creditReads(fold, scope)
  const total = (pick: (visit: Visit) => number) =>
    visits.reduce((sum, visit) => sum + pick(visit), 0)
  return {
    walk,
    sequence: visits.map(v => stepText(v.node, v.reversed)),
    originalBp: walk.bp,
    foldedBp: total(v => v.length),
    insertedBp: total(v => visitBp(v).insertedBp),
    skippedBp: total(v => visitBp(v).skippedBp),
    clippedBp: total(v => v.clipped),
    outerBp: totals.outerBp,
    lengthOnlyBp: totals.lengthOnlyBp,
    steps: foldedSteps(visits),
    ...(passedNodes.length > 0 ? { passedNodes } : {}),
  }
}

export type FoldedWalkDraft = ReturnType<typeof foldWalk>
