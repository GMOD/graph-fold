import { kindOf } from './branches.ts'
import { endStep } from './chain.ts'
import { alleleKey } from './cluster.ts'
import { lengthOnlyGroups } from './length-only.ts'
import { entryOf, exitOf } from './prepare-walks.ts'
import { countWhile, overlapCounter } from './search.ts'
import { bpOf } from './steps.ts'

import type { BranchDraft, Passes } from './branches.ts'
import type { Allele } from './cluster.ts'
import type { Fold } from './fold-window.ts'
import type { Place } from './outside-runs.ts'
import type { DrawnRun, OpenEnd, PlacedRun, Side } from './prepare-walks.ts'
import type { LengthOnlyVisit, Visit, WalkScope } from './visits.ts'

function segmentSpans(keys: (string | undefined)[]) {
  const spans: { from: number; to: number }[] = []
  keys.forEach((key, s) => {
    if (key !== undefined) {
      const last = spans.at(-1)
      if (last?.to === s && keys[s - 1] === key) {
        last.to = s + 1
      } else {
        spans.push({ from: s, to: s + 1 })
      }
    }
  })
  return spans
}

export function reportDetour(
  { frame, backbone, branches, isOpen }: Fold,
  { walk }: WalkScope,
  {
    drawn,
    original,
    node,
  }: { drawn: Allele; original: Allele; node?: string | undefined },
) {
  const { refPos, refBp, siteOf } = frame
  const key = `detour:${alleleKey(drawn)}`
  const deletedBp = refBp(drawn.left, drawn.right)
  if (node !== undefined) {
    branches.listNode(key, node)
  }
  branches.carry(key, walk, () => ({
    kind: kindOf(drawn.inserted, deletedBp),
    form: 'detour',
    insertedBp: drawn.inserted,
    deletedBp,
    refStart: refPos(drawn.left),
    refEnd: refPos(drawn.right),
    site: siteOf(drawn),
    nodes: node === undefined ? [] : [node],
    from: backbone.segmentNameAt(drawn.left - 1),
    to: backbone.segmentNameAt(drawn.right),
  }))
  branches.tallyAllele(key, walk, isOpen(drawn), alleleKey(original), {
    refStart: refPos(original.left),
    refEnd: refPos(original.right),
    insertedBp: original.inserted,
    deletedBp: refBp(original.left, original.right),
  })
}

export function reportOpen(
  { frame, backbone, nodes, branches, isOpen, leaderOf }: Fold,
  { walk }: WalkScope,
  open: OpenEnd,
) {
  if (!open.emitted) {
    return undefined
  }
  const { refNames, refPos, siteOf, refNameAt } = frame
  const drawnSite = leaderOf.get(alleleKey(open.site)) ?? open.site
  const inserted = drawnSite.inserted
  const deletedBp = open.replaced
  const at = refPos(open.boundary)
  const key = `open:${alleleKey(drawnSite)}`
  const inside = refNameAt(open.outsideLeft ? open.boundary : open.boundary - 1)
  // of 0 bp where the departure's own bp are under the threshold, so the walk
  // still steps a node where it leaves the window
  const node = nodes.branchNode(
    `open:${inside}:${open.outsideLeft ? 'left' : 'right'}:${inserted}:${open.beyond}`,
    inserted,
  )
  nodes.replaces(node, Math.min(at, open.beyond), Math.max(at, open.beyond))
  nodes.placeSite(node, siteOf(drawnSite))
  const span = open.outsideLeft
    ? { refStart: refPos(0), refEnd: at }
    : { refStart: at, refEnd: refPos(refNames.length) }
  branches.carry(key, walk, () => ({
    kind: kindOf(inserted, deletedBp),
    form: 'departure',
    insertedBp: inserted,
    deletedBp,
    ...(deletedBp > 0 ? span : { refStart: at, refEnd: at }),
    nodes: [node],
    site: siteOf(drawnSite),
    ...(open.outsideLeft
      ? { to: backbone.segmentNameAt(open.boundary) }
      : { from: backbone.segmentNameAt(open.boundary - 1) }),
    open: true,
    beyond: open.beyond,
  }))
  branches.tallyAllele(key, walk, isOpen(drawnSite), alleleKey(open.site), {
    ...(open.replaced > 0 ? span : { refStart: at, refEnd: at }),
    insertedBp: open.site.inserted,
    deletedBp: open.replaced,
  })
  return node
}

