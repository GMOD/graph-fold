import { haplotypeKey } from './haplotypes.ts'
import { referenceLabel, trackLabel } from './labels.ts'
import { noVariation, variationOf } from './variation.ts'

import type { FoldedWalkDraft } from './fold-walk.ts'
import type { FoldedTrack, WalkFields } from './types.ts'
import type { WalkVariation } from './variation.ts'

export function trackName(track: WalkFields, index: number) {
  return track.name ?? `track ${index}`
}

export function refuseFreq(tracks: WalkFields[]) {
  tracks.forEach((track, index) => {
    if ('freq' in track) {
      throw new Error(
        `Track ${trackName(track, index)} states freq, which is count since 4.0: the haplotypes a track stands for`,
      )
    }
  })
}

export function whyCountsUnreadable(tracks: WalkFields[]) {
  const t = tracks.findIndex(
    ({ count }) => !(Number.isFinite(count ?? 1) && (count ?? 1) >= 0),
  )
  return t < 0
    ? undefined
    : `${trackName(tracks[t]!, t)} states a count of ${tracks[t]!.count}, which is no number of haplotypes`
}

function groupWalks(
  foldedWalks: FoldedWalkDraft[],
  carried: Map<number, string[]>,
) {
  const groups = new Map<string, number[]>()
  foldedWalks.forEach(({ walk, sequence, lengthOnlyBp }, w) => {
    const key = [
      sequence.join('\0'),
      lengthOnlyBp > 0 ? 'hides length only' : '',
      ...(carried.get(walk.index) ?? []),
    ].join('\n')
    const group = groups.get(key)
    if (group === undefined) {
      groups.set(key, [w])
    } else {
      group.push(w)
    }
  })
  return [...groups.values()]
}

function haplotypeVariation<T extends WalkFields>(
  tracks: T[],
  held: FoldedWalkDraft[],
) {
  const byHaplotype = new Map<
    string | number,
    WalkVariation & { name: string }
  >()
  for (const { walk, insertedBp, skippedBp, lengthOnlyBp } of held) {
    const key = haplotypeKey(tracks, walk.index)
    const seen = byHaplotype.get(key)
    byHaplotype.set(
      key,
      seen === undefined
        ? {
            name: tracks[walk.index]!.haplotype ?? walk.name,
            insertedBp,
            skippedBp,
            lengthOnlyBp,
            count: walk.count,
          }
        : {
            ...seen,
            insertedBp: seen.insertedBp + insertedBp,
            skippedBp: seen.skippedBp + skippedBp,
            lengthOnlyBp: seen.lengthOnlyBp + lengthOnlyBp,
            count: Math.max(seen.count, walk.count),
          },
    )
  }
  return [...byHaplotype.values()]
}

export function foldedTracks<T extends WalkFields>(
  foldedWalks: FoldedWalkDraft[],
  {
    tracks,
    reference,
    referenceSequence,
    carried,
    haplotypesIn,
  }: {
    tracks: T[]
    reference: number
    referenceSequence: string[]
    carried: Map<number, string[]>
    haplotypesIn: (walks: Iterable<number>) => number
  },
) {
  const groups = groupWalks(foldedWalks, carried)
  const trackOfWalk = new Map<number, number>()
  const refTrack = tracks[reference]!
  const refName = trackName(refTrack, reference)
  const refHaplotypes = haplotypesIn([reference])
  const referenceTrack: FoldedTrack<T> = {
    ...refTrack,
    id: 0,
    name: refName,
    label: referenceLabel(refName, refHaplotypes),
    sequence: referenceSequence,
    count: refTrack.count ?? 1,
    haplotypes: refHaplotypes,
    sourceTrackID: refTrack.sourceTrackID ?? 0,
    names: [refName],
    variation: noVariation,
  }
  const haplotypeTracks = groups.map((group, g) => {
    const held = group.map(w => foldedWalks[w]!)
    const first = held[0]!
    const id = g + 1
    for (const { walk } of held) {
      trackOfWalk.set(walk.index, id)
    }
    const count = held.reduce((sum, { walk }) => sum + walk.count, 0)
    const haplotypes = haplotypesIn(held.map(({ walk }) => walk.index))
    const names = held.map(({ walk }) => walk.name)
    const byHaplotype = haplotypeVariation(tracks, held)
    const track: FoldedTrack<T> = {
      ...tracks[first.walk.index]!,
      id,
      name: first.walk.name,
      label: trackLabel(
        haplotypes,
        held.length === 1 ? names : byHaplotype.map(h => h.name),
      ),
      sequence: first.sequence,
      count,
      haplotypes,
      sourceTrackID: tracks[first.walk.index]!.sourceTrackID ?? id,
      names,
      variation: variationOf(byHaplotype),
    }
    return track
  })
  return { referenceTrack, haplotypeTracks, trackOfWalk }
}
