export interface Allele {
  left: number
  right: number
  inserted: number
  beyond?: number
}

export type ClusterBy = 'length' | 'breakpoints'

export function alleleKey({ left, right, inserted, beyond }: Allele) {
  return beyond === undefined
    ? `${left}:${right}:${inserted}`
    : `${left}:${right}:${inserted}:${beyond}`
}

function near(
  leader: Allele,
  allele: Allele,
  threshold: number,
  by: ClusterBy,
) {
  return (
    leader.left === allele.left &&
    leader.right === allele.right &&
    leader.beyond === allele.beyond &&
    (Math.abs(leader.inserted - allele.inserted) < threshold ||
      (by === 'breakpoints' && leader.inserted > 0 && allele.inserted > 0))
  )
}

// Each allele's leader: alleles of identical breakpoints, and far position
// where they continue past the window, join the most carried of them whose
// length is within the threshold of theirs, or by breakpoints any whose
// sequence they too replace the reference with; `open` alleles join only by
// length
export function clusterLeaders(
  tally: Map<string, { allele: Allele; haplotypes: number }>,
  threshold: number,
  by: ClusterBy = 'length',
  open: (allele: Allele) => boolean = () => false,
) {
  const leaders: Allele[] = []
  const leaderOf = new Map<string, Allele>()
  const mostCarriedFirst = [...tally.values()].sort(
    (a, b) =>
      b.haplotypes - a.haplotypes ||
      a.allele.left - b.allele.left ||
      a.allele.right - b.allele.right ||
      a.allele.inserted - b.allele.inserted,
  )
  for (const { allele } of mostCarriedFirst) {
    const leader = leaders.find(l =>
      near(l, allele, threshold, open(allele) ? 'length' : by),
    )
    leaderOf.set(alleleKey(allele), leader ?? allele)
    if (leader === undefined) {
      leaders.push(allele)
    }
  }
  return leaderOf
}
