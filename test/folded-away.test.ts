import { expect, test } from 'vitest'

import { withFoldedOpened } from '../src/fold-runs.ts'
import { APART_BP, foldRuns, foldRunsProblems } from '../src/index.ts'
import { firstDifference, flip, nodeName, twinOf } from './helpers.ts'
import { holding, randomEnds, randomGraph, seeded } from './random.ts'
import { stepsToRuns } from './steps-to-runs.ts'

import type {
  FoldedTotals,
  InputNode,
  InputTrack,
  ReferenceNode,
  RunsFoldOptions,
  RunsFoldedAway,
  RunsInput,
  TotalsFoldResult,
  TotalsStep,
  WalkFields,
} from '../src/index.ts'

interface Gap {
  addedBp: number
  skippedBp: number
  start: number
  // the reference read between it and the gaps either side of it
  readBefore: number
  readAfter: number
}

// `input` with each gap between two stretches that go on the same way folded
// away where it adds and skips less than `threshold` and `isFolded` says so
function foldAway(
  input: RunsInput,
  threshold: number,
  isFolded: (gap: Gap) => boolean = () => true,
) {
  const { stretches, offsets } = input
  const numbers = new Map<string, number>()
  const away = {
    kind: 'changes' as const,
    threshold,
    apart: APART_BP,
    from: [] as number[],
    to: [] as number[],
    order: [] as number[],
    starts: [] as number[],
    skippedBp: [] as number[],
    addedBp: [] as number[],
  }
  const out = {
    starts: [] as number[],
    bp: [] as number[],
    against: [] as number[],
    offBefore: [] as number[],
  }
  const outOffsets = [0]
  for (let t = 0; t + 1 < offsets.length; t++) {
    for (let k = offsets[t]!; k < offsets[t + 1]!; k++) {
      const start = stretches.starts[k]!
      const end = start + stretches.bp[k]!
      const against = stretches.against[k]!
      const own = stretches.offBefore[k]!
      const last = out.starts.length - 1
      const lastEnd = out.starts[last]! + out.bp[last]!
      const [left, right] = against
        ? [end, out.starts[last]!]
        : [lastEnd, start]
      if (
        k > offsets[t]! &&
        out.against[last] === against &&
        right >= left &&
        Math.max(own, right - left) < threshold &&
        isFolded({
          addedBp: own,
          skippedBp: right - left,
          start: left,
          readBefore: k - 1 === offsets[t] ? Infinity : stretches.bp[k - 1]!,
          readAfter: k + 1 === offsets[t + 1] ? Infinity : stretches.bp[k]!,
        })
      ) {
        const key = `${left}:${right}:${own}`
        const c = numbers.get(key) ?? away.starts.length
        if (c === away.starts.length) {
          numbers.set(key, c)
          away.starts.push(left)
          away.skippedBp.push(right - left)
          away.addedBp.push(own)
        }
        away.order.push(c)
        away.to[last] = away.order.length
        if (against) {
          out.starts[last] = start
          out.bp[last] = lastEnd - start
        } else {
          out.bp[last] = end - out.starts[last]!
        }
      } else {
        out.starts.push(start)
        out.bp.push(end - start)
        out.against.push(against)
        out.offBefore.push(own)
        away.from.push(away.order.length)
        away.to.push(away.order.length)
      }
    }
    outOffsets.push(out.starts.length)
  }
  return {
    ...input,
    offsets: outOffsets,
    stretches: out,
    foldedAway: away,
  } satisfies RunsInput
}

// foldAway as a caller that gives totals does it: it keeps the changes less
// than APART_BP from others, and those that skip the whole of a piece of
// reference between two ends of what it keeps
function foldAwayKnown(input: RunsInput, threshold: number) {
  const isApart = (gap: Gap) =>
    gap.readBefore >= APART_BP && gap.readAfter >= APART_BP
  const { starts, bp } = foldAway(input, threshold, isApart).stretches
  const ends = [
    ...new Set(starts.flatMap((start, k) => [start, start + bp[k]!])),
  ]
  return foldAway(
    input,
    threshold,
    gap =>
      isApart(gap) &&
      ends.filter(end => end >= gap.start && end <= gap.start + gap.skippedBp)
        .length < 2,
  )
}

