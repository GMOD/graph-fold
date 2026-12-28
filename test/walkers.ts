import { nodeName } from './helpers.ts'

import type { FoldResult, InputNode, InputTrack } from '../src/index.ts'

// the bp of `spans`, each counted once
function unionBp(spans: [number, number][]) {
  let bp = 0
  let reached = Number.NEGATIVE_INFINITY
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const start = Math.max(from, reached)
    if (to > start) {
      bp += to - start
      reached = to
    }
  }
  return bp
}

// each walk among the walkers of a folded reference node that does not read
// it, each that reads it and is not, and each that lists it in `passedNodes`
// the other way than its input reads it, all from the input alone. A walk reads
// a node of 1 bp or more where its input reads 1 bp or more of the node's
// reference, against the reference where more of those bp are read reverse
// complemented than along it, each counted once; and a zero-length node where
// its input steps one of the node's own reference nodes, against the
// reference where every such step is reversed. A node's own reference nodes
// run from the first of its `members` to the first of the next backbone
// node's. A walk is among a node's walkers where it is on a step of its track
// on the node, or on the node's inverted copy, reading some of it, length -
// skippedBp - clippedBp + passedBp above 0, or where it lists the node in
// `passedNodes`
export function walkersWrong(
  fold: FoldResult,
  {
    nodes,
    tracks,
    reference,
  }: { nodes: InputNode[]; tracks: InputTrack[]; reference: number },
) {
  const wrong: string[] = []
  if (fold.folded) {
    const length = new Map(
      nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
    )
    const refSteps = tracks[reference]?.sequence ?? []
    const refOrder = refSteps.map(nodeName)
    const refIndex = new Map(refOrder.map((name, i) => [name, i]))
    const refReversed = new Map(
      refSteps.map(step => [nodeName(step), step.startsWith('-')]),
    )
    const span = new Map<string, [number, number]>()
    let at = tracks[reference]?.indexOfFirstBase ?? 0
    for (const name of refOrder) {
      const bp = length.get(name) ?? 0
      span.set(name, [at, at + bp])
      at += bp
    }
    const backbone = fold.tracks[fold.walks[reference]!.track]!.sequence
    const firstOwn = (name: string | undefined) =>
      name === undefined
        ? refOrder.length
        : refIndex.get(fold.members[name]![0]!)!
    const own = new Map(
      backbone.map((name, k) => [
        name,
        new Set(refOrder.slice(firstOwn(name), firstOwn(backbone[k + 1]))),
      ]),
    )
    const foldedLength = new Map(
      fold.nodes.map(node => [node.name, node.sequenceLength]),
    )
    const names = new Set(fold.nodes.map(node => node.name))
    const copyOf = new Map(
      fold.nodes.flatMap(node =>
        node.invertedOf === undefined ? [] : [[node.name, node.invertedOf]],
      ),
    )
    const placed = fold.nodes.filter(
      node =>
        node.kind === 'reference' &&
        node.refStart !== undefined &&
        node.invertedOf === undefined,
    )
    fold.walks.forEach((walk, w) => {
      if (w !== reference) {
        const steps = new Map(walk.steps.map(step => [step.step, step]))
        const walkers = new Set<string>()
        fold.tracks[walk.track]!.sequence.forEach((text, s) => {
          const name = names.has(text) ? text : nodeName(text)
          const step = steps.get(s)
          if (
            (foldedLength.get(name) ?? 0) -
              (step?.skippedBp ?? 0) -
              (step?.clippedBp ?? 0) +
              (step?.passedBp ?? 0) >
            0
          ) {
            walkers.add(copyOf.get(name) ?? name)
          }
        })
        const listed = new Map<string, boolean | undefined>()
        for (const { node, reversed } of walk.passedNodes ?? []) {
          walkers.add(node)
          listed.set(node, reversed)
        }
        const input = tracks[w]!.sequence.map(step => ({
          name: nodeName(step),
          reversed: step.startsWith('-') !== refReversed.get(nodeName(step)),
        }))
        for (const node of placed) {
          const start = node.refStart!
          const end = start + node.sequenceLength
          let reads: boolean
          let against: boolean
          if (node.sequenceLength === 0) {
            const on = input.filter(({ name }) => own.get(node.name)!.has(name))
            reads = on.length > 0
            against = on.every(step => step.reversed)
          } else {
            const bp = (reversed: boolean) =>
              unionBp(
                input.flatMap(step => {
                  const [from, to] = span.get(step.name) ?? [end, end]
                  return step.reversed === reversed && from < end && start < to
                    ? [[Math.max(from, start), Math.min(to, end)]]
                    : []
                }),
              )
            const along = bp(false)
            const reverse = bp(true)
            reads = along + reverse > 0
            against = reverse > along
          }
          if (reads !== walkers.has(node.name)) {
            wrong.push(
              reads
                ? `${walk.name} reads ${node.name} and is not among its walkers`
                : `${walk.name} reads none of ${node.name} and is among its walkers`,
            )
          } else if (
            listed.has(node.name) &&
            listed.get(node.name) !== against
          ) {
            wrong.push(
              `${walk.name} reads ${node.name} ${against ? 'against' : 'along'} the reference and lists it the other way`,
            )
          }
        }
      }
    })
  }
  return wrong
}