export function reportWalkEnd(
  { frame, threshold, branches }: Fold,
  { walk }: WalkScope,
  run: PlacedRun,
  side: Side,
) {
  const boundary = side === 'lead' ? entryOf(run) : exitOf(run)
  const leftward = (side === 'lead') !== run.reversed
  const unwalked = frame.unwalkedPast(boundary, leftward)
  if (
    unwalked >= threshold &&
    leftward === ((side === 'lead') !== walk.mostlyReversed)
  ) {
    branches.carry(`end:${boundary}:${leftward}`, walk, () => ({
      kind: 'other',
      form: 'walk-end',
      insertedBp: 0,
      deletedBp: 0,
      refStart: frame.refPos(boundary),
      refEnd: frame.refPos(boundary),
      nodes: [],
    }))
  }
}

// Where a walk goes on past the read from an end of its piece on the other
// strand. One breakpoint alone does not say which side of it is the inverted
// one, so walks that read either side of it share the branch
export function reportStrandSwitch(
  { frame, branches }: Fold,
  { walk }: WalkScope,
  run: PlacedRun,
  side: Side,
) {
  const boundary = side === 'lead' ? entryOf(run) : exitOf(run)
  branches.carry(`switch:${boundary}`, walk, () => ({
    kind: 'other',
    form: 'strand-switch',
    insertedBp: 0,
    deletedBp: 0,
    refStart: frame.refPos(boundary),
    refEnd: frame.refPos(boundary),
    nodes: [],
  }))
}

export function reportOutsideRun(
  { frame, branches, isOpen }: Fold,
  { walk }: WalkScope,
  {
    node,
    form,
    insertedBp,
    boundary,
    allele,
  }: {
    node: string
    form: 'overhang' | 'junction'
    insertedBp: number
    boundary: number
    allele?: Allele | undefined
  },
) {
  const key = `${form}:${node}`
  branches.carry(key, walk, () => ({
    kind: 'other',
    form,
    insertedBp,
    deletedBp: 0,
    refStart: frame.refPos(boundary),
    refEnd: frame.refPos(boundary),
    nodes: [node],
  }))
  if (allele !== undefined) {
    branches.tallyAllele(key, walk, isOpen(allele), alleleKey(allele), {
      refStart: frame.refPos(boundary),
      refEnd: frame.refPos(boundary),
      insertedBp: allele.inserted,
      deletedBp: 0,
    })
  }
}

function reportLengthOnly(
  { branches }: Fold,
  { walk }: WalkScope,
  visited: Visit[],
  place: Place,
  draft: Omit<BranchDraft, 'nodes' | 'form'>,
) {
  const nodes = visited.map(visit => visit.node)
  const along = place.flipped ? [...nodes].reverse() : nodes
  branches.carry(
    `length-only:${place.label}:${along.join('\0')}`,
    walk,
    () => ({
      ...draft,
      form: 'length-only',
      nodes: along,
    }),
  )
}

export function reportLengthOnlyAt(
  fold: Fold,
  scope: WalkScope,
  visited: Visit[],
  place: Place,
  boundary: number,
) {
  reportLengthOnly(fold, scope, visited, place, {
    kind: 'other',
    insertedBp: bpOf(visited),
    deletedBp: 0,
    refStart: fold.frame.refPos(boundary),
    refEnd: fold.frame.refPos(boundary),
  })
}

export function repeatSpans(
  { frame, threshold, backbone }: Fold,
  passes: Passes[],
) {
  const { segments } = backbone
  if (!passes.some(p => p.total > 1)) {
    return []
  }
  return segmentSpans(
    passes.map(p => (p.total > 1 ? `${p.total}:${p.against}` : undefined)),
  ).flatMap(span => {
    const from = segments[span.from]!.start
    const to = segments[span.to - 1]!.end
    return frame.refBp(from, to) >= threshold
      ? [{ from, to, walked: passes[span.from]! }]
      : []
  })
}

