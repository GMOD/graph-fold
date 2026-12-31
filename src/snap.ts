import { alleleKey, nearSize } from './cluster.ts'
import { inRefOrder } from './prepare-walks.ts'
import { overlapCounter } from './search.ts'

import type { Allele } from './cluster.ts'
import type { Detour, PlacedRun, PreparedWalk } from './prepare-walks.ts'
import type { ReferenceFrame } from './reference.ts'

// For each allele drawn, by its key, the most carried one near it, whose
// breakpoints it is drawn at: each of the two within `snap` bp and together
// moved by less than the threshold, so that what a walk is drawn off its own
// route there is a difference the fold hides anywhere. Alleles join only their
// like, one that inserts, one that deletes or one that does both, of near
// lengths where they insert, so that a walk is not drawn through sequence of
// another size than its own that lies beside it. An open one is drawn at its
// own breakpoints
export function snapLeaders(
  walks: PreparedWalk[],
  leaderOf: Map<string, Allele>,
  isOpen: (allele: Allele) => boolean,
  haplotypesIn: (walks: Iterable<number>) => number,
  { refPos }: ReferenceFrame,
  { threshold, snap }: { threshold: number; snap: number },
) {
  const snapOf = new Map<string, Allele>()
  if (!(snap > 0)) {
    return snapOf
  }
  const carried = new Map<string, { allele: Allele; walks: Set<number> }>()
  for (const { runs, index } of walks) {
    for (const detour of runs.flatMap(run => run.detours)) {
      const allele = leaderOf.get(alleleKey(detour))
      if (detour.isAllele && allele !== undefined && !isOpen(allele)) {
        const key = alleleKey(allele)
        const seen = carried.get(key) ?? { allele, walks: new Set() }
        carried.set(key, { allele, walks: seen.walks.add(index) })
      }
    }
  }
  const near = (leader: Allele, allele: Allele) => {
    const left = Math.abs(refPos(leader.left) - refPos(allele.left))
    const right = Math.abs(refPos(leader.right) - refPos(allele.right))
    return (
      left <= snap &&
      right <= snap &&
      left + right < threshold &&
      leader.inserted > 0 === allele.inserted > 0 &&
      nearSize(leader.inserted, allele.inserted, snap) &&
      leader.right > leader.left === allele.right > allele.left
    )
  }
  const mostCarriedFirst = [...carried.values()]
    .map(({ allele, walks: held }) => ({ allele, count: haplotypesIn(held) }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.allele.left - b.allele.left ||
        a.allele.right - b.allele.right ||
        a.allele.inserted - b.allele.inserted,
    )
  // the leaders so far by the stretch of `snap` bp they leave the reference in,
  // so that an allele looks among those of its own stretch and the two beside
  const leadersIn = new Map<number, Allele[]>()
  for (const { allele } of mostCarriedFirst) {
    const stretch = Math.floor(refPos(allele.left) / snap)
    const leader = [stretch - 1, stretch, stretch + 1]
      .flatMap(at => leadersIn.get(at) ?? [])
      .find(l => near(l, allele))
    if (leader === undefined) {
      leadersIn.set(stretch, [...(leadersIn.get(stretch) ?? []), allele])
    } else {
      snapOf.set(alleleKey(allele), leader)
    }
  }
  return snapOf
}

// whether a run of `runs` other than `run` covers any of the reference between
// two boundaries
export function coverageOf(runs: readonly PlacedRun[]) {
  const count = overlapCounter(
    runs.map(run => run.start),
    runs.map(run => run.end),
  )
  return (run: PlacedRun, a: number, b: number) => {
    const left = Math.min(a, b)
    const right = Math.max(a, b)
    const own = run.start < right && left < run.end ? 1 : 0
    return count(left, right) > own
  }
}

// the allele each of a run's detours is drawn as: its cluster's, at the
// breakpoints of the one near it where the run still steps reference between
// that and the detours either side, and at its own where it would not. Nor does
// it move over reference another run of the walk covers, as `isCovered` says,
// which would change how often the walk is drawn passing it, and so its repeats
// and inversions. Taken in reference order, so a walk and its twin are drawn
// alike
export function drawnAlleles(
  run: PlacedRun,
  detours: Detour[],
  isCovered: ReturnType<typeof coverageOf>,
  leaderOf: Map<string, Allele>,
  snapOf: Map<string, Allele>,
) {
  const drawn = new Map<Detour, Allele>()
  const along = inRefOrder(run, detours)
  let reached = run.start
  along.forEach((detour, k) => {
    const own = detour.isAllele
      ? (leaderOf.get(alleleKey(detour)) ?? detour)
      : detour
    const near =
      detour.isAllele && detour.lengthOnly.length === 0
        ? snapOf.get(alleleKey(own))
        : undefined
    const next = along[k + 1]?.left ?? run.end
    const allele =
      near !== undefined &&
      near.left > reached &&
      near.right < next &&
      !isCovered(run, own.left, near.left) &&
      !isCovered(run, own.right, near.right)
        ? near
        : own
    drawn.set(detour, allele)
    reached = allele.right
  })
  return drawn
}
