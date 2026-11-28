import type { Branch, FoldedNode } from '../src/index.ts'

type Site = Pick<
  Branch,
  | 'kind'
  | 'refStart'
  | 'refEnd'
  | 'beyond'
  | 'tracks'
  | 'insertedBp'
  | 'cluster'
  | 'alleles'
>

interface Fold {
  nodes: ({ name: string } & Partial<FoldedNode>)[]
  tracks: { sequence: string[] }[]
  walks: { track: number }[]
  branches: Site[]
}

const name = (step: string) => (step.startsWith('-') ? step.slice(1) : step)

function referenceRoute(fold: Fold, walk: number) {
  const nodes = new Map(fold.nodes.map(node => [node.name, node]))
  const track = fold.tracks[fold.walks[walk]?.track ?? -1]
  return (track?.sequence ?? []).flatMap(step => {
    const node = nodes.get(name(step))
    return node?.kind === 'reference' && node.invertedOf === undefined
      ? [`${step.startsWith('-') ? '-' : ''}${node.refStart}-${node.refEnd}`]
      : []
  })
}

const site = (b: Site) =>
  `${b.kind} ${b.refStart}-${b.refEnd}${b.beyond === undefined ? '' : ` beyond ${b.beyond}`}`

function carried(fold: Fold, walk: number) {
  const track = fold.walks[walk]?.track
  return fold.branches.filter(
    b => track !== undefined && b.tracks.includes(track),
  )
}

// What a clustered fold draws that a walk's own fold does not: a reference node
// the walk is on where the unclustered fold does not put it, a branch on its
// route at breakpoints not its own, or an allele outside its box's range or,
// with every site open, the threshold or more from the length drawn
export function clusterProblems(
  plain: Fold,
  clustered: Fold,
  walks: number,
  threshold: number,
  openSites: readonly unknown[] | 'all' = [],
) {
  const problems: string[] = []
  for (let walk = 0; walk < walks; walk++) {
    const own = referenceRoute(plain, walk).join(' ')
    const drawn = referenceRoute(clustered, walk).join(' ')
    if (own !== drawn) {
      problems.push(`walk ${walk} is drawn on ${drawn}, and walks ${own}`)
    }
    const sites = new Set(carried(plain, walk).map(site))
    for (const branch of carried(clustered, walk)) {
      if (!sites.has(site(branch))) {
        problems.push(
          `walk ${walk} is drawn taking ${site(branch)}, which is not its own`,
        )
      }
    }
  }
  for (const branch of clustered.branches) {
    for (const allele of branch.alleles ?? []) {
      const size = allele.insertedBp > 0 ? allele.insertedBp : allele.deletedBp
      const outside =
        branch.cluster !== undefined &&
        (size < branch.cluster.minLength || size > branch.cluster.maxLength)
      if (
        outside ||
        (openSites === 'all' &&
          Math.abs(allele.insertedBp - branch.insertedBp) >= threshold)
      ) {
        problems.push(
          `${site(branch)} is drawn ${branch.insertedBp} bp and holds an allele of ${allele.insertedBp} bp`,
        )
      }
    }
  }
  return problems
}
