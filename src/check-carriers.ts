import { haplotypeCounter } from './haplotypes.ts'
import { nodeName } from './steps.ts'

import type { Branch, TotalsFolded, WalkFields } from './types.ts'

interface Placed {
  name: string
  // where on the reference track the node is, undefined for one off it
  index: number | undefined
  reversed: boolean
}

interface Passed {
  total: number
  reversed: number
}

// `contigOf` is whether a walk's contig runs against the reference past both its
// ends, undefined where the ends given do not say it
type ContigOf = (walk: number) => boolean | undefined

function drawnRoutes(result: TotalsFolded<WalkFields>, contigOf: ContigOf) {
  const nodes = new Map(result.nodes.map(node => [node.name, node]))
  const route = result.tracks[0]?.sequence ?? []
  const indexOf = new Map(route.map((step, i) => [step, i]))
  const bpOf = (name: string) => nodes.get(name)?.sequenceLength ?? 0
  // a box's copy is the reference node it copies, turned
  const under = (name: string) => nodes.get(name)?.invertedOf ?? name
  const placed = result.tracks.map(({ sequence }) =>
    sequence.map((step): Placed => {
      const name = under(nodeName(step))
      return {
        name,
        index: indexOf.get(name),
        reversed: step.startsWith('-') !== (name !== nodeName(step)),
      }
    }),
  )
  const walksOn = result.tracks.map((): number[] => [])
  result.walks.forEach((walk, w) => {
    walksOn[walk.track]?.push(w)
  })
  // the reference bp a walk reads at each step of its track
  const readsOf = (w: number) => {
    const { track, steps } = result.walks[w]!
    const left = new Map(
      steps.map(step => [step.step, (step.skippedBp ?? 0) + step.clippedBp]),
    )
    return (placed[track] ?? []).map(({ name, index }, k) =>
      index === undefined ? 0 : bpOf(name) - (left.get(k) ?? 0),
    )
  }
  // whether a walk runs against the reference: as its contig does past both its
  // ends where every reference step it takes lies the other way, else as its
  // first and last reference steps do where they agree, else as most of the bp it reads, and undefined
  // where the bp it is not drawn reading, inside a joined change or beside a
  // snapped one, could turn that
  const againstOf = (w: number) => {
    const steps = placed[result.walks[w]!.track] ?? []
    const on = steps.filter(step => step.index !== undefined)
    const net = readsOf(w).reduce(
      (sum, bp, k) => sum + (steps[k]!.reversed ? bp : -bp),
      0,
    )
    const { insertedBp, passedNodes = [], steps: held } = result.walks[w]!
    // and those of a node whose `skippedBp` is not known, which it may read less
    const unknown = held.filter(step => step.skippedBp === undefined)
    const undrawn = [...passedNodes, ...unknown].reduce(
      (sum, { node }) => sum + bpOf(node),
      insertedBp,
    )
    const contig = contigOf(w)
    return contig !== undefined &&
      on.length > 0 &&
      on.every(step => step.reversed !== contig)
      ? contig
      : on[0]?.reversed === on.at(-1)?.reversed
        ? on[0]?.reversed
        : Math.abs(net) <= undrawn
          ? undefined
          : net > 0
  }
  return {
    route,
    nodes,
    indexOf,
    bpOf,
    under,
    placed,
    walksOn,
    readsOf,
    againstOf,
  }
}

type Routes = ReturnType<typeof drawnRoutes>

const whereOf = ({ form, refStart, refEnd }: Branch) =>
  `the ${form} at ${refStart}-${refEnd}`

// a jump forward over reference is one a branch the track carries reports, as
// a detour from its one end to its other or as reference taken out of order
function jumpProblems(
  { route, indexOf }: Routes,
  steps: Placed[],
  carried: Branch[],
  name: string,
) {
  const jumps = new Set(
    carried.flatMap(({ kind, from, to }) =>
      kind !== 'inversion' && from !== undefined && to !== undefined
        ? [`${indexOf.get(from)}>${indexOf.get(to)}`]
        : [],
    ),
  )
  const moved = new Set(
    carried.flatMap(b => (b.form === 'out-of-order' ? b.nodes : [])),
  )
  return steps.flatMap((step, k) => {
    const before = steps[k - 1]
    if (
      before?.index === undefined ||
      step.index === undefined ||
      before.reversed !== step.reversed ||
      step.index > before.index === step.reversed
    ) {
      return []
    }
    const left = Math.min(before.index, step.index)
    const right = Math.max(before.index, step.index)
    return right - left < 2 ||
      jumps.has(`${left}>${right}`) ||
      route.slice(left + 1, right).every(node => moved.has(node))
      ? []
      : [
          `${name} jumps from ${before.name} to ${step.name}, which no branch it carries reports`,
        ]
  })
}

