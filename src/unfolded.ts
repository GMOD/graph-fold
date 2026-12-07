import { haplotypesOf } from './haplotypes.ts'

import type { InputNode, Unfolded, WalkFields } from './types.ts'

export function unfolded<N extends InputNode, T extends WalkFields>(
  nodes: N[],
  tracks: T[],
  threshold: number,
  reason: string,
) {
  const result: Unfolded<N, T> = {
    folded: false,
    reason,
    threshold,
    haplotypes: haplotypesOf(tracks),
    nodes,
    tracks,
    members: {},
    branches: [],
    walks: [],
  }
  return result
}

export function whyRefused(
  threshold: number,
  referenceRevisits: number | undefined,
  repeats: number,
) {
  return !(threshold >= 1)
    ? `the threshold is ${threshold} bp, and a fold needs 1 bp or more`
    : referenceRevisits !== undefined && referenceRevisits > 0
      ? `the reference passes ${referenceRevisits} nodes of the graph more than once, so a run off it may be a copy of reference sequence and not a variant`
      : repeats > 0
        ? `the reference passes ${repeats} nodes of this window more than once, so a run off it may be a copy of reference sequence and not a variant`
        : undefined
}