// `input` with what each stretch folds away as its totals
function totalled(
  input: ReturnType<typeof foldAway>,
): RunsInput<WalkFields, FoldedTotals> & { foldedAway: FoldedTotals } {
  const { threshold, apart, from, to, order, addedBp, skippedBp } =
    input.foldedAway
  const total = (bp: number[]) =>
    from.map((first, k) =>
      order.slice(first, to[k]).reduce((sum, c) => sum + bp[c]!, 0),
    )
  return {
    ...input,
    foldedAway: {
      kind: 'totals',
      threshold,
      apart,
      addedBp: total(addedBp),
      skippedBp: total(skippedBp),
    },
  }
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

// `name` with where `got` first differs from `wanted`, or `name` alone
const unlike = (name: string, got: unknown, wanted: unknown) =>
  `${name}${firstDifference(plain(got), plain(wanted))}`

const seeds = Number(process.env.SEEDS ?? 600)

// long walks of many small changes, a few bp to 100 bp apart, some of which
// turn round, jump back, read a stretch again or take two in the other order
function busyWindow(seed: number, turns = true) {
  const random = seeded(seed * 6151 + 3)
  const count = 60 + random.below(120)
  const reference = Array.from({ length: count }, (_, i) => `r${i}`)
  const nodes: InputNode[] = reference.map(name => ({
    name,
    sequenceLength: random.chance(0.6)
      ? 1 + random.below(12)
      : 20 + random.below(90),
  }))
  const added = Array.from({ length: 12 }, (_, i) => `x${i}`)
  for (const name of added) {
    nodes.push({
      name,
      sequenceLength: random.chance(0.85)
        ? 1 + random.below(30)
        : 100 + random.below(900),
    })
  }
  const walk = () => {
    const steps: string[] = []
    let i = random.chance(0.8) ? 0 : random.below(count)
    const along = (to: number, off: number) => {
      for (; i < Math.min(to, count); i++) {
        const roll = random.next()
        if (roll < off) {
          steps.push(random.pick(added))
        } else if (roll < 2 * off) {
          steps.push(random.pick(added))
          continue
        } else if (roll < 3 * off) {
          continue
        }
        steps.push(reference[i]!)
      }
    }
    const odd = turns ? random.pick([0, 0.05, 0.2]) : 0
    const off = random.pick([0.03, 0.08, 0.15])
    while (i < count) {
      along(i + 5 + random.below(30), off)
      const from = steps.length
      const roll = random.next()
      if (roll < odd) {
        along(i + 1 + random.below(25), off)
        steps.push(...steps.splice(from).reverse().map(flip))
      } else if (roll < 2 * odd) {
        i = Math.max(0, i - random.below(40))
      } else if (roll < 3 * odd) {
        i += random.below(20)
      } else if (roll < 4 * odd) {
        const back = i
        i += random.below(12)
        along(i + random.below(12), off)
        const reached = i
        i = back
        along(i + random.below(12), off)
        i = reached
      }
    }
    return random.chance(0.2) ? twinOf(steps) : steps
  }
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: reference, indexOfFirstBase: 1000 },
    ...Array.from({ length: 2 + random.below(6) }, (_, w) => ({
      name: `hap${w}`,
      haplotype: `h${w >> 1}`,
      sequence: walk(),
    })),
  ]
  const options: RunsFoldOptions = {
    cluster: random.chance(0.5),
    inversions: random.chance(0.3) ? 'box' : 'walk',
  }
  return { nodes, tracks, options }
}

function sameFolds(
  name: string,
  { nodes, tracks, options }: ReturnType<typeof busyWindow>,
  reference: number,
  seed: number,
) {
  const random = seeded(seed * 31 + 7)
  const { input } = stepsToRuns(nodes, tracks, reference)
  const start = tracks[reference]?.indexOfFirstBase ?? 0
  const ends = holding(
    randomEnds(seed, tracks.length - 1, start, start + 5000),
    input.leadBp,
    input.tailBp,
  )
  const share = random.pick([1, 1, 0.8, 0.5])
  let folded = 0
  for (const threshold of [1, 20, 50, 100, 300, 1000]) {
    const away = foldAway(
      input,
      random.pick([threshold, Math.ceil(threshold / 3)]),
      () => random.chance(share),
    )
    folded += away.foldedAway.order.length
    const { offsets, stretches } = withFoldedOpened(away)
    expect(
      unlike(name, [offsets, stretches], [input.offsets, input.stretches]),
    ).toBe(name)
    const foldOptions: RunsFoldOptions = {
      ...options,
      threshold,
      joinPieces: random.chance(0.9),
      snap: random.pick([0, 0, 20]),
      openSites: random.chance(0.2) ? 'all' : [],
    }
    for (const past of [{}, { ends }]) {
      const got = foldRuns({ ...away, ...past }, foldOptions)
      const full = foldRuns({ ...input, ...past }, foldOptions)
      const at = `${name} at ${threshold}${'ends' in past ? ' with ends' : ''}`
      expect(unlike(at, got, full)).toBe(at)
      if (threshold === 50) {
        expect(
          unlike(
            at,
            foldRunsProblems({ ...away, ...past }, got),
            foldRunsProblems({ ...input, ...past }, full),
          ),
        ).toBe(at)
      }
    }
  }
  return folded
}