// a deletion's carrier steps the nodes either side of it, one after the other,
// or, where the deletion lies between two of its runs, none between them
function deletes(steps: Placed[], from: number, to: number) {
  const jumps = steps.some((step, k) => {
    const next = steps[k + 1]
    return (
      next?.reversed === step.reversed &&
      (step.reversed
        ? step.index === to && next.index === from
        : step.index === from && next.index === to)
    )
  })
  const has = (test: (index: number) => boolean) =>
    steps.some(({ index }) => index !== undefined && test(index))
  return (
    jumps ||
    (has(index => index === from) &&
      has(index => index === to) &&
      !has(index => index > from && index < to))
  )
}

function detourProblems(
  { nodes, indexOf, bpOf, placed }: Routes,
  branch: Branch,
  names: string[],
) {
  const { from, to, insertedBp } = branch
  const left = indexOf.get(from ?? '')
  const right = indexOf.get(to ?? '')
  return [
    ...branch.nodes.flatMap(name =>
      nodes.get(name)?.lengthOnly === true || bpOf(name) === insertedBp
        ? []
        : [
            `${whereOf(branch)} inserts ${insertedBp} bp and its node ${name} is ${bpOf(name)} bp`,
          ],
    ),
    ...(branch.nodes.length > 0 || left === undefined || right === undefined
      ? []
      : branch.tracks.flatMap(id =>
          deletes(placed[id] ?? [], left, right)
            ? []
            : [`${whereOf(branch)} is on ${names[id]}, which does not jump it`],
        )),
  ]
}

function inversionProblems(
  { under, placed, walksOn, againstOf }: Routes,
  branch: Branch,
  names: string[],
) {
  const ends = [branch.nodes[0], branch.nodes.at(-1)].map(name =>
    under(name ?? ''),
  )
  return branch.tracks.flatMap(id =>
    (walksOn[id] ?? []).some(w => {
      const against = againstOf(w)
      return ends.every(end =>
        placed[id]!.some(
          step => step.name === end && step.reversed !== against,
        ),
      )
    })
      ? []
      : [`${whereOf(branch)} is on ${names[id]}, which does not turn there`],
  )
}

// reference a walk passes once, against its own direction, for the threshold
// or more at a stretch, is an inversion it carries. What it passes twice there
// is a repeat's, though the repeat be under the threshold
function turnedProblems(
  { placed, readsOf, againstOf }: Routes,
  { walks, threshold }: TotalsFolded<WalkFields>,
  w: number,
  passes: Map<string, Passed>,
  inverted: Set<string>,
) {
  const { track, name } = walks[w]!
  const against = againstOf(w)
  const reads = readsOf(w)
  const stretches: { name: string; bp: number }[][] = []
  let last: number | undefined
  let ended = true
  for (const [k, step] of (placed[track] ?? []).entries()) {
    if (step.index !== undefined) {
      const turned = against !== undefined && step.reversed !== against
      // one stepped again is where another run starts
      const onward =
        last !== undefined &&
        (step.reversed ? step.index < last : step.index > last)
      if (turned && (ended || !onward)) {
        stretches.push([])
      }
      if (turned && passes.get(step.name)?.total === 1) {
        stretches.at(-1)!.push({ name: step.name, bp: reads[k]! })
      }
      ended = !turned
      last = step.index
    }
  }
  return stretches.flatMap(stretch =>
    stretch.reduce((sum, { bp }) => sum + bp, 0) < threshold ||
    stretch.every(node => inverted.has(node.name))
      ? []
      : [
          `${name} turns over ${stretch.map(node => node.name).join(' ')}, which no inversion it carries lists`,
        ],
  )
}

