import { APART_BP } from './broken-changes.ts'
import { bpPast } from './chain.ts'
import { whyEndsUnreadable } from './ends.ts'
import { foldWindow } from './fold-window.ts'
import { eachRead } from './folded-away.ts'
import { isLengthOnlyEntry, lengthOnlyAt, stepsBetween } from './length-only.ts'
import { isBp, offsetsOf } from './steps.ts'
import { refuseFreq, whyCountsUnreadable } from './tracks.ts'
import { unfolded, whyRefused } from './unfolded.ts'

import type { Anchor } from './chain.ts'
import type { CoreWalk, FoldWindow } from './fold-window.ts'
import type { ChangeTable, FoldedAway } from './folded-away.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type {
  FoldResult,
  FoldedBy,
  LengthOnlyStretch,
  ReferenceNode,
  RunsFoldOptions,
  RunsFoldedAway,
  RunsInput,
  RunsStretches,
  TotalsFoldResult,
  WalkFields,
} from './types.ts'

// the runs with what was folded away in either form, or nothing
type AnyRuns<T extends WalkFields = WalkFields> = RunsInput<T, RunsFoldedAway>

export function referenceIndex({ reference }: AnyRuns) {
  const { nodes, starts } = reference
  const offsets = offsetsOf(nodes.map(node => node.sequenceLength))
  const atStart = new Map<number, number>()
  const atEnd = new Map<number, number>()
  nodes.forEach((node, i) => {
    atStart.set(starts[i]!, i)
    atEnd.set(starts[i]! + node.sequenceLength, i + 1)
  })
  const span = (start: number, bp: number) => {
    const from = atStart.get(start)
    const to = atEnd.get(start + bp)
    return from !== undefined &&
      to !== undefined &&
      to > from &&
      bp === offsets[to]! - offsets[from]!
      ? { from, to }
      : undefined
  }
  // the reference steps from `start` on that skip `bp`, 0 for a place between
  // two of them
  const skip = (start: number, bp: number) => {
    const left = atStart.get(start)
    const right = bp === 0 ? left : atEnd.get(start + bp)
    return left !== undefined && right !== undefined && right >= left
      ? { left, right }
      : undefined
  }
  return { offsets, span, skip }
}

type ReferenceIndex = ReturnType<typeof referenceIndex>

// The changes the input lists as folded away, on the reference's steps, or why
// one can't be
function changeTable(
  { foldedAway }: AnyRuns,
  { skip }: ReferenceIndex,
): { table?: ChangeTable; reason?: string } {
  if (foldedAway?.kind !== 'changes') {
    return {}
  }
  const { starts, skippedBp, addedBp, order } = foldedAway
  const n = starts.length
  const left = new Int32Array(n)
  const right = new Int32Array(n)
  if (skippedBp.length !== n || addedBp.length !== n) {
    return {
      reason: `foldedAway has ${n} starts, ${skippedBp.length} skippedBp and ${addedBp.length} addedBp`,
    }
  }
  for (let c = 0; c < n; c++) {
    const at = skip(starts[c]!, skippedBp[c]!)
    if (at === undefined || !isBp(addedBp[c])) {
      return {
        reason: `foldedAway lists a change at ${starts[c]} that skips ${skippedBp[c]} bp and adds ${addedBp[c]} bp, where a change starts and ends on the reference's nodes`,
      }
    }
    if (Math.max(skippedBp[c]!, addedBp[c]!) >= foldedAway.threshold) {
      return {
        reason: `foldedAway lists a change at ${starts[c]} that skips ${skippedBp[c]} bp and adds ${addedBp[c]} bp, where each is under its threshold of ${foldedAway.threshold}`,
      }
    }
    left[c] = at.left
    right[c] = at.right
  }
  return { table: { left, right, own: addedBp, list: order } }
}

