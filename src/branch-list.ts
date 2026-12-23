import { alleleKey } from './cluster.ts'

import type {
  BranchDraft,
  BranchRegistry,
  BranchTally,
  Passes,
} from './branches.ts'
import type { Allele } from './cluster.ts'
import type { NodeRegistry } from './node-registry.ts'
import type { Branch, BranchCopies, ClusterInfo, LengthGroup } from './types.ts'

interface Listing {
  haplotypesIn: (walks: Iterable<number>) => number
  openLeaderOf: Map<string, Allele>
  trackOfWalk: Map<number, number>
}

function tracksOf(walks: Iterable<number>, trackOfWalk: Map<number, number>) {
  return [...new Set([...walks].map(w => trackOfWalk.get(w) ?? 0))].sort(
    (a, b) => a - b,
  )
}

// the nodes the branch's site draws open. An allele snapped to it from other
// breakpoints is drawn at its own then
function lengthGroupsOf(
  tally: BranchTally,
  { refStart, refEnd }: BranchDraft,
  openLeaderOf: Map<string, Allele>,
) {
  const groups = new Map<string, LengthGroup>()
  const here = [...tally.alleles].filter(
    ([, { allele }]) =>
      allele.refStart === refStart && allele.refEnd === refEnd,
  )
  for (const [key, { allele }] of here) {
    const leader = openLeaderOf.get(key)
    const length = leader?.inserted ?? allele.insertedBp
    const at = leader === undefined ? key : alleleKey(leader)
    const group = groups.get(at)
    groups.set(at, {
      length,
      minLength: Math.min(group?.minLength ?? Infinity, allele.insertedBp),
      maxLength: Math.max(group?.maxLength ?? -Infinity, allele.insertedBp),
    })
  }
  return [...groups.values()].sort((a, b) => a.length - b.length)
}

function clusterOf(
  tally: BranchTally | undefined,
  draft: BranchDraft,
  { haplotypesIn, openLeaderOf }: Listing,
) {
  const alleles = [...(tally?.alleles.values() ?? [])].map(
    ({ allele, walks: carried }) => ({
      ...allele,
      haplotypes: haplotypesIn(carried),
    }),
  )
  const sizes = alleles.map(a =>
    a.insertedBp > 0 ? a.insertedBp : a.deletedBp,
  )
  const info: ClusterInfo | undefined =
    tally !== undefined && alleles.length > 1
      ? {
          members: alleles.length,
          minLength: sizes.reduce((a, b) => Math.min(a, b), Infinity),
          maxLength: sizes.reduce((a, b) => Math.max(a, b), -Infinity),
          haplotypes: haplotypesIn(tally.walks),
          ...(tally.open
            ? {}
            : { groups: lengthGroupsOf(tally, draft, openLeaderOf) }),
        }
      : undefined
  return info === undefined
    ? undefined
    : {
        cluster: info,
        alleles: alleles.sort(
          (a, b) =>
            b.haplotypes - a.haplotypes ||
            a.refStart - b.refStart ||
            a.insertedBp - b.insertedBp,
        ),
      }
}

function copiesOf(
  repeat: Map<number, Passes> | undefined,
  { haplotypesIn, trackOfWalk }: Listing,
) {
  const walked = [...(repeat ?? [])]
  const counts = new Map<string, { passes: Passes; walks: number[] }>()
  for (const [index, passes] of walked) {
    const key = `${passes.total}:${passes.against}`
    counts.set(key, {
      passes,
      walks: [...(counts.get(key)?.walks ?? []), index],
    })
  }
  const copies = [...counts.values()].map(
    ({ passes, walks: held }) =>
      ({
        passes: passes.total,
        reversed: passes.against,
        haplotypes: haplotypesIn(held),
        tracks: tracksOf(held, trackOfWalk),
      }) satisfies BranchCopies,
  )
  return walked.length > 0
    ? {
        copies: copies.sort(
          (a, b) => a.passes - b.passes || a.reversed - b.reversed,
        ),
      }
    : {}
}

// the walks that carry a branch, in one group, or in two of an inversion some
// walk was read well past: those read past both its breakpoints, however
// little, and those that were not, whose branch is open. Where no walk was read
// well past it, all are open: such a read cannot tell its flanks from a walk
// that turns again
function carrierGroups({ carriers, inversions }: BranchRegistry, key: string) {
  const walks = [...(carriers.get(key) ?? [])]
  const reads = inversions.get(key)
  const closed = [...(reads?.values() ?? [])].includes('closed')
  const isOpen = (walk: number) =>
    reads !== undefined && (!closed || reads.get(walk) === 'unread')
  return [
    { open: false, walks: walks.filter(walk => !isOpen(walk)) },
    { open: true, walks: walks.filter(isOpen) },
  ].filter(group => group.walks.length > 0)
}

export function listBranches(
  registry: BranchRegistry,
  nodes: NodeRegistry,
  listing: Listing,
) {
  const { drafts, tallies, repeats } = registry
  const { haplotypesIn, trackOfWalk } = listing
  return [...drafts]
    .flatMap(([key, draft]) =>
      carrierGroups(registry, key).map(({ open, walks }) => ({
        key,
        draft: open ? { ...draft, open } : draft,
        walks,
      })),
    )
    .map(({ key, draft, walks }) => {
      const clustered = clusterOf(tallies.get(key), draft, listing)
      if (clustered !== undefined) {
        for (const name of draft.nodes) {
          nodes.setCluster(name, clustered.cluster)
        }
      }
      return {
        ...draft,
        haplotypes: haplotypesIn(walks),
        ...clustered,
        ...copiesOf(repeats.get(key), listing),
        tracks: tracksOf(walks, trackOfWalk),
        anchored:
          draft.nodes.length > 0 ||
          (draft.from !== undefined && draft.to !== undefined),
      } satisfies Branch
    })
    .sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
}

// the branches each walk carries, an open one of an inversion apart from the
// closed one. Walks share a track where they take the same steps and carry the
// same branches, so that a branch's tracks hold its carriers alone
export function carriedBranches(registry: BranchRegistry) {
  const carried = new Map<number, string[]>()
  for (const key of registry.drafts.keys()) {
    for (const { open, walks } of carrierGroups(registry, key)) {
      for (const walk of walks) {
        const keys = carried.get(walk) ?? []
        keys.push(`${key}:${open}`)
        carried.set(walk, keys)
      }
    }
  }
  for (const keys of carried.values()) {
    keys.sort()
  }
  return carried
}
