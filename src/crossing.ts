import { haplotypeCounter } from './haplotypes.ts'
import { isReversedStep, nodeName } from './steps.ts'

import type {
  Branch,
  BranchForm,
  TotalsFolded,
  TotalsFoldResult,
  WalkFields,
} from './types.ts'

// the reference's track among a result's tracks, which its own walk keeps
export const REFERENCE_TRACK = 0

// the forms whose site lies between two reference nodes of the window: a walk
// end, an overhang, a junction and a departure lie at a walk's end or between
// two of its runs, where no other walk has a place to cross, and a length-only
// stretch does so where it is between two reference steps
const SITED = new Set<BranchForm>([
  'detour',
  'length-only',
  'inversion',
  'repeat',
  'out-of-order',
])

// For each branch of `fold`, the haplotypes aside from the reference's with a
// walk across its site, as a VCF's AN counts the called haplotypes and not the
// reference: those that carry it, those whose track steps the reference across
// both its breakpoints, and those whose track steps reference on both sides of
// it by another route. A walk that reads one side only, as one whose contig
// ends inside the window, has no data there. The reference's own track counts
// for the haplotypes it stands for besides the reference, which a caller may
// have merged into it, and a walk of the reference's haplotype is not counted.
// Junction j is where the reference steps from its node j to node j + 1, and a
// site the junctions from its first breakpoint to its last. Haplotypes are
// counted as the fold counts them, `tracks` being one per walk of the result:
// the tracks foldGraph took, or for foldRuns its reference's track and then its
// tracks. Undefined for a branch with no such site: a walk end, a strand
// switch, an overhang, a junction, a departure, a length-only stretch at a
// walk's end or between two runs, a branch that continues past the window, or
// one at the window's first or last reference node. Empty for a window the fold
// refused
export function crossingHaplotypes<T extends WalkFields>(
  fold: TotalsFoldResult<never, T> | TotalsFoldResult,
  tracks: readonly WalkFields[],
): (number | undefined)[] {
  if (!fold.folded) {
    return []
  }
  const besideReference = besideReferenceCounter(fold, tracks)
  return crossingWalks(fold, tracks).map(walks =>
    walks === undefined ? undefined : besideReference(walks),
  )
}

// The walks crossingHaplotypes counts for each branch, as indices into
// `tracks`, the reference's own left out
export function crossingWalks<T extends WalkFields>(
  fold: TotalsFolded<T> | TotalsFolded,
  tracks: readonly WalkFields[],
): (number[] | undefined)[] {
  const { nodes, tracks: folded, walks, branches } = fold
  if (tracks.length !== walks.length) {
    throw new Error(
      `crossingHaplotypes takes a track per walk of the result, ${walks.length}, and was given ${tracks.length}`,
    )
  }
  const byName = new Map(nodes.map(node => [node.name, node]))
  const reference = folded[0]?.sequence ?? []
  const backbone = new Map(reference.map((step, i) => [nodeName(step), i]))
  const lastJunction = reference.length - 2
  // a step's index on the reference and whether it runs against it; an
  // inverted copy stands for its reference node, turned
  const place = (step: string) => {
    const node = byName.get(nodeName(step))
    const index = backbone.get(node?.invertedOf ?? nodeName(step))
    return index === undefined
      ? undefined
      : {
          index,
          reversed: isReversedStep(step) !== (node?.invertedOf !== undefined),
        }
  }
  const walkedJunctions = folded.map(({ sequence }) => {
    const places = sequence.map(place)
    const walked = new Set<number>()
    places.slice(1).forEach((b, k) => {
      const a = places[k]
      if (
        a !== undefined &&
        b !== undefined &&
        a.reversed === b.reversed &&
        Math.abs(a.index - b.index) === 1 &&
        b.index > a.index !== a.reversed
      ) {
        walked.add(Math.min(a.index, b.index))
      }
    })
    return walked
  })
  // the first and last reference node each walk's track steps and reads 1 bp
  // or more of. Reference read only in a run the fold dropped is left out:
  // such a run can lie anywhere in the walk, far from a site it would seem
  // to cross
  const readSpans = walks.map(({ track, steps }) => {
    const differs = new Map(steps.map(step => [step.step, step]))
    let first = Infinity
    let last = -Infinity
    folded[track]?.sequence.forEach((step, k) => {
      const at = place(step)
      const length = byName.get(nodeName(step))?.sequenceLength ?? 0
      const differ = differs.get(k)
      const readBp =
        length - (differ?.skippedBp ?? 0) - (differ?.clippedBp ?? 0)
      if (at !== undefined && readBp > 0) {
        first = Math.min(first, at.index)
        last = Math.max(last, at.index)
      }
    })
    return { first, last }
  })
  const siteOf = (branch: Branch): [number, number] | undefined => {
    if (branch.open === true || !SITED.has(branch.form)) {
      return undefined
    } else if (branch.form === 'detour' || branch.form === 'length-only') {
      const from =
        branch.from === undefined ? undefined : backbone.get(branch.from)
      const to = branch.to === undefined ? undefined : backbone.get(branch.to)
      return from !== undefined && to !== undefined && to > from
        ? [from, to - 1]
        : undefined
    } else {
      let start = Infinity
      let end = -Infinity
      for (const name of branch.nodes) {
        const index = place(name)?.index
        if (index !== undefined) {
          start = Math.min(start, index - 1)
          end = Math.max(end, index)
        }
      }
      return start >= 0 && end <= lastJunction ? [start, end] : undefined
    }
  }
  return branches.map(branch => {
    const site = siteOf(branch)
    if (site === undefined) {
      return undefined
    }
    const [start, end] = site
    const carried = new Set(branch.tracks)
    return walks.flatMap(({ track }, i) => {
      if (track === REFERENCE_TRACK) {
        return []
      }
      const junctions = walkedJunctions[track]
      const read = readSpans[i]!
      return carried.has(track) ||
        (junctions?.has(start) === true && junctions.has(end)) ||
        (read.first <= start && read.last > end)
        ? [i]
        : []
    })
  })
}

// Counts the haplotypes of some walks aside from the reference's. The
// reference's own track counts for all it stands for less the reference
// itself: a caller may merge walks of the reference's steps into it with a
// count, and those are haplotypes with a call wherever the reference is read.
// Another walk of the reference's haplotype, as a second fragment of it in
// the window, is the reference again and is left out with it
export function besideReferenceCounter(
  { walks }: { walks: readonly { track: number }[] },
  tracks: readonly WalkFields[],
) {
  const haplotypesIn = haplotypeCounter([...tracks])
  const reference = walks.flatMap(({ track }, i) =>
    track === REFERENCE_TRACK ? [i] : [],
  )
  return (indices: readonly number[]) =>
    Math.max(0, haplotypesIn([...reference, ...indices]) - 1)
}

// How many haplotypes the fold took aside from the reference's, counted as
// crossingHaplotypes counts them: what a branch's crossing count is of where
// every haplotype crosses its site. Undefined for a window the fold refused
export function haplotypesBesideReference<T extends WalkFields>(
  fold: TotalsFoldResult<never, T> | TotalsFoldResult,
  tracks: readonly WalkFields[],
) {
  return fold.folded
    ? besideReferenceCounter(fold, tracks)([...fold.walks.keys()])
    : undefined
}
