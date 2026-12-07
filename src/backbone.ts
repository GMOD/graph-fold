import { entryOf, exitOf, piecesOf } from './prepare-walks.ts'

import type { Passes } from './branches.ts'
import type { ReferenceFrame } from './reference.ts'
import type { DrawnWalk } from './sites.ts'

export function unusedNamer(taken: (name: string) => boolean) {
  const unusedName = (name: string): string =>
    taken(name) ? unusedName(`${name}'`) : name
  return unusedName
}

function breakpointsOf(
  walks: DrawnWalk[],
  { refNames, unwalkedPast }: ReferenceFrame,
  threshold: number,
) {
  const breakpoints = new Set([0, refNames.length])
  for (const { runs, lead, tail } of walks) {
    for (const { open } of [lead, tail]) {
      if (open?.emitted === true) {
        breakpoints.add(open.boundary)
      }
    }
    runs.forEach((run, r) => {
      const entered = entryOf(run)
      const left = exitOf(run)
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
  return [...breakpoints].sort((a, b) => a - b)
}

export function buildBackbone(
  walks: DrawnWalk[],
  frame: ReferenceFrame,
  threshold: number,
  taken: (name: string) => boolean,
) {
  const { refNames, refBp } = frame
  const bounds = breakpointsOf(walks, frame, threshold)
  const names = new Set<string>()
  const unusedName = unusedNamer(name => taken(name) || names.has(name))
  const segmentOf: number[] = []
  const segments = bounds.slice(0, -1).map((start, segment) => {
    const end = bounds[segment + 1]!
    for (let ref = start; ref < end; ref++) {
      segmentOf.push(segment)
    }
    const first = refNames[start]!
    const last = refNames[end - 1]!
    const name = end - start === 1 ? first : unusedName(`${first}~${last}`)
    names.add(name)
    return {
      name,
      start,
      end,
      length: refBp(start, end),
    }
  })
  const segmentsIn = (from: number, to: number) =>
    from < to
      ? segments
          .slice(segmentOf[from], segmentOf[to - 1]! + 1)
          .map((_, k) => segmentOf[from]! + k)
      : []
  return {
    segments,
    segmentOf,
    names,
    unusedName,
    segmentsIn,
    segmentNameAt: (ref: number) => segments[segmentOf[ref]!]!.name,
    segmentNames: (from: number, to: number) =>
      segmentsIn(from, to).map(s => segments[s]!.name),
  }
}

export type Backbone = ReturnType<typeof buildBackbone>

export function passesOf(
  { segments, segmentsIn }: Backbone,
  { runs, mostlyReversed }: DrawnWalk,
) {
  const passes = segments.map(() => ({ total: 0, against: 0 }) satisfies Passes)
  for (const run of runs) {
    for (const { from, to } of piecesOf(run)) {
      for (const s of segmentsIn(from, to)) {
        passes[s]!.total += 1
        passes[s]!.against += Number(run.reversed !== mostlyReversed)
      }
    }
  }
  return passes
}
