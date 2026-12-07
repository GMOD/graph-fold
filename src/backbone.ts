import type { ReferenceFrame } from './reference.ts'
import type { DrawnWalk } from './sites.ts'

export function unusedNamer(
  taken: (name: string) => boolean,
  reserved: Set<string>,
) {
  const unusedName = (name: string): string =>
    taken(name) || reserved.has(name) ? unusedName(`${name}'`) : name
  return unusedName
}

function breakpointsOf(
  walks: DrawnWalk[],
  { refNames, unwalkedPast }: ReferenceFrame,
  threshold: number,
) {
  const breakpoints = new Set([0, refNames.length])
  for (const { runs, opens } of walks) {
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
  const unusedName = unusedNamer(taken, names)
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
  return {
    segments,
    segmentOf,
    names,
    unusedName,
    segmentNameAt: (ref: number) => segments[segmentOf[ref]!]!.name,
    segmentNames: (from: number, to: number) =>
      from < to
        ? segments
            .slice(segmentOf[from], segmentOf[to - 1]! + 1)
            .map(segment => segment.name)
        : [],
    segmentNamed: (side: 'from' | 'to', segment: number | undefined) => {
      const name = segment === undefined ? undefined : segments[segment]?.name
      return name === undefined ? {} : { [side]: name }
    },
    segmentsIn: (from: number, to: number) =>
      from < to
        ? segments
            .slice(segmentOf[from], segmentOf[to - 1]! + 1)
            .map((_, k) => segmentOf[from]! + k)
        : [],
  }
}

export type Backbone = ReturnType<typeof buildBackbone>