export function reportRepeats(
  { frame, boxed, backbone, nodes, branches }: Fold,
  { walk, repeats }: WalkScope,
) {
  for (const { from, to, walked } of repeats) {
    const names = backbone.segmentNames(from, to)
    const key = `repeat:${from}:${to}:${walked.against > 0}`
    branches.countRepeat(key, walk, walked)
    branches.carry(key, walk, () => ({
      kind: 'other',
      form: 'repeat',
      insertedBp: 0,
      deletedBp: 0,
      refStart: frame.refPos(from),
      refEnd: frame.refPos(to),
      nodes:
        boxed && walked.against > 0
          ? [...names, ...names.map(nodes.invertedCopy)]
          : names,
    }))
  }
}

export function reportUnwalked(fold: Fold, scope: WalkScope) {
  const { frame, threshold, backbone } = fold
  const { walk, passes } = scope
  const { runs } = walk
  const junctions = new Set(
    runs.flatMap((run, r) => [
      ...(r > 0 ? [entryOf(run)] : []),
      ...(r < runs.length - 1 ? [exitOf(run)] : []),
    ]),
  )
  if (junctions.size === 0) {
    return
  }
  // the ends of the runs a walk crosses between through length-only steps
  // of the threshold or more, which it draws as a node: what the walk holds
  // there is not known, so the reference left unwalked beside them is no
  // deletion
  const unread = new Set(
    runs.slice(1).flatMap((run, r) => {
      const before = runs[r]!
      const steps = walk.lengthOnly(
        endStep(before.anchors.at(-1)!),
        run.anchors[0]!.at,
      )
      return lengthOnlyGroups(steps, threshold, { keepShort: false }).length > 0
        ? [exitOf(before), entryOf(run)]
        : []
    }),
  )
  const jumped = runs.flatMap(run =>
    run.drawn.filter(detour => detour.right > detour.left),
  )
  const jumpedIn = overlapCounter(
    jumped.map(detour => detour.left),
    jumped.map(detour => detour.right),
  )
  for (const span of segmentSpans(
    passes.map(p => (p.total === 0 ? 'unwalked' : undefined)),
  )) {
    const left = backbone.segments[span.from]!.start
    const right = backbone.segments[span.to - 1]!.end
    const site = { left, right, inserted: 0 }
    if (
      frame.refBp(left, right) >= threshold &&
      junctions.has(left) &&
      junctions.has(right) &&
      !unread.has(left) &&
      !unread.has(right) &&
      jumpedIn(left, right) === 0
    ) {
      reportDetour(fold, scope, { drawn: site, original: site })
    }
  }
}

function outOfOrderSpan(
  { backbone }: Fold,
  { passes }: WalkScope,
  before: PlacedRun,
  run: PlacedRun,
) {
  const entered = entryOf(run)
  const reached = exitOf(before)
  const from = Math.min(entered, reached)
  const to = Math.max(entered, reached)
  return before.reversed === run.reversed &&
    backbone.segmentsIn(from, to).every(s => passes[s]!.total < 2)
    ? { from, to }
    : undefined
}

function carryOutOfOrder(
  { frame, backbone, branches }: Fold,
  { walk, against }: WalkScope,
  run: PlacedRun,
  { from, to }: { from: number; to: number },
) {
  branches.carry(`back:${from}:${to}:${against(run)}`, walk, () => ({
    kind: 'other',
    form: 'out-of-order',
    insertedBp: 0,
    deletedBp: 0,
    refStart: frame.refPos(from),
    refEnd: frame.refPos(to),
    nodes: backbone.segmentNames(from, to),
  }))
}

export function reportOutOfOrder(
  fold: Fold,
  scope: WalkScope,
  before: PlacedRun,
  run: PlacedRun,
) {
  const span = outOfOrderSpan(fold, scope, before, run)
  if (span !== undefined) {
    carryOutOfOrder(fold, scope, run, span)
  }
}

