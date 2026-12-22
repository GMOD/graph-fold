import {
  besideReferenceCounter,
  crossingWalks,
  haplotypesBesideReference,
} from './crossing.ts'
import { haplotypeCounter } from './haplotypes.ts'
import {
  branchLabel,
  carriersLabel,
  kindName,
  pastWindow,
  rangeLabel,
} from './labels.ts'

import type {
  Branch,
  BranchGroup,
  BranchGroupOptions,
  FoldResult,
  WalkFields,
} from './types.ts'

const defaultWithin = 50

const least = (values: number[]) =>
  values.reduce((a, b) => Math.min(a, b), Infinity)
const most = (values: number[]) =>
  values.reduce((a, b) => Math.max(a, b), -Infinity)

// two sizes are near within `within` bp or a tenth of the larger. Breakpoints
// alone do not say it: two insertions at one base can be 51 bp and 1.8 kb
const nearSize = (a: number, b: number, within: number) =>
  Math.abs(a - b) <= Math.max(within, Math.max(a, b) / 10)

function near(leader: Branch, branch: Branch, within: number) {
  const nearPlace = (a: number, b: number) => Math.abs(a - b) <= within
  return (
    leader.form === branch.form &&
    leader.kind === branch.kind &&
    leader.open === branch.open &&
    nearPlace(leader.refStart, branch.refStart) &&
    nearPlace(leader.refEnd, branch.refEnd) &&
    (leader.beyond === branch.beyond ||
      (leader.beyond !== undefined &&
        branch.beyond !== undefined &&
        nearPlace(leader.beyond, branch.beyond))) &&
    // one that replaces nothing has no `in place of` to give a range of
    leader.insertedBp > 0 === branch.insertedBp > 0 &&
    leader.deletedBp > 0 === branch.deletedBp > 0 &&
    nearSize(leader.insertedBp, branch.insertedBp, within) &&
    nearSize(leader.deletedBp, branch.deletedBp, within)
  )
}

// a replacement's size is what it inserts, as a cluster's lengths are, whichever
// of its two sizes is the larger
function sizeRange(branches: Branch[]) {
  const sizes = branches.flatMap(
    ({ cluster, insertedBp, deletedBp, refStart, refEnd }) =>
      cluster
        ? [cluster.minLength, cluster.maxLength]
        : [insertedBp || deletedBp || refEnd - refStart],
  )
  return { min: least(sizes), max: most(sizes) }
}

function placeRange(branches: Branch[]) {
  const first = least(branches.map(b => b.refStart)) + 1
  const last = most(branches.map(b => b.refStart)) + 1
  return first === last
    ? `at ${first.toLocaleString('en-US')}`
    : `at ${first.toLocaleString('en-US')} to ${last.toLocaleString('en-US')}`
}

function groupLabel(
  leader: Branch,
  { branches, alleles, haplotypes }: Omit<BranchGroup, 'label'>,
  crossing: number | undefined,
) {
  const { min, max } = sizeRange(branches)
  const replaced = branches.map(b => b.deletedBp)
  const size =
    max === 0
      ? placeRange(branches)
      : leader.insertedBp > 0 && leader.deletedBp > 0
        ? `${rangeLabel(min, max)} in place of ${rangeLabel(least(replaced), most(replaced))}`
        : rangeLabel(min, max)
  const noun = leader.form === 'walk-end' ? 'places' : 'alleles'
  return `${[kindName(leader), size].filter(Boolean).join(' ')} (${alleles.toLocaleString('en-US')} nearby ${noun})${pastWindow(leader.open)}, ${carriersLabel(haplotypes, crossing)}`
}

// The branches of `fold` under as few labels as say no more than is so of each:
// branches of one form and kind, all open or none, whose breakpoints each lie
// `within` bp of those of the most carried of them and whose sizes are near its
// own. A breakpoint a few bases away is another site, so a change many
// haplotypes carry can be many branches that few carry each. No branch or walk
// moves: a group is a label for branches the fold still draws apart. Each is
// measured against the most carried alone, so a row of sites each near the
// next is not one group. A group's label gives the range of its sizes, and one
// branch alone has the label branchLabels gives it. Groups come in reference
// order of their most carried branch, and `tracks` is as crossingHaplotypes
// takes them
export function branchGroups<T extends WalkFields>(
  fold: FoldResult<never, T> | FoldResult,
  tracks: readonly WalkFields[],
  { within = defaultWithin }: BranchGroupOptions = {},
): BranchGroup[] {
  if (!(within >= 0)) {
    throw new Error(`within must be 0 or more, and is ${within}`)
  }
  if (!fold.folded) {
    return []
  }
  const crossing = crossingWalks(fold, tracks)
  const besideReference = besideReferenceCounter(fold, tracks)
  const beside = haplotypesBesideReference(fold, tracks) ?? 0
  const haplotypesIn = haplotypeCounter([...tracks])
  const places = fold.branches.map((branch, i) => ({ branch, i }))
  const groups: { branch: Branch; i: number }[][] = []
  for (const place of [...places].sort(
    (a, b) => b.branch.haplotypes - a.branch.haplotypes || a.i - b.i,
  )) {
    const group = groups.find(([leader]) =>
      near(leader!.branch, place.branch, within),
    )
    if (group === undefined) {
      groups.push([place])
    } else {
      group.push(place)
    }
  }
  return groups
    .sort(([a], [b]) => a!.i - b!.i)
    .map(members => {
      const branches = members.map(m => m.branch)
      const leader = branches[0]!
      const carriers = new Set(branches.flatMap(b => b.tracks))
      const across = members.map(m => crossing[m.i])
      // undefined where one of the branches has no site other walks can cross
      const crossed = across.includes(undefined)
        ? undefined
        : besideReference([...new Set(across.flatMap(walks => walks ?? []))])
      const shown =
        crossed !== undefined && crossed < beside ? crossed : undefined
      const group = {
        branches,
        alleles: branches.reduce((n, b) => n + (b.cluster?.members ?? 1), 0),
        haplotypes: haplotypesIn(
          fold.walks.flatMap(({ track }, i) =>
            carriers.has(track) ? [i] : [],
          ),
        ),
        tracks: [...carriers].sort((a, b) => a - b),
      }
      return {
        ...group,
        label:
          branches.length === 1
            ? branchLabel(leader, shown)
            : groupLabel(leader, group, shown),
      }
    })
}