test(`${seeds} random windows fold the same with their changes folded away by the caller, all of them or some, at the threshold they were folded at or a larger one`, () => {
  let folded = 0
  for (let seed = 1; seed <= seeds; seed++) {
    const { nodes, tracks, options } = randomGraph(seed, true)
    const known = new Set(nodes.map(node => node.name))
    const { reference = 0, threshold: _, ...rest } = options
    if (
      tracks.every(track =>
        track.sequence.every(step => known.has(nodeName(step))),
      )
    ) {
      folded += sameFolds(
        `seed ${seed}`,
        { nodes, tracks, options: rest },
        reference,
        seed,
      )
    }
  }
  expect(folded).toBeGreaterThan(seeds)
}, 300_000)

// what a fold of totals says and the fold of the whole runs does not: all of it
// but the bp of a step that it leaves out has to be the same
type RunsFold = TotalsFoldResult<ReferenceNode, WalkFields>

function wrongOf(got: RunsFold, full: RunsFold) {
  if (!got.folded || !full.folded) {
    return ['unfolded']
  }
  const { walks, ...rest } = got
  const { walks: fullWalks, ...fullRest } = full
  const problems = [firstDifference(plain(rest), plain(fullRest))]
  walks.forEach(({ steps, ...walk }, w) => {
    const { steps: fullSteps, ...fullWalk } = fullWalks[w]!
    problems.push(firstDifference(plain(walk), plain(fullWalk)))
    const held = new Map(fullSteps.map(step => [step.step, step]))
    for (const step of steps) {
      const { largestInsertedBp = 0, largestSkippedBp = 0, ...known } = step
      const exact = held.get(step.step)
      const length = got.nodes.find(n => n.name === step.node)!.sequenceLength
      const isRead =
        length > (exact?.skippedBp ?? 0) + (exact?.clippedBp ?? 0) ||
        (exact?.passedBp ?? 0) > 0
      if (
        Object.entries({ ...known, largestInsertedBp, largestSkippedBp }).some(
          ([key, value]) =>
            value !== (exact?.[key as keyof TotalsStep] ?? 0) &&
            !['step', 'node'].includes(key) &&
            !(key === 'largestInsertedBp' && step[key] === undefined) &&
            !(key === 'largestSkippedBp' && step[key] === undefined),
        ) ||
        (step.skippedBp === undefined && !isRead)
      ) {
        problems.push(
          `walk ${w} ${JSON.stringify(step)} against ${JSON.stringify(exact)}`,
        )
      }
      held.delete(step.step)
    }
    if (held.size > 0) {
      problems.push(`walk ${w} lacks steps ${[...held.keys()].join()}`)
    }
  })
  return problems.filter(Boolean)
}

function withoutSites(fold: RunsFold): RunsFold {
  if (!fold.folded) {
    return fold
  }
  const { mergedSites: _, partlyMergedSites: __, ...rest } = fold
  return rest
}

test('totals of what was folded away give the fold of the whole runs, but for the bp of a step that it leaves out, where the caller keeps the changes near others, those of the threshold or more and those that skip a whole piece', () => {
  let folded = 0
  let shared = 0
  for (let seed = 1; seed <= seeds / 3; seed++) {
    const { nodes, tracks, options } = busyWindow(seed, false)
    const { input } = stepsToRuns(nodes, tracks, 0)
    const away = foldAwayKnown(input, 100)
    folded += away.foldedAway.order.length
    const totals = totalled(away)
    for (const more of [
      { threshold: 100 },
      { threshold: 300 },
      { threshold: 100, cluster: true, snap: 40 },
    ]) {
      const foldOptions = { ...options, ...more }
      const full = foldRuns(input, foldOptions)
      const name = `seed ${seed} at ${JSON.stringify(more)}`
      const got = foldRuns(totals, foldOptions)
      expect([name, ...wrongOf(got, withoutSites(full))]).toEqual([name])
      expect(unlike(name, foldRunsProblems(totals, got), [])).toBe(name)
      shared += got.walks.reduce(
        (sum, walk) =>
          sum + walk.steps.filter(step => !('skippedBp' in step)).length,
        0,
      )
    }
  }
  expect(folded).toBeGreaterThan(seeds)
  expect(shared).toBeGreaterThan(seeds)
})

