import { firstLoaded, hollowBoxes, readsBackward } from './length-only.ts'
import { bpOf, stepText } from './steps.ts'
import { ownVisit } from './visits.ts'

import type { BranchDraft } from './branches.ts'
import type { Allele } from './cluster.ts'
import type { Fold } from './fold-state.ts'
import type { HollowBox } from './length-only.ts'
import type { ReferenceFrame } from './reference.ts'
import type { Visit, WalkScope } from './visits.ts'

export interface Place {
  label: string
  flipped: boolean
}

export function endPlace(
  { refNameAt }: ReferenceFrame,
  ref: number,
  right: boolean,
  reversed: boolean,
) {
  const place: Place = {
    label: `${right ? 'tail' : 'lead'}:${refNameAt(ref)}`,
    flipped: reversed,
  }
  return place
}

export function joinPlace(
  { refNameAt }: ReferenceFrame,
  from: number,
  fromReversed: boolean,
  to: number,
  toReversed: boolean,
) {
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
  const place: Place = { label: `join:${a}:${b}`, flipped }
  return place
}

export function boxVisits(
  { frame, nodes }: Fold,
  { absorb }: WalkScope,
  boxes: HollowBox[],
  at?: Allele,
) {
  return boxes.map(({ steps, bp }) => {
    const first = steps[0]!
    const flipped = readsBackward(steps)
    const node = nodes.branchNode(
      steps.length === 1
        ? first.name
        : nodes.joinedName(flipped ? [...steps].reverse() : steps),
      bp,
      at,
      true,
    )
    if (at !== undefined) {
      nodes.replaces(node, frame.refPos(at.left), frame.refPos(at.right))
    }
    const visit = ownVisit(node, bp, flipped)
    for (const step of steps) {
      absorb(visit, step.at, step.at + 1, step.length)
    }
    return { at: first.at, visit, steps: steps.map(step => step.at) }
  })
}

export type BoxedVisit = ReturnType<typeof boxVisits>[number]

export function inWalkOrder(placed: { at: number; visit: Visit }[]) {
  return [...placed].sort((a, b) => a.at - b.at).map(({ visit }) => visit)
}

export function lengthOnlyBranch(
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
      nodes,
    }),
  )
}

export function endBoxes(
  fold: Fold,
  scope: WalkScope,
  place: Place,
  from: number,
  to: number,
  boundary: number,
) {
  const { refPos } = fold.frame
  const boxes = boxVisits(
    fold,
    scope,
    hollowBoxes(scope.walk.lengthOnly(from, to), fold.threshold, true),
  )
  const own = boxes.map(({ visit }) => visit)
  scope.visits.push(...own)
  if (own.length > 0) {
    lengthOnlyBranch(fold, scope, own, place, {
      kind: 'other',
      insertedBp: bpOf(own),
      deletedBp: 0,
      refStart: refPos(boundary),
      refEnd: refPos(boundary),
    })
  }
  return bpOf(own)
}

export function stretch(
  fold: Fold,
  scope: WalkScope,
  place: Place,
  from: number,
  to: number,
  bp: number,
  boundary: number,
  fallback: Visit | undefined,
  form: 'overhang' | 'junction',
) {
  const { frame, threshold, nodes, branches } = fold
  const { walk, visits, absorbAround, hide, hideLengthOnly } = scope
  const hollow = walk.lengthOnly(from, to)
  const loadedBp = bp - bpOf(hollow)
  const boxes = boxVisits(
    fold,
    scope,
    hollowBoxes(hollow, threshold, fallback === undefined),
  )
  const own = boxes.map(({ visit }) => visit)
  const boxBp = bpOf(own)
  const skipped = boxes.flatMap(box => box.steps)
  const node =
    loadedBp >= threshold || (fallback === undefined && loadedBp > 0)
      ? nodes.branchNode(`${place.label}:${loadedBp}`, loadedBp)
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
    branches.carry(node, walk, () => ({
      kind: 'other',
      form,
      insertedBp: loadedBp,
      deletedBp: 0,
      refStart: frame.refPos(boundary),
      refEnd: frame.refPos(boundary),
      nodes: [node],
    }))
  }
  if (own.length > 0) {
    lengthOnlyBranch(fold, scope, own, place, {
      kind: 'other',
      insertedBp: boxBp,
      deletedBp: 0,
      refStart: frame.refPos(boundary),
      refEnd: frame.refPos(boundary),
    })
  }
}
