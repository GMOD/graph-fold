import { firstRef, lastRef } from './chain.ts'
import { alleleKey, clusterLeaders } from './cluster.ts'

import type { Allele } from './cluster.ts'
import type {
  Detour,
  DrawnDetour,
  DrawnRun,
  PreparedWalk,
} from './prepare-walks.ts'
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
  return (allele: Allele) =>
    openSites === 'all' || opened.has(siteKeyOf(siteOf(allele)))
}

export function siteLeaders(
  walks: PreparedWalk[],
  haplotypesIn: (walks: Iterable<number>) => number,
  threshold: number,
  cluster: boolean,
  isOpen: (allele: Allele) => boolean,
) {
  const siteWalks = new Map<string, { site: Allele; walks: Set<number> }>()
  const tallySite = (site: Allele, index: number) => {
    const seen = siteWalks.get(alleleKey(site)) ?? { site, walks: new Set() }
    siteWalks.set(alleleKey(site), { site, walks: seen.walks.add(index) })
  }
  for (const { runs, index, lead, tail } of walks) {
    for (const { detours } of runs) {
      for (const { left, right, inserted, isAllele } of detours) {
        if (isAllele) {
          tallySite({ left, right, inserted }, index)
        }
      }
    }
    for (const { open } of [lead, tail]) {
      if (open?.site !== undefined && open.emitted) {
        tallySite(open.site, index)
      }
    }
  }
  const siteTally = new Map(
    [...siteWalks].map(([key, { site, walks: carried }]) => [
      key,
      { allele: site, haplotypes: haplotypesIn(carried) },
    ]),
  )
  return {
    leaderOf: cluster
      ? clusterLeaders(siteTally, threshold, isOpen)
      : new Map<string, Allele>(),
    openLeaderOf: cluster
      ? clusterLeaders(siteTally, threshold, () => true)
      : new Map<string, Allele>(),
  }
}

export function drawnWalks(
  walks: PreparedWalk[],
  leaderOf: Map<string, Allele>,
) {
  const drawnDetours = (detours: Detour[]) =>
    detours.map(
      detour =>
        ({
          ...detour,
          ...(detour.isAllele ? leaderOf.get(alleleKey(detour)) : {}),
          original: detour,
        }) satisfies DrawnDetour,
    )
  return walks.map(walk => ({
    ...walk,
    runs: walk.runs.map(
      ({ detours, ...run }) =>
        ({ ...run, drawn: drawnDetours(detours) }) satisfies DrawnRun,
    ),
  }))
}

export type DrawnWalk = ReturnType<typeof drawnWalks>[number]

export function mergedSites(
  walks: PreparedWalk[],
  { refBp, endBp, siteOf }: ReferenceFrame,
  haplotypesIn: (walks: Iterable<number>) => number,
) {
  const sites = new Map<string, { site: SiteRef; walks: Set<number> }>()
  const drawn = new Set<string>()
  for (const { runs, index } of walks) {
    for (const { anchors, detours } of runs) {
      // a jump over reference the walk reads in another run is a move, which
      // neither draws the site nor merges it
      const drawnPairs = new Set(
        detours.flatMap(detour => (detour.moved === true ? [] : [detour.pair])),
      )
      const movedPairs = new Set(
        detours.flatMap(detour => (detour.moved === true ? [detour.pair] : [])),
      )
      anchors.forEach((anchor, pair) => {
        const before = anchors[pair - 1]
        if (before !== undefined) {
          const left = Math.min(lastRef(before), firstRef(anchor)) + 1
          const right = Math.max(lastRef(before), firstRef(anchor))
          if (
            !movedPairs.has(pair) &&
            (anchor.bp > endBp(before) || refBp(left, right) > 0)
          ) {
            const site = siteOf({ left, right, inserted: 0 })
            const key = siteKeyOf(site)
            if (drawnPairs.has(pair)) {
              drawn.add(key)
            } else {
              const seen = sites.get(key) ?? { site, walks: new Set() }
              sites.set(key, { site, walks: seen.walks.add(index) })
            }
          }
        }
      })
    }
  }
  return [...sites]
    .filter(([key]) => !drawn.has(key))
    .map(([, { site, walks: carried }]): MergedSite => ({
      ...site,
      haplotypes: haplotypesIn(carried),
    }))
    .sort((a, b) => a.leaves - b.leaves || a.rejoins - b.rejoins)
}
