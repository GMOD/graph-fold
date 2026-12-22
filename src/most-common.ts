import { besideReferenceCounter, REFERENCE_TRACK } from './crossing.ts'
import { plural } from './labels.ts'

import type { CommonTracks, Folded, WalkFields } from './types.ts'

const defaultMost = 16

const nodeName = (step: string) => (step.startsWith('-') ? step.slice(1) : step)

// The reference's track and the `most` others that the most haplotypes take,
// with the nodes they step and the branches they carry, for a window of more
// tracks than a picture can hold, and what that leaves out. A renderer that
// draws these alone prints `label`: the tracks hidden can be half the window's
// haplotypes. A haplotype is hidden where any of its walks is, so one drawn in
// part is not counted as drawn; the reference is not counted, nor is another
// walk of its haplotype. `tracks` is as crossingHaplotypes takes them
export function mostCommonTracks<T extends WalkFields>(
  fold: Folded<T>,
  tracks: readonly WalkFields[],
  most = defaultMost,
): CommonTracks<T> {
  if (!Number.isInteger(most) || most < 0) {
    throw new Error(`most must be a whole number, 0 or more, and is ${most}`)
  }
  if (tracks.length !== fold.walks.length) {
    throw new Error(
      `mostCommonTracks takes a track per walk of the result, ${fold.walks.length}, and was given ${tracks.length}`,
    )
  }
  const others = fold.tracks.slice(1)
  const common = [...others]
    .sort((a, b) => b.haplotypes - a.haplotypes || a.id - b.id)
    .slice(0, most)
  const shown = [...fold.tracks.slice(0, 1), ...common]
  const ids = new Set(shown.map(t => t.id))
  const stepped = new Set(shown.flatMap(t => t.sequence.map(nodeName)))
  const branches = fold.branches.filter(b => b.tracks.some(id => ids.has(id)))
  // a branch can list a node no track steps, as the copy of reference a boxed
  // inversion's walk jumps
  const listed = new Set(branches.flatMap(b => b.nodes))

  const besideReference = besideReferenceCounter(fold, tracks)
  const haplotypes = besideReference([...fold.walks.keys()])
  const hiddenWalks = fold.walks.flatMap(({ track }, i) =>
    track === REFERENCE_TRACK || ids.has(track) ? [] : [i],
  )
  const hidden = {
    tracks: others.length - common.length,
    haplotypes: besideReference(hiddenWalks) - besideReference([]),
    branches: fold.branches.length - branches.length,
  }
  const count = (n: number) => n.toLocaleString('en-US')
  const drawn =
    common.length === 0
      ? 'the reference alone'
      : hidden.tracks === 0
        ? `the reference and ${common.length === 1 ? 'the 1 other walk' : `all ${count(common.length)} other walks`}`
        : `the reference and the ${count(common.length)} most common of ${count(others.length)} other walks`
  return {
    nodes: fold.nodes.filter(
      node => stepped.has(node.name) || listed.has(node.name),
    ),
    tracks: shown,
    branches,
    hidden,
    label:
      hidden.tracks === 0
        ? `${drawn}: ${plural(haplotypes, 'haplotype')}`
        : `${drawn}: ${count(haplotypes - hidden.haplotypes)} of ${plural(haplotypes, 'haplotype')}; ${count(hidden.branches)} of ${plural(fold.branches.length, 'change')} not shown`,
  }
}
