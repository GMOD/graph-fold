export interface Allele {
  left: number
  right: number
  inserted: number
  beyond?: number
  // the place of sequence a walk has between two of its runs, which leaves the
  // reference by one node and enters it by another
  join?: string
}

// two sizes are near within `within` bp or a tenth of the larger. Breakpoints
// alone do not say it: two insertions at one base can be 51 bp and 1.8 kb
export function nearSize(a: number, b: number, within: number) {
  return Math.abs(a - b) <= Math.max(within, Math.max(a, b) / 10)
}

export function alleleKey({ left, right, inserted, beyond, join }: Allele) {
  const past = beyond ?? join
  return past === undefined
    ? `${left}:${right}:${inserted}`
    : `${left}:${right}:${inserted}:${past}`
}

// of two alleles at one place
function near(
  leader: Allele,
  allele: Allele,
  threshold: number,
  byLength: boolean,
) {
  return (
    Math.abs(leader.inserted - allele.inserted) < threshold ||
    (!byLength && leader.inserted > 0 && allele.inserted > 0)
  )
}

// Each allele's leader: alleles of identical breakpoints, and far position
// where they continue past the window, join the most carried of them that
// also replaces the reference with sequence of its own, at any length, or
// whose length is within the threshold of theirs; `open` alleles join only by
// length
export function clusterLeaders(
  tally: Map<string, { allele: Allele; haplotypes: number }>,
  threshold: number,
  open: (allele: Allele) => boolean = () => false,
) {
  const leadersAt = new Map<string, Allele[]>()
  const leaderOf = new Map<string, Allele>()
  const mostCarriedFirst = [...tally.values()].sort(
    (a, b) =>
      b.haplotypes - a.haplotypes ||
      a.allele.left - b.allele.left ||
      a.allele.right - b.allele.right ||
      a.allele.inserted - b.allele.inserted,
  )
  for (const { allele } of mostCarriedFirst) {
    const place = alleleKey({ ...allele, inserted: 0 })
    const leaders = leadersAt.get(place) ?? []
    leadersAt.set(place, leaders)
    const leader = leaders.find(l => near(l, allele, threshold, open(allele)))
    leaderOf.set(alleleKey(allele), leader ?? allele)
    if (leader === undefined) {
      leaders.push(allele)
    }
  }
  return leaderOf
}
