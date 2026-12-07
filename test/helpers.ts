import type { FoldResult, InputNode, InputTrack } from '../src/index.ts'

export const nodeName = (step: string) =>
  step.startsWith('-') ? step.slice(1) : step

export const flip = (step: string) =>
  step.startsWith('-') ? step.slice(1) : `-${step}`

export const twinOf = (sequence: string[]) => [...sequence].reverse().map(flip)

export const nodesOf = (lengths: Record<string, number>) =>
  Object.entries(lengths).map(([name, sequenceLength]) => ({
    name,
    sequenceLength,
  }))

export const branchNodes = (fold: FoldResult) =>
  fold.folded ? fold.nodes.filter(node => node.kind === 'branch') : []

export function ownBp(nodes: InputNode[], tracks: InputTrack[], reference = 0) {
  const lengthOf = new Map(nodes.map(n => [n.name, n.sequenceLength ?? 0]))
  const onReference = new Set(tracks[reference]?.sequence.map(nodeName))
  const bp = (steps: string[]) =>
    steps.reduce((sum, step) => sum + (lengthOf.get(nodeName(step)) ?? 0), 0)
  const ends = tracks.map(({ sequence }) => {
    const on = sequence.map(step => onReference.has(nodeName(step)))
    return {
      lead: bp(sequence.slice(0, Math.max(0, on.indexOf(true)))),
      tail: bp(sequence.slice(on.lastIndexOf(true) + 1)),
    }
  })
  return {
    lead: ends.map(end => end.lead),
    tail: ends.map(end => end.tail),
  }
}
