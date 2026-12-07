import { chain, endStep, firstRef, lastRef, runBounds, runBp } from './chain.ts'
import { alleleKey, clusterLeaders } from './cluster.ts'
import { haplotypeCounter, haplotypeKey } from './haplotypes.ts'
import { referenceLabel, trackLabel } from './labels.ts'

import type { Anchor } from './chain.ts'
import type { Allele } from './cluster.ts'
import type {
  BpSpread,
  EndTable,
  Branch,
  BranchAllele,
  BranchCopies,
  ClusterInfo,
  FoldOptions,
  Folded,
  FoldedNode,
  FoldedStep,
  FoldedTrack,
  FoldedWalk,
  InputNode,
  InputTrack,
  LengthGroup,
  TrackVariation,
  SiteRef,
  Unfolded,
  WalkEnds,
  WalkFields,
} from './types.ts'

type BranchDraft = Omit<Branch, 'tracks' | 'anchored' | 'haplotypes'>

interface LengthOnlyStep {
  at: number
  name: string
  reversed: boolean
  length: number
}

interface HollowBox {
  steps: LengthOnlyStep[]
  bp: number
}

interface Detour extends Allele {
  pair: number
  rejoins: number
  held: { from: number; to: number }
  boxes: HollowBox[]
  hollowOnly: boolean
}

export interface CoreWalk {
  index: number
  row: number
  name: string
  freq: number
  anchors: Anchor[]
  steps: number
  bp: number
  hold: (from: number, to: number) => Iterable<string>
  lengthOnly: (from: number, to: number) => LengthOnlyStep[]
}

interface ChainedRun {
  reversed: boolean
  anchors: Anchor[]
  start: number
  end: number
  detours: Detour[]
}

interface OpenEnd {
  boundary: number
  outsideLeft: boolean
  own: number
  beyond: number
  replaced: number
  site: Allele
  emitted: boolean
}

interface Place {
  label: string
  flipped: boolean
}

interface Visit {
  node: string
  reversed: boolean
  length: number
  walked: number
  extra: number
  clipped: number
  original?: number
  largestHidden: number
  largestSkipped: number
}

interface BranchTally {
  open: boolean
  walks: Set<number>
  alleles: Map<
    string,
    { allele: Omit<BranchAllele, 'haplotypes'>; walks: Set<number> }
  >
}

interface Passes {
  total: number
  against: number
}

function stretchesOf(keys: (string | undefined)[]) {
  const stretches: { from: number; to: number }[] = []
  keys.forEach((key, s) => {
    if (key !== undefined) {
      const last = stretches.at(-1)
      if (last?.to === s && keys[s - 1] === key) {
        last.to = s + 1
      } else {
        stretches.push({ from: s, to: s + 1 })
      }
    }
  })
  return stretches
}

function bpOf(items: { length: number }[]) {
  return items.reduce((sum, item) => sum + item.length, 0)
}

function hollowBoxes(
  steps: LengthOnlyStep[],
  threshold: number,
  keepAll: boolean,
) {
  const groups: LengthOnlyStep[][] = []
  for (const step of steps) {
    const last = groups.at(-1)
    if (
      last !== undefined &&
      step.length < threshold &&
      last[0]!.length < threshold
    ) {
      last.push(step)
    } else {
      groups.push([step])
    }
  }
  return groups.flatMap(group => {
    const box: HollowBox = { steps: group, bp: bpOf(group) }
    return keepAll || box.bp >= threshold ? [box] : []
  })
}

function firstLoaded(from: number, hollow: LengthOnlyStep[]) {
  return hollow.reduce((at, step) => (step.at === at ? at + 1 : at), from)
}

function stepsBetween(steps: LengthOnlyStep[], from: number, to: number) {
  let low = 0
  let high = steps.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (steps[mid]!.at < from) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  let end = low
  while (end < steps.length && steps[end]!.at < to) {
    end += 1
  }
  return steps.slice(low, end)
}

function around(from: number, to: number, skipped: number[]) {
  return [...skipped, to].map((end, k) => ({
    from: k === 0 ? from : skipped[k - 1]! + 1,
    to: end,
  }))
}

function nodeName(step: string) {
  return step.charCodeAt(0) === 45 ? step.slice(1) : step
}

function stepText(name: string, reversed: boolean) {
  return reversed ? `-${name}` : name
}

function readsBackward(steps: LengthOnlyStep[]) {
  const reversed = steps.filter(step => step.reversed).length
  const along = steps.map(step => stepText(step.name, step.reversed))
  const against = steps.map(step => stepText(step.name, !step.reversed))
  return 2 * reversed === steps.length
    ? against.reverse().join('\0') < along.join('\0')
    : 2 * reversed > steps.length
}

function lengthOfNode({ sequenceLength, seq }: InputNode) {
  return sequenceLength ?? seq?.length ?? 0
}

function kindOf(insertedBp: number, deletedBp: number) {
  return insertedBp > 0 && deletedBp > 0
    ? 'other'
    : insertedBp > 0
      ? 'insertion'
      : 'deletion'
}

function trackName(track: WalkFields, index: number) {
  return track.name ?? `track ${index}`
}

function spread(amounts: { bp: number; freq: number }[]) {
  const sorted = [...amounts].sort((a, b) => a.bp - b.bp)
  const half = sorted.reduce((sum, a) => sum + a.freq, 0) / 2
  let passed = 0
  let median = 0
  let found = false
  for (const { bp, freq } of sorted) {
    passed += freq
    if (!found && passed >= half) {
      median = bp
      found = true
    }
  }
  const result: BpSpread = {
    min: sorted[0]?.bp ?? 0,
    median,
    max: sorted.at(-1)?.bp ?? 0,
  }
  return result
}

interface WalkVariation {
  insertedBp: number
  skippedBp: number
  lengthOnlyBp: number
  freq: number
}

function variationOf(walks: WalkVariation[]) {
  const result: TrackVariation = {
    foldedAwayBp: spread(
      walks.map(w => ({ bp: w.insertedBp + w.skippedBp, freq: w.freq })),
    ),
    insertedBp: spread(walks.map(w => ({ bp: w.insertedBp, freq: w.freq }))),
    skippedBp: spread(walks.map(w => ({ bp: w.skippedBp, freq: w.freq }))),
    lengthOnlyBp: spread(
      walks.map(w => ({ bp: w.lengthOnlyBp, freq: w.freq })),
    ),
  }
  return result
}

const noVariation = variationOf([
  { insertedBp: 0, skippedBp: 0, lengthOnlyBp: 0, freq: 1 },
])

function haplotypesOf(tracks: WalkFields[]) {
  return haplotypeCounter(tracks)(tracks.keys())
}

export function unfolded<N extends InputNode, T extends WalkFields>(
  nodes: N[],
  tracks: T[],
  threshold: number,
  reason: string,
) {
  const result: Unfolded<N, T> = {
    folded: false,
    reason,
    threshold,
    haplotypes: haplotypesOf(tracks),
    nodes,
    tracks,
    members: {},
    branches: [],
    walks: [],
  }
  return result
}

export const END_KINDS = ['beyond', 'elsewhere', 'edge', 'nowhere'] as const

export function endKind(table: EndTable, row: number) {
  const kind = table.kinds[row]
  return typeof kind === 'number' ? END_KINDS[kind] : kind
}