// a jump the walk takes over reference it reads in another run, under the
// threshold, takes that reference out of order: where the out-of-order
// branches between its runs do not hold it, one of its own reports it
export function reportMoved(fold: Fold, scope: WalkScope) {
  const { runs } = scope.walk
  const spans = runs.flatMap((run, r) => {
    const span =
      r > 0 ? outOfOrderSpan(fold, scope, runs[r - 1]!, run) : undefined
    return span === undefined ? [] : [span]
  })
  // the spans as stretches apart, those that meet as one, along the reference
  const stretches: { from: number; to: number }[] = []
  for (const { from, to } of spans.sort((a, b) => a.from - b.from)) {
    const last = stretches.at(-1)
    if (last !== undefined && from <= last.to) {
      last.to = Math.max(last.to, to)
    } else {
      stretches.push({ from, to })
    }
  }
  const held = (left: number, right: number) => {
    const started = countWhile(
      stretches.length,
      k => stretches[k]!.from <= left,
    )
    const stretch = stretches[started - 1]
    return stretch !== undefined && stretch.to >= right
  }
  for (const run of runs) {
    for (const { left, right, moved } of run.drawn) {
      if (moved === true && !held(left, right)) {
        carryOutOfOrder(fold, scope, run, { from: left, to: right })
      }
    }
  }
}

export interface InvertedSpan {
  start: number
  end: number
}

export function invertedSpan(
  { threshold, backbone }: Fold,
  { passes, against }: WalkScope,
  run: PlacedRun,
  pieces: { from: number; to: number }[],
) {
  const { segments, segmentsIn } = backbone
  const passed = pieces.flatMap(({ from, to }) => segmentsIn(from, to))
  const alone = passed.filter(s => passes[s]!.total === 1)
  const whole = alone.length === passed.length
  const aloneBp = alone.reduce((bp, s) => bp + segments[s]!.length, 0)
  return against(run) && (whole || aloneBp >= threshold)
    ? {
        start: whole ? run.start : (segments[alone[0] ?? 0]?.start ?? 0),
        end: whole ? run.end : (segments[alone.at(-1) ?? 0]?.end ?? 0),
      }
    : undefined
}

export function reportInversion(
  { frame, boxed, backbone, nodes, branches }: Fold,
  { walk }: WalkScope,
  r: number,
  inverted: InvertedSpan | undefined,
) {
  const { runs, lead, tail } = walk
  const { segmentNameAt, segmentNames } = backbone
  if (inverted !== undefined) {
    const { start, end } = inverted
    const { anchors } = runs[r]!
    // reference read past an end of the run counts though the fold dropped it
    const unread =
      (walk.anchors[0]!.at === anchors[0]!.at && !lead.nowhere) ||
      (endStep(walk.anchors.at(-1)!) === endStep(anchors.at(-1)!) &&
        !tail.nowhere)
    const short =
      (r === 0 && !lead.nowhere) ||
      (r === runs.length - 1 && !tail.nowhere) ||
      (r === 1 && lead.shortRun) ||
      (r === runs.length - 2 && tail.shortRun)
    const key = `inversion:${start}:${end}`
    branches.readInversion(
      key,
      walk,
      walk.turned ? 'closed' : unread ? 'unread' : short ? 'short' : 'closed',
    )
    branches.carry(key, walk, () => ({
      kind: 'inversion',
      form: 'inversion',
      insertedBp: 0,
      deletedBp: 0,
      refStart: frame.refPos(start),
      refEnd: frame.refPos(end),
      nodes: boxed
        ? segmentNames(start, end).map(nodes.invertedCopy)
        : segmentNames(start, end),
      ...(start > 0 ? { from: segmentNameAt(start - 1) } : {}),
      ...(end < frame.refNames.length ? { to: segmentNameAt(end) } : {}),
    }))
  }
}

export function reportRunDetours(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  {
    lengthOnlyAt,
    byPair,
  }: {
    lengthOnlyAt: Map<number, LengthOnlyVisit[]>
    byPair: Map<number, Visit>
  },
) {
  const { refPos, refBp, siteOf } = fold.frame
  const { segmentNameAt } = fold.backbone
  for (const detour of run.drawn) {
    const own = (lengthOnlyAt.get(detour.pair) ?? []).map(({ visit }) => visit)
    const deletedBp = refBp(detour.left, detour.right)
    if (detour.isAllele) {
      reportDetour(fold, scope, {
        drawn: detour,
        original: detour.original,
        node: byPair.get(detour.pair)?.node,
      })
    }
    if (own.length > 0) {
      reportLengthOnly(
        fold,
        scope,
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
          from: segmentNameAt(detour.left - 1),
          to: segmentNameAt(detour.right),
        },
      )
    }
  }
}
