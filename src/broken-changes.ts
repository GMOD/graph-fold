import { endStep, gapBetween } from './chain.ts'

import type { Run } from './chain.ts'
import type { ReferenceFrame } from './reference.ts'

// the most a joined change's score may fall inside it: as many bp of reference
// read, less what changes among them, part two changes, whatever the threshold.
// Exported for a reader of walks another tool simplified by the same distance
export const APART_BP = 50

// what lies between two consecutive reference steps of a run, in reference
// order
interface Gap {
  inserted: number
  deleted: number
  // the reference the run reads between this gap and the one before
  matched: number
  // judged by itself: it reaches the threshold or holds a length-only node
  alone: boolean
}

interface Stretch {
  first: number
  last: number
  score: number
}

const none: Stretch = { first: -1, last: -1, score: 0 }

// the best-scoring stretch of gaps `from` to `to`, by the bp `changed` in its
// gaps less the reference read between them, that nowhere falls by APART_BP.
// Of two that score alike, the one that ends first on the reference, and then
// the shortest
function bestStretch(
  gaps: Gap[],
  from: number,
  to: number,
  changed: (gap: Gap) => number,
) {
  let best = none
  let first = from
  let score = 0
  let peak = 0
  for (let k = from; k < to; k++) {
    const gap = gaps[k]!
    const left = score - gap.matched
    if (gap.alone) {
      first = k + 1
      score = 0
      peak = 0
    } else {
      if (left <= 0 || left <= peak - APART_BP) {
        first = k
        score = changed(gap)
        peak = score
      } else {
        score = left + changed(gap)
        peak = Math.max(peak, score)
      }
      if (score > best.score) {
        best = { first, last: k, score }
      }
    }
  }
  return best
}

// the stretches of gaps `from` to `to` that reach the threshold, the best
// first and then the best either side of it. A list holds the ranges still to
// search, since a call for each would overflow the stack on a long run
function brokenChanges(
  gaps: Gap[],
  from: number,
  to: number,
  threshold: number,
) {
  const joined: Stretch[] = []
  const ranges = [{ from, to }]
  for (let range = ranges.pop(); range !== undefined; range = ranges.pop()) {
    const { from, to } = range
    const own = bestStretch(gaps, from, to, gap => gap.inserted)
    const skipped = bestStretch(gaps, from, to, gap => gap.deleted)
    const best = skipped.score > own.score ? skipped : own
    if (best.score >= threshold) {
      joined.push(best)
      ranges.push({ from, to: best.first }, { from: best.last + 1, to })
    }
  }
  return joined
}

// the ranges of gaps no joined change reaches across: a gap judged by itself
// ends one, and so does APART_BP of reference read. Each is searched alone, so
// a run of thousands of changes is not searched whole for each
function apartFrom(gaps: Gap[]) {
  const ranges: { from: number; to: number }[] = []
  let from = 0
  gaps.forEach(({ alone, matched }, k) => {
    if (alone || matched >= APART_BP) {
      ranges.push({ from, to: k })
      from = alone ? k + 1 : k
    }
  })
  ranges.push({ from, to: gaps.length })
  return ranges.filter(range => range.to > range.from)
}

// `run` less the reference it reads inside a change the graph breaks into
// pieces, each under the threshold, so that the change is one detour between
// two reference steps. Read in reference order, so a walk, its twin and a walk
// that carries the change inside an inversion break at the same places
export function joinBrokenChanges(
  run: Run,
  hasLengthOnly: (from: number, to: number) => boolean,
  { refBp, endBp }: ReferenceFrame,
  threshold: number,
): Run {
  const alongRef = run.reversed ? [...run.anchors].reverse() : run.anchors
  const gaps = alongRef.slice(1).map((right, k): Gap => {
    const left = alongRef[k]!
    const [before, after] = run.reversed ? [right, left] : [left, right]
    const inserted = after.bp - endBp(before)
    const gap = gapBetween(before, after)
    const deleted = refBp(gap.left, gap.right)
    return {
      inserted,
      deleted,
      matched: refBp(left.from, left.to),
      alone:
        inserted >= threshold ||
        deleted >= threshold ||
        hasLengthOnly(endStep(before), after.at),
    }
  })
  const joined = apartFrom(gaps).flatMap(({ from, to }) =>
    brokenChanges(gaps, from, to, threshold),
  )
  // gap k lies between anchors k and k + 1 along the reference
  const inside = new Set(
    joined.flatMap(({ first, last }) =>
      Array.from({ length: last - first }, (_, k) => first + 1 + k),
    ),
  )
  const kept = alongRef.filter((_, a) => !inside.has(a))
  return joined.length === 0
    ? run
    : { ...run, anchors: run.reversed ? kept.reverse() : kept }
}