export function whyEndsUnreadable(
  ends: WalkEnds | undefined,
  walks: number,
  nameOf: (row: number) => string,
) {
  const problems = (['before', 'after'] as const).flatMap(side => {
    const table = ends?.[side]
    const columns =
      table === undefined
        ? []
        : ([
            ['kinds', table.kinds.length],
            ['pos', table.pos.length],
            ['reversed', table.reversed.length],
            ['ownBp', table.ownBp.length],
            ['missingBp', table.missingBp.length],
          ] as const)
    const short = columns.find(([, length]) => length !== walks)
    const rows = Array.from(
      { length: table === undefined || short !== undefined ? 0 : walks },
      (_, row) => row,
    )
    const unknown = rows.find(
      row =>
        table !== undefined &&
        !END_KINDS.some(kind => kind === endKind(table, row)),
    )
    const unplaced = rows.find(row => {
      const kind = table === undefined ? undefined : endKind(table, row)
      return (
        table !== undefined &&
        (kind === 'beyond' || kind === 'elsewhere') &&
        !(
          Number.isFinite(table.pos[row]) &&
          table.ownBp[row]! >= 0 &&
          table.missingBp[row]! >= 0
        )
      )
    })
    return short !== undefined
      ? [`ends.${side} has ${short[1]} ${short[0]} for ${walks} walks`]
      : unknown !== undefined
        ? [
            `ends.${side} gives ${nameOf(unknown)} the end kind ${String(table?.kinds[unknown])}`,
          ]
        : unplaced !== undefined
          ? [
              `ends.${side} gives ${nameOf(unplaced)} a departure without a finite position and own bp`,
            ]
          : []
  })
  return problems[0]
}

export function whyRefused(
  threshold: number,
  referenceRevisits: number | undefined,
  repeats: number,
) {
  return !(threshold >= 1)
    ? `the threshold is ${threshold} bp, and a fold needs 1 bp or more`
    : referenceRevisits !== undefined && referenceRevisits > 0
      ? `the reference passes ${referenceRevisits} nodes of the graph more than once, so a run off it may be a copy of reference sequence and not a variant`
      : repeats > 0
        ? `the reference passes ${repeats} nodes of this window more than once, so a run off it may be a copy of reference sequence and not a variant`
        : undefined
}

export interface FoldWindow<T extends WalkFields> {
  tracks: T[]
  reference: number
  refNames: string[]
  refLengths: number[]
  refBase: number
  walks: CoreWalk[]
  taken: (name: string) => boolean
}

