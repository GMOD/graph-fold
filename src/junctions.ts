import { endStep, firstRef, lastRef } from './chain.ts'
import { entryOf, exitOf } from './prepare-walks.ts'
import { bpOf, stepText } from './steps.ts'

import type { Allele } from './cluster.ts'
import type { CoreWalk } from './fold-window.ts'
import type { Place } from './outside-runs.ts'
import type { PlacedRun } from './prepare-walks.ts'
import type { ReferenceFrame } from './reference.ts'

function joinPlace(
  { refNameAt }: ReferenceFrame,
  before: PlacedRun,
  run: PlacedRun,
  backward: boolean,
) {
  const from = lastRef(before.anchors.at(-1)!)
  const to = firstRef(run.anchors[0]!)
  const flipped =
    before.reversed === run.reversed
      ? before.reversed
      : to === from
        ? backward
        : to < from
  const [a, b] = flipped
    ? [
        stepText(refNameAt(to), !run.reversed),
        stepText(refNameAt(from), !before.reversed),
      ]
    : [
        stepText(refNameAt(from), before.reversed),
        stepText(refNameAt(to), run.reversed),
      ]
  return { label: `join:${a}:${b}`, flipped } satisfies Place
}

// what a walk holds between two of its runs, one after the other. `allele` is
// the loaded sequence there where it reaches the threshold and is drawn: those
// at one place, leaving the reference by one end of a node and entering it by
// one end of another, differ in length alone
export function junctionBetween(
  frame: ReferenceFrame,
  walk: CoreWalk & { backward: boolean },
  before: PlacedRun,
  run: PlacedRun,
  threshold: number,
) {
  const last = before.anchors.at(-1)!
  const first = run.anchors[0]!
  const place = joinPlace(frame, before, run, walk.backward)
  const from = endStep(last)
  const to = first.at
  const bp = first.bp - frame.endBp(last)
  const boundary = place.flipped ? entryOf(run) : exitOf(before)
  const inserted = bp - bpOf(walk.lengthOnly(from, to))
  const allele: Allele | undefined =
    inserted >= threshold
      ? { left: boundary, right: boundary, inserted, join: place.label }
      : undefined
  return { place, from, to, bp, boundary, allele }
}