test('totals in a run the fold drops leave out how many bp of a node the walk reads there', () => {
  const names = Array.from({ length: 30 }, (_, i) => `r${i}`)
  const nodes = names.map(name => ({ name, sequenceLength: 100 }))
  // r10 to r19 turned round, without r15
  const turned = names.slice(10, 20).filter(name => name !== 'r15')
  const { input } = stepsToRuns(
    nodes,
    [
      { name: 'ref', sequence: names },
      {
        name: 'hap',
        sequence: [
          ...names.slice(0, 10),
          ...turned.reverse().map(flip),
          ...names.slice(20),
        ],
      },
    ],
    0,
  )
  const totals = totalled(foldAway(input, 200))
  const stepOf = (runs: RunsInput<WalkFields, RunsFoldedAway>) => {
    const fold = foldRuns(runs, { threshold: 2000 })
    expect(foldRunsProblems(runs, fold)).toEqual([])
    return fold.walks.find(walk => walk.name === 'hap')!.steps
  }
  expect(stepOf(input)).toMatchObject([
    { insertedBp: 900, skippedBp: 1000, passedBp: 900, turnedBp: 900 },
  ])
  const [step, ...others] = stepOf(totals)
  expect(others).toEqual([])
  expect(step).toMatchObject({ clippedBp: 0, insertedBp: 900 })
  for (const key of ['skippedBp', 'passedBp', 'turnedBp']) {
    expect(step).not.toHaveProperty(key)
  }
})

test('totals give a walk its own sums where a snap moves its breakpoints by APART_BP, and a snap further than that is refused', () => {
  const names = Array.from({ length: 300 }, (_, i) => `r${i}`)
  const nodes: InputNode[] = [
    ...names.map(name => ({ name, sequenceLength: 10 })),
    { name: 'x7', sequenceLength: 7 },
    { name: 'x90', sequenceLength: 90 },
  ]
  let snapped = 0
  for (let seed = 1; seed <= 60; seed++) {
    const random = seeded(seed * 77 + 5)
    // skips r100 to r139, or from and to up to 50 bp beside them with small
    // changes all along
    const walk = (isLeader: boolean) => {
      const beside = () => (isLeader ? 0 : random.below(11) - 5)
      const from = 100 + beside()
      const to = 140 + beside()
      const steps = names.flatMap((name, i) => {
        const roll = isLeader ? 1 : random.next()
        return i >= from && i < to
          ? []
          : roll < 0.06
            ? []
            : roll < 0.12
              ? [random.pick(['x7', 'x7', 'x90']), name]
              : [name]
      })
      return random.chance(0.3) ? twinOf(steps) : steps
    }
    const { input } = stepsToRuns(
      nodes,
      [
        { name: 'ref', sequence: names },
        ...[true, true, true, false, false].map((isLeader, w) => ({
          name: `hap${w}`,
          sequence: walk(isLeader),
        })),
      ],
      0,
    )
    const totals = totalled(
      foldAway(
        input,
        200,
        gap => gap.readBefore >= APART_BP && gap.readAfter >= APART_BP,
      ),
    )
    const options = { threshold: 200, cluster: true, snap: APART_BP }
    const got = foldRuns(totals, options)
    const full = foldRuns(input, options)
    const sums = ({ walks }: RunsFold) =>
      walks.map(walk => [walk.originalBp, walk.insertedBp, walk.skippedBp])
    expect([seed, sums(got)]).toEqual([seed, sums(full)])
    snapped +=
      firstDifference(
        plain(full.tracks),
        plain(foldRuns(input, { ...options, snap: 0 }).tracks),
      ) === ''
        ? 0
        : 1
    const further = foldRuns(totals, { ...options, snap: APART_BP + 1 })
    expect(further.folded ? undefined : further.reason).toMatch(
      /^the runs were folded away to totals, and a snap of 51 bp, over 50,/,
    )
    expect(foldRuns(input, { ...options, snap: 51 }).folded).toBe(true)
  }
  expect(snapped).toBeGreaterThan(40)
})

