export interface Site {
  left: number
  right: number
  inserted: number
  beyond?: number
}

export function siteKey({ left, right, inserted, beyond }: Site) {
  return beyond === undefined
    ? `${left}:${right}:${inserted}`
    : `${left}:${right}:${inserted}:${beyond}`
}

function near(leader: Site, site: Site, threshold: number) {
  return (
    leader.left === site.left &&
    leader.right === site.right &&
    leader.beyond === site.beyond &&
    Math.abs(leader.inserted - site.inserted) < threshold
  )
}

export function clusterLeaders(
  tally: Map<string, { site: Site; haplotypes: number }>,
  threshold: number,
) {
  const leaders: Site[] = []
  const leaderOf = new Map<string, Site>()
  const mostCarriedFirst = [...tally.values()].sort(
    (a, b) =>
      b.haplotypes - a.haplotypes ||
      a.site.left - b.site.left ||
      a.site.right - b.site.right ||
      a.site.inserted - b.site.inserted,
  )
  for (const { site } of mostCarriedFirst) {
    const leader = leaders.find(l => near(l, site, threshold))
    leaderOf.set(siteKey(site), leader ?? site)
    if (leader === undefined) {
      leaders.push(site)
    }
  }
  return leaderOf
}
