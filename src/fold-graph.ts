import { endStep } from './chain.ts'
import { whyEndsUnreadable } from './ends.ts'
import { foldWindow } from './fold-window.ts'
import { stepsBetween } from './length-only.ts'
import { isBp, isReversedStep, nodeName } from './steps.ts'
import { refuseFreq, trackName, whyCountsUnreadable } from './tracks.ts'
import { unfolded, whyRefused } from './unfolded.ts'

import type { Anchor } from './chain.ts'
import type { CoreWalk, FoldWindow } from './fold-window.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type { FoldOptions, InputNode, InputTrack } from './types.ts'

function lengthOfNode({ sequenceLength, seq }: InputNode) {
  return sequenceLength ?? seq?.length ?? 0
}

function stepsWindow<T extends InputTrack>(
  nodes: InputNode[],
  tracks: T[],
  reference: number,
) {
  const refSequence = tracks[reference]?.sequence ?? []
  const refNames = refSequence.map(nodeName)
  const known = new Map(
    nodes.map(n => {
      const length = lengthOfNode(n)
      return [
        n.name,
        {
          length,
          measured: isBp(length),
          ref: -1,
          reversed: false,
          lengthOnly: n.lengthOnly === true,
        },
      ]
    }),
  )
  refSequence.forEach((step, ref) => {
    const node = known.get(refNames[ref]!)
    if (node !== undefined) {
      node.ref = ref
      node.reversed = isReversedStep(step)
    }
  })
  const unreadable: string[] = []
  const walks = tracks.flatMap((track, index) => {
    const anchors: Anchor[] = []
    const lengthOnly: LengthOnlyStep[] = []
    let bp = 0
    track.sequence.forEach((step, at) => {
      const name = nodeName(step)
      const node = known.get(name)
      if (node === undefined) {
        if (unreadable.length === 0) {
          unreadable.push(
            `${trackName(track, index)} steps node ${name}, which is not among the nodes`,
          )
        }
      } else if (!node.measured) {
        if (unreadable.length === 0) {
          unreadable.push(
            `${trackName(track, index)} steps node ${name}, which is ${node.length} bp long`,
          )
        }
      } else {
        if (node.ref >= 0 && index !== reference) {
          const ref = node.ref
          const reversed = isReversedStep(step) !== node.reversed
          const last = anchors.at(-1)
          const continues =
            last?.reversed === reversed &&
            endStep(last) === at &&
            (reversed ? ref === last.from - 1 : ref === last.to)
          if (continues && reversed) {
            last.from = ref
          } else if (continues) {
            last.to = ref + 1
          } else {
            anchors.push({ from: ref, to: ref + 1, reversed, at, bp })
          }
        } else if (node.lengthOnly && node.ref < 0) {
          lengthOnly.push({
            at,
            name,
            reversed: isReversedStep(step),
            length: node.length,
          })
        }
        bp += node.length
      }
    })
    const walk = {
      index,
      row: index,
      name: trackName(track, index),
      count: track.count ?? 1,
      anchors,
      steps: track.sequence.length,
      bp,
      hold: (from, to) => track.sequence.slice(from, to).map(nodeName),
      lengthOnly: (from, to) => stepsBetween(lengthOnly, from, to),
    } satisfies CoreWalk
    return index === reference ? [] : [walk]
  })
  const window = {
    tracks,
    reference,
    refNames,
    refLengths: refNames.map(name => known.get(name)?.length ?? 0),
    refBase: tracks[reference]?.indexOfFirstBase ?? 0,
    walks,
    taken: name => known.has(name),
  } satisfies FoldWindow<T>
  return { window, unreadable: unreadable[0] }
}

export function foldGraph<N extends InputNode, T extends InputTrack>(
  nodes: N[],
  tracks: T[],
  options: FoldOptions = {},
) {
  const {
    threshold = 50,
    cluster = false,
    reference = 0,
    referenceRevisits,
    inversions = 'walk',
    ends,
    openSites,
    snap = 0,
    joinPieces = true,
    clusterJunctions = true,
  } = options
  refuseFreq(tracks)
  const { window, unreadable } = stepsWindow(nodes, tracks, reference)
  const reason =
    window.refNames.length === 0
      ? `there is no reference walk at track ${reference}`
      : (unreadable ??
        whyCountsUnreadable(tracks) ??
        whyEndsUnreadable(
          ends,
          tracks.length,
          row => trackName(tracks[row]!, row),
          reference,
        ) ??
        whyRefused(
          threshold,
          referenceRevisits,
          window.refNames.length - new Set(window.refNames).size,
        ))
  return reason === undefined
    ? foldWindow(window, {
        threshold,
        cluster,
        boxed: inversions === 'box',
        ends,
        openSites,
        snap,
        joinPieces,
        clusterJunctions,
      })
    : unfolded(nodes, tracks, threshold, reason)
}