// a repeat's carrier passes each of its nodes as often as its copies say, and
// reference a track passes as often throughout, twice or more, for the
// threshold or more is a repeat it carries
function repeatProblems(
  { route, bpOf, under }: Routes,
  threshold: number,
  id: number,
  name: string,
  carried: Branch[],
  passes: Map<string, Passed>,
) {
  const problems: string[] = []
  const listed = new Set<string>()
  for (const branch of carried.filter(b => b.form === 'repeat')) {
    const copies = (branch.copies ?? []).filter(c => c.tracks.includes(id))
    for (const node of new Set(branch.nodes.map(under))) {
      const { total = 0, reversed = 0 } = passes.get(node) ?? {}
      listed.add(node)
      if (
        !copies.some(
          c =>
            c.passes === total &&
            (c.reversed === reversed || c.reversed === total - reversed),
        )
      ) {
        problems.push(
          `${whereOf(branch)} has no copies of the ${total} passes ${name} makes of ${node}, ${reversed} of them reversed`,
        )
      }
    }
  }
  const spans: string[][] = []
  let key = ''
  for (const node of route) {
    const { total = 0, reversed = 0 } = passes.get(node) ?? {}
    const now = total > 1 ? `${total}:${reversed}` : ''
    if (now !== '' && now === key) {
      spans.at(-1)!.push(node)
    } else if (now !== '') {
      spans.push([node])
    }
    key = now
  }
  for (const nodes of spans) {
    if (
      nodes.reduce((sum, node) => sum + bpOf(node), 0) >= threshold &&
      !nodes.every(node => listed.has(node))
    ) {
      problems.push(
        `${name} passes ${nodes.join(' ')} more than once, which no repeat it carries lists`,
      )
    }
  }
  return problems
}

function passesOf(steps: Placed[]) {
  const passes = new Map<string, Passed>()
  for (const { name, index, reversed } of steps) {
    if (index !== undefined) {
      const seen = passes.get(name) ?? { total: 0, reversed: 0 }
      passes.set(name, {
        total: seen.total + 1,
        reversed: seen.reversed + Number(reversed),
      })
    }
  }
  return passes
}

// Whether each track carries the branches its steps show and no others. Out of
// its reach: a deletion between two runs that no branch lists, reference taken
// out of order, a walk end, a strand switch, and whether an inversion is open
export function carrierProblems(
  tracks: WalkFields[],
  result: TotalsFolded<WalkFields>,
  contigOf: ContigOf,
) {
  const routes = drawnRoutes(result, contigOf)
  const { placed, walksOn, under } = routes
  const haplotypesIn = haplotypeCounter(tracks)
  const names = result.tracks.map(track => track.name)
  const branchProblems = result.branches.flatMap(branch => {
    const { form, nodes, haplotypes } = branch
    const held = haplotypesIn(branch.tracks.flatMap(id => walksOn[id] ?? []))
    const stepping = result.tracks.flatMap((track, id) =>
      track.sequence.some(step => nodeName(step) === nodes[0]) ? [id] : [],
    )
    return [
      ...(haplotypes === held
        ? []
        : [
            `${branch.kind} at ${branch.refStart} counts ${haplotypes} haplotypes and its tracks hold ${held}`,
          ]),
      ...(form === 'detour' ? detourProblems(routes, branch, names) : []),
      ...(form === 'inversion' ? inversionProblems(routes, branch, names) : []),
      ...((form === 'overhang' || form === 'junction') &&
      stepping.join() !== branch.tracks.join()
        ? [
            `${whereOf(branch)} is on tracks ${branch.tracks.join()}, and ${stepping.join()} step its node`,
          ]
        : []),
    ]
  })
  const trackProblems = result.tracks.flatMap((track, id) => {
    const carried = result.branches.filter(b => b.tracks.includes(id))
    const steps = placed[id]!
    const passes = passesOf(steps)
    const inverted = new Set(
      carried.flatMap(b => (b.form === 'inversion' ? b.nodes.map(under) : [])),
    )
    return [
      ...jumpProblems(routes, steps, carried, track.name),
      ...repeatProblems(
        routes,
        result.threshold,
        id,
        track.name,
        carried,
        passes,
      ),
      ...(walksOn[id] ?? []).flatMap(w =>
        turnedProblems(routes, result, w, passes, inverted),
      ),
    ]
  })
  const siteKey = (at: { leaves: number; rejoins: number }) =>
    `${at.leaves}-${at.rejoins}`
  const drawnAt = new Set(
    // a departure past the window is at no site between two reference steps,
    // though beside a zero-length edge node its positions are one's
    result.branches.flatMap(({ site, form, alleles = [] }) =>
      site === undefined || form === 'departure'
        ? []
        : [
            siteKey(site),
            // an allele snapped to the branch is drawn from its own site
            ...alleles.map(({ refStart, refEnd }) => `${refStart}-${refEnd}`),
          ],
    ),
  )
  const siteProblems = [
    ...(result.mergedSites ?? [])
      .filter(site => drawnAt.has(siteKey(site)))
      .map(site => `a branch is at ${siteKey(site)}, listed as merged`),
    ...(result.partlyMergedSites ?? [])
      .filter(site => !drawnAt.has(siteKey(site)))
      .map(site => `no branch is at ${siteKey(site)}, listed as partly merged`),
  ]
  return [...branchProblems, ...trackProblems, ...siteProblems]
}
