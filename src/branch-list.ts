import { alleleKey } from './cluster.ts'

import type { BranchRegistry, BranchTally, Passes } from './branches.ts'
import type { Allele } from './cluster.ts'
import type { NodeRegistry } from './node-registry.ts'
import type { Branch, BranchCopies, ClusterInfo, LengthGroup } from './types.ts'

interface Listing {
  haplotypesIn: (walks: Iterable<number>) => number
  openLeaderOf: Map<string, Allele>
  trackOfWalk: Map<number, number>
}

function lengthGroupsOf(tally: BranchTally, openLeaderOf: Map<string, Allele>) {
  const groups = new Map<string, LengthGroup>()
  for (const [key, { allele }] of tally.alleles) {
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
            : { groups: lengthGroupsOf(tally, openLeaderOf) }),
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
  const copies = [...counts.values()].map(({ passes, walks: held }) => {
    const count: BranchCopies = {
      passes: passes.total,
      reversed: passes.against,
      haplotypes: haplotypesIn(held),
      tracks: [...new Set(held.map(w => trackOfWalk.get(w) ?? 0))].sort(
        (a, b) => a - b,
      ),
    }
    return count
  })
  return walked.length > 0
    ? {
        copies: copies.sort(
          (a, b) => a.passes - b.passes || a.reversed - b.reversed,
        ),
      }
    : {}
}

export function listBranches(
  { drafts, carriers, tallies, repeats }: BranchRegistry,
  { folded }: NodeRegistry,
  listing: Listing,
) {
  const { haplotypesIn, trackOfWalk } = listing
  return [...drafts]
    .map(([key, draft]) => {
      const clustered = clusterOf(tallies.get(key), listing)
      if (clustered !== undefined) {
        for (const name of draft.nodes) {
          const node = folded.get(name)
          if (node !== undefined) {
            node.cluster = clustered.cluster
          }
        }
      }
      const branch: Branch = {
        ...draft,
        haplotypes: haplotypesIn(carriers.get(key) ?? []),
        ...clustered,
        ...copiesOf(repeats.get(key), listing),
        tracks: [
          ...new Set(
            [...(carriers.get(key) ?? [])].map(w => trackOfWalk.get(w) ?? 0),
          ),
        ].sort((a, b) => a - b),
        anchored:
          draft.nodes.length > 0 ||
          (draft.from !== undefined && draft.to !== undefined),
      }
      return branch
    })
    .sort((a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd)
}
