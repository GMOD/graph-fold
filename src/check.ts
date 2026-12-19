import { endKind } from './ends.ts'
import { haplotypeCounter } from './haplotypes.ts'

import type {
  Branch,
  BranchForm,
  BpSpread,
  FoldResult,
  Folded,
  InputNode,
  InputTrack,
  RunsInput,
  TrackVariation,
  WalkEnds,
  WalkFields,
} from './types.ts'

function nodeName(step: string) {
  return step.startsWith('-') ? step.slice(1) : step
}

function bpOf(sequence: string[], lengths: Map<string, number>) {
  return sequence.reduce(
    (sum, step) => sum + (lengths.get(nodeName(step)) ?? 0),
    0,
  )
}

function records(list: { count?: number }[]) {
  return list.reduce((sum, track) => sum + (track.count ?? 1), 0)
}

function spreadOf(amounts: { bp: number; weight: number }[]) {
  const sorted = [...amounts].sort((a, b) => a.bp - b.bp)
  const total = sorted.reduce((sum, a) => sum + a.weight, 0)
  let passed = 0
  const reached = sorted.map(a => (passed += a.weight))
  const spread: BpSpread = {
    min: sorted[0]?.bp ?? 0,
    median: sorted.find((_, k) => reached[k]! * 2 >= total)?.bp ?? 0,
    max: sorted.at(-1)?.bp ?? 0,
  }
  return spread
}

const spreadText = ({ min, median, max }: BpSpread) => `${min}/${median}/${max}`

interface HaplotypeAmounts {
  insertedBp: number
  skippedBp: number
  lengthOnlyBp: number
  weight: number
}

const variationFields: [
  keyof TrackVariation,
  (h: HaplotypeAmounts) => number,
][] = [
  ['foldedAwayBp', h => h.insertedBp + h.skippedBp],
  ['insertedBp', h => h.insertedBp],
  ['skippedBp', h => h.skippedBp],
  ['lengthOnlyBp', h => h.lengthOnlyBp],
]

interface ReferenceSpan {
  start: number
  end: number
}

// The bp a walk has of its own before its first reference step and after its
// last, and of those the bp at ends the fold draws nothing past, which are its
// outerBp at least; with no ends given, the fold draws them and outerBp is 0
interface OwnEnds {
  lead: number
  tail: number
  hollowLead: number
  hollowTail: number
}

function outerBounds(
  own: OwnEnds | undefined,
  ends: WalkEnds | undefined,
  row: number,
  originalBp: number,
) {
  const undrawn = (side: 'before' | 'after', bp: number) => {
    const table = ends?.[side]
    return table !== undefined && endKind(table, row) !== 'beyond' ? bp : 0
  }
  return ends === undefined || own === undefined
    ? { least: 0, most: 0 }
    : {
        least:
          undrawn('before', own.lead - own.hollowLead) +
          undrawn('after', own.tail - own.hollowTail),
        most: originalBp,
      }
}

interface Carried {
  own: number
  missing: number
}

// The bp of an open node of `length` bp its walks lack, from their own and
// missing bp past the window: all of it where none holds any of its own
// sequence, else the least any can be said to lack, which is no more than
// it lacks nor more than the node less what it holds
function missingOf(length: number, carried: Carried[]) {
  const holds = carried.map(({ own, missing }) => Math.max(0, own - missing))
  return holds.every(held => held === 0)
    ? length
    : carried.reduce(
        (least, { missing }, k) =>
          Math.min(least, missing, Math.max(0, length - holds[k]!)),
        length,
      )
}

// Of each node a departure lists, the own and missing bp `ends` states for
// each walk whose track steps it, at the end that leaves for its far position
function carriedLack(
  result: Folded<WalkFields>,
  ends: WalkEnds | undefined,
  rowOf: (track: number) => number,
) {
  const beyondOf = new Map(
    result.branches.flatMap(branch =>
      branch.form === 'departure' && branch.beyond !== undefined
        ? branch.nodes.map(name => [name, branch.beyond!] as const)
        : [],
    ),
  )
  const carried = new Map<string, Carried[]>()
  result.walks.forEach((walk, i) => {
    const row = rowOf(i)
    const stepped = new Set(
      (result.tracks[walk.track]?.sequence ?? []).map(nodeName),
    )
    for (const name of stepped) {
      for (const side of ['before', 'after'] as const) {
        const table = ends?.[side]
        if (
          table !== undefined &&
          beyondOf.has(name) &&
          endKind(table, row) === 'beyond' &&
          table.pos[row] === beyondOf.get(name)
        ) {
          const list = carried.get(name) ?? []
          list.push({ own: table.ownBp[row]!, missing: table.missingBp[row]! })
          carried.set(name, list)
        }
      }
    }
  })
  return carried
}

