import { gapBetween } from './chain.ts'
import { alleleKey, clusterLeaders, junctionLeaders } from './cluster.ts'
import { junctionBetween } from './junctions.ts'
import { coverageOf, drawnAlleles } from './snap.ts'

import type { Anchor } from './chain.ts'
import type { Allele } from './cluster.ts'
import type { DrawnDetour, DrawnRun, PreparedWalk } from './prepare-walks.ts'
import type { ReferenceFrame } from './reference.ts'
import type { MergedSite, SiteRef } from './types.ts'

export function siteKeyOf({ leaves, rejoins }: SiteRef) {
  return `${leaves}:${rejoins}`
}

export function openSiteTest(
  openSites: readonly SiteRef[] | 'all',
  siteOf: (allele: Allele) => SiteRef,
) {
  const opened = new Set(openSites === 'all' ? [] : openSites.map(siteKeyOf))
  // a junction is at no site, and only every site opened opens it
  return (allele: Allele) =>
    openSites === 'all' ||
    (allele.join === undefined && opened.has(siteKeyOf(siteOf(allele))))
}

export function siteLeaders(
  walks: PreparedWalk[],
  frame: ReferenceFrame,
  haplotypesIn: (walks: Iterable<number>) => number,
  {
    threshold,
    cluster,
    clusterJunctions,
  }: { threshold: number; cluster: boolean; clusterJunctions: boolean },
  isOpen: (allele: Allele) => boolean,
) {
  if (!cluster) {
    return {
      leaderOf: new Map<string, Allele>(),
      openLeaderOf: new Map<string, Allele>(),
    }
  }
  const siteWalks = new Map<string, { site: Allele; walks: Set<number> }>()
  const tallySite = (site: Allele, index: number) => {
    const seen = siteWalks.get(alleleKey(site)) ?? { site, walks: new Set() }
    siteWalks.set(alleleKey(site), { site, walks: seen.walks.add(index) })
  }
  for (const walk of walks) {
    const { runs, index, lead, tail } = walk
    runs.slice(1).forEach((run, r) => {
      const { allele } = junctionBetween(frame, walk, runs[r]!, run, threshold)
      if (clusterJunctions && allele !== undefined) {
        tallySite(allele, index)
      }
    })
    for (const { detours } of runs) {
      for (const { left, right, inserted, isAllele } of detours) {
        if (isAllele) {
          tallySite({ left, right, inserted }, index)
        }
      }
    }
    for (const { open } of [lead, tail]) {
      if (open?.emitted === true) {
        tallySite(open.site, index)
      }
    }
  }
  const tallyOf = (junction: boolean) =>
    new Map(
      [...siteWalks].flatMap(([key, { site, walks: carried }]) =>
        (site.join !== undefined) === junction
          ? [
              [
                key,
                { allele: site, haplotypes: haplotypesIn(carried) },
              ] as const,
            ]
          : [],
      ),
    )
  const sites = tallyOf(false)
  const junctions = junctionLeaders(tallyOf(true), threshold)
  return {
    leaderOf: new Map([
      ...clusterLeaders(sites, threshold, isOpen),
      ...[...junctions.leaderOf].map(([key, leader]) => {
        const open = junctions.openLeaderOf.get(key)
        return [
          key,
          open !== undefined && isOpen(leader) ? open : leader,
        ] as const
      }),
    ]),
    openLeaderOf: new Map([
      ...clusterLeaders(sites, threshold, () => true),
      ...junctions.openLeaderOf,
    ]),
  }
}

export function drawnWalks(
  walks: PreparedWalk[],
  leaderOf: Map<string, Allele>,
  snapOf: Map<string, Allele>,
) {
  return walks.map(walk => {
    const isCovered = coverageOf(walk.runs)
    return {
      ...walk,
      runs: walk.runs.map(({ detours, ...run }) => {
        const alleles = drawnAlleles(run, detours, isCovered, leaderOf, snapOf)
        return {
          ...run,
          drawn: detours.map(detour => {
            const { left, right, inserted } = alleles.get(detour)!
            return {
              ...detour,
              left,
              right,
              inserted,
              original: detour,
            } satisfies DrawnDetour
          }),
        } satisfies DrawnRun
      }),
    }
  })
}

