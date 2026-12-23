import { flip, nodeName, ownBp, twinOf } from './helpers.ts'

import type { FoldOptions, InputNode, InputTrack } from '../src/index.ts'

export function seeded(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (n: number) => Math.floor(next() * n)
  const chance = (p: number) => next() < p
  const pick = <T>(items: readonly T[]) => items[below(items.length)]!
  return { next, below, chance, pick }
}

type Random = ReturnType<typeof seeded>

function nodeLength(random: Random) {
  return random.chance(0.03)
    ? 0
    : random.chance(0.15)
      ? 100 + random.below(2500)
      : 1 + random.below(60)
}

function randomWalk(random: Random, refSteps: string[], offNode: () => string) {
  const n = refSteps.length
  const sequence: string[] = []
  const off = (count: number) => {
    for (let k = 0; k < count; k++) {
      const node = offNode()
      sequence.push(random.chance(0.2) ? `-${node}` : node)
    }
  }
  if (random.chance(0.05)) {
    off(1 + random.below(3))
  } else {
    const start = random.chance(0.6) ? 0 : random.below(n)
    const end = random.chance(0.6) ? n : start + random.below(n - start + 1)
    let i = start
    let backs = 0
    if (random.chance(0.1)) {
      off(1 + random.below(2))
    }
    let ended = false
    while (i < end && !ended) {
      const roll = random.next()
      if (roll < 0.66) {
        sequence.push(refSteps[i]!)
        i += 1
      } else if (roll < 0.74) {
        i += 1 + random.below(4)
      } else if (roll < 0.82) {
        off(1 + random.below(3))
      } else if (roll < 0.86) {
        i += 1 + random.below(2)
        off(1 + random.below(2))
      } else if (roll < 0.91) {
        const k = Math.min(1 + random.below(6), end - i)
        for (let j = i + k - 1; j >= i; j--) {
          sequence.push(flip(refSteps[j]!))
        }
        i += k
      } else if (roll < 0.94 && backs < 3) {
        backs += 1
        i = Math.max(start, i - 1 - random.below(5))
      } else if (roll < 0.97 && backs < 3 && i + 6 < end) {
        backs += 1
        for (let j = i + 3; j < i + 6; j++) {
          sequence.push(refSteps[j]!)
        }
        for (let j = i; j < i + 3; j++) {
          sequence.push(refSteps[j]!)
        }
        i += 6
      } else if (roll < 0.98) {
        ended = true
      } else {
        sequence.push(refSteps[i]!)
        i += 1
      }
    }
    if (random.chance(0.1)) {
      off(1 + random.below(2))
    }
  }
  return random.chance(0.15) ? sequence.reverse().map(flip) : sequence
}

export function randomGraph(seed: number, placed = false) {
  const random = seeded(seed)
  const refCount = 3 + random.below(30)
  const refNames = Array.from({ length: refCount }, (_, i) => `r${i}`)
  const nodes: InputNode[] = refNames.map(name => ({
    name,
    sequenceLength: placed
      ? Math.max(1, nodeLength(random))
      : nodeLength(random),
  }))
  const refSteps = refNames.map(name =>
    random.chance(0.1) ? `-${name}` : name,
  )
  if (random.chance(0.03)) {
    refSteps.push(refSteps[0]!)
  }
  const pool: string[] = []
  const offNode = () => {
    const shared = pool.length > 0 && random.chance(0.4)
    const name = shared ? random.pick(pool) : `x${pool.length}`
    if (!shared) {
      pool.push(name)
      nodes.push({ name, sequenceLength: nodeLength(random) })
    }
    return name
  }
  const walkCount = 1 + random.below(9)
  const haplotypes = 1 + random.below(walkCount)
  const named = random.chance(0.5)
  const walks: InputTrack[] = Array.from({ length: walkCount }, (_, w) => ({
    ...(random.chance(0.95) ? { name: `hap${w}` } : {}),
    sequence: random.chance(0.02) ? [] : randomWalk(random, refSteps, offNode),
    ...(random.chance(0.7) ? {} : { count: 1 + random.below(3) }),
    ...(named ? { haplotype: `h${random.below(haplotypes)}` } : {}),
    ...(random.chance(0.3) ? { indexOfFirstBase: random.below(1000) } : {}),
    ...(random.chance(0.2) ? { sourceTrackID: random.below(50) } : {}),
  }))
  if (random.chance(0.4) && walks.length > 1) {
    walks.push({ ...walks[random.below(walks.length)]!, name: 'copy' })
  }
  if (random.chance(0.01)) {
    walks[0]!.sequence.push('nowhere')
  }
  const reference = random.chance(0.85) ? 0 : random.below(walks.length + 1)
  const refTrack: InputTrack = {
    name: 'ref',
    sequence: refSteps,
    indexOfFirstBase: random.below(100_000),
    ...(random.chance(0.2) ? { count: 2 } : {}),
  }
  const tracks = [
    ...walks.slice(0, reference),
    refTrack,
    ...walks.slice(reference),
  ]
  const options: FoldOptions = {
    threshold: random.pick([1, 5, 20, 50, 100, 300, 1000]),
    cluster: random.chance(0.5),
    ...(reference > 0 || random.chance(0.1) ? { reference } : {}),
    ...(random.chance(0.3)
      ? { referenceRevisits: random.pick([0, Number.NaN, 0, 1]) }
      : {}),
    inversions: random.chance(0.3) ? 'box' : 'walk',
  }
  return { nodes, tracks, options }
}

