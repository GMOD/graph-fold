import { crossingHaplotypes, haplotypesBesideReference } from './crossing.ts'

import type {
  Branch,
  BranchForm,
  ClusterInfo,
  TotalsFoldResult,
  FoldedTrackFields,
  WalkFields,
} from './types.ts'

function scaled(value: number) {
  return value.toFixed(value >= 100 ? 0 : 1).replace(/\.0$/, '')
}

export function bpLabel(bp: number) {
  return bp >= 999_500
    ? `${scaled(bp / 1_000_000)} Mb`
    : bp >= 1000
      ? `${scaled(bp / 1000)} kb`
      : `${bp} bp`
}

export function plural(count: number, noun: string) {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`
}

export function trackLabel(haplotypes: number, names: string[]) {
  return haplotypes === 1 && names[0] !== undefined
    ? names[0]
    : plural(haplotypes, 'haplotype')
}

export function referenceLabel(name: string, haplotypes: number) {
  return haplotypes > 1
    ? `${name} and ${plural(haplotypes - 1, 'identical haplotype')}`
    : name
}

export function variationLabel({
  haplotypes,
  variation,
}: Pick<FoldedTrackFields, 'haplotypes' | 'variation'>) {
  const { foldedAwayBp } = variation
  const least = bpLabel(foldedAwayBp.min)
  const most = bpLabel(foldedAwayBp.max)
  const hidden =
    foldedAwayBp.max === 0
      ? 'nothing folded away'
      : foldedAwayBp.min === foldedAwayBp.max
        ? `${most} folded away in each`
        : least === most
          ? `about ${most} folded away in each`
          : `${least} to ${most} folded away in each`
  return `${plural(haplotypes, 'haplotype')}, ${hidden}`
}

// a replacement, kind other with both sizes, is named by its sizes alone
const FORM_NAMES: Record<BranchForm, string> = {
  detour: '',
  departure: '',
  'walk-end': 'walk end',
  'strand-switch': 'strand switch',
  repeat: 'repeat',
  'out-of-order': 'out-of-order',
  inversion: 'inversion',
  overhang: 'overhang',
  junction: 'junction',
  'length-only': 'length only',
}

// What a label calls a branch, by what its walks do. None is called a deletion
// or an insertion: a walk can skip the reference's copy of a stretch that the
// haplotype has elsewhere
const KIND_WORDS: Record<Exclude<Branch['kind'], 'other'>, string> = {
  deletion: 'skips',
  insertion: 'adds',
  inversion: 'inversion',
}

export function kindName({ kind, form }: Pick<Branch, 'kind' | 'form'>) {
  return kind === 'other' ? FORM_NAMES[form] : KIND_WORDS[kind]
}

// two lengths that differ and print the same are `about` that length
export function rangeLabel(least: number, most: number) {
  const shortest = bpLabel(least)
  const longest = bpLabel(most)
  return least === most
    ? longest
    : shortest === longest
      ? `about ${longest}`
      : `${shortest} to ${longest}`
}

function clusterRange({ minLength, maxLength }: ClusterInfo) {
  return minLength === maxLength
    ? `about ${bpLabel(maxLength)}`
    : rangeLabel(minLength, maxLength)
}

// The carriers alone, or among the haplotypes `crossing` counts, which are not
// every haplotype a figure's legend lists: one whose contig ends inside the
// site, or that holds each side of it on another contig, is left out
export function carriersLabel(haplotypes: number, crossing?: number) {
  return crossing === undefined
    ? plural(haplotypes, 'haplotype')
    : `${haplotypes.toLocaleString('en-US')} of ${plural(crossing, 'spanning haplotype')}`
}

export const pastWindow = (open: boolean | undefined) =>
  open === true ? ', continues past the window' : ''

function sizeLabel({
  cluster,
  insertedBp,
  deletedBp,
  refStart,
  refEnd,
}: Branch) {
  const replaced =
    insertedBp > 0 && deletedBp > 0 ? ` in place of ${bpLabel(deletedBp)}` : ''
  const own = Math.max(insertedBp, deletedBp)
  return cluster
    ? `${clusterRange(cluster)}${replaced} (cluster of ${plural(cluster.members, 'allele')})`
    : replaced
      ? `${bpLabel(insertedBp)}${replaced}`
      : own > 0
        ? bpLabel(own)
        : refEnd > refStart
          ? bpLabel(refEnd - refStart)
          : `at ${(refStart + 1).toLocaleString('en-US')}`
}

// A branch's kind, size and carriers in words, as every host of the fold
// gives them: `skips 45.5 kb, 306 haplotypes`, `15.7 kb in place of 6.3
// kb, 1 haplotype`, or `walk end at 72,298,388, 46 haplotypes` for one of no
// size. Given `crossing`, the haplotypes with a walk across the site, it
// counts the carriers among those: `skips 45.5 kb, 306 of 420
// spanning haplotypes`
export function branchLabel(branch: Branch, crossing?: number) {
  return `${[kindName(branch), sizeLabel(branch)].filter(Boolean).join(' ')}${pastWindow(branch.open)}, ${carriersLabel(branch.haplotypes, crossing)}`
}

// Each branch's label, in the order of the result's branches, its carriers
// counted among the haplotypes that cross its site where fewer than every
// haplotype the fold took aside from the reference's do: `tracks` is as crossingHaplotypes takes them,
// and `crossing` what it gave, where the host has it already
export function branchLabels<T extends WalkFields>(
  fold: TotalsFoldResult<never, T> | TotalsFoldResult,
  tracks: readonly WalkFields[],
  crossing = crossingHaplotypes(fold, tracks),
) {
  const beside = haplotypesBesideReference(fold, tracks) ?? 0
  return fold.branches.map((branch, i) => {
    const across = crossing[i]
    return branchLabel(
      branch,
      across !== undefined && across < beside ? across : undefined,
    )
  })
}
