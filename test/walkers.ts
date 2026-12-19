import { nodeName } from './helpers.ts'

import type { FoldResult, InputNode, InputTrack } from '../src/index.ts'

// each walk that reads 1 bp or more of a folded reference node and is not
// among its walkers: a walk is among a node's walkers where it is on a step of
// its track on the node, or on the node's inverted copy, that it does not skip
// whole less what it passes, or where it lists the node in `passedNodes`
export function walkersMissed(
  fold: FoldResult,
  {
    nodes,
    tracks,
    reference,
  }: { nodes: InputNode[]; tracks: InputTrack[]; reference: number },
) {
  const missed: string[] = []
  if (fold.folded) {
    const length = new Map(
      nodes.map(n => [n.name, n.sequenceLength ?? n.seq?.length ?? 0]),
    )
    const span = new Map<string, [number, number]>()
    let at = tracks[reference]?.indexOfFirstBase ?? 0
    for (const step of tracks[reference]?.sequence ?? []) {
      const bp = length.get(nodeName(step)) ?? 0
      span.set(nodeName(step), [at, at + bp])
      at += bp
    }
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
            step === undefined ||
            step.skippedBp - (step.passedBp ?? 0) <
              (foldedLength.get(name) ?? Infinity)
          ) {
            walkers.add(copyOf.get(name) ?? name)
          }
        })
        for (const { node } of walk.passedNodes ?? []) {
          walkers.add(node)
        }
        const read = tracks[w]!.sequence.flatMap(text => {
          const at = span.get(nodeName(text))
          return at !== undefined && at[1] > at[0] ? [at] : []
        })
        for (const node of placed) {
          const start = node.refStart!
          const end = start + node.sequenceLength
          if (
            read.some(([from, to]) => from < end && start < to) &&
            !walkers.has(node.name)
          ) {
            missed.push(
              `${walk.name} reads ${node.name} and is not among its walkers`,
            )
          }
        }
      }
    })
  }
  return missed
}