function foldedProblems(
  tracks: WalkFields[],
  inputBp: (track: number) => number,
  result: Folded<WalkFields>,
  ownEnds: (track: number) => OwnEnds | undefined,
  ends: WalkEnds | undefined,
  rowOf: (track: number) => number,
  emptySteps: (track: number) => string[],
  span: ReferenceSpan,
  stepped: (track: number) => string[],
) {
  const problems: string[] = []
  const foldedLength = new Map(
    result.nodes.map(n => [n.name, n.sequenceLength]),
  )
  const kindOf = new Map(result.nodes.map(n => [n.name, n.kind]))
  const nodeNamed = new Map(result.nodes.map(n => [n.name, n]))
  const lastNamed = new Map(result.nodes.map((n, k) => [n.name, k]))
  const lacked = carriedLack(result, ends, rowOf)
  result.nodes.forEach(({ name, kind, sequenceLength, missingBp }, k) => {
    if (lastNamed.get(name) !== k) {
      problems.push(`two folded nodes are named ${name}`)
    }
    const carried = lacked.get(name)
    const found = carried === undefined ? 0 : missingOf(sequenceLength, carried)
    if (missingBp !== undefined && missingBp <= 0) {
      problems.push(
        `${kind} node ${name} of ${sequenceLength} bp states it lacks ${missingBp} bp`,
      )
    } else if ((missingBp ?? 0) !== found) {
      problems.push(
        `${kind} node ${name} of ${sequenceLength} bp lacks ${missingBp ?? 0} bp and its walks ${found}`,
      )
    }
  })
  const referenceNodes = result.nodes.flatMap(n =>
    n.kind === 'reference' ? [n.name] : [],
  )
  const route = result.tracks[0]?.sequence ?? []
  if (
    route.length !== referenceNodes.length ||
    route.some(step => kindOf.get(step) !== 'reference')
  ) {
    problems.push(
      `the reference track steps ${route.join(' ')}, and the reference nodes are ${referenceNodes.join(' ')}`,
    )
  }
  const tiledTo = route.reduce((at, step) => {
    const node = nodeNamed.get(step)
    const refStart = node?.refStart ?? Number.NaN
    const refEnd = node?.refEnd ?? Number.NaN
    if (refStart !== at || refEnd - refStart !== node?.sequenceLength) {
      problems.push(
        `reference node ${step} is ${node?.sequenceLength} bp at ${refStart}-${refEnd}, after reference to ${at}`,
      )
    }
    return refEnd
  }, span.start)
  if (tiledTo !== span.end) {
    problems.push(
      `the reference nodes reach ${tiledTo} and the reference ${span.end}`,
    )
  }
  const listed = new Set(result.branches.flatMap(branch => branch.nodes))
  const held = new Set(Object.values(result.members).flat())
  const backbone = new Map(
    (result.tracks[0]?.sequence ?? []).map((step, i) => [nodeName(step), i]),
  )
  const jumps = new Set(
    result.branches.flatMap(b =>
      b.kind !== 'inversion' && b.from !== undefined && b.to !== undefined
        ? [`${b.from}>${b.to}`, `${b.to}>${b.from}`]
        : [],
    ),
  )

  for (const track of result.tracks) {
    const placed = track.sequence.some(
      step => kindOf.get(nodeName(step)) === 'reference',
    )
    track.sequence.forEach((step, s) => {
      const name = nodeName(step)
      if (!foldedLength.has(name)) {
        problems.push(`${track.name} steps ${name}, which is not a folded node`)
      } else if (placed && kindOf.get(name) === 'branch' && !listed.has(name)) {
        problems.push(`${track.name} steps ${name}, which no branch lists`)
      }
      const before = track.sequence[s - 1]
      if (before !== undefined) {
        const from = nodeName(before)
        const a = backbone.get(from)
        const b = backbone.get(name)
        const reversed = step.startsWith('-')
        const explained =
          kindOf.get(from) === 'branch' ||
          kindOf.get(name) === 'branch' ||
          a === undefined ||
          b === undefined ||
          before.startsWith('-') !== reversed ||
          b - a === (reversed ? -1 : 1) ||
          (reversed ? b >= a : b <= a) ||
          jumps.has(`${from}>${name}`)
        if (!explained) {
          problems.push(
            `${track.name} jumps from ${from} to ${name}, which no branch reports`,
          )
        }
      }
    })
  }

  const haplotypesIn = haplotypeCounter(tracks)
  const walksOn = result.tracks.map((): number[] => [])
  result.walks.forEach((walk, i) => {
    walksOn[walk.track]?.push(i)
  })
  const haplotypesOn = (ids: number[]) =>
    haplotypesIn(ids.flatMap(id => walksOn[id] ?? []))
  const counts = [
    [
      'walk records',
      'the tracks hold',
      records(tracks),
      records(result.tracks),
    ],
    ['walk records', 'the walks hold', records(tracks), records(result.walks)],
    [
      'haplotypes',
      'the tracks hold',
      haplotypesIn(tracks.keys()),
      haplotypesOn(result.tracks.map(track => track.id)),
    ],
    [
      'haplotypes',
      'the result counts',
      haplotypesIn(tracks.keys()),
      result.haplotypes,
    ],
  ] as const
  for (const [unit, what, went, count] of counts) {
    if (count !== went) {
      problems.push(`${went} ${unit} went in and ${what} ${count}`)
    }
  }
  result.tracks.forEach((track, id) => {
    const carried = haplotypesOn([id])
    if (track.haplotypes !== carried) {
      problems.push(
        `${track.name} counts ${track.haplotypes} haplotypes and its walks are ${carried}`,
      )
    }
    const byHaplotype = new Map<string | number, HaplotypeAmounts>()
    for (const w of walksOn[id] ?? []) {
      const walk = result.walks[w]!
      const key = tracks[w]?.haplotype ?? w
      const seen = byHaplotype.get(key)
      byHaplotype.set(key, {
        insertedBp: (seen?.insertedBp ?? 0) + walk.insertedBp,
        skippedBp: (seen?.skippedBp ?? 0) + walk.skippedBp,
        lengthOnlyBp: (seen?.lengthOnlyBp ?? 0) + walk.lengthOnlyBp,
        weight: Math.max(seen?.weight ?? 0, walk.count),
      })
    }
    for (const [field, pick] of variationFields) {
      const stated = spreadText(track.variation[field])
      const found = spreadText(
        spreadOf(
          [...byHaplotype.values()].map(h => ({
            bp: pick(h),
            weight: h.weight,
          })),
        ),
      )
      if (stated !== found) {
        problems.push(
          `${track.name} states ${field} ${stated} and its walks ${found}`,
        )
      }
    }
  })
  for (const branch of result.branches) {
    const where = `the branch at ${branch.refStart}-${branch.refEnd}`
    const sizes = (branch.alleles ?? []).flatMap(a =>
      a.insertedBp > 0 ? [a.insertedBp] : [],
    )
    if (
      branch.cluster !== undefined &&
      branch.cluster.haplotypes !== branch.haplotypes
    ) {
      problems.push(
        `${where} counts ${branch.haplotypes} haplotypes and its cluster ${branch.cluster.haplotypes}`,
      )
    }
    if (
      branch.cluster !== undefined &&
      sizes.length === branch.alleles?.length
    ) {
      const least = sizes.reduce((m, n) => Math.min(m, n), Infinity)
      const most = sizes.reduce((m, n) => Math.max(m, n), -Infinity)
      if (
        least !== branch.cluster.minLength ||
        most !== branch.cluster.maxLength
      ) {
        problems.push(
          `${where} spans ${branch.cluster.minLength}-${branch.cluster.maxLength} bp and its alleles ${least}-${most} bp`,
        )
      }
    }
    if (branch.site !== undefined && branch.open !== true) {
      for (const allele of branch.alleles ?? []) {
        if (
          allele.refStart !== branch.site.leaves ||
          allele.refEnd !== branch.site.rejoins
        ) {
          problems.push(
            `${where} holds an allele at ${allele.refStart}-${allele.refEnd}, off its site ${branch.site.leaves}-${branch.site.rejoins}`,
          )
        }
      }
    }
  }
  if (result.walks.length !== tracks.length) {
    problems.push(
      `${tracks.length} tracks went in and ${result.walks.length} walks came out`,
    )
  }

  const stepKey = (from: string, to: string) => {
    const flip = (step: string) =>
      step.startsWith('-') ? step.slice(1) : `-${step}`
    const along = `${from} ${to}`
    const against = `${flip(to)} ${flip(from)}`
    return along < against ? along : against
  }
  const copyOf = new Map(
    result.nodes.flatMap(n =>
      n.invertedOf === undefined ? [] : [[n.name, n.invertedOf] as const],
    ),
  )
  const stepNode = (step: string) =>
    copyOf.get(nodeName(step)) ?? nodeName(step)
  const pairKey = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`)
  const lengthOnly = new Set(
    result.nodes.flatMap(n => (n.lengthOnly === true ? [n.name] : [])),
  )
  const placesByTrack = new Map<number, Map<string, Set<string>>>()
  const nearestAnchor = (steps: string[]) => {
    let last: string | undefined
    return steps.map(name => {
      const seen = last
      last = kindOf.get(name) === 'branch' ? last : name
      return seen
    })
  }
  const placesFound = (id: number) => {
    const steps = (result.tracks[id]?.sequence ?? []).map(stepNode)
    const before = nearestAnchor(steps)
    const after = nearestAnchor([...steps].reverse()).reverse()
    const places = new Map<string, Set<string>>()
    steps.forEach((name, s) => {
      const left = before[s]
      const right = after[s]
      if (left !== undefined && right !== undefined) {
        places.set(
          name,
          (places.get(name) ?? new Set()).add(pairKey(left, right)),
        )
      }
    })
    placesByTrack.set(id, places)
    return places
  }
  const placesOn = (id: number) => placesByTrack.get(id) ?? placesFound(id)
  const copied = (from: string, to: string) => {
    const a = copyOf.get(nodeName(from))
    const b = copyOf.get(nodeName(to))
    return a === undefined && b === undefined
      ? undefined
      : pairKey(a ?? nodeName(from), b ?? nodeName(to))
  }
  const holders = new Map<string, string[]>()
  for (const [name, held] of Object.entries(result.members)) {
    for (const member of held) {
      holders.set(member, [...(holders.get(member) ?? []), name])
    }
  }
  const walkedSteps = new Set<string>()
  const walkedPairs = new Set<string>()
  result.walks.forEach((walk, i) => {
    const sequence = result.tracks[walk.track]?.sequence ?? []
    const differs = new Map(walk.steps.map(step => [step.step, step]))
    const touched = new Set(
      emptySteps(i).flatMap(name => holders.get(name) ?? []),
    )
    const based = sequence.map((step, s) => {
      const length = foldedLength.get(nodeName(step)) ?? 0
      const differ = differs.get(s)
      return (
        length === 0 ||
        touched.has(nodeName(step)) ||
        length - (differ?.skippedBp ?? 0) + (differ?.insertedBp ?? 0) > 0
      )
    })
    sequence.forEach((step, s) => {
      if (s > 0 && based[s - 1] && based[s]) {
        walkedSteps.add(stepKey(sequence[s - 1]!, step))
        walkedPairs.add(pairKey(nodeName(sequence[s - 1]!), nodeName(step)))
      }
    })
  })
  for (const track of result.tracks) {
    track.sequence.forEach((step, s) => {
      const before = track.sequence[s - 1]
      const copies = before === undefined ? undefined : copied(before, step)
      if (
        before !== undefined &&
        !walkedSteps.has(stepKey(before, step)) &&
        !(copies !== undefined && walkedPairs.has(copies))
      ) {
        problems.push(
          `${track.name} steps from ${before} to ${step}, and no walk has a base on both`,
        )
      }
    })
  }

  result.walks.forEach((walk, i) => {
    const track = result.tracks[walk.track]
    const drawnBp = track ? bpOf(track.sequence, foldedLength) : Number.NaN
    if (drawnBp !== walk.foldedBp) {
      problems.push(
        `${walk.name} is ${walk.foldedBp} bp folded and its track ${drawnBp} bp`,
      )
    }
    const bp = inputBp(i)
    if (bp !== walk.originalBp) {
      problems.push(
        `${walk.name} is ${bp} bp in the input and ${walk.originalBp} bp in its walk`,
      )
    }
    const reconciled =
      walk.foldedBp -
      walk.skippedBp -
      walk.clippedBp +
      walk.insertedBp +
      walk.outerBp
    for (const { node, skippedBp, passedBp, turnedBp } of walk.steps) {
      if (
        (passedBp !== undefined && !(passedBp > 0 && passedBp <= skippedBp)) ||
        !((turnedBp ?? 0) <= (passedBp ?? 0))
      ) {
        problems.push(
          `${walk.name} passes ${passedBp} bp of the ${skippedBp} it skips of ${node}, ${turnedBp} of them turned`,
        )
      }
    }
    if (reconciled !== walk.originalBp) {
      problems.push(
        `${walk.name} is ${walk.originalBp} bp and reconciles to ${reconciled} bp`,
      )
    }
    const own = ownEnds(i)
    for (const [side, held] of [
      ['before', own?.lead ?? 0],
      ['after', own?.tail ?? 0],
    ] as const) {
      const table = ends?.[side]
      const kind = table === undefined ? undefined : endKind(table, rowOf(i))
      const stated = table?.ownBp[rowOf(i)] ?? Number.NaN
      if ((kind === 'beyond' || kind === 'elsewhere') && stated < held) {
        problems.push(
          `${walk.name} holds ${held} bp of its own past its ${side === 'before' ? 'first' : 'last'} reference step, and its departure there is ${stated} bp`,
        )
      }
    }
    for (const name of new Set(walk.outerBp > 0 ? [] : stepped(i))) {
      if (!held.has(name)) {
        problems.push(`${walk.name} steps ${name}, which no folded node holds`)
      }
    }
    const bounds = outerBounds(own, ends, rowOf(i), walk.originalBp)
    if (walk.outerBp < bounds.least || walk.outerBp > bounds.most) {
      problems.push(
        `${walk.name} has ${walk.outerBp} bp past its first and last reference steps left out, and ${bounds.least} to ${bounds.most} bp are`,
      )
    }
    const notUnder = `not under the threshold of ${result.threshold} bp`
    for (const step of walk.steps) {
      const on = track?.sequence[step.step]
      if (on === undefined || nodeName(on) !== step.node) {
        problems.push(
          `${walk.name} differs at step ${step.step} on ${step.node}, and its track steps ${on ?? 'nothing'} there`,
        )
      }
      if (step.largestInsertedBp >= result.threshold) {
        problems.push(
          `${walk.name} hides ${step.largestInsertedBp} bp off the reference in ${step.node}, ${notUnder}`,
        )
      }
      if (step.largestSkippedBp >= result.threshold) {
        problems.push(
          `${walk.name} hides a skip of ${step.largestSkippedBp} bp of the reference in ${step.node}, ${notUnder}`,
        )
      }
    }
  })
  const noBp = (branch: Branch) =>
    branch.insertedBp === 0 && branch.deletedBp === 0
  const lengthOnlyAlone = (branch: Branch) =>
    branch.nodes.length > 0 && branch.nodes.every(name => lengthOnly.has(name))
  const ownNode = (branch: Branch) =>
    branch.kind === 'other' &&
    branch.nodes.length === 1 &&
    !lengthOnlyAlone(branch) &&
    branch.deletedBp === 0 &&
    branch.insertedBp === bpOf(branch.nodes, foldedLength) &&
    branch.refStart === branch.refEnd &&
    branch.from === undefined &&
    branch.to === undefined
  const forms: Record<BranchForm, [string, (branch: Branch) => boolean]> = {
    detour: [
      'has a site and the backbone nodes either side of it',
      branch =>
        branch.kind !== 'inversion' &&
        branch.open !== true &&
        branch.site !== undefined &&
        branch.from !== undefined &&
        branch.to !== undefined,
    ],
    departure: [
      'is open, with a site and a beyond',
      branch =>
        branch.kind !== 'inversion' &&
        branch.open === true &&
        branch.site !== undefined &&
        branch.beyond !== undefined,
    ],
    'walk-end': [
      'has no node and no bp, at one position, and is not anchored',
      branch =>
        branch.kind === 'other' &&
        noBp(branch) &&
        branch.nodes.length === 0 &&
        branch.refStart === branch.refEnd &&
        !branch.anchored,
    ],
    repeat: [
      'has nodes, copies and no bp',
      branch =>
        branch.kind === 'other' &&
        noBp(branch) &&
        branch.nodes.length > 0 &&
        branch.copies !== undefined,
    ],
    'out-of-order': [
      'has backbone nodes alone and no bp',
      branch =>
        branch.kind === 'other' &&
        noBp(branch) &&
        branch.nodes.length > 0 &&
        branch.nodes.every(name => kindOf.get(name) === 'reference'),
    ],
    inversion: [
      'is kind inversion, with nodes and no bp',
      branch =>
        branch.kind === 'inversion' && noBp(branch) && branch.nodes.length > 0,
    ],
    overhang: ['is one node of its insertedBp, at one position', ownNode],
    junction: ['is one node of its insertedBp, at one position', ownNode],
    'length-only': ['has length-only nodes alone', lengthOnlyAlone],
  }
  const onlyIn: [string, (branch: Branch) => boolean, BranchForm][] = [
    ['copies', branch => branch.copies !== undefined, 'repeat'],
    ['a beyond', branch => branch.beyond !== undefined, 'departure'],
    ['kind inversion', branch => branch.kind === 'inversion', 'inversion'],
    ['length-only nodes alone', lengthOnlyAlone, 'length-only'],
  ]
  for (const branch of result.branches) {
    const at = `${branch.refStart}-${branch.refEnd}`
    if (
      branch.refStart < span.start ||
      branch.refStart > branch.refEnd ||
      branch.refEnd > span.end
    ) {
      problems.push(
        `the ${branch.form} at ${at} is not inside the reference, ${span.start}-${span.end}`,
      )
    }
    const spanned = branch.refEnd - branch.refStart
    const deletes =
      branch.form === 'departure'
        ? branch.deletedBp >= spanned && (branch.deletedBp > 0 || spanned === 0)
        : branch.form !== 'detour' && branch.form !== 'length-only'
          ? true
          : branch.deletedBp === spanned
    if (!deletes) {
      problems.push(
        `the ${branch.form} at ${at} deletes ${branch.deletedBp} bp of reference`,
      )
    }
    const [has, fits] = forms[branch.form]
    if (!fits(branch)) {
      problems.push(`a ${branch.form} ${has}, and the one at ${at} does not`)
    }
    for (const [fact, holds, form] of onlyIn) {
      if (branch.form !== form && holds(branch)) {
        problems.push(
          `${branch.form} at ${at} has ${fact}, which only a ${form} has`,
        )
      }
    }
    if (
      branch.tracks.length === 0 ||
      branch.tracks.some(id => result.tracks[id] === undefined)
    ) {
      problems.push(
        `${branch.kind} at ${branch.refStart} names no track, or one that is not there`,
      )
    }
    const { from, to } = branch
    const own = branch.nodes.map(stepNode)
    const site =
      from !== undefined &&
      to !== undefined &&
      own.length > 0 &&
      branch.kind !== 'inversion'
        ? pairKey(from, to)
        : undefined
    const unread = own.every(name => lengthOnly.has(name))
    for (const id of site === undefined ? [] : branch.tracks) {
      const places = placesOn(id)
      const there = (name: string) =>
        site !== undefined && places.get(name)?.has(site) === true
      if (!(unread ? own.every(there) : own.some(there))) {
        problems.push(
          `${branch.kind} at ${branch.refStart} lists ${branch.nodes.join(' ')} between ${from} and ${to}, and ${result.tracks[id]?.name} does not step them there`,
        )
      }
    }
    const carried = haplotypesOn(branch.tracks)
    if (branch.haplotypes > carried) {
      problems.push(
        `${branch.kind} at ${branch.refStart} counts ${branch.haplotypes} haplotypes and its tracks hold ${carried}`,
      )
    }
    const copied = (branch.copies ?? []).reduce(
      (sum, copy) => sum + copy.haplotypes,
      0,
    )
    if (branch.copies !== undefined && copied < branch.haplotypes) {
      problems.push(
        `${branch.kind} at ${branch.refStart} counts ${branch.haplotypes} haplotypes and its copies ${copied}`,
      )
    }
  }
  return problems
}

export function foldProblems<N extends InputNode, T extends InputTrack>(
  nodes: N[],
  tracks: T[],
  result: FoldResult<N, T>,
  ends?: WalkEnds,
) {
  const inputLength = new Map(
    nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
  )
  const hollowLength = new Map(
    nodes.flatMap(n =>
      n.lengthOnly === true
        ? [[n.name, inputLength.get(n.name) ?? 0] as const]
        : [],
    ),
  )
  const reference = result.folded
    ? result.walks.findIndex(walk => walk.track === 0)
    : -1
  const onReference = new Set((tracks[reference]?.sequence ?? []).map(nodeName))
  const referenceStart = tracks[reference]?.indexOfFirstBase ?? 0
  const ownEnds = (track: number) => {
    const steps = track === reference ? [] : (tracks[track]?.sequence ?? [])
    const on = steps.map(step => onReference.has(nodeName(step)))
    const first = on.indexOf(true)
    const last = on.lastIndexOf(true)
    return first < 0
      ? undefined
      : {
          lead: bpOf(steps.slice(0, first), inputLength),
          tail: bpOf(steps.slice(last + 1), inputLength),
          hollowLead: bpOf(steps.slice(0, first), hollowLength),
          hollowTail: bpOf(steps.slice(last + 1), hollowLength),
        }
  }
  return result.folded
    ? foldedProblems(
        tracks,
        track => bpOf(tracks[track]?.sequence ?? [], inputLength),
        result,
        ownEnds,
        ends,
        track => track,
        track =>
          (tracks[track]?.sequence ?? []).flatMap(step =>
            inputLength.get(nodeName(step)) === 0 ? [nodeName(step)] : [],
          ),
        {
          start: referenceStart,
          end:
            referenceStart +
            bpOf(tracks[reference]?.sequence ?? [], inputLength),
        },
        track =>
          (tracks[track]?.sequence ?? []).flatMap(step =>
            (inputLength.get(nodeName(step)) ?? 0) > 0 ? [nodeName(step)] : [],
          ),
      )
    : result.nodes === nodes && result.tracks === tracks
      ? []
      : ['an unfolded result does not hold the nodes and tracks given']
}

export function foldRunsProblems<N extends InputNode, T extends WalkFields>(
  input: RunsInput<T>,
  result: FoldResult<N, T>,
) {
  const { reference, tracks, offsets, stretches, leadBp, tailBp } = input
  const referenceStart = reference.starts[0] ?? 0
  const walkBp = (t: number) => {
    let bp = leadBp[t]! + tailBp[t]!
    for (let k = offsets[t]!; k < offsets[t + 1]!; k++) {
      bp += stretches.bp[k]! + (k > offsets[t]! ? stretches.offBefore[k]! : 0)
    }
    return bp
  }
  const referenceBp = reference.nodes.reduce(
    (sum, node) => sum + node.sequenceLength,
    0,
  )
  const ownEnds = (track: number) =>
    track === 0 || offsets[track - 1] === offsets[track]
      ? undefined
      : {
          lead: leadBp[track - 1]!,
          tail: tailBp[track - 1]!,
          hollowLead: 0,
          hollowTail: 0,
        }
  return result.folded
    ? foldedProblems(
        [reference.track, ...tracks],
        track => (track === 0 ? referenceBp : walkBp(track - 1)),
        result,
        ownEnds,
        input.ends,
        track => track - 1,
        () => [],
        { start: referenceStart, end: referenceStart + referenceBp },
        track =>
          track === 0
            ? reference.nodes.flatMap(node =>
                node.sequenceLength > 0 ? [node.name] : [],
              )
            : [],
      )
    : []
}
