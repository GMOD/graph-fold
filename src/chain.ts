import {
  holdsChanges,
  netBpOf,
  readFrom,
  readsAny,
  readUpTo,
  wholeFrom,
  wholeUpTo,
} from './folded-away.ts'

import type { FoldedAway, Totals } from './folded-away.ts'

export interface Stretch {
  from: number
  to: number
  reversed: boolean
}

export interface Anchor extends Stretch {
  at: number
  bp: number
  // the changes the caller folded away inside it. The anchor then stands for
  // the stretches between them, and reads as they would one after another
  folded?: FoldedAway
  // or what they add and skip in all, where the caller gives no places
  totals?: Totals
}

// a stretch of reference the walk steps from its step `at` on
export interface WalkedStretch extends Stretch {
  at: number
  folded?: FoldedAway
}

export interface Run {
  reversed: boolean
  anchors: Anchor[]
}

export function firstRef({ from, to, reversed }: Anchor) {
  return reversed ? to - 1 : from
}

export function lastRef({ from, to, reversed }: Anchor) {
  return reversed ? from : to - 1
}

// the reference between two consecutive stretches of one run, from `left` up to
// `right`, whichever way the run reads it
export function gapBetween(before: Anchor, after: Anchor) {
  return {
    left: Math.min(lastRef(before), firstRef(after)) + 1,
    right: Math.max(lastRef(before), firstRef(after)),
  }
}

export function endStep({ from, to, at }: Anchor) {
  return at + to - from
}

// the bp of the walk up to the end of a stretch
export function bpPast(anchor: Anchor, offsets: number[]) {
  const { from, to, bp } = anchor
  return bp + offsets[to]! - offsets[from]! + netBpOf(anchor)
}

export function runsOf(anchors: Anchor[]) {
  const runs: Run[] = []
  for (const anchor of anchors) {
    const run = runs.at(-1)
    const last = run?.anchors.at(-1)
    if (
      run !== undefined &&
      last !== undefined &&
      run.reversed === anchor.reversed &&
      (anchor.reversed
        ? firstRef(anchor) < lastRef(last)
        : firstRef(anchor) > lastRef(last))
    ) {
      run.anchors.push(anchor)
    } else {
      runs.push({ reversed: anchor.reversed, anchors: [anchor] })
    }
  }
  return runs
}

// what `anchors` holds that no run of `runs`, chained from them, keeps: the
// runs dropped as short or passed again, each with the walk step it starts at
export function droppedFrom(anchors: readonly Anchor[], runs: readonly Run[]) {
  const kept = runs.flatMap(run => run.anchors)
  const dropped: WalkedStretch[] = []
  let k = 0
  for (const anchor of anchors) {
    const end = endStep(anchor)
    let at = anchor.at
    const drop = (upTo: number) => {
      if (upTo > at) {
        const { from, to, reversed, folded } = anchor
        const first = at - anchor.at
        const last = upTo - anchor.at
        const stretch = {
          from: reversed ? to - last : from + first,
          to: reversed ? to - first : from + last,
          reversed,
          at,
        }
        if (folded === undefined) {
          dropped.push(stretch)
        } else if (readsAny(folded, stretch.from, stretch.to)) {
          dropped.push({ ...stretch, folded })
        }
      }
    }
    while (k < kept.length && kept[k]!.at < end) {
      drop(kept[k]!.at)
      at = endStep(kept[k]!)
      k += 1
    }
    drop(end)
  }
  return dropped
}

export function runBounds({ anchors }: Run) {
  const first = anchors[0]!
  const last = anchors.at(-1)!
  return {
    start: Math.min(first.from, last.from),
    end: Math.max(first.to, last.to),
  }
}

function trimmedPast(
  anchor: Anchor,
  reached: number,
  offsets: number[],
): Anchor[] {
  if (holdsChanges(anchor)) {
    return anchor.reversed
      ? readUpTo(anchor, reached, offsets)
      : readFrom(anchor, reached + 1, offsets)
  }
  const { from, to, reversed, at, bp, totals } = anchor
  const cut = reversed ? Math.min(to, reached) : Math.max(from, reached + 1)
  const dropped = reversed ? to - cut : cut - from
  const droppedBp = reversed
    ? offsets[to]! - offsets[cut]!
    : offsets[cut]! - offsets[from]!
  if (reversed ? cut <= from : cut >= to) {
    return []
  }
  // what was folded away stays with the part kept: a caller keeps the changes in
  // reference a walk reads twice, so there are none in the part cut off, which
  // the walk has read before. A part too short to skip that much is given what
  // it can skip
  const keptBp = offsets[to]! - offsets[from]! - droppedBp
  const kept =
    totals === undefined
      ? undefined
      : { ...totals, skippedBp: Math.min(totals.skippedBp, keptBp - 1) }
  const skippedBefore = (totals?.skippedBp ?? 0) - (kept?.skippedBp ?? 0)
  return [
    {
      from: reversed ? from : cut,
      to: reversed ? cut : to,
      reversed,
      at: at + dropped,
      bp: bp + droppedBp - skippedBefore,
      ...(kept === undefined ? {} : { totals: kept }),
    },
  ]
}

