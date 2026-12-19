import { passesOf } from './backbone.ts'
import { droppedFrom } from './chain.ts'
import { firstLoaded, lastLoaded, readsBackward } from './length-only.ts'
import { repeatSpans } from './walk-branches.ts'

import type { Allele } from './cluster.ts'
import type { Fold } from './fold-window.ts'
import type { LengthOnlyGroup, LengthOnlyStep } from './length-only.ts'
import type { PlacedRun } from './prepare-walks.ts'
import type { DrawnWalk } from './sites.ts'
import type { FoldedStep } from './types.ts'
import type { InvertedSpan } from './walk-branches.ts'

export interface Visit {
  kind: 'segment' | 'own'
  node: string
  reversed: boolean
  length: number
  walked: number
  absorbed: number
  clipped: number
  largestHidden: number
  largestSkipped: number
  // of the bp not walked, those the walk passes in a run the fold dropped, and
  // of them those it reads the other way than the step
  passed: number
  turned: number
}

function visitOf(
  kind: Visit['kind'],
  node: string,
  length: number,
  reversed: boolean,
) {
  return {
    kind,
    node,
    reversed,
    length,
    walked: 0,
    absorbed: 0,
    clipped: 0,
    largestHidden: 0,
    largestSkipped: 0,
    passed: 0,
    turned: 0,
  } satisfies Visit
}

export function ownVisit(node: string, length: number, reversed: boolean) {
  return visitOf('own', node, length, reversed)
}

export function segmentVisit(node: string, length: number, reversed: boolean) {
  return visitOf('segment', node, length, reversed)
}

function around(from: number, to: number, skipped: number[]) {
  return [...skipped, to].map((end, k) => ({
    from: k === 0 ? from : skipped[k - 1]! + 1,
    to: end,
  }))
}

export function walkScope(fold: Fold, walk: DrawnWalk) {
  const { boxed, backbone, nodes } = fold
  const visits: Visit[] = []
  const totals = { outerBp: 0, lengthOnlyBp: 0 }
  // each backbone segment's visits by the walk
  const onSegment = new Map<number, Visit[]>()
  const absorb = (visit: Visit, from: number, to: number, bp: number) => {
    nodes.hold(visit.node, walk.hold(from, to))
    visit.absorbed += bp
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
  const against = (run: PlacedRun) => run.reversed !== walk.mostlyReversed
  const passes = passesOf(backbone, walk)
  const repeats = repeatSpans(fold, passes)
  const reversedRepeats = repeats.flatMap(({ from, to, walked }) =>
    walked.against > 0 ? backbone.segmentsIn(from, to) : [],
  )
  return {
    walk,
    dropped: droppedFrom(walk.anchors, walk.runs),
    visits,
    totals,
    onSegment,
    against,
    boxesIn: (run: PlacedRun, inverted: InvertedSpan | undefined) => {
      const copied = new Set([
        ...reversedRepeats,
        ...(inverted === undefined
          ? []
          : backbone.segmentsIn(inverted.start, inverted.end)),
      ])
      return (s: number) => boxed && against(run) && copied.has(s)
    },
    passes,
    repeats,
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

export function lengthOnlyVisits(
  { frame, nodes }: Fold,
  { walk, absorb }: WalkScope,
  groups: LengthOnlyGroup[],
  at?: Allele,
) {
  return groups.map(({ steps, bp }) => {
    const first = steps[0]!
    const flipped = readsBackward(steps, walk.backward)
    const node = nodes.lengthOnlyNode(
      steps.length === 1
        ? first.name
        : nodes.joinedName(flipped ? [...steps].reverse() : steps),
      bp,
      at,
    )
    if (at !== undefined) {
      nodes.replaces(node, frame.refPos(at.left), frame.refPos(at.right))
    }
    const visit = ownVisit(node, bp, flipped)
    for (const step of steps) {
      absorb(visit, step.at, step.at + 1, step.length)
    }
    return {
      first: first.at,
      last: steps.at(-1)!.at,
      visit,
      steps: steps.map(step => step.at),
    }
  })
}

export type LengthOnlyVisit = ReturnType<typeof lengthOnlyVisits>[number]

export function inWalkOrder(
  groups: LengthOnlyVisit[],
  loaded:
    | { visit: Visit; from: number; to: number; lengthOnly: LengthOnlyStep[] }
    | undefined,
  backward: boolean,
) {
  const placed = [
    ...groups,
    ...(loaded === undefined
      ? []
      : [
          {
            first: firstLoaded(loaded.from, loaded.lengthOnly),
            last: lastLoaded(loaded.to, loaded.lengthOnly),
            visit: loaded.visit,
          },
        ]),
  ]
  const step = ({ first, last }: { first: number; last: number }) =>
    backward ? last : first
  return placed.sort((a, b) => step(a) - step(b)).map(({ visit }) => visit)
}

export function foldedSteps(visits: Visit[]) {
  return visits.flatMap((visit, step) => {
    const { kind, node, length, walked, absorbed, clipped } = visit
    const { largestHidden, largestSkipped, passed, turned } = visit
    const insertedBp =
      kind === 'segment' ? absorbed : Math.max(0, absorbed + clipped - length)
    const skippedBp =
      kind === 'segment'
        ? length - clipped - walked
        : Math.max(0, length - clipped - absorbed)
    return insertedBp > 0 ||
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
            ...(passed > 0 ? { passedBp: passed, turnedBp: turned } : {}),
          } satisfies FoldedStep,
        ]
      : []
  })
}
