import type { WalkFields } from './types.ts'

export function haplotypeKey(tracks: WalkFields[], index: number) {
  return tracks[index]?.haplotype ?? index
}

export function haplotypeCounter(tracks: WalkFields[]) {
  return (indices: Iterable<number>) => {
    const weights = new Map<string | number, number>()
    for (const index of indices) {
      const key = haplotypeKey(tracks, index)
      weights.set(
        key,
        Math.max(weights.get(key) ?? 0, tracks[index]?.count ?? 1),
      )
    }
    return [...weights.values()].reduce((sum, weight) => sum + weight, 0)
  }
}

export function haplotypesOf(tracks: WalkFields[]) {
  return haplotypeCounter(tracks)(tracks.keys())
}