function walksAgain(run: Run, before: Run) {
  const later = runBounds(run)
  const earlier = runBounds(before)
  return later.start < earlier.end && earlier.start < later.end
}

function withoutRepeat(
  runs: Run[],
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean],
) {
  for (let r = 1; r < runs.length; r++) {
    const before = runs[r - 1]!
    const run = runs[r]!
    const reached = lastRef(before.anchors.at(-1)!)
    const first = firstRef(run.anchors[0]!)
    const repeatedBp = run.reversed
      ? offsets[first + 1]! - offsets[reached]!
      : offsets[reached + 1]! - offsets[first]!
    if (
      before.reversed === run.reversed &&
      repeatedBp < threshold &&
      walksAgain(run, before)
    ) {
      const anchors = run.anchors.flatMap(anchor =>
        trimmedPast(anchor, reached, offsets),
      )
      // the end rule keeps whole a last run the trim would take away
      const keptAtEnd =
        anchors.length === 0 &&
        read[1] &&
        r === runs.length - 1 &&
        ownBpBetween(before, run, offsets) >= threshold
      if (!keptAtEnd) {
        return runs.map((other, k) => (k === r ? { ...run, anchors } : other))
      }
    }
  }
  return undefined
}

export const runBp = (run: Run, offsets: number[]) => {
  const { start, end } = runBounds(run)
  return offsets[end]! - offsets[start]!
}

function ownBpBetween(before: Run, after: Run, offsets: number[]) {
  return after.anchors[0]!.bp - bpPast(before.anchors.at(-1)!, offsets)
}

function withoutShortRun(
  runs: Run[],
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean],
) {
  let shortest = -1
  let shortestBp = threshold
  const first = read[0] ? 0 : 1
  const last = read[1] ? runs.length - 1 : runs.length - 2
  const outermost = runs.length - 1
  const endBesideLongOwn = (r: number) =>
    r === 0
      ? ownBpBetween(runs[0]!, runs[1]!, offsets) >= threshold
      : r === outermost &&
        ownBpBetween(runs[r - 1]!, runs[r]!, offsets) >= threshold
  for (let r = first; r <= last && runs.length > 1; r++) {
    const bp = runBp(runs[r]!, offsets)
    if (bp < shortestBp && !endBesideLongOwn(r)) {
      shortest = r
      shortestBp = bp
    }
  }
  return shortest >= 0 ? runs.filter((_, r) => r !== shortest) : undefined
}

// the stretches of `anchors` the walk has read by its step `at`, or steps from
// it on
function readBefore(anchors: Anchor[], at: number, offsets: number[]) {
  return anchors.flatMap(anchor => {
    const steps = at - anchor.at
    return endStep(anchor) <= at
      ? [anchor]
      : steps <= 0 || !holdsChanges(anchor)
        ? []
        : anchor.reversed
          ? wholeFrom(anchor, anchor.to - steps, offsets)
          : wholeUpTo(anchor, anchor.from + steps, offsets)
  })
}

function readAfter(anchors: Anchor[], at: number, offsets: number[]) {
  return anchors.flatMap(anchor => {
    const steps = at - anchor.at
    return steps <= 0
      ? [anchor]
      : endStep(anchor) <= at || !holdsChanges(anchor)
        ? []
        : anchor.reversed
          ? wholeUpTo(anchor, anchor.to - steps, offsets)
          : wholeFrom(anchor, anchor.from + steps, offsets)
  })
}

// `runs` with the outermost run dropped or trimmed away past an end the walk
// is read to that the end rule now keeps: the threshold or more of the walk's
// own sequence lies between it and the nearest run kept, where it did not
// when it went, before a later drop widened the gap
function withEndRuns(
  runs: Run[],
  anchors: Anchor[],
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean],
) {
  const first = runs[0]
  const last = runs.at(-1)
  const lead =
    read[0] && first !== undefined
      ? runsOf(readBefore(anchors, first.anchors[0]!.at, offsets))
      : []
  const tail =
    read[1] && last !== undefined
      ? runsOf(readAfter(anchors, endStep(last.anchors.at(-1)!), offsets))
      : []
  // the outermost run: the walk's sequence between a run and the runs kept
  // only grows outward, so it is the one with the threshold or more if any is
  const outer = lead[0]
  const outmost = tail.at(-1)
  const before =
    outer !== undefined && ownBpBetween(outer, first!, offsets) >= threshold
      ? outer
      : undefined
  const after =
    outmost !== undefined && ownBpBetween(last!, outmost, offsets) >= threshold
      ? outmost
      : undefined
  return before === undefined && after === undefined
    ? runs
    : runsOf([
        ...(before?.anchors ?? []),
        ...runs.flatMap(run => run.anchors),
        ...(after?.anchors ?? []),
      ])
}

