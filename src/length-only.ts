import { bpOf, stepText } from './steps.ts'

import type { LengthOnlyStretch, RunsStretches } from './types.ts'

export interface LengthOnlyStep {
  at: number
  name: string
  reversed: boolean
  length: number
}

export interface LengthOnlyGroup {
  steps: LengthOnlyStep[]
  bp: number
}

// What a caller names before stretch `k`. JSON writes an entry left undefined as
// null, which is one left out too
export function lengthOnlyAt({ lengthOnlyBefore }: RunsStretches, k: number) {
  return lengthOnlyBefore?.[k] ?? undefined
}

// whether an entry is of a form the types allow, which a caller without them
// can miss
export function isLengthOnlyEntry(entry: unknown) {
  return (
    entry === undefined ||
    typeof entry === 'string' ||
    // unlike `every`, `findIndex` visits the holes of a list
    (Array.isArray(entry) && entry.findIndex(node => !isStretch(node)) < 0)
  )
}

function isStretch(node: unknown) {
  const { name, bp }: Partial<Record<keyof LengthOnlyStretch, unknown>> =
    node ?? {}
  return typeof name === 'string' && typeof bp === 'number'
}

export function lengthOnlyGroups(
  steps: LengthOnlyStep[],
  threshold: number,
  { keepShort }: { keepShort: boolean },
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
    const kept = { steps: group, bp: bpOf(group) } satisfies LengthOnlyGroup
    return keepShort || kept.bp >= threshold ? [kept] : []
  })
}

export function firstLoaded(from: number, lengthOnly: LengthOnlyStep[]) {
  return lengthOnly.reduce((at, step) => (step.at === at ? at + 1 : at), from)
}

export function lastLoaded(to: number, lengthOnly: LengthOnlyStep[]) {
  return lengthOnly.reduceRight(
    (at, step) => (step.at === at ? at - 1 : at),
    to - 1,
  )
}

export function stepsBetween(
  steps: LengthOnlyStep[],
  from: number,
  to: number,
) {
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

export function readsBackward(steps: LengthOnlyStep[], backward: boolean) {
  const reversed = steps.filter(step => step.reversed).length
  const along = steps.map(step => stepText(step.name, step.reversed)).join('\0')
  const against = steps
    .map(step => stepText(step.name, !step.reversed))
    .reverse()
    .join('\0')
  return 2 * reversed === steps.length
    ? against === along
      ? backward
      : against < along
    : 2 * reversed > steps.length
}
