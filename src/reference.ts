import type { Anchor } from './chain.ts'
import type { Allele } from './cluster.ts'
import type { SiteRef } from './types.ts'

export function referenceFrame(
  refNames: string[],
  refLengths: number[],
  refBase: number,
) {
  const offsets = [0]
  for (const length of refLengths) {
    offsets.push(offsets.at(-1)! + length)
  }
  const refPos = (boundary: number) => refBase + offsets[boundary]!
  const refBp = (from: number, to: number) => offsets[to]! - offsets[from]!
  const siteOf = ({ left, right, beyond }: Allele): SiteRef =>
    beyond === undefined
      ? { leaves: refPos(left), rejoins: refPos(right) }
      : beyond < refPos(left)
        ? { leaves: beyond, rejoins: refPos(left) }
        : { leaves: refPos(left), rejoins: beyond }
  return {
    refNames,
    offsets,
    refPos,
    refBp,
    siteOf,
    refNameAt: (ref: number) => refNames[ref]!,
    endBp: (anchor: Anchor) => anchor.bp + refBp(anchor.from, anchor.to),
    unwalkedPast: (boundary: number, leftward: boolean) =>
      leftward ? refBp(0, boundary) : refBp(boundary, refNames.length),
  }
}

export type ReferenceFrame = ReturnType<typeof referenceFrame>
