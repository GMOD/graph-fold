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

export function firstDifference(a: unknown, b: unknown, path = ''): string {
  const fields = (x: unknown) =>
    x !== null && typeof x === 'object' ? new Map(Object.entries(x)) : undefined
  const left = fields(a)
  const right = fields(b)
  return JSON.stringify(a) === JSON.stringify(b)
    ? ''
    : left !== undefined &&
        right !== undefined &&
        Array.isArray(a) === Array.isArray(b)
      ? ([...new Set([...left.keys(), ...right.keys()])]
          .map(key =>
            firstDifference(left.get(key), right.get(key), `${path}.${key}`),
          )
          .find(found => found !== '') ?? `${path}: keys in another order`)
      : `${path}: ${String(JSON.stringify(a)).slice(0, 300)} against ${String(JSON.stringify(b)).slice(0, 300)}`
}

export function sortedKeys(value: unknown): unknown {
  return Array.isArray(value)
    ? value.map(sortedKeys)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, field]) => [key, sortedKeys(field)]),
        )
      : value
}