// What the input folded away inside stretch `k`, over reference steps `from` to
// `to`; a string says why it can't lie there
function foldedIn(
  { stretches, foldedAway }: AnyRuns,
  table: ChangeTable | undefined,
  k: number,
  { from, to }: { from: number; to: number },
): Pick<Anchor, 'folded' | 'totals'> | string {
  if (foldedAway?.kind === 'totals') {
    const addedBp = foldedAway.addedBp[k]!
    const skippedBp = foldedAway.skippedBp[k]!
    return !isBp(addedBp) || !isBp(skippedBp) || skippedBp >= stretches.bp[k]!
      ? `${addedBp} bp added and ${skippedBp} bp skipped in its ${stretches.bp[k]}`
      : addedBp > 0 || skippedBp > 0
        ? { totals: { addedBp, skippedBp } }
        : {}
  }
  if (foldedAway === undefined || table === undefined) {
    return {}
  }
  const lo = foldedAway.from[k]!
  const hi = foldedAway.to[k]!
  if (hi === lo) {
    return {}
  }
  const { left, right, own, list } = table
  if (!(lo >= 0 && hi > lo && hi <= list.length)) {
    return `the changes ${lo} to ${hi} of ${list.length} folded away`
  }
  const descending = stretches.against[k] !== 0
  let addedBp = 0
  let skippedBp = 0
  let reached = from
  for (let i = lo; i < hi; i++) {
    const c = list[descending ? hi - 1 - (i - lo) : i]!
    // a number past the table has no place, which no comparison holds for
    if (!(left[c]! > reached && right[c]! < to)) {
      return `a change folded away at ${foldedAway.starts[c]} that does not lie inside it, past the one before`
    }
    reached = right[c]!
    addedBp += own[c]!
    skippedBp += foldedAway.skippedBp[c]!
  }
  return { folded: { table, lo, hi, descending, addedBp, skippedBp } }
}

// the length-only nodes a stretch's own bp before it are, in walk order: the
// one named for all `offBefore` bp, or those listed with their own bp
function lengthOnlyNodes(
  named: string | readonly LengthOnlyStretch[] | undefined,
  offBefore: number,
): readonly LengthOnlyStretch[] {
  return named === undefined
    ? []
    : typeof named === 'string'
      ? [{ name: named, bp: offBefore }]
      : named
}

// why a fold at `threshold` with `snap` can't read what the caller folded away
function whyFoldedApart(
  { foldedAway }: AnyRuns,
  { threshold, snap }: { threshold: number; snap: number },
) {
  // a caller without types can leave either out
  const by: Partial<FoldedBy> | undefined = foldedAway
  return by === undefined
    ? undefined
    : by.threshold === undefined || !(by.threshold <= threshold)
      ? `the runs were folded away at ${by.threshold} bp, and this fold at ${threshold} draws changes they left out`
      : by.apart !== APART_BP
        ? `the runs were folded away with changes joined under ${by.apart} bp apart, where the fold joins them under ${APART_BP}`
        : foldedAway?.kind === 'totals' && snap > APART_BP
          ? `the runs were folded away to totals, and a snap of ${snap} bp, over ${APART_BP}, can jump changes whose places they don't give`
          : undefined
}

