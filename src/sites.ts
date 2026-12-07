import { alleleKey, clusterLeaders } from './cluster.ts'

import type { Allele } from './cluster.ts'
import type {
  Detour,
  DrawnDetour,
  DrawnRun,
  PreparedWalk,
} from './prepare-walks.ts'
import type { SiteRef } from './types.ts'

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