test('totals stay with the part of a stretch the fold keeps where it cuts off reference read before, so sequence beside it has its own length', () => {
  const steps = 'r0 r1 r2 r3 r4 r5 x500 r4 r5 r6 r7 x7 r8 r9'.split(' ')
  const nodes = [
    ...Array.from({ length: 10 }, (_, i) => ({
      name: `r${i}`,
      sequenceLength: 100,
    })),
    { name: 'x500', sequenceLength: 500 },
    { name: 'x7', sequenceLength: 7 },
  ]
  for (const sequence of [steps, twinOf(steps)]) {
    const { input } = stepsToRuns(
      nodes,
      [
        { name: 'ref', sequence: nodes.slice(0, 10).map(node => node.name) },
        { name: 'hap', sequence },
      ],
      0,
    )
    const totals = totalled(foldAway(input, 300))
    const fold = foldRuns(totals, { threshold: 300 })
    expect(fold.branches.map(b => [b.refStart, b.insertedBp])).toEqual([
      [600, 700],
    ])
    expect(fold.branches).toEqual(foldRuns(input, { threshold: 300 }).branches)
    expect(foldRunsProblems(totals, fold)).toEqual([])
  }
})

test('totals size a turned stretch the fold drops, leave out which way a walk reads more of a node where that is not known, and keep a walk its length where the caller folded away changes in reference read twice', () => {
  let folded = 0
  let eitherWay = 0
  for (let seed = 1; seed <= seeds / 3; seed++) {
    const { nodes, tracks, options } = busyWindow(seed)
    const { input } = stepsToRuns(nodes, tracks, 0)
    const away = foldAway(input, 100)
    folded += away.foldedAway.order.length
    const totals = totalled(away)
    for (const threshold of [100, 1000]) {
      const got = foldRuns(totals, { ...options, threshold })
      const full = foldRuns(input, { ...options, threshold })
      const name = `seed ${seed} at ${threshold}`
      expect(unlike(name, foldRunsProblems(totals, got), [])).toBe(name)
      expect(
        unlike(
          name,
          got.walks.map(walk => walk.originalBp),
          full.walks.map(walk => walk.originalBp),
        ),
      ).toBe(name)
      full.walks.forEach(({ passedNodes = [] }, w) => {
        const exact = new Map(passedNodes.map(p => [p.node, p.reversed]))
        for (const { node, reversed } of got.walks[w]!.passedNodes ?? []) {
          if (reversed === undefined) {
            eitherWay++
          } else if (exact.has(node)) {
            expect([name, node, reversed]).toEqual([
              name,
              node,
              exact.get(node),
            ])
          }
        }
      })
    }
  }
  expect(folded).toBeGreaterThan(10 * seeds)
  expect(eitherWay).toBeGreaterThan(0)
})

