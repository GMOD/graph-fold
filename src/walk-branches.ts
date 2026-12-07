import { kindOf } from './branches.ts'
import { alleleKey } from './cluster.ts'
import { lengthOnlyBranch } from './outside-runs.ts'
import { bpOf } from './steps.ts'
import { ownVisit } from './visits.ts'

import type { Allele } from './cluster.ts'
import type { Fold } from './fold-window.ts'
import type { BoxedVisit } from './outside-runs.ts'
import type { ChainedRun, DrawnRun, OpenEnd } from './prepare-walks.ts'
import type { Visit, WalkScope } from './visits.ts'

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

export function reportDetour(
  { frame, backbone, branches, isOpen }: Fold,
  { walk }: WalkScope,
  drawnSite: Allele,
  original: Allele,
  node?: string,
) {
  const { refPos, refBp, siteOf } = frame
  const key = `detour:${alleleKey(drawnSite)}`
  const deletedBp = refBp(drawnSite.left, drawnSite.right)
  if (node !== undefined) {
    branches.listNode(key, node)
  }
  branches.carry(key, walk, () => ({
    kind: kindOf(drawnSite.inserted, deletedBp),
    form: 'detour',
    insertedBp: drawnSite.inserted,
    deletedBp,
    refStart: refPos(drawnSite.left),
    refEnd: refPos(drawnSite.right),
    site: siteOf(drawnSite),
    nodes: node === undefined ? [] : [node],
    from: backbone.segmentNameAt(drawnSite.left - 1),
    to: backbone.segmentNameAt(drawnSite.right),
  }))
  branches.tallyAllele(key, walk, isOpen(drawnSite), alleleKey(original), {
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
  const { refNames, refPos, siteOf, refNameAt } = frame
  const drawnSite = leaderOf.get(alleleKey(open.site)) ?? open.site
  const inserted = drawnSite.inserted
  const deletedBp = open.replaced
  const at = refPos(open.boundary)
  const key = `open:${alleleKey(drawnSite)}`
  const inside = refNameAt(open.outsideLeft ? open.boundary : open.boundary - 1)
  const node =
    inserted > 0
      ? nodes.branchNode(
          `open:${inside}:${open.outsideLeft ? 'left' : 'right'}:${inserted}:${open.beyond}`,
          inserted,
        )
      : undefined
  if (node !== undefined && open.emitted) {
    nodes.replaces(node, Math.min(at, open.beyond), Math.max(at, open.beyond))
    nodes.folded.get(node)!.site = siteOf(drawnSite)
  }
  const span = open.outsideLeft
    ? { refStart: refPos(0), refEnd: at }
    : { refStart: at, refEnd: refPos(refNames.length) }
  if (open.emitted) {
    branches.carry(key, walk, () => ({
      kind: kindOf(inserted, deletedBp),
      form: 'departure',
      insertedBp: inserted,
      deletedBp,
      ...(deletedBp > 0 ? span : { refStart: at, refEnd: at }),
      nodes: node === undefined ? [] : [node],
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
  }
  return open.emitted ? node : undefined
}

export function openVisit(
  { nodes }: Fold,
  { visits, absorb }: WalkScope,
  open: OpenEnd,
  node: string,
  reversed: boolean,
  from: number,
  to: number,
  bp: number,
) {
  const visit = ownVisit(node, nodes.folded.get(node)!.sequenceLength, reversed)
  absorb(visit, from, to, bp)
  visit.clipped = Math.max(0, open.own - bp)
  visits.push(visit)
}

export function walkEnd(
  { frame, threshold, branches }: Fold,
  { walk, mostlyReversed }: WalkScope,
  boundary: number,
  leftward: boolean,
  starts: boolean,
) {
  const unwalked = frame.unwalkedPast(boundary, leftward)
  if (unwalked >= threshold && leftward === (starts !== mostlyReversed)) {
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

export function reportRepeats(
  { frame, threshold, boxed, backbone, nodes, branches }: Fold,
  { walk, passes }: WalkScope,
) {
  const { segments, segmentNames } = backbone
  for (const stretch of stretchesOf(
    passes.map(p => (p.total > 1 ? `${p.total}:${p.against}` : undefined)),
  )) {
    const from = segments[stretch.from]!.start
    const to = segments[stretch.to - 1]!.end
    const walked = passes[stretch.from]!
    const names = segmentNames(from, to)
    const key = `repeat:${from}:${to}:${walked.against > 0}`
    if (frame.refBp(from, to) >= threshold) {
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
}

export function reportUnwalked(fold: Fold, scope: WalkScope) {
  const { frame, threshold, backbone } = fold
  const { walk, passes } = scope
  const { runs } = walk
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
    const left = backbone.segments[stretch.from]!.start
    const right = backbone.segments[stretch.to - 1]!.end
    const site = { left, right, inserted: 0 }
    if (
      frame.refBp(left, right) >= threshold &&
      junctions.has(left) &&
      junctions.has(right) &&
      jumped.every(detour => detour.right <= left || detour.left >= right)
    ) {
      reportDetour(fold, scope, site, site)
    }
  }
}

export function reportOutOfOrder(
  { frame, backbone, branches }: Fold,
  { walk, passes, against }: WalkScope,
  run: ChainedRun,
  entered: number,
  reached: number,
) {
  const from = Math.min(entered, reached)
  const to = Math.max(entered, reached)
  if (backbone.segmentsIn(from, to).every(s => passes[s]!.total < 2)) {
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
}

export function reportInversion(
  { frame, threshold, boxed, backbone, nodes, branches }: Fold,
  { walk, passes, against }: WalkScope,
  run: ChainedRun,
  r: number,
  pieces: { from: number; to: number }[],
) {
  const { runs } = walk
  const { segments, segmentNameAt, segmentNames, segmentsIn } = backbone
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
    branches.carry(`inversion:${start}:${end}:${open}`, walk, () => ({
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
      ...(open ? { open } : {}),
    }))
  }
}

export function reportRunDetours(
  fold: Fold,
  scope: WalkScope,
  run: DrawnRun,
  boxedAt: Map<number, BoxedVisit[]>,
  byPair: Map<number, Visit>,
) {
  const { refPos, refBp, siteOf } = fold.frame
  const { segmentOf, segmentNamed } = fold.backbone
  run.drawn.forEach((detour, k) => {
    const own = (boxedAt.get(detour.pair) ?? []).map(({ visit }) => visit)
    const deletedBp = refBp(detour.left, detour.right)
    if (!detour.hollowOnly) {
      reportDetour(
        fold,
        scope,
        detour,
        run.detours[k]!,
        byPair.get(detour.pair)?.node,
      )
    }
    if (own.length > 0) {
      lengthOnlyBranch(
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
          ...segmentNamed('from', segmentOf[detour.left - 1]),
          ...segmentNamed('to', segmentOf[detour.right]),
        },
      )
    }
  })
}
