import {
  bpPast,
  endStep,
  firstRef,
  lastRef,
  runBounds,
  runsOf,
  settle,
  storedBackward,
} from '../src/chain.ts'
import {
  holdsChanges,
  readFrom,
  readUpTo,
  wholeFrom,
  wholeUpTo,
} from '../src/folded-away.ts'

import type { Anchor, Run, StoredWalk } from '../src/chain.ts'

// The chaining of a walk's runs as docs/folding.md states it, one pass after
// another over every run, in time that grows with the square of the runs. It is
// the specification `chainWalk` of src/chain.ts is held to: change the rule
// here first, and the fast one to agree with it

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
  // the part kept takes all that was folded away in the stretch, since totals
  // don't say where in it each change lies. So a caller lets nothing folded away
  // lie between the cut and the last gap before it: docs/runs.md says where a
  // cut can be. A part too short to skip that much is given what it can skip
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

const runBp = (run: Run, offsets: number[]) => {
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

export function chainWalkByPasses(
  walk: StoredWalk,
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean],
) {
  const backward = storedBackward(walk, offsets)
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