test('changes folded away that no stretch can hold leave the runs unfolded, with the reason', () => {
  const { nodes, tracks } = busyWindow(1, false)
  const away = foldAway(stepsToRuns(nodes, tracks, 0).input, 50)
  const { foldedAway } = away
  const reasonOf = (changed: RunsFoldedAway) => {
    const fold = foldRuns({ ...away, foldedAway: changed }, { threshold: 100 })
    return fold.folded ? undefined : fold.reason
  }
  expect(reasonOf(foldedAway)).toBe(undefined)
  expect(
    reasonOf({ ...foldedAway, starts: foldedAway.starts.map(at => at + 0.5) }),
  ).toMatch(/^foldedAway lists a change at .* on the reference's nodes$/)
  expect(
    reasonOf({ ...foldedAway, order: [...foldedAway.order].reverse() }),
  ).toMatch(/^hap\d has a stretch at \d+ with a change folded away at/)
  expect(reasonOf({ ...foldedAway, to: [] })).toMatch(
    /^the input has foldedAway of 0 stretches for \d+$/,
  )
  expect(
    reasonOf({
      kind: 'totals',
      threshold: 50,
      apart: APART_BP,
      addedBp: away.stretches.bp,
      skippedBp: away.stretches.bp,
    }),
  ).toMatch(/bp skipped in its \d+$/)
  expect(
    reasonOf({ ...foldedAway, addedBp: foldedAway.addedBp.map(() => 50) }),
  ).toMatch(/where each is under its threshold of 50$/)
})

test('a fold under the threshold its runs were folded away at, or by another distance between changes, is refused', () => {
  const { nodes, tracks } = busyWindow(1, false)
  const changes = foldAway(stepsToRuns(nodes, tracks, 0).input, 300)
  for (const away of [changes, totalled(changes)]) {
    const reasonOf = (by: object, threshold: number) => {
      const foldedAway = { ...away.foldedAway, ...by }
      const fold = foldRuns({ ...away, foldedAway }, { threshold })
      return fold.folded ? undefined : fold.reason
    }
    expect(reasonOf({}, 300)).toBe(undefined)
    expect(reasonOf({}, 299)).toBe(
      'the runs were folded away at 300 bp, and this fold at 299 draws changes they left out',
    )
    expect(reasonOf({ threshold: undefined }, 300)).toMatch(
      /^the runs were folded away at undefined bp/,
    )
    for (const apart of [undefined, 100]) {
      expect(reasonOf({ apart }, 300)).toBe(
        `the runs were folded away with changes joined under ${apart} bp apart, where the fold joins them under 50`,
      )
    }
  }
})

test(`${seeds / 3} random windows of long walks do too`, () => {
  let folded = 0
  for (let seed = 1; seed <= seeds / 3; seed++) {
    folded += sameFolds(`busy seed ${seed}`, busyWindow(seed), 0, seed)
  }
  expect(folded).toBeGreaterThan(10 * seeds)
}, 300_000)

// a walk that passes a middle part of the reference twice, each time without
// some single bases and, in some, without larger pieces the other pass has
function doubledWindow(seed: number) {
  const random = seeded(seed * 9973 + 1)
  const reference = Array.from({ length: 160 }, (_, i) => `r${i}`)
  const nodes: InputNode[] = reference.map((name, i) => ({
    name,
    sequenceLength: i % 2 === 0 ? 60 + random.below(60) : 1 + random.below(2),
  }))
  const large = random.pick([0, 0, 0.1, 0.4])
  const pass = (from: number, to: number) =>
    reference
      .slice(from, to)
      .filter((_, i) =>
        (from + i) % 2 === 0
          ? i === 0 || from + i > to - 3 || !random.chance(large)
          : random.chance(0.6),
      )
  const start = 40 + 2 * random.below(10)
  const end = 100 + 2 * random.below(10)
  const steps = [...pass(0, end), ...pass(start, 160)]
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: reference },
    { name: 'hap', sequence: random.chance(0.3) ? twinOf(steps) : steps },
  ]
  const places = [0]
  for (const { sequenceLength = 0 } of nodes) {
    places.push(places.at(-1)! + sequenceLength)
  }
  const startsAt = places[start]!
  const endsAt = places[end]!
  return {
    nodes,
    tracks,
    bothBp: endsAt - startsAt,
    // a caller that gives totals keeps what lies in reference passed twice, and
    // here near it
    isApart: ({ start, skippedBp }: Gap) =>
      start + skippedBp < startsAt - 500 || start > endsAt + 500,
  }
}

test(`${seeds / 3} random walks that pass reference twice fold the same from whole runs, changes folded away and totals of them, as repeats and as moves`, () => {
  const seen = { repeat: 0, 'out-of-order': 0 }
  let folded = 0
  for (let seed = 1; seed <= seeds / 3; seed++) {
    const { nodes, tracks, bothBp, isApart } = doubledWindow(seed)
    const { input } = stepsToRuns(nodes, tracks, 0)
    for (const share of [0.3, 0.7, 0.9, 1]) {
      const threshold = Math.round(share * bothBp)
      const name = `seed ${seed} at ${threshold}`
      const full = foldRuns(input, { threshold })
      expect(unlike(name, foldRunsProblems(input, full), [])).toBe(name)
      const changes = foldRuns(foldAway(input, threshold), { threshold })
      expect(unlike(name, changes, full)).toBe(name)
      const away = foldAway(input, threshold, isApart)
      const totals = foldRuns(totalled(away), { threshold })
      if (!full.folded || !totals.folded) {
        throw new Error('unfolded')
      }
      expect(unlike(name, totals.branches, full.branches)).toBe(name)
      expect(unlike(name, totals.tracks, full.tracks)).toBe(name)
      folded += away.foldedAway.order.length
      for (const { form, refStart, refEnd } of full.branches) {
        if (form === 'repeat' || form === 'out-of-order') {
          seen[form] += 1
          // a single base one of the two passes lacks is no event
          expect([name, refEnd - refStart > 2]).toEqual([name, true])
        }
      }
    }
  }
  expect(seen.repeat).toBeGreaterThan(seeds / 3)
  expect(seen['out-of-order']).toBeGreaterThan(seeds / 3)
  expect(folded).toBeGreaterThan(seeds)
})
