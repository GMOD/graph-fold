import type { Branch, BranchAllele, WalkEnds } from './types.ts'

export type BranchDraft = Omit<Branch, 'tracks' | 'anchored' | 'haplotypes'>

export interface BranchTally {
  open: boolean
  walks: Set<number>
  alleles: Map<
    string,
    { allele: Omit<BranchAllele, 'haplotypes'>; walks: Set<number> }
  >
}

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

export function branchRegistry(ends: WalkEnds | undefined) {
  const drafts = new Map<string, BranchDraft>()
  const carriers = new Map<string, Set<number>>()
  const tallies = new Map<string, BranchTally>()
  const marked = new Map<number, string[]>()
  const repeats = new Map<string, Map<number, Passes>>()
  const carry = (
    key: string,
    walk: { index: number },
    branch: () => BranchDraft,
  ) => {
    const draft = drafts.get(key) ?? branch()
    drafts.set(key, draft)
    carriers.set(key, (carriers.get(key) ?? new Set()).add(walk.index))
    if (
      ends !== undefined &&
      (draft.form === 'departure' || draft.form === 'walk-end')
    ) {
      const marks = marked.get(walk.index)
      if (marks === undefined) {
        marked.set(walk.index, [key])
      } else {
        marks.push(key)
      }
    }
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
  return {
    drafts,
    carriers,
    tallies,
    marked,
    repeats,
    carry,
    listNode,
    tallyAllele,
    countRepeat,
  }
}

export type BranchRegistry = ReturnType<typeof branchRegistry>
