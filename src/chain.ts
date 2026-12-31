import {
  holdsChanges,
  netBpOf,
  readFrom,
  readsAny,
  readUpTo,
  skippedIn,
  wholeFrom,
  wholeUpTo,
} from './folded-away.ts'
import { heapOf } from './heap.ts'
import { countWhile } from './search.ts'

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
  totals?: Totals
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

// whether `anchor` goes on in the run `last` ends: one way, and past it
function chainsOnto(last: Anchor, anchor: Anchor) {
  return (
    last.reversed === anchor.reversed &&
    (anchor.reversed
      ? firstRef(anchor) < lastRef(last)
      : firstRef(anchor) > lastRef(last))
  )
}

export function runsOf(anchors: Anchor[]) {
  const runs: Run[] = []
  for (const anchor of anchors) {
    const run = runs.at(-1)
    const last = run?.anchors.at(-1)
    if (run !== undefined && last !== undefined && chainsOnto(last, anchor)) {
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
        const { from, to, reversed, folded, totals } = anchor
        const first = at - anchor.at
        const last = upTo - anchor.at
        const stretch = {
          from: reversed ? to - last : from + first,
          to: reversed ? to - first : from + last,
          reversed,
          at,
        }
        if (folded === undefined) {
          dropped.push(totals === undefined ? stretch : { ...stretch, totals })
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

// the reference a run spans, from its first and last anchors
function boundsOf(first: Anchor, last: Anchor) {
  return {
    start: Math.min(first.from, last.from),
    end: Math.max(first.to, last.to),
  }
}

export function runBounds({ anchors }: Run) {
  return boundsOf(anchors[0]!, anchors.at(-1)!)
}

function spanBp(first: Anchor, last: Anchor, offsets: number[]) {
  const { start, end } = boundsOf(first, last)
  return offsets[end]! - offsets[start]!
}

export const runBp = ({ anchors }: Run, offsets: number[]) =>
  spanBp(anchors[0]!, anchors.at(-1)!, offsets)

// the walk's own bp between two of its stretches, one after the other
function ownBpBetween(before: Anchor, after: Anchor, offsets: number[]) {
  return after.bp - bpPast(before, offsets)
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

// the stretches of `anchor` the walk has read by its step `at`, or steps from
// it on, as one anchor or none
function readBefore(anchor: Anchor, at: number, offsets: number[]) {
  const steps = at - anchor.at
  return endStep(anchor) <= at
    ? [anchor]
    : steps <= 0 || !holdsChanges(anchor)
      ? []
      : anchor.reversed
        ? wholeFrom(anchor, anchor.to - steps, offsets)
        : wholeUpTo(anchor, anchor.from + steps, offsets)
}

function readAfter(anchor: Anchor, at: number, offsets: number[]) {
  const steps = at - anchor.at
  return steps <= 0
    ? [anchor]
    : endStep(anchor) <= at || !holdsChanges(anchor)
      ? []
      : anchor.reversed
        ? wholeUpTo(anchor, anchor.to - steps, offsets)
        : wholeFrom(anchor, anchor.from + steps, offsets)
}

// The run at each end of a walk that the end rule keeps though it was dropped
// or trimmed away: the threshold or more of the walk's own sequence lies
// between it and the nearest run kept, where it did not when it went, before a
// later drop widened the gap. `found` are the runs `anchors` chain into. What
// the walk reads past the runs kept is cut from one end of its anchors, so its
// outermost run is the outermost of `found` or the part of it past the cut.
// That is the one asked for, since the walk's sequence between a run and the
// runs kept only grows outward: it has the threshold or more if any has
function endRunsOf(
  anchors: Anchor[],
  found: readonly Run[],
  offsets: number[],
  threshold: number,
) {
  const inFirst = found[0]!.anchors.length
  const lastFrom = anchors.length - found.at(-1)!.anchors.length
  const endedBy = (at: number) =>
    countWhile(anchors.length, k => endStep(anchors[k]!) <= at)
  return {
    // the run to put back before the anchor the runs kept start with
    before: (first: Anchor) => {
      const whole = Math.min(inFirst, endedBy(first.at))
      const cut =
        whole < inFirst ? readBefore(anchors[whole]!, first.at, offsets) : []
      const nearest = cut[0] ?? anchors[whole - 1]
      return nearest !== undefined &&
        ownBpBetween(nearest, first, offsets) >= threshold
        ? [...anchors.slice(0, whole), ...cut]
        : undefined
    },
    // the run to put back after the anchor they end with
    after: (last: Anchor) => {
      const at = endStep(last)
      const from = Math.max(lastFrom, endedBy(at))
      const cut =
        from < anchors.length ? readAfter(anchors[from]!, at, offsets) : []
      const nearest = cut[0] ?? anchors[from + 1]
      return nearest !== undefined &&
        ownBpBetween(last, nearest, offsets) >= threshold
        ? [...cut, ...anchors.slice(from + 1)]
        : undefined
    },
  }
}

// some anchors of a run, from `from` on, and those of the runs that chained
// onto it after them
interface Part {
  anchors: Anchor[]
  from: number
  next: Part | undefined
}

// a run among the runs beside it in the walk, which another chains onto without
// either being copied
interface LinkedRun {
  // the step the walk starts it at, which orders the runs of a walk
  at: number
  first: Anchor
  last: Anchor
  bp: number
  head: Part
  tail: Part
  before: LinkedRun | undefined
  after: LinkedRun | undefined
  isKept: boolean
}

function linkedRun(anchors: Anchor[], offsets: number[]) {
  const first = anchors[0]!
  const last = anchors.at(-1)!
  const part: Part = { anchors, from: 0, next: undefined }
  const run: LinkedRun = {
    at: first.at,
    first,
    last,
    bp: spanBp(first, last, offsets),
    head: part,
    tail: part,
    before: undefined,
    after: undefined,
    isKept: true,
  }
  return run
}

function anchorsOf({ head }: LinkedRun) {
  if (head.next === undefined && head.from === 0) {
    return head.anchors
  }
  const anchors: Anchor[] = []
  for (let part: Part | undefined = head; part; part = part.next) {
    for (let k = part.from; k < part.anchors.length; k++) {
      anchors.push(part.anchors[k]!)
    }
  }
  return anchors
}

// whether `run` steps back into the span of the run before it, by less than the
// threshold
function stepsBack(
  { before, first, last }: LinkedRun,
  offsets: number[],
  threshold: number,
) {
  if (before === undefined || before.last.reversed !== first.reversed) {
    return false
  }
  const reached = lastRef(before.last)
  const entered = firstRef(first)
  const repeatedBp = first.reversed
    ? offsets[entered + 1]! - offsets[reached]!
    : offsets[reached + 1]! - offsets[entered]!
  const later = boundsOf(first, last)
  const earlier = boundsOf(before.first, before.last)
  return (
    repeatedBp < threshold &&
    later.start < earlier.end &&
    earlier.start < later.end
  )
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

// Each pass trims the first run that steps back into the run before it, or
// where none does drops the shortest run under the threshold, and may bring
// back at each end a run that went. A pass changes only the runs beside the one
// it takes, so the runs are a linked list, and two heaps say which run is next:
//
// - `backs` holds each run whose step back is to be judged, by its place in the
//   walk. A step back depends on the run and the one before it, so a run is
//   judged again when either changes
// - `shorts` holds the runs under the threshold, the shortest first and then
//   the one the walk reaches first. A run that has gone, or has grown since it
//   was put in, is passed over there. So is the first or last run of the walk,
//   whose drop depends on the walk's own sequence beside it: each pass judges
//   those two apart
//
// The end rule judges the outermost runs apart from the others, yet none is to
// be judged again as one of the others. What comes back past a run depends on
// that run alone, and is asked in the pass that makes it the outermost, before
// it is judged as that
//
// The loop ends because it brings back only a run at an end `read` says the
// walk is read to, with the threshold or more of the walk's own sequence
// between it and the runs kept, and on those same `read` flags `dropShortest`
// and `isTrimmed` keep such a run; later drops only widen the gap. A return not
// gated on `read` would bring back a run `trim` takes, without end. Each pass
// takes away at least one reference step of the walk's runs, and each end
// brings back a run at most once, so the steps of its anchors, three times
// over, bound the passes
function chain(
  anchors: Anchor[],
  offsets: number[],
  threshold: number,
  read: readonly [boolean, boolean] = [false, false],
) {
  const found = runsOf(anchors)
  if (found.length < 2) {
    return found
  }
  const endRuns = endRunsOf(anchors, found, offsets, threshold)
  const backs = heapOf<LinkedRun>((a, b) => a.at < b.at)
  const shorts = heapOf<{ run: LinkedRun; bp: number }>(
    (a, b) => a.bp < b.bp || (a.bp === b.bp && a.run.at < b.run.at),
  )
  const offer = (run: LinkedRun) => {
    if (run.bp < threshold) {
      shorts.push({ run, bp: run.bp })
    }
  }
  const linked = found.map(run => linkedRun(run.anchors, offsets))
  linked.forEach((run, r) => {
    run.before = linked[r - 1]
    run.after = linked[r + 1]
    backs.push(run)
    offer(run)
  })
  let first = linked[0]!
  let last = linked.at(-1)!

  // puts `after` next to `before`, in one run with it where it chains on
  const meet = (before: LinkedRun, after: LinkedRun) => {
    if (chainsOnto(before.last, after.first)) {
      before.tail.next = after.head
      before.tail = after.tail
      before.last = after.last
      before.bp = spanBp(before.first, before.last, offsets)
      before.after = after.after
      after.isKept = false
      if (after.after === undefined) {
        last = before
      } else {
        after.after.before = before
        backs.push(after.after)
      }
      backs.push(before)
      offer(before)
    } else {
      before.after = after
      after.before = before
      backs.push(after)
    }
  }
  const drop = (run: LinkedRun) => {
    const { before, after } = run
    run.isKept = false
    if (before !== undefined && after !== undefined) {
      meet(before, after)
    } else if (after !== undefined) {
      after.before = undefined
      first = after
    } else if (before !== undefined) {
      before.after = undefined
      last = before
    }
  }

  // the anchors of a run lie in order along the reference, so where its last
  // is passed all of it is, and none past the first one left is cut
  const pastBefore = (anchor: Anchor, before: LinkedRun) =>
    trimmedPast(anchor, lastRef(before.last), offsets)[0]
  const trim = (run: LinkedRun, before: LinkedRun) => {
    if (pastBefore(run.last, before) === undefined) {
      drop(run)
      return
    }
    let { head } = run
    let left: Anchor | undefined
    while (left === undefined) {
      const anchor = head.anchors[head.from]
      if (anchor === undefined) {
        head = head.next!
      } else {
        left = pastBefore(anchor, before)
        head.from += left === undefined ? 1 : 0
      }
    }
    head.anchors[head.from] = left
    run.head = head
    run.first = left
    // the one cut may be the only one left
    run.last = run.tail.anchors.at(-1)!
    meet(before, run)
  }
  // the end rule keeps whole a last run the trim would take away
  const isTrimmed = (run: LinkedRun, before: LinkedRun) =>
    stepsBack(run, offsets, threshold) &&
    !(
      run === last &&
      read[1] &&
      ownBpBetween(before.last, run.first, offsets) >= threshold &&
      pastBefore(run.last, before) === undefined
    )
  const trimFirstBack = () => {
    for (let run = backs.pop(); run !== undefined; run = backs.pop()) {
      const { before } = run
      if (run.isKept && before !== undefined && isTrimmed(run, before)) {
        trim(run, before)
        return true
      }
    }
    return false
  }

  const shortestInside = () => {
    let top = shorts.top()
    while (
      top !== undefined &&
      (!top.run.isKept ||
        top.bp !== top.run.bp ||
        top.run === first ||
        top.run === last)
    ) {
      shorts.pop()
      top = shorts.top()
    }
    return top?.run
  }
  const besideShortOwn = (before: LinkedRun, after: LinkedRun) =>
    ownBpBetween(before.last, after.first, offsets) < threshold
  // in the walk's order, so that of two equally short the first is taken
  const dropShortest = () => {
    if (first === last) {
      return false
    }
    const short = [
      read[0] && besideShortOwn(first, first.after!) ? first : undefined,
      shortestInside(),
      read[1] && besideShortOwn(last.before!, last) ? last : undefined,
    ].reduce(
      (least, run) =>
        run !== undefined && run.bp < (least?.bp ?? threshold) ? run : least,
      undefined,
    )
    if (short !== undefined) {
      drop(short)
    }
    return short !== undefined
  }

  const bringBackEnds = () => {
    const lead = read[0] ? endRuns.before(first.first) : undefined
    const tail = read[1] ? endRuns.after(last.last) : undefined
    if (lead !== undefined) {
      const inner = first
      first = linkedRun(lead, offsets)
      meet(first, inner)
    }
    if (tail !== undefined) {
      const inner = last
      last = linkedRun(tail, offsets)
      meet(inner, last)
    }
  }

  const steps = anchors.reduce((sum, { from, to }) => sum + to - from, 0)
  settle(
    true,
    () => {
      const isChanged = trimFirstBack() || dropShortest()
      if (isChanged) {
        bringBackEnds()
      }
      return isChanged ? true : undefined
    },
    3 * steps + anchors.length + 3,
  )
  const runs: Run[] = []
  for (let run: LinkedRun | undefined = first; run; run = run.after) {
    runs.push({ reversed: run.first.reversed, anchors: anchorsOf(run) })
  }
  return runs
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

// the reference a walk reads on `anchors`: what they span less what it skips
// inside them, so that which side of a walk is called inverted does not depend
// on what a caller folded away, nor on the threshold
export function readBp(anchors: readonly Anchor[], offsets: number[]) {
  return anchors.reduce(
    (bp, anchor) =>
      bp + offsets[anchor.to]! - offsets[anchor.from]! - skippedIn(anchor),
    0,
  )
}

function strandBp(anchors: Anchor[], offsets: number[]) {
  return {
    forward: readBp(
      anchors.filter(anchor => !anchor.reversed),
      offsets,
    ),
    reversed: readBp(
      anchors.filter(anchor => anchor.reversed),
      offsets,
    ),
  }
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

export function storedBackward(walk: StoredWalk, offsets: number[]) {
  const { anchors } = walk
  const first = anchors[0]
  const strands =
    first?.reversed === anchors.at(-1)?.reversed
      ? undefined
      : strandBp(anchors, offsets)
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
