import { endStep, gapBetween } from './chain.ts'
import {
  changeAt,
  changesIn,
  holdsChanges,
  openChanges,
} from './folded-away.ts'

import type { Anchor, Run } from './chain.ts'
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

// a score of bestStretch, kept as its gaps come one by one
function scorer() {
  let score = 0
  let peak = 0
  let best = 0
  return {
    add: (matched: number, changed: number) => {
      const left = score - matched
      if (left <= 0 || left <= peak - APART_BP) {
        score = changed
        peak = changed
      } else {
        score = left + changed
        peak = Math.max(peak, score)
      }
      best = Math.max(best, score)
    },
    best: () => best,
    clear: () => {
      score = 0
      peak = 0
      best = 0
    },
  }
}

// `run` with the changes folded away inside its stretches opened, each to the
// two stretches either side of it, where the fold may do more than hide them:
// those that together reach the threshold, and those less than APART_BP from a
// gap between two stretches, which they may join. So what
// stays folded away is no part of any change drawn, and joinBrokenChanges
// reads the run as it would with every change open. Without `joinPieces` a
// change is judged by itself alone
export function withChangesOpened(
  run: Run,
  { offsets, refBp, endBp }: ReferenceFrame,
  threshold: number,
  joinPieces: boolean,
): Run {
  if (!run.anchors.some(holdsChanges)) {
    return run
  }
  const apartBp = joinPieces ? APART_BP : 0
  const alongRef = run.reversed ? [...run.anchors].reverse() : run.anchors
  const opened = alongRef.map((): Set<number> | undefined => undefined)
  const open = (a: number, i: number) => {
    opened[a] = (opened[a] ?? new Set()).add(i)
  }
  const own = scorer()
  const skipped = scorer()
  // the changes in the range read so far, no two of them APART_BP apart, as the
  // first of them, and whether a gap between two stretches is among them
  let from = { a: 0, i: 0 }
  let gap = false
  const close = (a: number, i: number) => {
    if (gap || own.best() >= threshold || skipped.best() >= threshold) {
      for (let b = from.a; b <= a; b++) {
        const end = b === a ? i : changesIn(alongRef[b]!)
        for (let k = b === from.a ? from.i : 0; k < end; k++) {
          open(b, k)
        }
      }
    }
    own.clear()
    skipped.clear()
    gap = false
  }
  alongRef.forEach((anchor, a) => {
    let reached = anchor.from
    const { folded } = anchor
    if (folded !== undefined) {
      const { left, right, own: ownBp } = folded.table
      const n = changesIn(anchor)
      for (let i = 0; i < n; i++) {
        const c = changeAt(folded, i)
        const matched = refBp(reached, left[c]!)
        const skip = refBp(left[c]!, right[c]!)
        if (matched >= apartBp) {
          close(a, i)
          from = { a, i }
        }
        own.add(matched, ownBp[c]!)
        skipped.add(matched, skip)
        reached = right[c]!
      }
    }
    const next = alongRef[a + 1]
    if (next !== undefined) {
      const [before, after] = run.reversed ? [next, anchor] : [anchor, next]
      const { left, right } = gapBetween(before, after)
      const alone =
        after.bp - endBp(before) >= threshold || refBp(left, right) >= threshold
      if (alone || refBp(reached, anchor.to) >= apartBp) {
        close(a, changesIn(anchor))
        from = { a: a + 1, i: 0 }
      }
      gap = !alone
    }
  })
  const last = alongRef.length - 1
  close(last, changesIn(alongRef[last]!))
  return opened.some(held => held !== undefined)
    ? { ...run, anchors: openedAnchors(run, opened, offsets) }
    : run
}

// `run` with the changes of each of its anchors that `opened` lists, by the
// anchor's place along the reference
export function openedAnchors(
  run: Run,
  opened: (ReadonlySet<number> | undefined)[],
  offsets: number[],
): Anchor[] {
  const { anchors, reversed } = run
  return anchors.flatMap((anchor, k) => {
    const held = opened[reversed ? anchors.length - 1 - k : k]
    return held !== undefined && holdsChanges(anchor)
      ? openChanges(anchor, i => held.has(i), offsets)
      : [anchor]
  })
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
