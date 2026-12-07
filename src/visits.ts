import { piecesOf } from './prepare-walks.ts'

import type { Passes } from './branches.ts'
import type { Fold } from './fold-window.ts'
import type { ChainedRun } from './prepare-walks.ts'
import type { ReferenceFrame } from './reference.ts'
import type { DrawnWalk } from './sites.ts'
import type { FoldedStep } from './types.ts'

export interface Visit {
  node: string
  reversed: boolean
  length: number
  walked: number
  extra: number
  clipped: number
  original?: number
  largestHidden: number
  largestSkipped: number
}

export function ownVisit(node: string, length: number, reversed: boolean) {
  const visit: Visit = {
    node,
    reversed,
    length,
    walked: 0,
    extra: 0,
    clipped: 0,
    original: 0,
    largestHidden: 0,
    largestSkipped: 0,
  }
  return visit
}

function around(from: number, to: number, skipped: number[]) {
  return [...skipped, to].map((end, k) => ({
    from: k === 0 ? from : skipped[k - 1]! + 1,
    to: end,
  }))
}

function mostlyReversedOf(
  { runs, backward }: DrawnWalk,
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

export function walkScope({ frame, backbone, nodes }: Fold, walk: DrawnWalk) {
  const visits: Visit[] = []
  const totals = { outerBp: 0, lengthOnlyBp: 0 }
  const absorb = (visit: Visit, from: number, to: number, bp: number) => {
    const held = nodes.members.get(visit.node)!
    for (const name of walk.hold(from, to)) {
      held.add(name)
    }
    if (visit.original === undefined) {
      visit.extra += bp
    } else {
      visit.original += bp
    }
  }
  const absorbAround = (
    visit: Visit,
    from: number,
    to: number,
    skipped: number[],
    bp: number,
  ) => {
    around(from, to, skipped).forEach((range, k) => {
      absorb(visit, range.from, range.to, k === 0 ? bp : 0)
    })
  }
  const mostlyReversed = mostlyReversedOf(walk, frame.refBp)
  const against = (run: ChainedRun) => run.reversed !== mostlyReversed
  const passes: Passes[] = backbone.segments.map(() => ({
    total: 0,
    against: 0,
  }))
  for (const run of walk.runs) {
    for (const { from, to } of piecesOf(run)) {
      for (const s of backbone.segmentsIn(from, to)) {
        passes[s]!.total += 1
        passes[s]!.against += Number(against(run))
      }
    }
  }
  return {
    walk,
    visits,
    totals,
    mostlyReversed,
    against,
    passes,
    absorb,
    absorbAround,
    hide: (
      visit: Visit,
      from: number,
      to: number,
      skipped: number[],
      bp: number,
      loadedBp: number,
    ) => {
      absorbAround(visit, from, to, skipped, bp)
      visit.largestHidden = Math.max(visit.largestHidden, loadedBp)
    },
    leave: (bp: number) => {
      totals.outerBp += bp
    },
    hideLengthOnly: (bp: number) => {
      totals.lengthOnlyBp += bp
    },
  }
}

export type WalkScope = ReturnType<typeof walkScope>

export function foldedSteps(visits: Visit[]) {
  return visits.flatMap((visit, step) => {
    const { node, length, walked, extra, clipped, original } = visit
    const { largestHidden, largestSkipped } = visit
    const insertedBp =
      original === undefined ? extra : Math.max(0, original + clipped - length)
    const skippedBp =
      original === undefined
        ? length - clipped - walked
        : Math.max(0, length - clipped - original)
    const folded: FoldedStep[] =
      insertedBp > 0 ||
      skippedBp > 0 ||
      clipped > 0 ||
      largestHidden > 0 ||
      largestSkipped > 0
        ? [
            {
              step,
              node,
              insertedBp,
              skippedBp,
              clippedBp: clipped,
              largestInsertedBp: largestHidden,
              largestSkippedBp: largestSkipped,
            },
          ]
        : []
    return folded
  })
}