function whyRunsUnreadable(
  input: AnyRuns,
  { span }: ReferenceIndex,
  { table, reason }: ReturnType<typeof changeTable>,
  { threshold, snap }: { threshold: number; snap: number },
  referenceRevisits: number | undefined,
) {
  const { reference, tracks, offsets, stretches, leadBp, tailBp } = input
  const { nodes, starts, track } = reference
  const gap = nodes.findIndex(
    (node, i) =>
      i + 1 < nodes.length &&
      starts[i]! + node.sequenceLength !== starts[i + 1],
  )
  const base = track.indexOfFirstBase
  const names = reference.nodes.map(node => node.name)
  const repeats = names.length - new Set(names).size
  const trackName = (t: number) => tracks[t]?.name ?? `track ${t + 1}`
  const shapes = [
    [offsets.length, tracks.length + 1, 'offsets'],
    [leadBp.length, tracks.length, 'leadBp'],
    [tailBp.length, tracks.length, 'tailBp'],
    [reference.starts.length, reference.nodes.length, 'reference starts'],
  ] as const
  const misshapen = shapes.find(([found, wanted]) => found !== wanted)
  const uncounted =
    input.foldedAway?.kind === 'changes'
      ? Math.min(input.foldedAway.from.length, input.foldedAway.to.length)
      : input.foldedAway?.kind === 'totals'
        ? Math.min(
            input.foldedAway.addedBp.length,
            input.foldedAway.skippedBp.length,
          )
        : Infinity
  const backwards = tracks.findIndex(
    (_, t) => !(offsets[t]! >= 0 && offsets[t + 1]! >= offsets[t]!),
  )
  const held = offsets[tracks.length]!
  const short = (['starts', 'bp', 'against', 'offBefore'] as const).find(
    column => stretches[column].length < held,
  )
  const unmeasured = (['leadBp', 'tailBp'] as const).flatMap(side => {
    const t = tracks.findIndex((_, row) => !isBp(input[side][row]))
    return t < 0 ? [] : [`${trackName(t)} has ${side} of ${input[side][t]}`]
  })[0]
  const stretchProblem = () => {
    for (let t = 0; t < tracks.length; t++) {
      for (let k = offsets[t]!; k < offsets[t + 1]!; k++) {
        const start = stretches.starts[k]!
        const bp = stretches.bp[k]!
        const place = span(start, bp)
        if (place === undefined) {
          return `${trackName(t)} has a stretch of ${bp} bp at ${start} that does not start and end on the reference's nodes`
        }
        if (!isBp(stretches.offBefore[k])) {
          return `${trackName(t)} has ${stretches.offBefore[k]} bp before its stretch at ${start}`
        }
        if (k === offsets[t] && stretches.offBefore[k] !== 0) {
          return `${trackName(t)} has ${stretches.offBefore[k]} bp before its first stretch outside leadBp`
        }
        const folded = foldedIn(input, table, k, place)
        if (typeof folded === 'string') {
          return `${trackName(t)} has a stretch at ${start} with ${folded}`
        }
        const lengthOnly = lengthOnlyAt(stretches, k)
        if (!isLengthOnlyEntry(lengthOnly)) {
          return `${trackName(t)} has a stretch at ${start} whose lengthOnlyBefore is neither a name nor a list of { name, bp }`
        }
        const named = lengthOnlyNodes(lengthOnly, stretches.offBefore[k]!)
        if (
          named.length > 0 &&
          (k === offsets[t] || !(stretches.offBefore[k]! > 0))
        ) {
          return `${trackName(t)} has length-only node ${named[0]!.name} before a stretch with no own bp before it`
        }
        const unreadBp = named.reduce((sum, node) => sum + node.bp, 0)
        const empty = named.find(node => !(node.bp > 0))
        if (empty !== undefined) {
          return `${trackName(t)} has length-only node ${empty.name} of ${empty.bp} bp, where each is 1 bp or more`
        }
        if (
          typeof lengthOnly === 'object' &&
          unreadBp !== stretches.offBefore[k]
        ) {
          return `${trackName(t)} has length-only nodes of ${unreadBp} bp before a stretch with ${stretches.offBefore[k]} bp of its own before it`
        }
      }
    }
    return undefined
  }
  const unplaced = reference.nodes.find(
    ({ sequenceLength: bp }) => !(isBp(bp) && bp > 0),
  )
  return reference.nodes.length === 0
    ? 'there is no reference walk'
    : unplaced !== undefined
      ? unplaced.sequenceLength === 0
        ? `reference node ${unplaced.name} has no bp, so no stretch can say whether it holds it`
        : `reference node ${unplaced.name} is ${unplaced.sequenceLength} bp long`
      : misshapen !== undefined
        ? `the input has ${misshapen[0]} ${misshapen[2]} for ${misshapen[1]}`
        : gap >= 0
          ? `reference node ${nodes[gap]!.name} ends at ${starts[gap]! + nodes[gap]!.sequenceLength} and the next starts at ${starts[gap + 1]}`
          : base !== undefined && base !== starts[0]
            ? `the reference track starts at ${base} and its first node at ${starts[0]}`
            : backwards >= 0
              ? `${trackName(backwards)} has stretches from ${offsets[backwards]} to ${offsets[backwards + 1]}`
              : short !== undefined
                ? `the input has ${stretches[short].length} stretches.${short} for ${held} stretches`
                : uncounted < held
                  ? `the input has foldedAway of ${uncounted} stretches for ${held}`
                  : (whyFoldedApart(input, { threshold, snap }) ??
                    unmeasured ??
                    whyCountsUnreadable([track, ...tracks]) ??
                    reason ??
                    stretchProblem() ??
                    whyEndsUnreadable(input.ends, tracks.length, trackName) ??
                    whyRefused(threshold, referenceRevisits, repeats))
}

