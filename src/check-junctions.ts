import { nearLength } from './cluster.ts'
import { haplotypeCounter } from './haplotypes.ts'
import { nodeName } from './steps.ts'

import type { Branch, TotalsFolded, FoldedNode, WalkFields } from './types.ts'

// reference a walk reads one way: where it is, and the walk's own loaded bp
// before it and up to its end
export interface Leg {
  start: number
  end: number
  reversed: boolean
  before: number
  after: number
}

const pointKey = (at: number, reversed: boolean) =>
  `${at}${reversed ? '-' : '+'}`

const leaves = ({
  start,
  end,
  reversed,
}: Pick<Leg, 'start' | 'end' | 'reversed'>) => (reversed ? start : end)

const enters = ({
  start,
  end,
  reversed,
}: Pick<Leg, 'start' | 'end' | 'reversed'>) => (reversed ? end : start)

// the legs that leave or enter the reference at each of the points given
function byPoint(legs: Leg[], at: (leg: Leg) => number, points: Set<number>) {
  const found = new Map<string, Leg[]>()
  for (const leg of legs) {
    if (points.has(at(leg))) {
      const key = pointKey(at(leg), leg.reversed)
      const here = found.get(key) ?? []
      found.set(key, here)
      here.push(leg)
    }
  }
  return found
}

function crossings(result: TotalsFolded<WalkFields>, junctions: Set<string>) {
  const nodes = new Map(result.nodes.map(node => [node.name, node]))
  const legOf = (step: string) => {
    const node: FoldedNode | undefined = nodes.get(nodeName(step))
    const under =
      node?.invertedOf === undefined ? node : nodes.get(node.invertedOf)
    return under?.kind === 'reference' &&
      under.refStart !== undefined &&
      under.refEnd !== undefined
      ? {
          start: under.refStart,
          end: under.refEnd,
          reversed: step.startsWith('-') !== (under !== node),
        }
      : undefined
  }
  return result.tracks.map(({ sequence }) => {
    const legs = sequence.map(legOf)
    return sequence.flatMap((step, k) =>
      junctions.has(nodeName(step))
        ? [
            {
              step: k,
              node: nodeName(step),
              flipped: step.startsWith('-'),
              from: legs.slice(0, k).findLast(leg => leg !== undefined),
              to: legs.slice(k + 1).find(leg => leg !== undefined),
            },
          ]
        : [],
    )
  })
}

function allelesProblems(
  branch: Branch,
  held: Map<number, Set<number>>,
  haplotypesIn: (walks: Iterable<number>) => number,
  threshold: number,
) {
  const where = `the junction ${branch.nodes[0]}`
  const text = (alleles: { insertedBp: number; haplotypes: number }[]) =>
    [...alleles]
      .sort((a, b) => a.insertedBp - b.insertedBp)
      .map(a => `${a.insertedBp} bp on ${a.haplotypes}`)
      .join(', ')
  const listed = text(branch.alleles ?? [branch])
  const found = text(
    [...held].map(([insertedBp, walks]) => ({
      insertedBp,
      haplotypes: haplotypesIn(walks),
    })),
  )
  const lengths = [...held.keys()]
  const far = lengths.filter(
    bp => !nearLength(bp, branch.insertedBp, threshold),
  )
  const groups = branch.cluster?.groups
  const grouped = groups?.flatMap(g => [g.length, g.minLength, g.maxLength])
  return [
    ...(listed === found
      ? []
      : [`${where} lists ${listed}, and its walks hold ${found}`]),
    ...(far.length === 0
      ? []
      : [
          `${where} is drawn at ${branch.insertedBp} bp for walks that hold ${far.join(', ')}`,
        ]),
    ...(groups === undefined ||
    (grouped!.every(bp => held.has(bp)) &&
      lengths.every(bp =>
        groups.some(
          g =>
            g.minLength <= bp &&
            bp <= g.maxLength &&
            Math.abs(bp - g.length) < threshold,
        ),
      ))
      ? []
      : [`${where} has groups that are not of the lengths its walks hold`]),
  ]
}