export function foldWindow<T extends WalkFields>(
  {
    tracks,
    reference,
    refNames,
    refLengths,
    refBase,
    walks: input,
    taken,
  }: FoldWindow<T>,
  threshold: number,
  cluster: boolean,
  boxed: boolean,
  ends: WalkEnds | undefined,
  openSites: readonly SiteRef[] | 'all' = [],
) {
  const haplotypesIn = haplotypeCounter(tracks)
  const refTrack = tracks[reference]!
  const refName = trackName(refTrack, reference)
  const offsets = [0]
  for (const length of refLengths) {
    offsets.push(offsets.at(-1)! + length)
  }
  const refPos = (boundary: number) => refBase + offsets[boundary]!
  const refBp = (from: number, to: number) => offsets[to]! - offsets[from]!
  const siteOf = ({ left, right, beyond }: Allele): SiteRef =>
    beyond === undefined
      ? { leaves: refPos(left), rejoins: refPos(right) }
      : beyond < refPos(left)
        ? { leaves: beyond, rejoins: refPos(left) }
        : { leaves: refPos(left), rejoins: beyond }
  const siteKeyOf = ({ leaves, rejoins }: SiteRef) => `${leaves}:${rejoins}`
  const opened = new Set(openSites === 'all' ? [] : openSites.map(siteKeyOf))
  const isOpen = (allele: Allele) =>
    openSites === 'all' || opened.has(siteKeyOf(siteOf(allele)))

  const openEnd = (
    index: number,
    starts: boolean,
    run: ChainedRun,
    held: number,
  ) => {
    const table = starts ? ends?.before : ends?.after
    const pos = table?.pos[index] ?? Number.NaN
    const outside = pos <= refPos(0) || pos >= refPos(refNames.length)
    const kind = table === undefined ? undefined : endKind(table, index)
    const departs = kind === 'beyond' && table?.missingBp[index] === 0
    const outsideLeft = starts !== run.reversed
    const boundary = outsideLeft ? run.start : run.end
    const at = refPos(boundary)
    const own = table?.ownBp[index] ?? held
    const replaced = Math.abs(at - pos)
    const farReversed = (table?.reversed[index] !== 0) !== run.reversed
    const inOrder = outsideLeft ? pos <= at : pos >= at
    const inserted = own >= threshold ? own : 0
    const end: OpenEnd = {
      boundary,
      outsideLeft,
      own,
      beyond: pos,
      replaced,
      emitted: own >= threshold || replaced >= threshold,
      site: { left: boundary, right: boundary, inserted, beyond: pos },
    }
    return departs && outside && inOrder && !farReversed ? end : undefined
  }

  const endBp = (anchor: Anchor) => anchor.bp + refBp(anchor.from, anchor.to)

  const wholeEnd = (table: EndTable | undefined, row: number) => {
    const kind = table === undefined ? undefined : endKind(table, row)
    return (
      kind === 'nowhere' ||
      (kind === 'elsewhere' && table?.missingBp[row] === 0)
    )
  }

  const walks = input.map(walk => {
    const whole = [
      wholeEnd(ends?.before, walk.row),
      wholeEnd(ends?.after, walk.row),
    ] as const
    const chained = chain(walk.anchors, offsets, threshold, whole)
    const shortAtEdge = [
      !whole[0] &&
        chained[0] !== undefined &&
        runBp(chained[0], offsets) < threshold,
      !whole[1] &&
        chained.at(-1) !== undefined &&
        runBp(chained.at(-1)!, offsets) < threshold,
    ]
    const runs = chained.map(run => {
      const detours: Detour[] = []
      run.anchors.forEach((anchor, pair) => {
        if (pair > 0) {
          const before = run.anchors[pair - 1]!
          const inserted = anchor.bp - endBp(before)
          const left = Math.min(lastRef(before), firstRef(anchor)) + 1
          const right = Math.max(lastRef(before), firstRef(anchor))
          const deleted = refBp(left, right)
          const held = { from: endStep(before), to: anchor.at }
          const hollow = walk.lengthOnly(held.from, held.to)
          const loaded = inserted - bpOf(hollow)
          const boxes = hollowBoxes(hollow, threshold, false)
          const allele =
            loaded >= threshold || (deleted >= threshold && boxes.length === 0)
          if (allele || boxes.length > 0) {
            detours.push({
              pair,
              rejoins: right,
              left,
              right,
              inserted: loaded >= threshold ? loaded : 0,
              held,
              boxes,
              hollowOnly: !allele,
            })
          }
        }
      })
      const chained: ChainedRun = { ...run, ...runBounds(run), detours }
      return chained
    })
    const firstRun = runs[0]
    const lastRun = runs.at(-1)
    const lastAnchor = lastRun?.anchors.at(-1)
    const kinds = [
      ends === undefined ? undefined : endKind(ends.before, walk.row),
      ends === undefined ? undefined : endKind(ends.after, walk.row),
    ]
    return {
      ...walk,
      runs,
      shortAtEdge,
      told: kinds.map(kind => kind === undefined || kind === 'nowhere'),
      read: kinds.map(kind => kind !== undefined),
      nowhere: kinds.map(kind => kind === 'nowhere'),
      opens: [
        firstRun === undefined ||
        walk.lengthOnly(0, firstRun.anchors[0]?.at ?? 0).length > 0
          ? undefined
          : openEnd(walk.row, true, firstRun, firstRun.anchors[0]!.bp),
        lastRun === undefined ||
        lastAnchor === undefined ||
        walk.lengthOnly(endStep(lastAnchor), walk.steps).length > 0
          ? undefined
          : openEnd(
              walk.row,
              false,
              lastRun,
              walk.bp - endBp(lastRun.anchors.at(-1)!),
            ),
      ],
    }
  })

  const siteWalks = new Map<string, { site: Allele; walks: Set<number> }>()
  const tallySite = (site: Allele, index: number) => {
    const seen = siteWalks.get(alleleKey(site)) ?? { site, walks: new Set() }
    siteWalks.set(alleleKey(site), { site, walks: seen.walks.add(index) })
  }
  for (const { runs, index, opens } of walks) {
    for (const { detours } of runs) {
      for (const { left, right, inserted, hollowOnly } of detours) {
        if (!hollowOnly) {
          tallySite({ left, right, inserted }, index)
        }
      }
    }
    for (const open of opens) {
      if (open?.site !== undefined && open.emitted) {
        tallySite(open.site, index)
      }
    }
  }
  const siteTally = new Map(
    [...siteWalks].map(([key, { site, walks: carried }]) => [
      key,
      { allele: site, haplotypes: haplotypesIn(carried) },
    ]),
  )
  const leaderOf = cluster
    ? clusterLeaders(siteTally, threshold, isOpen)
    : new Map<string, Allele>()
  const openLeaderOf = cluster
    ? clusterLeaders(siteTally, threshold, () => true)
    : new Map<string, Allele>()

  const inRefOrder = <T>(run: ChainedRun, items: T[]) =>
    run.reversed ? [...items].reverse() : items

  const drawnDetours = (run: ChainedRun) =>
    run.detours.map(detour =>
      detour.hollowOnly
        ? detour
        : {
            ...detour,
            ...leaderOf.get(alleleKey(detour)),
            pair: detour.pair,
          },
    )

  const drawn = walks.map(walk => ({
    ...walk,
    runs: walk.runs.map(run => ({ ...run, drawn: drawnDetours(run) })),
  }))

  const unwalkedPast = (boundary: number, leftward: boolean) =>
    leftward ? refBp(0, boundary) : refBp(boundary, refNames.length)
  const breakpoints = new Set([0, refNames.length])
  for (const { runs, opens } of drawn) {
    for (const open of opens) {
      if (open?.emitted === true) {
        breakpoints.add(open.boundary)
      }
    }
    runs.forEach((run, r) => {
      const entered = run.reversed ? run.end : run.start
      const left = run.reversed ? run.start : run.end
      if (r > 0 || unwalkedPast(entered, !run.reversed) >= threshold) {
        breakpoints.add(entered)
      }
      if (
        r < runs.length - 1 ||
        unwalkedPast(left, run.reversed) >= threshold
      ) {
        breakpoints.add(left)
      }
      for (const detour of run.drawn) {
        breakpoints.add(detour.left)
        breakpoints.add(detour.right)
      }
    })
  }
  const bounds = [...breakpoints].sort((a, b) => a - b)
  const backbone = new Set<string>()
  const unusedName = (name: string): string =>
    taken(name) || backbone.has(name) ? unusedName(`${name}'`) : name
  const segmentOf: number[] = []
  const segments = bounds.slice(0, -1).map((start, segment) => {
    const end = bounds[segment + 1]!
    for (let ref = start; ref < end; ref++) {
      segmentOf.push(segment)
    }
    const first = refNames[start]!
    const last = refNames[end - 1]!
    const name = end - start === 1 ? first : unusedName(`${first}~${last}`)
    backbone.add(name)
    return {
      name,
      start,
      end,
      length: refBp(start, end),
    }
  })
  const segmentNames = (from: number, to: number) =>
    from < to
      ? segments
          .slice(segmentOf[from], segmentOf[to - 1]! + 1)
          .map(segment => segment.name)
      : []

  const foldedNodes = new Map<string, FoldedNode>()
  const members = new Map<string, Set<string>>()
  for (const { name, start, end, length } of segments) {
    foldedNodes.set(name, {
      name,
      sequenceLength: length,
      kind: 'reference',
      refStart: refPos(start),
      refEnd: refPos(end),
    })
    members.set(name, new Set(refNames.slice(start, end)))
  }
  const replacedBy = new Map<string, { refStart: number; refEnd: number }>()
  const unlike = new Set<string>()
  const replaces = (name: string, refStart: number, refEnd: number) => {
    const seen = replacedBy.get(name)
    if (seen === undefined) {
      replacedBy.set(name, { refStart, refEnd })
    } else if (seen.refStart !== refStart || seen.refEnd !== refEnd) {
      unlike.add(name)
    }
  }
  const placedAt = new Map<string, string>()
  const unplaced = new Set<string>()
  const branchNode = (
    given: string,
    length: number,
    at?: Allele,
    lengthOnly = false,
  ) => {
    const name = lengthOnly ? given : unusedName(given)
    const place = at === undefined ? '' : siteKeyOf(siteOf(at))
    if ((placedAt.get(name) ?? place) !== place) {
      unplaced.add(name)
      unlike.add(name)
    }
    placedAt.set(name, place)
    if (!foldedNodes.has(name)) {
      foldedNodes.set(name, {
        name,
        sequenceLength: length,
        kind: 'branch',
        ...(at === undefined
          ? {}
          : {
              refStart: refPos(at.left),
              refEnd: refPos(at.right),
              site: siteOf(at),
            }),
        ...(lengthOnly ? { lengthOnly } : {}),
      })
      members.set(name, new Set())
    }
    return name
  }

  const joinedNames = new Map<string, string>()
  const joinedTaken = new Set<string>()
  const fresh = (name: string): string =>
    taken(name) || backbone.has(name) || joinedTaken.has(name)
      ? fresh(`${name}'`)
      : name
  const joinedName = (steps: LengthOnlyStep[]) => {
    const key = steps.map(step => step.name).join('\0')
    const name =
      joinedNames.get(key) ?? fresh(`${steps[0]!.name}~${steps.at(-1)!.name}`)
    joinedNames.set(key, name)
    joinedTaken.add(name)
    return name
  }
  const invertedCopy = (name: string) => {
    const original = foldedNodes.get(name)!
    const copy = unusedName(`inv:${name}`)
    if (!foldedNodes.has(copy)) {
      foldedNodes.set(copy, {
        ...original,
        name: copy,
        kind: 'branch',
        invertedOf: name,
      })
      members.set(copy, new Set(members.get(name)))
    }
    return copy
  }
  const insideInversion = (name: string, length: number, at: Allele) =>
    branchNode(`inv:${name}`, length, at)

  const branches = new Map<string, BranchDraft>()
  const carriers = new Map<string, Set<number>>()
  const tallies = new Map<string, BranchTally>()
  const marked = new Map<number, string[]>()
  const carry = (
    key: string,
    walk: { index: number },
    branch: () => BranchDraft,
  ) => {
    branches.set(key, branches.get(key) ?? branch())
    carriers.set(key, (carriers.get(key) ?? new Set()).add(walk.index))
    if (
      ends !== undefined &&
      (key.startsWith('open:') || key.startsWith('end:'))
    ) {
      const marks = marked.get(walk.index)
      if (marks === undefined) {
        marked.set(walk.index, [key])
      } else {
        marks.push(key)
      }
    }
  }
  const repeats = new Map<string, Map<number, Passes>>()
  const piecesOf = (run: ChainedRun & { drawn: Detour[] }) => {
    const detours = inRefOrder(run, run.drawn)
    const cuts = [
      run.start,
      ...detours.flatMap(d => [d.left, d.right]),
      run.end,
    ]
    return detours
      .map((_, k) => k)
      .concat(detours.length)
      .map(k => ({
        from: cuts[2 * k]!,
        to: cuts[2 * k + 1]!,
        detour: detours[k],
      }))
  }
  const segmentNamed = (side: 'from' | 'to', segment: number | undefined) => {
    const name = segment === undefined ? undefined : segments[segment]?.name
    return name === undefined ? {} : { [side]: name }
  }
  const segmentsIn = (from: number, to: number) =>
    from < to
      ? segments
          .slice(segmentOf[from], segmentOf[to - 1]! + 1)
          .map((_, k) => segmentOf[from]! + k)
      : []

  const foldedWalks = drawn.map(walk => {
    const { runs } = walk
    const visits: Visit[] = []
    let outerBp = 0
    const leave = (bp: number) => {
      outerBp += bp
    }
    const absorb = (visit: Visit, from: number, to: number, bp: number) => {
      const held = members.get(visit.node)!
      for (const name of walk.hold(from, to)) {
        held.add(name)
      }
      if (visit.original === undefined) {
        visit.extra += bp
      } else {
        visit.original += bp
      }
    }
    const absorbAround = (
      visit: Visit,
      from: number,
      to: number,
      skipped: number[],
      bp: number,
    ) => {
      around(from, to, skipped).forEach((range, k) => {
        absorb(visit, range.from, range.to, k === 0 ? bp : 0)
      })
    }
    const hide = (
      visit: Visit,
      from: number,
      to: number,
      skipped: number[],
      bp: number,
      loadedBp: number,
    ) => {
      absorbAround(visit, from, to, skipped, bp)
      visit.largestHidden = Math.max(visit.largestHidden, loadedBp)
    }
    let lengthOnlyBp = 0
    const hideLengthOnly = (bp: number) => {
      lengthOnlyBp += bp
    }
    const ownVisit = (node: string, length: number, reversed: boolean) => {
      const visit: Visit = {
        node,
        reversed,
        length,
        walked: 0,
        extra: 0,
        clipped: 0,
        original: 0,
        largestHidden: 0,
        largestSkipped: 0,
      }
      return visit
    }
    const boxVisits = (boxes: HollowBox[], at?: Allele) =>
      boxes.map(({ steps, bp }) => {
        const first = steps[0]!
        const flipped = readsBackward(steps)
        const node = branchNode(
          steps.length === 1
            ? first.name
            : joinedName(flipped ? [...steps].reverse() : steps),
          bp,
          at,
          true,
        )
        if (at !== undefined) {
          replaces(node, refPos(at.left), refPos(at.right))
        }
        const visit = ownVisit(node, bp, flipped)
        for (const step of steps) {
          absorb(visit, step.at, step.at + 1, step.length)
        }
        return { at: first.at, visit, steps: steps.map(step => step.at) }
      })
    const inWalkOrder = (placed: { at: number; visit: Visit }[]) =>
      [...placed].sort((a, b) => a.at - b.at).map(({ visit }) => visit)
    const lengthOnlyBranch = (
      visited: Visit[],
      place: Place,
      draft: Omit<BranchDraft, 'nodes' | 'form'>,
    ) => {
      const nodes = visited.map(visit => visit.node)
      const along = place.flipped ? [...nodes].reverse() : nodes
      carry(`length-only:${place.label}:${along.join('\0')}`, walk, () => ({
        ...draft,
        form: 'length-only',
        nodes,
      }))
    }
    const endBoxes = (
      place: Place,
      from: number,
      to: number,
      boundary: number,
    ) => {
      const boxes = boxVisits(
        hollowBoxes(walk.lengthOnly(from, to), threshold, true),
      )
      const own = boxes.map(({ visit }) => visit)
      visits.push(...own)
      if (own.length > 0) {
        lengthOnlyBranch(own, place, {
          kind: 'other',
          insertedBp: bpOf(own),
          deletedBp: 0,
          refStart: refPos(boundary),
          refEnd: refPos(boundary),
        })
      }
      return bpOf(own)
    }
    const stretch = (
      place: Place,
      from: number,
      to: number,
      bp: number,
      boundary: number,
      fallback: Visit | undefined,
      form: 'overhang' | 'junction',
    ) => {
      const hollow = walk.lengthOnly(from, to)
      const loadedBp = bp - bpOf(hollow)
      const boxes = boxVisits(
        hollowBoxes(hollow, threshold, fallback === undefined),
      )
      const own = boxes.map(({ visit }) => visit)
      const boxBp = bpOf(own)
      const skipped = boxes.flatMap(box => box.steps)
      const node =
        loadedBp >= threshold || (fallback === undefined && loadedBp > 0)
          ? branchNode(`${place.label}:${loadedBp}`, loadedBp)
          : undefined
      const loaded =
        node === undefined ? undefined : ownVisit(node, loadedBp, place.flipped)
      hideLengthOnly(bpOf(hollow) - boxBp)
      if (loaded !== undefined) {
        absorbAround(loaded, from, to, skipped, bp - boxBp)
      } else if (fallback !== undefined && to > from) {
        hide(fallback, from, to, skipped, bp - boxBp, loadedBp)
      } else if (own[0] !== undefined) {
        absorbAround(own[0], from, to, skipped, bp - boxBp)
      }
      visits.push(
        ...inWalkOrder([
          ...boxes,
          ...(loaded === undefined
            ? []
            : [{ at: firstLoaded(from, hollow), visit: loaded }]),
        ]),
      )
      if (node !== undefined) {
        carry(node, walk, () => ({
          kind: 'other',
          form,
          insertedBp: loadedBp,
          deletedBp: 0,
          refStart: refPos(boundary),
          refEnd: refPos(boundary),
          nodes: [node],
        }))
      }
      if (own.length > 0) {
        lengthOnlyBranch(own, place, {
          kind: 'other',
          insertedBp: boxBp,
          deletedBp: 0,
          refStart: refPos(boundary),
          refEnd: refPos(boundary),
        })
      }
    }
    const strandBp = [0, 0]
    for (const run of runs) {
      strandBp[Number(run.reversed)]! += run.anchors.reduce(
        (bp, a) => bp + refBp(a.from, a.to),
        0,
      )
    }
    const flanksAgree = runs[0]?.reversed === runs.at(-1)?.reversed
    const mostlyReversed = flanksAgree
      ? runs[0]?.reversed === true
      : strandBp[1]! > strandBp[0]!
    const refNameAt = (ref: number) => refNames[ref]!
    const endPlace = (ref: number, right: boolean, reversed: boolean) => ({
      label: `${right ? 'tail' : 'lead'}:${refNameAt(ref)}`,
      flipped: reversed,
    })
    const joinPlace = (
      from: number,
      fromReversed: boolean,
      to: number,
      toReversed: boolean,
    ) => {
      const flipped = fromReversed === toReversed ? fromReversed : to < from
      const [a, b] = flipped
        ? [
            stepText(refNameAt(to), !toReversed),
            stepText(refNameAt(from), !fromReversed),
          ]
        : [
            stepText(refNameAt(from), fromReversed),
            stepText(refNameAt(to), toReversed),
          ]
      return { label: `join:${a}:${b}`, flipped }
    }
    const walkEnd = (boundary: number, leftward: boolean, starts: boolean) => {
      const unwalked = unwalkedPast(boundary, leftward)
      if (unwalked >= threshold && leftward === (starts !== mostlyReversed)) {
        carry(`end:${boundary}:${leftward}`, walk, () => ({
          kind: 'other',
          form: 'walk-end',
          insertedBp: 0,
          deletedBp: 0,
          refStart: refPos(boundary),
          refEnd: refPos(boundary),
          nodes: [],
        }))
      }
    }

    const against = (run: ChainedRun) => run.reversed !== mostlyReversed
    const passes: Passes[] = segments.map(() => ({ total: 0, against: 0 }))
    for (const run of runs) {
      for (const { from, to } of piecesOf(run)) {
        for (const s of segmentsIn(from, to)) {
          passes[s]!.total += 1
          passes[s]!.against += Number(against(run))
        }
      }
    }
    const reportDetour = (
      drawnSite: Allele,
      original: Allele,
      node?: string,
    ) => {
      const key = `detour:${alleleKey(drawnSite)}`
      const deletedBp = refBp(drawnSite.left, drawnSite.right)
      const listed = branches.get(key)
      if (
        listed !== undefined &&
        node !== undefined &&
        !listed.nodes.includes(node)
      ) {
        listed.nodes.push(node)
      }
      carry(key, walk, () => ({
        kind: kindOf(drawnSite.inserted, deletedBp),
        form: 'detour',
        insertedBp: drawnSite.inserted,
        deletedBp,
        refStart: refPos(drawnSite.left),
        refEnd: refPos(drawnSite.right),
        site: siteOf(drawnSite),
        nodes: node === undefined ? [] : [node],
        from: segments[segmentOf[drawnSite.left - 1]!]!.name,
        to: segments[segmentOf[drawnSite.right]!]!.name,
      }))
      const tally = tallies.get(key) ?? {
        open: isOpen(drawnSite),
        walks: new Set(),
        alleles: new Map(),
      }
      const seen = tally.alleles.get(alleleKey(original)) ?? {
        allele: {
          refStart: refPos(original.left),
          refEnd: refPos(original.right),
          insertedBp: original.inserted,
          deletedBp: refBp(original.left, original.right),
        },
        walks: new Set(),
      }
      tally.walks.add(walk.index)
      tally.alleles.set(alleleKey(original), {
        ...seen,
        walks: seen.walks.add(walk.index),
      })
      tallies.set(key, tally)
    }

    const reportOpen = (open: OpenEnd) => {
      const drawnSite = leaderOf.get(alleleKey(open.site)) ?? open.site
      const inserted = drawnSite.inserted
      const deletedBp = open.replaced
      const at = refPos(open.boundary)
      const key = `open:${alleleKey(drawnSite)}`
      const inside = refNameAt(
        open.outsideLeft ? open.boundary : open.boundary - 1,
      )
      const node =
        inserted > 0
          ? branchNode(
              `open:${inside}:${open.outsideLeft ? 'left' : 'right'}:${inserted}:${open.beyond}`,
              inserted,
            )
          : undefined
      if (node !== undefined && open.emitted) {
        replaces(node, Math.min(at, open.beyond), Math.max(at, open.beyond))
        foldedNodes.get(node)!.site = siteOf(drawnSite)
      }
      const span = open.outsideLeft
        ? { refStart: refPos(0), refEnd: at }
        : { refStart: at, refEnd: refPos(refNames.length) }
      if (open.emitted) {
        carry(key, walk, () => ({
          kind: kindOf(inserted, deletedBp),
          form: 'departure',
          insertedBp: inserted,
          deletedBp,
          ...(deletedBp > 0 ? span : { refStart: at, refEnd: at }),
          nodes: node === undefined ? [] : [node],
          site: siteOf(drawnSite),
          ...(open.outsideLeft
            ? { to: segments[segmentOf[open.boundary]!]!.name }
            : { from: segments[segmentOf[open.boundary - 1]!]!.name }),
          open: true,
          beyond: open.beyond,
        }))
        {
          const tally = tallies.get(key) ?? {
            open: isOpen(drawnSite),
            walks: new Set(),
            alleles: new Map(),
          }
          const original = alleleKey(open.site)
          const seen = tally.alleles.get(original) ?? {
            allele: {
              ...(open.replaced > 0 ? span : { refStart: at, refEnd: at }),
              insertedBp: open.site.inserted,
              deletedBp: open.replaced,
            },
            walks: new Set(),
          }
          tally.walks.add(walk.index)
          tally.alleles.set(original, {
            ...seen,
            walks: seen.walks.add(walk.index),
          })
          tallies.set(key, tally)
        }
      }
      return open.emitted ? node : undefined
    }
    const openVisit = (
      open: OpenEnd,
      node: string,
      reversed: boolean,
      from: number,
      to: number,
      bp: number,
    ) => {
      const visit = ownVisit(
        node,
        foldedNodes.get(node)!.sequenceLength,
        reversed,
      )
      absorb(visit, from, to, bp)
      visit.clipped = Math.max(0, open.own - bp)
      visits.push(visit)
    }

    const insertionVisit = (
      detour: Detour,
      boxing: boolean,
      reversed: boolean,
    ) => {
      const name =
        detour.right > detour.left
          ? `ins:${refNameAt(detour.left - 1)}:${detour.inserted}:${refNameAt(detour.right)}`
          : `ins:${refNameAt(detour.left - 1)}:${detour.inserted}`
      const node = boxing
        ? insideInversion(name, detour.inserted, detour)
        : branchNode(name, detour.inserted, detour)
      replaces(node, refPos(detour.left), refPos(detour.rejoins))
      return ownVisit(node, detour.inserted, boxing ? mostlyReversed : reversed)
    }

    for (const stretch of stretchesOf(
      passes.map(p => (p.total > 1 ? `${p.total}:${p.against}` : undefined)),
    )) {
      const from = segments[stretch.from]!.start
      const to = segments[stretch.to - 1]!.end
      const walked = passes[stretch.from]!
      const names = segmentNames(from, to)
      const key = `repeat:${from}:${to}:${walked.against > 0}`
      if (refBp(from, to) >= threshold) {
        repeats.set(
          key,
          (repeats.get(key) ?? new Map<number, Passes>()).set(
            walk.index,
            walked,
          ),
        )
        carry(key, walk, () => ({
          kind: 'other',
          form: 'repeat',
          insertedBp: 0,
          deletedBp: 0,
          refStart: refPos(from),
          refEnd: refPos(to),
          nodes:
            boxed && walked.against > 0
              ? [...names, ...names.map(invertedCopy)]
              : names,
        }))
      }
    }
    const junctions = new Set(
      runs.flatMap((run, r) => [
        ...(r > 0 ? [run.reversed ? run.end : run.start] : []),
        ...(r < runs.length - 1 ? [run.reversed ? run.start : run.end] : []),
      ]),
    )
    const jumped = runs.flatMap(run =>
      run.drawn.filter(detour => detour.right > detour.left),
    )
    for (const stretch of stretchesOf(
      passes.map(p => (p.total === 0 ? 'unwalked' : undefined)),
    )) {
      const left = segments[stretch.from]!.start
      const right = segments[stretch.to - 1]!.end
      const site = { left, right, inserted: 0 }
      if (
        refBp(left, right) >= threshold &&
        junctions.has(left) &&
        junctions.has(right) &&
        jumped.every(detour => detour.right <= left || detour.left >= right)
      ) {
        reportDetour(site, site)
      }
    }

    runs.forEach((run, r) => {
      const first = run.anchors[0]!
      const before = runs[r - 1]
      const entered = run.reversed ? run.end : run.start
      const leadOpen = before === undefined ? walk.opens[0] : undefined
      const leadNode = leadOpen === undefined ? undefined : reportOpen(leadOpen)
      const leadPlace = endPlace(firstRef(first), run.reversed, run.reversed)
      let leadBoxBp = 0
      if (before === undefined) {
        if (leadOpen === undefined && walk.told[0] === true) {
          walkEnd(entered, !run.reversed, true)
        }
        if (walk.read[0] !== true) {
          stretch(
            leadPlace,
            0,
            first.at,
            first.bp,
            entered,
            undefined,
            'overhang',
          )
        } else if (leadOpen !== undefined && leadNode !== undefined) {
          openVisit(leadOpen, leadNode, run.reversed, 0, first.at, first.bp)
        } else if (leadOpen === undefined) {
          leadBoxBp = endBoxes(leadPlace, 0, first.at, entered)
        }
      } else {
        const reached = before.reversed ? before.start : before.end
        const left = before.anchors.at(-1)!
        const joined = joinPlace(
          lastRef(left),
          before.reversed,
          firstRef(first),
          run.reversed,
        )
        stretch(
          joined,
          endStep(left),
          first.at,
          first.bp - endBp(left),
          joined.flipped ? entered : reached,
          visits.at(-1),
          'junction',
        )
        if (before.reversed === run.reversed) {
          const from = Math.min(entered, reached)
          const to = Math.max(entered, reached)
          if (segmentsIn(from, to).every(s => passes[s]!.total < 2)) {
            carry(`back:${from}:${to}:${against(run)}`, walk, () => ({
              kind: 'other',
              form: 'out-of-order',
              insertedBp: 0,
              deletedBp: 0,
              refStart: refPos(from),
              refEnd: refPos(to),
              nodes: segmentNames(from, to),
            }))
          }
        }
      }
      const boxing = boxed && against(run)
      const pieces = piecesOf(run)
      const passed = pieces.flatMap(({ from, to }) => segmentsIn(from, to))
      const alone = passed.filter(s => passes[s]!.total === 1)
      const whole = alone.length === passed.length
      const start = whole ? run.start : (segments[alone[0] ?? 0]?.start ?? 0)
      const end = whole ? run.end : (segments[alone.at(-1) ?? 0]?.end ?? 0)
      const aloneBp = alone.reduce((bp, s) => bp + segments[s]!.length, 0)
      if (against(run) && (whole || aloneBp >= threshold)) {
        const open =
          (r === 0 && walk.nowhere[0] !== true) ||
          (r === runs.length - 1 && walk.nowhere[1] !== true) ||
          (r === 1 && walk.shortAtEdge[0] === true) ||
          (r === runs.length - 2 && walk.shortAtEdge[1] === true)
        carry(`inversion:${start}:${end}:${open}`, walk, () => ({
          kind: 'inversion',
          form: 'inversion',
          insertedBp: 0,
          deletedBp: 0,
          refStart: refPos(start),
          refEnd: refPos(end),
          nodes: boxed
            ? segmentNames(start, end).map(invertedCopy)
            : segmentNames(start, end),
          ...(start > 0 ? { from: segments[segmentOf[start - 1]!]!.name } : {}),
          ...(end < refNames.length
            ? { to: segments[segmentOf[end]!]!.name }
            : {}),
          ...(open ? { open } : {}),
        }))
      }

      const bySegment = new Map<number, Visit>()
      const byPair = new Map<number, Visit>()
      const elements: Visit[] = []
      const boxedAt = new Map<number, { visit: Visit; steps: number[] }[]>()
      for (const { from, to, detour } of pieces) {
        for (const s of segmentsIn(from, to)) {
          const segment = segments[s]!
          const visit: Visit = {
            node: boxing ? invertedCopy(segment.name) : segment.name,
            reversed: boxing ? mostlyReversed : run.reversed,
            length: segment.length,
            walked: 0,
            extra: 0,
            clipped:
              segment.length -
              refBp(Math.max(from, segment.start), Math.min(to, segment.end)),
            largestHidden: 0,
            largestSkipped: 0,
          }
          bySegment.set(s, visit)
          elements.push(visit)
        }
        if (detour !== undefined) {
          const boxes = boxVisits(detour.boxes, detour)
          boxedAt.set(detour.pair, boxes)
          const allele =
            detour.inserted > 0
              ? insertionVisit(detour, boxing, run.reversed)
              : undefined
          if (allele !== undefined) {
            byPair.set(detour.pair, allele)
          }
          const hollow = walk.lengthOnly(detour.held.from, detour.held.to)
          elements.push(
            ...inRefOrder(
              run,
              inWalkOrder([
                ...boxes,
                ...(allele === undefined
                  ? []
                  : [
                      {
                        at: firstLoaded(detour.held.from, hollow),
                        visit: allele,
                      },
                    ]),
              ]),
            ),
          )
        }
      }
      const runVisits = inRefOrder(run, elements)
      for (const visit of runVisits) {
        visits.push(visit)
      }
      if (
        before === undefined &&
        walk.read[0] === true &&
        leadNode === undefined &&
        first.at > 0
      ) {
        leave(first.bp - leadBoxBp)
      }

      const skips = new Set(
        run.drawn.flatMap(d => (d.right > d.left ? [d.pair] : [])),
      )
      let home = runVisits[0]!
      run.anchors.forEach((anchor, pair) => {
        if (pair > 0) {
          const before = run.anchors[pair - 1]!
          const drawnAs = byPair.get(pair)
          const gapBp = anchor.bp - endBp(before)
          const from = endStep(before)
          const hollowBp = bpOf(walk.lengthOnly(from, anchor.at))
          const boxes = boxedAt.get(pair) ?? []
          const boxBp = bpOf(boxes.map(({ visit }) => visit))
          const skipped = boxes.flatMap(box => box.steps)
          hideLengthOnly(hollowBp - boxBp)
          if (drawnAs === undefined) {
            hide(
              home,
              from,
              anchor.at,
              skipped,
              gapBp - boxBp,
              gapBp - hollowBp,
            )
          } else {
            absorbAround(drawnAs, from, anchor.at, skipped, gapBp - boxBp)
          }
          const left = Math.min(lastRef(before), firstRef(anchor)) + 1
          const right = Math.max(lastRef(before), firstRef(anchor))
          if (!skips.has(pair) && right > left) {
            for (const s of segmentsIn(left, right)) {
              const visit = bySegment.get(s) ?? home
              visit.largestSkipped = Math.max(
                visit.largestSkipped,
                refBp(left, right),
              )
            }
          }
        }
        const lowest = segmentOf[anchor.from]!
        const highest = segmentOf[anchor.to - 1]!
        for (let k = 0; k <= highest - lowest; k++) {
          const s = anchor.reversed ? highest - k : lowest + k
          const from = Math.max(anchor.from, segments[s]!.start)
          const to = Math.min(anchor.to, segments[s]!.end)
          const visit = bySegment.get(s)
          if (visit === undefined) {
            const at = anchor.reversed
              ? anchor.at + anchor.to - to
              : anchor.at + from - anchor.from
            absorb(home, at, at + to - from, refBp(from, to))
          } else {
            visit.walked += refBp(from, to)
            home = visit
          }
        }
      })

      run.drawn.forEach((detour, k) => {
        const own = (boxedAt.get(detour.pair) ?? []).map(({ visit }) => visit)
        const deletedBp = refBp(detour.left, detour.right)
        if (!detour.hollowOnly) {
          reportDetour(detour, run.detours[k]!, byPair.get(detour.pair)?.node)
        }
        if (own.length > 0) {
          lengthOnlyBranch(
            own,
            {
              label: `detour:${detour.left}:${detour.right}`,
              flipped: run.reversed,
            },
            {
              kind: kindOf(bpOf(own), deletedBp),
              insertedBp: bpOf(own),
              deletedBp,
              refStart: refPos(detour.left),
              refEnd: refPos(detour.right),
              site: siteOf(detour),
              ...segmentNamed('from', segmentOf[detour.left - 1]),
              ...segmentNamed('to', segmentOf[detour.right]),
            },
          )
        }
      })

      if (r === runs.length - 1) {
        const last = run.anchors.at(-1)!
        const left = run.reversed ? run.start : run.end
        const tailOpen = walk.opens[1]
        const tailNode =
          tailOpen === undefined ? undefined : reportOpen(tailOpen)
        const tailPlace = endPlace(lastRef(last), !run.reversed, run.reversed)
        if (tailOpen === undefined && walk.read[1] !== true) {
          stretch(
            tailPlace,
            endStep(last),
            walk.steps,
            walk.bp - endBp(last),
            left,
            undefined,
            'overhang',
          )
          if (walk.told[1] === true) {
            walkEnd(left, run.reversed, false)
          }
        } else if (tailOpen !== undefined && tailNode !== undefined) {
          openVisit(
            tailOpen,
            tailNode,
            run.reversed,
            endStep(last),
            walk.steps,
            walk.bp - endBp(last),
          )
        } else {
          if (tailOpen === undefined && walk.told[1] === true) {
            walkEnd(left, run.reversed, false)
          }
          const tailBoxBp =
            tailOpen === undefined
              ? endBoxes(tailPlace, endStep(last), walk.steps, left)
              : 0
          if (walk.steps > endStep(last)) {
            leave(walk.bp - endBp(last) - tailBoxBp)
          }
        }
      }
    })

    if (runs.length === 0) {
      const hollow = walk.lengthOnly(0, walk.steps)
      const loadedBp = walk.bp - bpOf(hollow)
      const boxes = boxVisits(hollowBoxes(hollow, threshold, true))
      const skipped = boxes.flatMap(box => box.steps)
      const loaded =
        loadedBp > 0
          ? ownVisit(
              branchNode(`off:${walk.index}:${loadedBp}`, loadedBp),
              loadedBp,
              false,
            )
          : undefined
      const holder = loaded ?? boxes[0]?.visit
      if (holder !== undefined) {
        absorbAround(holder, 0, walk.steps, skipped, loadedBp)
      }
      visits.push(
        ...inWalkOrder([
          ...boxes,
          ...(loaded === undefined
            ? []
            : [{ at: firstLoaded(0, hollow), visit: loaded }]),
        ]),
      )
    }

    const foldedSteps: FoldedStep[] = visits.flatMap((visit, step) => {
      const { node, length, walked, extra, clipped, original } = visit
      const { largestHidden, largestSkipped } = visit
      const insertedBp =
        original === undefined
          ? extra
          : Math.max(0, original + clipped - length)
      const skippedBp =
        original === undefined
          ? length - clipped - walked
          : Math.max(0, length - clipped - original)
      return insertedBp > 0 ||
        skippedBp > 0 ||
        clipped > 0 ||
        largestHidden > 0 ||
        largestSkipped > 0
        ? [
            {
              step,
              node,
              insertedBp,
              skippedBp,
              clippedBp: clipped,
              largestInsertedBp: largestHidden,
              largestSkippedBp: largestSkipped,
            },
          ]
        : []
    })
    const total = (pick: (step: FoldedStep) => number) =>
      foldedSteps.reduce((sum, step) => sum + pick(step), 0)
    return {
      walk,
      sequence: visits.map(v => stepText(v.node, v.reversed)),
      originalBp: walk.bp,
      foldedBp: visits.reduce((sum, v) => sum + v.length, 0),
      insertedBp: total(s => s.insertedBp),
      skippedBp: total(s => s.skippedBp),
      clippedBp: total(s => s.clippedBp),
      outerBp,
      lengthOnlyBp,
      steps: foldedSteps,
    }
  })

  const lengthGroupsOf = (tally: BranchTally) => {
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
  const clusterOf = (key: string) => {
    const tally = tallies.get(key)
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
            ...(tally.open ? {} : { groups: lengthGroupsOf(tally) }),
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
  const groups = new Map<string, number[]>()
  foldedWalks.forEach(({ walk, sequence, lengthOnlyBp }, w) => {
    const key = [
      sequence.join('\0'),
      lengthOnlyBp > 0 ? 'hides length only' : '',
      ...(marked.get(walk.index) ?? []),
    ].join('\n')
    const group = groups.get(key)
    if (group === undefined) {
      groups.set(key, [w])
    } else {
      group.push(w)
    }
  })
  const trackOfWalk = new Map<number, number>()
  const refHaplotypes = haplotypesIn([reference])
  const refFolded: FoldedTrack<T> = {
    ...refTrack,
    id: 0,
    name: refName,
    label: referenceLabel(refName, refHaplotypes),
    sequence: segments.map(segment => segment.name),
    freq: refTrack.freq ?? 1,
    haplotypes: refHaplotypes,
    sourceTrackID: refTrack.sourceTrackID ?? 0,
    names: [refName],
    variation: noVariation,
  }
  const haplotypeTracks = [...groups.values()].map((group, g) => {
    const held = group.map(w => foldedWalks[w]!)
    const first = held[0]!
    const id = g + 1
    for (const { walk } of held) {
      trackOfWalk.set(walk.index, id)
    }
    const freq = held.reduce((sum, { walk }) => sum + walk.freq, 0)
    const haplotypes = haplotypesIn(held.map(({ walk }) => walk.index))
    const names = held.map(({ walk }) => walk.name)
    const byHaplotype = new Map<
      string | number,
      WalkVariation & { name: string }
    >()
    for (const { walk, insertedBp, skippedBp, lengthOnlyBp } of held) {
      const key = haplotypeKey(tracks, walk.index)
      const seen = byHaplotype.get(key)
      byHaplotype.set(
        key,
        seen === undefined
          ? {
              name: tracks[walk.index]!.haplotype ?? walk.name,
              insertedBp,
              skippedBp,
              lengthOnlyBp,
              freq: walk.freq,
            }
          : {
              ...seen,
              insertedBp: seen.insertedBp + insertedBp,
              skippedBp: seen.skippedBp + skippedBp,
              lengthOnlyBp: seen.lengthOnlyBp + lengthOnlyBp,
              freq: Math.max(seen.freq, walk.freq),
            },
      )
    }
    const track: FoldedTrack<T> = {
      ...tracks[first.walk.index]!,
      id,
      name: first.walk.name,
      label: trackLabel(
        haplotypes,
        held.length === 1 ? names : [...byHaplotype.values()].map(h => h.name),
      ),
      sequence: first.sequence,
      freq,
      haplotypes,
      sourceTrackID: tracks[first.walk.index]!.sourceTrackID ?? id,
      names,
      variation: variationOf([...byHaplotype.values()]),
    }
    return track
  })
  const refLength = offsets.at(-1)!
  const refWalk: FoldedWalk = {
    name: refName,
    freq: refFolded.freq,
    track: 0,
    originalBp: refLength,
    foldedBp: refLength,
    insertedBp: 0,
    skippedBp: 0,
    clippedBp: 0,
    outerBp: 0,
    lengthOnlyBp: 0,
    steps: [],
  }
  const walkOfInput = new Map(
    foldedWalks.map(({ walk, sequence: _, ...amounts }) => {
      const folded: FoldedWalk = {
        name: walk.name,
        freq: walk.freq,
        track: trackOfWalk.get(walk.index) ?? 0,
        ...amounts,
      }
      return [walk.index, folded]
    }),
  )
  const copiesOf = (key: string) => {
    const walked = [...(repeats.get(key) ?? [])]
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
  const branchList = [...branches].map(([key, draft]) => {
    const clustered = clusterOf(key)
    if (clustered !== undefined) {
      for (const name of draft.nodes) {
        const node = foldedNodes.get(name)
        if (node !== undefined) {
          node.cluster = clustered.cluster
        }
      }
    }
    const branch: Branch = {
      ...draft,
      haplotypes: haplotypesIn(carriers.get(key) ?? []),
      ...clustered,
      ...copiesOf(key),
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
  const result: Folded<T> = {
    folded: true,
    threshold,
    haplotypes: haplotypesOf(tracks),
    nodes: [...foldedNodes.values()].map(node => {
      const replaced = replacedBy.get(node.name)
      const { refStart: _, refEnd: __, site: ___, ...unsited } = node
      const placed = unplaced.has(node.name) ? unsited : node
      return replaced === undefined || unlike.has(node.name)
        ? placed
        : { ...placed, replaces: replaced }
    }),
    tracks: [refFolded, ...haplotypeTracks],
    members: Object.fromEntries(
      [...members].map(([name, held]) => [name, [...held]]),
    ),
    branches: branchList.sort(
      (a, b) => a.refStart - b.refStart || a.refEnd - b.refEnd,
    ),
    walks: tracks.map((_, index) => walkOfInput.get(index) ?? refWalk),
  }
  return result
}

function stepsWindow<T extends InputTrack>(
  nodes: InputNode[],
  tracks: T[],
  reference: number,
) {
  const refSequence = tracks[reference]?.sequence ?? []
  const refNames = refSequence.map(nodeName)
  const known = new Map(
    nodes.map(n => [
      n.name,
      {
        length: lengthOfNode(n),
        ref: -1,
        reversed: false,
        lengthOnly: n.lengthOnly === true,
      },
    ]),
  )
  refSequence.forEach((step, ref) => {
    const node = known.get(refNames[ref]!)
    if (node !== undefined) {
      node.ref = ref
      node.reversed = step.charCodeAt(0) === 45
    }
  })
  const missing: string[] = []
  const walks = tracks.flatMap((track, index) => {
    const anchors: Anchor[] = []
    const lengthOnly: LengthOnlyStep[] = []
    let bp = 0
    track.sequence.forEach((step, at) => {
      const name = nodeName(step)
      const node = known.get(name)
      if (node === undefined) {
        if (missing.length === 0) {
          missing.push(
            `${trackName(track, index)} steps node ${name}, which is not among the nodes`,
          )
        }
      } else {
        if (node.ref >= 0 && index !== reference) {
          const ref = node.ref
          const reversed = (step.charCodeAt(0) === 45) !== node.reversed
          const last = anchors.at(-1)
          const continues =
            last?.reversed === reversed &&
            endStep(last) === at &&
            (reversed ? ref === last.from - 1 : ref === last.to)
          if (continues && reversed) {
            last.from = ref
          } else if (continues) {
            last.to = ref + 1
          } else {
            anchors.push({ from: ref, to: ref + 1, reversed, at, bp })
          }
        } else if (node.lengthOnly && node.ref < 0) {
          lengthOnly.push({
            at,
            name,
            reversed: step.charCodeAt(0) === 45,
            length: node.length,
          })
        }
        bp += node.length
      }
    })
    const walk: CoreWalk = {
      index,
      row: index,
      name: trackName(track, index),
      freq: track.freq ?? 1,
      anchors,
      steps: track.sequence.length,
      bp,
      hold: (from, to) => track.sequence.slice(from, to).map(nodeName),
      lengthOnly: (from, to) => stepsBetween(lengthOnly, from, to),
    }
    return index === reference ? [] : [walk]
  })
  const window: FoldWindow<T> = {
    tracks,
    reference,
    refNames,
    refLengths: refNames.map(name => known.get(name)?.length ?? 0),
    refBase: tracks[reference]?.indexOfFirstBase ?? 0,
    walks,
    taken: name => known.has(name),
  }
  return { window, missing: missing[0] }
}

export function foldGraph<N extends InputNode, T extends InputTrack>(
  nodes: N[],
  tracks: T[],
  options: FoldOptions = {},
) {
  const {
    threshold = 50,
    cluster = false,
    reference = 0,
    referenceRevisits,
    inversions = 'walk',
    ends,
    openSites,
  } = options
  const { window, missing } = stepsWindow(nodes, tracks, reference)
  const reason =
    window.refNames.length === 0
      ? `there is no reference walk at track ${reference}`
      : (missing ??
        whyEndsUnreadable(ends, tracks.length, row =>
          trackName(tracks[row]!, row),
        ) ??
        whyRefused(
          threshold,
          referenceRevisits,
          window.refNames.length - new Set(window.refNames).size,
        ))
  return reason === undefined
    ? foldWindow(
        window,
        threshold,
        cluster,
        inversions === 'box',
        ends,
        openSites,
      )
    : unfolded(nodes, tracks, threshold, reason)
}