// `start` passed through `step` until it returns undefined, throwing after
// `bound` passes rather than looping without end
export function settle<T>(
  start: T,
  step: (value: T) => T | undefined,
  bound: number,
) {
  let value = start
  for (let pass = 0; pass < bound; pass++) {
    const next = step(value)
    if (next === undefined) {
      return value
    }
    value = next
  }
  throw new Error(`the runs of a walk did not settle in ${bound} passes`)
}

// Each pass drops or trims a run, and `withEndRuns` may bring back one that
// was dropped. The loop ends because it brings back only a run at an end
// `read` says the walk is read to, with the threshold or more of the walk's
// own sequence between it and the runs kept, and on those same `read` flags
// `withoutShortRun` (`endBesideLongOwn`) and `withoutRepeat` (`keptAtEnd`)
// keep such a run; later drops only widen the gap. A return not gated on
// `read` would bring back a run `withoutRepeat` trims, without end. Each pass
// takes away at least one reference step of the walk's runs, and each end
// brings back a run at most once, so the steps of its anchors, three times
// over, bound the passes
function chain(
  anchors: Anchor[],
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean] = [false, false],
) {
  const steps = anchors.reduce((sum, { from, to }) => sum + to - from, 0)
  return settle(
    runsOf(anchors),
    runs => {
      const changed =
        withoutRepeat(runs, offsets, threshold, read) ??
        withoutShortRun(runs, offsets, threshold, read)
      return changed === undefined
        ? undefined
        : withEndRuns(
            runsOf(changed.flatMap(run => run.anchors)),
            anchors,
            offsets,
            threshold,
            read,
          )
    },
    3 * steps + anchors.length + 3,
  )
}

export interface StoredWalk {
  anchors: Anchor[]
  steps: number
  bp: number
}

function twinAnchors(
  { steps, bp }: StoredWalk,
  anchors: Anchor[],
  offsets: number[],
) {
  return [...anchors].reverse().map(anchor => {
    const { from, to, reversed, at, folded, totals } = anchor
    const twin: Anchor = {
      ...(folded === undefined ? {} : { folded }),
      ...(totals === undefined ? {} : { totals }),
      from,
      to,
      reversed: !reversed,
      at: steps - at - (to - from),
      bp: bp - bpPast(anchor, offsets),
    }
    return twin
  })
}

// the reference a run is drawn along: what it spans, less what it skips in a
// change of the threshold or more. The bp it reads would not do, as the small
// skips the fold hides would then pick the strand of a walk near a tie
export function alongBp(run: Run, offsets: number[], threshold: number) {
  return run.anchors.slice(1).reduce(
    (bp, anchor, k) => {
      const before = run.anchors[k]!
      const { left, right } = gapBetween(before, anchor)
      const skipped = offsets[right]! - offsets[left]!
      const inserted = anchor.bp - bpPast(before, offsets)
      return skipped >= threshold || inserted >= threshold ? bp - skipped : bp
    },
    runBp(run, offsets),
  )
}

function strandBp(anchors: Anchor[], offsets: number[], threshold: number) {
  let forward = 0
  let reversed = 0
  for (const run of runsOf(anchors)) {
    const bp = alongBp(run, offsets, threshold)
    if (run.reversed) {
      reversed += bp
    } else {
      forward += bp
    }
  }
  return { forward, reversed }
}

// by runs, each its bounds, its strand and the bp the walk enters it at
function sortsBefore(anchors: Anchor[], others: Anchor[]) {
  const key = (list: Anchor[]) =>
    runsOf(list).flatMap(run => {
      const { start, end } = runBounds(run)
      return [start, end, Number(run.reversed), run.anchors[0]!.bp]
    })
  const own = key(anchors)
  const other = key(others)
  const k = own.findIndex((value, n) => value !== other[n])
  return k >= 0 && own[k]! < other[k]!
}

export function storedBackward(
  walk: StoredWalk,
  offsets: number[],
  threshold: number,
) {
  const { anchors } = walk
  const first = anchors[0]
  const strands =
    first?.reversed === anchors.at(-1)?.reversed
      ? undefined
      : strandBp(anchors, offsets, threshold)
  return strands === undefined
    ? first?.reversed === true
    : strands.forward !== strands.reversed
      ? strands.reversed > strands.forward
      : sortsBefore(twinAnchors(walk, anchors, offsets), anchors)
}

export function chainWalk(
  walk: StoredWalk,
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean],
) {
  const backward = storedBackward(walk, offsets, threshold)
  const runs = backward
    ? chain(twinAnchors(walk, walk.anchors, offsets), offsets, threshold, [
        read[1],
        read[0],
      ])
        .reverse()
        .map(run => {
          const forward: Run = {
            reversed: !run.reversed,
            anchors: twinAnchors(walk, run.anchors, offsets),
          }
          return forward
        })
    : chain(walk.anchors, offsets, threshold, read)
  return { runs, backward }
}