// Whether each junction is one place its walks cross, with the sequence each
// holds there in the input: every track on it leaves the reference by one end
// of a node and enters it by one end of another, read either way, each walk
// passes the two in the input with that many bp between, and the branch's
// alleles are those lengths. Out of its reach: a junction no branch lists
export function junctionProblems(
  tracks: WalkFields[],
  result: TotalsFolded<WalkFields>,
  legsOf: (walk: number) => Leg[],
) {
  const branches = result.branches.filter(b => b.form === 'junction')
  if (branches.length === 0) {
    return []
  }
  const branchOf = new Map(branches.map(b => [b.nodes[0]!, b]))
  const lengthOf = new Map(result.nodes.map(n => [n.name, n.sequenceLength]))
  const crossed = crossings(result, new Set(branchOf.keys()))
  const placeOf = new Map<string, string>()
  const held = new Map<string, Map<number, Set<number>>>()
  const problems = new Set<string>()
  result.walks.forEach((walk, w) => {
    const here = crossed[walk.track] ?? []
    if (here.length === 0) {
      return
    }
    const legs = legsOf(w)
    const leaving = byPoint(
      legs,
      leaves,
      new Set(here.flatMap(({ from }) => (from ? [leaves(from)] : []))),
    )
    const entering = byPoint(
      legs,
      enters,
      new Set(here.flatMap(({ to }) => (to ? [enters(to)] : []))),
    )
    const off = new Map(
      walk.steps.map(s => [s.step, (s.insertedBp ?? 0) - (s.skippedBp ?? 0)]),
    )
    for (const { step, node, flipped, from, to } of here) {
      const where = `the junction ${node}`
      if (from === undefined || to === undefined) {
        problems.add(`${where} is not between two stretches of reference`)
        continue
      }
      const exit = leaves(from)
      const entry = enters(to)
      const along = `${pointKey(exit, from.reversed)}>${pointKey(entry, to.reversed)}`
      const against = `${pointKey(entry, !to.reversed)}>${pointKey(exit, !from.reversed)}`
      const place = flipped ? against : along
      if ((placeOf.get(node) ?? place) !== place) {
        problems.add(
          `${where} is crossed from ${place.replace('>', ' to ')} and from ${placeOf.get(node)!.replace('>', ' to ')}`,
        )
      }
      placeOf.set(node, place)
      const at = flipped ? entry : exit
      const { refStart, refEnd } = branchOf.get(node)!
      if (refStart !== at || refEnd !== at) {
        problems.add(
          `${where} is at ${refStart}-${refEnd}, and its walks cross it at ${at}`,
        )
      }
      const drawn = (lengthOf.get(node) ?? 0) + (off.get(step) ?? 0)
      const between = (
        leaving.get(pointKey(exit, from.reversed)) ?? []
      ).flatMap(a =>
        (entering.get(pointKey(entry, to.reversed)) ?? []).flatMap(b =>
          b.before >= a.after ? [b.before - a.after] : [],
        ),
      )
      // a step's bp count length-only sequence too short to draw, which an
      // allele's do not
      const own = between
        .filter(bp => bp <= drawn && bp >= drawn - walk.lengthOnlyBp)
        .reduce((most, bp) => Math.max(most, bp), -Infinity)
      if (own === -Infinity) {
        problems.add(
          `${walk.name} is drawn with ${drawn} bp on ${where}, and has ${between.join(', ') || 'none'} there`,
        )
        continue
      }
      const lengths = held.get(node) ?? new Map<number, Set<number>>()
      held.set(node, lengths)
      lengths.set(own, (lengths.get(own) ?? new Set()).add(w))
    }
  })
  const haplotypesIn = haplotypeCounter(tracks)
  return [
    ...problems,
    ...branches.flatMap(branch =>
      allelesProblems(
        branch,
        held.get(branch.nodes[0]!) ?? new Map(),
        haplotypesIn,
        result.threshold,
      ),
    ),
  ]
}