interface RefSpan {
  step: number
  from: number
  to: number
  reversed: boolean
  folded?: FoldedAway
}

function namesBetween(names: string[], spans: RefSpan[]) {
  return function* (from: number, to: number) {
    let lo = 0
    let hi = spans.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const { step, from: first, to: last } = spans[mid]!
      if (step + last - first > from) {
        hi = mid
      } else {
        lo = mid + 1
      }
    }
    for (let k = lo; k < spans.length && spans[k]!.step < to; k++) {
      const span = spans[k]!
      const end = Math.min(to, span.step + span.to - span.from)
      const start = Math.max(from, span.step)
      if (span.folded === undefined) {
        for (let s = start; s < end; s++) {
          const i = s - span.step
          yield names[span.reversed ? span.to - 1 - i : span.from + i]!
        }
      } else {
        const [low, high] = span.reversed
          ? [span.to - (end - span.step), span.to - (start - span.step)]
          : [span.from + start - span.step, span.from + end - span.step]
        const read: string[] = []
        eachRead(span, low, high, (first, last) => {
          for (let i = first; i < last; i++) {
            read.push(names[i]!)
          }
        })
        yield* span.reversed ? read.reverse() : read
      }
    }
  }
}

function runsWindow<T extends WalkFields>(
  input: AnyRuns<T>,
  { offsets: refOffsets, span }: ReferenceIndex,
  table: ChangeTable | undefined,
) {
  const { reference, tracks, offsets, stretches, leadBp, tailBp } = input
  const names = reference.nodes.map(node => node.name)
  const named = new Set(names)
  const walks = tracks.map((track, t) => {
    const anchors: Anchor[] = []
    const lengthOnly: LengthOnlyStep[] = []
    const spans: RefSpan[] = []
    const first = offsets[t]!
    const last = offsets[t + 1]!
    let step = 0
    let bp = 0
    const own = (more: number) => {
      if (more > 0) {
        step += 1
        bp += more
      }
    }
    own(first === last ? leadBp[t]! + tailBp[t]! : leadBp[t]!)
    for (let k = first; k < last; k++) {
      const before = k > first ? stretches.offBefore[k]! : 0
      const unread =
        k > first && before > 0
          ? lengthOnlyNodes(lengthOnlyAt(stretches, k), before)
          : []
      for (const node of unread) {
        named.add(node.name)
        lengthOnly.push({
          at: step,
          name: node.name,
          reversed: false,
          length: node.bp,
        })
        own(node.bp)
      }
      if (unread.length === 0) {
        own(before)
      }
      const { from, to } = span(stretches.starts[k]!, stretches.bp[k]!)!
      const reversed = stretches.against[k] !== 0
      const folded = foldedIn(input, table, k, { from, to })
      const holds = typeof folded === 'string' ? {} : folded
      const anchor: Anchor = { from, to, reversed, at: step, bp, ...holds }
      anchors.push(anchor)
      spans.push({
        step,
        from,
        to,
        reversed,
        ...(holds.folded === undefined ? {} : { folded: holds.folded }),
      })
      step += to - from
      bp = bpPast(anchor, refOffsets)
    }
    own(first === last ? 0 : tailBp[t]!)
    return {
      index: t + 1,
      row: t,
      name: track.name ?? `track ${t + 1}`,
      count: track.count ?? 1,
      anchors,
      steps: step,
      bp,
      hold: namesBetween(names, spans),
      lengthOnly: (from, to) => stepsBetween(lengthOnly, from, to),
    } satisfies CoreWalk
  })
  return {
    tracks: [reference.track, ...tracks],
    reference: 0,
    refNames: names,
    refLengths: reference.nodes.map(node => node.sequenceLength),
    refBase: reference.starts[0] ?? 0,
    walks,
    taken: name => named.has(name),
    hasTotals: input.foldedAway?.kind === 'totals',
  } satisfies FoldWindow<T>
}

