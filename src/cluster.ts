export interface Allele {
  left: number
  right: number
  inserted: number
  beyond?: number
  // the place of sequence a walk has between two of its runs, which leaves the
  // reference by one node and enters it by another
  join?: string
}

type Tally = Map<string, { allele: Allele; haplotypes: number }>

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
  tally: Tally,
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

// whether a junction of one length is drawn at the other: where the fold hides
// their difference anywhere, or it is within a tenth of the longer
export function nearLength(a: number, b: number, threshold: number) {
  return Math.abs(a - b) < threshold || nearSize(a, b, 0)
}

// The lengths at one place, shortest first, in groups each drawn at one length:
// the one with the most haplotypes near it leads, of those the most carried,
// then the shortest, and takes all that are near it. A length many carry
// nearly is so drawn before one that two share to the base
function lengthGroups(
  lengths: { allele: Allele; haplotypes: number }[],
  threshold: number,
) {
  const groups: { leader: Allele; members: typeof lengths }[] = []
  let left = lengths
  while (left.length > 0) {
    let from = 0
    let to = 0
    let support = 0
    // starts below any support: a length that only walks of count 0 take still
    // has to leave `left`, or this never ends
    let best = { support: -Infinity, haplotypes: 0, from: 0, to: 0, at: 0 }
    left.forEach(({ allele, haplotypes }, at) => {
      const isNear = (k: number) =>
        nearLength(left[k]!.allele.inserted, allele.inserted, threshold)
      while (to < left.length && (to <= at || isNear(to))) {
        support += left[to]!.haplotypes
        to += 1
      }
      while (!isNear(from)) {
        support -= left[from]!.haplotypes
        from += 1
      }
      if (
        support > best.support ||
        (support === best.support && haplotypes > best.haplotypes)
      ) {
        best = { support, haplotypes, from, to, at }
      }
    })
    groups.push({
      leader: left[best.at]!.allele,
      members: left.slice(best.from, best.to),
    })
    left = [...left.slice(0, best.from), ...left.slice(best.to)]
  }
  return groups
}

// Each junction's leader, and the one it has where every site is open: of the
// lengths drawn as one, those less than the threshold from the most carried
export function junctionLeaders(tally: Tally, threshold: number) {
  const leaderOf = new Map<string, Allele>()
  const openLeaderOf = new Map<string, Allele>()
  const places = new Map<string, { allele: Allele; haplotypes: number }[]>()
  for (const entry of tally.values()) {
    const place = alleleKey({ ...entry.allele, inserted: 0 })
    const here = places.get(place) ?? []
    places.set(place, here)
    here.push(entry)
  }
  for (const here of places.values()) {
    const byLength = here.sort((a, b) => a.allele.inserted - b.allele.inserted)
    for (const { leader, members } of lengthGroups(byLength, threshold)) {
      const held = new Map(members.map(m => [alleleKey(m.allele), m]))
      for (const key of held.keys()) {
        leaderOf.set(key, leader)
      }
      for (const [key, open] of clusterLeaders(held, threshold, () => true)) {
        openLeaderOf.set(key, open)
      }
    }
  }
  return { leaderOf, openLeaderOf }
}