export type DrawnWalk = ReturnType<typeof drawnWalks>[number]

// the sites walks fold into the backbone: `mergedSites` where no walk draws a
// branch, and `partlyMergedSites` where one does, less each haplotype one of
// whose walks draws it, there or snapped there from beside it, which the branch
// counts
export function foldedSites(
  walks: DrawnWalk[],
  { refBp, endBp, siteOf }: ReferenceFrame,
  haplotypesIn: (walks: Iterable<number>) => number,
  haplotypeOf: (walk: number) => string | number,
) {
  // each site with the walks merged there, which come in their order
  const sites: { key: string; site: SiteRef; walks: number[] }[] = []
  const numbers = new Map<string, number>()
  const drawn = new Map<string, Set<string | number>>()
  const draw = (key: string, walk: number) => {
    drawn.set(key, (drawn.get(key) ?? new Set()).add(haplotypeOf(walk)))
  }
  const siteNumber = (left: number, right: number) => {
    const site = siteOf({ left, right, inserted: 0 })
    const key = siteKeyOf(site)
    const number = numbers.get(key) ?? sites.length
    if (number === sites.length) {
      numbers.set(key, number)
      sites.push({ key, site, walks: [] })
    }
    return number
  }
  const merge = (number: number, index: number) => {
    const { walks: carried } = sites[number]!
    if (carried[carried.length - 1] !== index) {
      carried.push(index)
    }
  }
  // the site of each change the caller folded away, by the change's number: one
  // that neither adds nor skips has none
  let siteOfChange: number[] | undefined
  const mergeFolded = ({ folded }: Anchor, index: number) => {
    if (folded === undefined) {
      return
    }
    const { left, right, own, list } = folded.table
    siteOfChange ??= Array.from({ length: left.length }, (_, c) =>
      own[c]! > 0 || refBp(left[c]!, right[c]!) > 0
        ? siteNumber(left[c]!, right[c]!)
        : -1,
    )
    for (let k = folded.lo; k < folded.hi; k++) {
      const number = siteOfChange[list[k]!]!
      if (number >= 0) {
        merge(number, index)
      }
    }
  }
  for (const { runs, index } of walks) {
    for (const { anchors, drawn: detours } of runs) {
      for (const { isAllele, left, right } of detours) {
        if (isAllele) {
          draw(siteKeyOf(siteOf({ left, right, inserted: 0 })), index)
        }
      }
      const detourAt = new Map(detours.map(detour => [detour.pair, detour]))
      anchors.forEach((anchor, pair) => {
        mergeFolded(anchor, index)
        const before = anchors[pair - 1]
        if (before !== undefined) {
          const { left, right } = gapBetween(before, anchor)
          const detour = detourAt.get(pair)
          // a jump over reference the walk reads in another run is a move,
          // which neither draws the site nor merges it
          if (
            detour?.moved !== true &&
            (anchor.bp > endBp(before) || refBp(left, right) > 0)
          ) {
            if (detour !== undefined) {
              draw(siteKeyOf(siteOf({ left, right, inserted: 0 })), index)
            } else {
              merge(siteNumber(left, right), index)
            }
          }
        }
      })
    }
  }
  const listed = sites.map(({ key, site, walks: carried }) => {
    const drawing = drawn.get(key)
    const folding =
      drawing === undefined
        ? carried
        : carried.filter(walk => !drawing.has(haplotypeOf(walk)))
    return {
      partly: drawing !== undefined,
      folding,
      site: { ...site, haplotypes: haplotypesIn(folding) } satisfies MergedSite,
    }
  })
  const inOrder = (partly: boolean) =>
    listed
      .filter(entry => entry.partly === partly && entry.folding.length > 0)
      .map(entry => entry.site)
      .sort((a, b) => a.leaves - b.leaves || a.rejoins - b.rejoins)
  return { mergedSites: inOrder(false), partlyMergedSites: inOrder(true) }
}
