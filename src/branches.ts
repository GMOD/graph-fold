import type { Branch, BranchAllele } from './types.ts'

export type BranchDraft = Omit<Branch, 'tracks' | 'anchored' | 'haplotypes'>

export interface BranchTally {
  open: boolean
  walks: Set<number>
  alleles: Map<
    string,
    { allele: Omit<BranchAllele, 'haplotypes'>; walks: Set<number> }
  >
}

// how far past an inversion a walk was read: `closed`, the threshold or more
// past both its breakpoints, or to where the walk ends; `short`, past both, and
// less than that past one; `unread`, not past one of them
export type InversionRead = 'closed' | 'short' | 'unread'

export interface Passes {
  total: number
  against: number
}

export function kindOf(insertedBp: number, deletedBp: number) {
  return insertedBp > 0 && deletedBp > 0
    ? 'other'
    : insertedBp > 0
      ? 'insertion'
      : 'deletion'
}

export function branchRegistry() {
  const drafts = new Map<string, BranchDraft>()
  const carriers = new Map<string, Set<number>>()
  const tallies = new Map<string, BranchTally>()
  const repeats = new Map<string, Map<number, Passes>>()
  const inversions = new Map<string, Map<number, InversionRead>>()
  const carry = (
    key: string,
    walk: { index: number },
    branch: () => BranchDraft,
  ) => {
    const draft = drafts.get(key) ?? branch()
    drafts.set(key, draft)
    carriers.set(key, (carriers.get(key) ?? new Set()).add(walk.index))
  }
  const listNode = (key: string, node: string) => {
    const listed = drafts.get(key)
    if (listed !== undefined && !listed.nodes.includes(node)) {
      listed.nodes.push(node)
    }
  }
  const tallyAllele = (
    key: string,
    walk: { index: number },
    open: boolean,
    original: string,
    allele: Omit<BranchAllele, 'haplotypes'>,
  ) => {
    const tally = tallies.get(key) ?? {
      open,
      walks: new Set(),
      alleles: new Map(),
    }
    const seen = tally.alleles.get(original) ?? { allele, walks: new Set() }
    tally.walks.add(walk.index)
    tally.alleles.set(original, {
      ...seen,
      walks: seen.walks.add(walk.index),
    })
    tallies.set(key, tally)
  }
  const countRepeat = (
    key: string,
    walk: { index: number },
    passes: Passes,
  ) => {
    repeats.set(
      key,
      (repeats.get(key) ?? new Map<number, Passes>()).set(walk.index, passes),
    )
  }
  const readInversion = (
    key: string,
    walk: { index: number },
    read: InversionRead,
  ) => {
    inversions.set(
      key,
      (inversions.get(key) ?? new Map<number, InversionRead>()).set(
        walk.index,
        read,
      ),
    )
  }
  return {
    drafts,
    carriers,
    tallies,
    repeats,
    carry,
    listNode,
    tallyAllele,
    countRepeat,
    inversions,
    readInversion,
  }
}

export type BranchRegistry = ReturnType<typeof branchRegistry>