// `randomGraph(seed)` with two or three siblings of each walk: the walk with
// some of its steps off the reference on nodes of other lengths, some of them
// stored back to front. Alleles of one place, which two random walks seldom
// have, are then in most graphs, between the runs of a walk too
// `dropped` is the chance a sibling leaves out each reference step of 20 bp or
// less, so that it breaks a few bp from its walk
export function randomSiblings(seed: number, dropped = 0) {
  const graph = randomGraph(seed, true)
  const { options } = graph
  const random = seeded(seed * 104_723 + 5)
  const reference = options.reference ?? 0
  const onReference = new Set(graph.tracks[reference]!.sequence.map(nodeName))
  const short = new Set(
    graph.nodes.flatMap(({ name, sequenceLength = 0 }) =>
      onReference.has(name) && sequenceLength <= 20 ? [name] : [],
    ),
  )
  const nodes = [...graph.nodes]
  const other = () => {
    const name = `s${nodes.length}`
    nodes.push({ name, sequenceLength: 1 + random.below(400) })
    return name
  }
  const siblingOf = (track: InputTrack, name: string) => {
    const kept =
      dropped > 0
        ? track.sequence.filter(
            step => !(short.has(nodeName(step)) && random.chance(dropped)),
          )
        : track.sequence
    const sequence = kept.map(step =>
      onReference.has(nodeName(step)) || random.chance(0.4)
        ? step
        : step.startsWith('-')
          ? `-${other()}`
          : other(),
    )
    const sibling: InputTrack = {
      name,
      sequence: random.chance(0.3) ? twinOf(sequence) : sequence,
    }
    return sibling
  }
  const siblings = graph.tracks.flatMap((track, t) =>
    t === reference
      ? []
      : Array.from({ length: 2 + random.below(2) }, (_, k) =>
          siblingOf(track, `sibling${t}.${k}`),
        ),
  )
  return {
    nodes,
    tracks: [...graph.tracks, ...siblings],
    options: {
      ...options,
      threshold: random.pick([5, 20, 50, 100]),
      cluster: true,
    } satisfies FoldOptions,
  }
}

export function randomEnds(
  seed: number,
  tracks: number,
  from: number,
  to: number,
) {
  const random = seeded(seed * 7919 + 17)
  // of the ends with missing bp, half lack a few bp, a quarter all their own
  // bp and a quarter all but a few, never more than their own
  const missingOf = (ownBp: number, drawn: number) =>
    drawn <= 50
      ? Math.min(ownBp, drawn)
      : drawn <= 75
        ? ownBp
        : Math.max(0, ownBp - drawn + 75)
  const table = () => {
    const ends = Array.from({ length: tracks }, () => {
      const kind = random.pick([
        'beyond',
        'elsewhere',
        'edge',
        'nowhere',
      ] as const)
      const pos = random.pick([
        from - random.below(5000),
        to + random.below(5000),
        from + random.below(Math.max(1, to - from)),
      ])
      const reversed = Number(random.chance(0.2))
      const ownBp = random.pick([0, random.below(60), random.below(5000)])
      const drawn = random.chance(0.1) ? 1 + random.below(100) : 0
      return { kind, pos, reversed, ownBp, missingBp: missingOf(ownBp, drawn) }
    })
    const result = {
      kinds: ends.map(end => end.kind),
      pos: ends.map(end => end.pos),
      reversed: ends.map(end => end.reversed),
      ownBp: ends.map(end => end.ownBp),
      missingBp: ends.map(end => end.missingBp),
    }
    return result
  }
  return { before: table(), after: table() }
}

export type RandomEnds = ReturnType<typeof randomEnds>

// `ends` with each departure's own bp at least what its walk holds past its
// end, and the bp the file lacks of them no more than it does not hold
export function holding(
  ends: RandomEnds,
  lead: ArrayLike<number>,
  tail: ArrayLike<number>,
) {
  const widen = (table: RandomEnds['before'], held: ArrayLike<number>) => {
    const ownBp = table.ownBp.map((bp, row) => Math.max(bp, held[row] ?? 0))
    return {
      ...table,
      ownBp,
      missingBp: table.missingBp.map((bp, row) =>
        Math.min(bp, ownBp[row]! - (held[row] ?? 0)),
      ),
    }
  }
  const widened: RandomEnds = {
    before: widen(ends.before, lead),
    after: widen(ends.after, tail),
  }
  return widened
}

export function randomEndsHolding(
  seed: number,
  nodes: InputNode[],
  tracks: InputTrack[],
  reference = 0,
) {
  const { lead, tail } = ownBp(nodes, tracks, reference)
  return holding(randomEnds(seed, tracks.length, 0, 100_000), lead, tail)
}
