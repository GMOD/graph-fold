import { whyEndsUnreadable } from './ends.ts'
import { foldWindow } from './fold-window.ts'
import { stepsBetween } from './length-only.ts'
import { offsetsOf } from './steps.ts'
import { refuseFreq } from './tracks.ts'
import { unfolded, whyRefused } from './unfolded.ts'

import type { Anchor } from './chain.ts'
import type { CoreWalk, FoldWindow } from './fold-window.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type {
  FoldResult,
  LengthOnlyStretch,
  ReferenceNode,
  RunsFoldOptions,
  RunsInput,
  WalkFields,
} from './types.ts'

export function referenceIndex({ reference }: RunsInput) {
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
  return { offsets, span }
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

const isBp = (bp: number | undefined) =>
  bp !== undefined && bp >= 0 && Number.isFinite(bp)

function whyRunsUnreadable(
  input: RunsInput,
  { span }: ReturnType<typeof referenceIndex>,
  threshold: number,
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
        if (span(start, bp) === undefined) {
          return `${trackName(t)} has a stretch of ${bp} bp at ${start} that does not start and end on the reference's nodes`
        }
        if (!isBp(stretches.offBefore[k])) {
          return `${trackName(t)} has ${stretches.offBefore[k]} bp before its stretch at ${start}`
        }
        if (k === offsets[t] && stretches.offBefore[k] !== 0) {
          return `${trackName(t)} has ${stretches.offBefore[k]} bp before its first stretch outside leadBp`
        }
        const lengthOnly = stretches.lengthOnlyBefore?.[k]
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
  const unplaced = reference.nodes.find(node => node.sequenceLength <= 0)
  return reference.nodes.length === 0
    ? 'there is no reference walk'
    : unplaced !== undefined
      ? `reference node ${unplaced.name} has no bp, so no stretch can say whether it holds it`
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
                : (unmeasured ??
                  stretchProblem() ??
                  whyEndsUnreadable(input.ends, tracks.length, trackName) ??
                  whyRefused(threshold, referenceRevisits, repeats))
}

interface RefSpan {
  step: number
  from: number
  to: number
  reversed: boolean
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
      for (let s = Math.max(from, span.step); s < end; s++) {
        const i = s - span.step
        yield names[span.reversed ? span.to - 1 - i : span.from + i]!
      }
    }
  }
}

function runsWindow<T extends WalkFields>(
  input: RunsInput<T>,
  { offsets: refOffsets, span }: ReturnType<typeof referenceIndex>,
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
          ? lengthOnlyNodes(stretches.lengthOnlyBefore?.[k], before)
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
      anchors.push({ from, to, reversed, at: step, bp })
      spans.push({ step, from, to, reversed })
      step += to - from
      bp += refOffsets[to]! - refOffsets[from]!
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
  } satisfies FoldWindow<T>
}

export function foldRuns<T extends WalkFields>(
  input: RunsInput<T>,
  options: RunsFoldOptions = {},
) {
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
  const reason = whyRunsUnreadable(input, index, threshold, referenceRevisits)
  const result: FoldResult<ReferenceNode, T> =
    reason === undefined
      ? foldWindow(runsWindow(input, index), {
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