// `input` with each change folded away as the gap between two stretches it is.
// Totals have none to open
export function withFoldedOpened<T extends WalkFields>(
  input: AnyRuns<T>,
): AnyRuns<T> {
  const { foldedAway, stretches, offsets, ...rest } = input
  if (foldedAway?.kind !== 'changes') {
    return input
  }
  const starts: number[] = []
  const bp: number[] = []
  const against: number[] = []
  const offBefore: number[] = []
  const lengthOnlyBefore: NonNullable<
    RunsStretches['lengthOnlyBefore']
  >[number][] = []
  const openedOffsets = [0]
  for (let t = 0; t + 1 < offsets.length; t++) {
    for (let k = offsets[t]!; k < offsets[t + 1]!; k++) {
      const reversed = stretches.against[k] !== 0
      let low = stretches.starts[k]!
      let high = low + stretches.bp[k]!
      let own = stretches.offBefore[k]!
      let unread = lengthOnlyAt(stretches, k)
      const push = (start: number, end: number) => {
        starts.push(start)
        bp.push(end - start)
        against.push(Number(reversed))
        offBefore.push(own)
        lengthOnlyBefore.push(unread)
        unread = undefined
      }
      for (let i = foldedAway.from[k]!; i < foldedAway.to[k]!; i++) {
        const c = foldedAway.order[i]!
        const left = foldedAway.starts[c]!
        const right = left + foldedAway.skippedBp[c]!
        if (reversed) {
          push(right, high)
          high = left
        } else {
          push(low, left)
          low = right
        }
        own = foldedAway.addedBp[c]!
      }
      push(low, high)
    }
    openedOffsets.push(starts.length)
  }
  return {
    ...rest,
    offsets: openedOffsets,
    stretches: {
      starts,
      bp,
      against,
      offBefore,
      ...(stretches.lengthOnlyBefore === undefined ? {} : { lengthOnlyBefore }),
    },
  }
}

export function foldRuns<T extends WalkFields>(
  input: RunsInput<T>,
  options?: RunsFoldOptions,
): FoldResult<ReferenceNode, T>
export function foldRuns<T extends WalkFields>(
  input: AnyRuns<T>,
  options?: RunsFoldOptions,
): TotalsFoldResult<ReferenceNode, T>
// the first again, as `ReturnType<typeof foldRuns>` is that of the last
export function foldRuns<T extends WalkFields>(
  input: RunsInput<T>,
  options?: RunsFoldOptions,
): FoldResult<ReferenceNode, T>
export function foldRuns<T extends WalkFields>(
  input: AnyRuns<T>,
  options: RunsFoldOptions = {},
): TotalsFoldResult<ReferenceNode, T> {
  const {
    threshold = 50,
    cluster = false,
    referenceRevisits,
    inversions = 'walk',
    openSites,
    snap = 0,
    joinPieces = true,
    clusterJunctions = true,
  } = options
  refuseFreq([input.reference.track, ...input.tracks])
  const index = referenceIndex(input)
  const changes = changeTable(input, index)
  const reason = whyRunsUnreadable(
    input,
    index,
    changes,
    { threshold, snap },
    referenceRevisits,
  )
  const result: TotalsFoldResult<ReferenceNode, T> =
    reason === undefined
      ? foldWindow(runsWindow(input, index, changes.table), {
          threshold,
          cluster,
          boxed: inversions === 'box',
          ends: input.ends,
          openSites,
          snap,
          joinPieces,
          clusterJunctions,
        })
      : unfolded(
          input.reference.nodes,
          [input.reference.track, ...input.tracks],
          threshold,
          reason,
        )
  return result
}
