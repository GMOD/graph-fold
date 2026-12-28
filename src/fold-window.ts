import { buildBackbone } from './backbone.ts'
import { carriedBranches, listBranches } from './branch-list.ts'
import { branchRegistry } from './branches.ts'
import { foldWalk } from './fold-walk.ts'
import { haplotypeCounter, haplotypeKey, haplotypesOf } from './haplotypes.ts'
import { nodeRegistry } from './node-registry.ts'
import { prepareWalks } from './prepare-walks.ts'
import { referenceFrame } from './reference.ts'
import { drawnWalks, foldedSites, openSiteTest, siteLeaders } from './sites.ts'
import { snapLeaders } from './snap.ts'
import { foldedTracks } from './tracks.ts'

import type { Backbone } from './backbone.ts'
import type { BranchRegistry } from './branches.ts'
import type { Anchor } from './chain.ts'
import type { Allele } from './cluster.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type { NodeRegistry } from './node-registry.ts'
import type { ReferenceFrame } from './reference.ts'
import type {
  Folded,
  FoldedWalk,
  TotalsFolded,
  TotalsWalk,
  SiteRef,
  WalkEnds,
  WalkFields,
} from './types.ts'

export interface CoreWalk {
  index: number
  row: number
  name: string
  count: number
  anchors: Anchor[]
  steps: number
  bp: number
  hold: (from: number, to: number) => Iterable<string>
  lengthOnly: (from: number, to: number) => LengthOnlyStep[]
}

export interface FoldWindow<T extends WalkFields> {
  tracks: T[]
  reference: number
  refNames: string[]
  refLengths: number[]
  refBase: number
  walks: CoreWalk[]
  taken: (name: string) => boolean
  // whether a walk holds changes as totals, whose sites are not known
  hasTotals?: boolean
}

export interface FoldWindowOptions {
  threshold: number
  cluster: boolean
  boxed: boolean
  ends: WalkEnds | undefined
  openSites: readonly SiteRef[] | 'all' | undefined
  snap: number
  joinPieces: boolean
  clusterJunctions: boolean
}

export interface Fold {
  frame: ReferenceFrame
  threshold: number
  boxed: boolean
  clusterJunctions: boolean
  isOpen: (allele: Allele) => boolean
  leaderOf: Map<string, Allele>
  backbone: Backbone
  nodes: NodeRegistry
  branches: BranchRegistry
}

export function foldWindow<T extends WalkFields>(
  window: FoldWindow<T> & { hasTotals?: false },
  options: FoldWindowOptions,
): Folded<T>
export function foldWindow<T extends WalkFields>(
  window: FoldWindow<T>,
  options: FoldWindowOptions,
): TotalsFolded<T>
export function foldWindow<T extends WalkFields>(
  {
    tracks,
    reference,
    refNames,
    refLengths,
    refBase,
    walks: input,
    taken,
    hasTotals = false,
  }: FoldWindow<T>,
  {
    threshold,
    cluster,
    boxed,
    ends,
    openSites = [],
    snap,
    joinPieces,
    clusterJunctions,
  }: FoldWindowOptions,
): TotalsFolded<T> {
  const haplotypesIn = haplotypeCounter(tracks)
  const frame = referenceFrame(refNames, refLengths, refBase)
  const isOpen = openSiteTest(openSites, frame.siteOf)
  const walks = prepareWalks(input, frame, threshold, ends, joinPieces)
  const { leaderOf, openLeaderOf } = siteLeaders(
    walks,
    frame,
    haplotypesIn,
    { threshold, cluster, clusterJunctions },
    isOpen,
  )
  const snapOf = snapLeaders(walks, leaderOf, isOpen, haplotypesIn, frame, {
    threshold,
    snap,
  })
  const drawn = drawnWalks(walks, leaderOf, snapOf)
  const backbone = buildBackbone(drawn, frame, threshold, taken)
  const fold: Fold = {
    frame,
    threshold,
    boxed,
    clusterJunctions,
    isOpen,
    leaderOf,
    backbone,
    nodes: nodeRegistry(frame, backbone, taken),
    branches: branchRegistry(),
  }
  const foldedWalks = drawn.map(walk => foldWalk(fold, walk))
  const { referenceTrack, haplotypeTracks, trackOfWalk } = foldedTracks(
    foldedWalks,
    {
      tracks,
      reference,
      referenceSequence: backbone.segments.map(segment => segment.name),
      carried: carriedBranches(fold.branches),
      haplotypesIn,
    },
  )
  const refLength = frame.offsets.at(-1)!
  const refWalk = {
    name: referenceTrack.name,
    count: referenceTrack.count,
    track: 0,
    originalBp: refLength,
    foldedBp: refLength,
    insertedBp: 0,
    skippedBp: 0,
    clippedBp: 0,
    outerBp: 0,
    lengthOnlyBp: 0,
    steps: [],
  } satisfies FoldedWalk
  const walkOfInput = new Map(
    foldedWalks.map(({ walk, sequence: _, ...amounts }) => [
      walk.index,
      {
        name: walk.name,
        count: walk.count,
        track: trackOfWalk.get(walk.index) ?? 0,
        ...amounts,
      } satisfies TotalsWalk,
    ]),
  )
  const branches = listBranches(fold.branches, fold.nodes, {
    haplotypesIn,
    openLeaderOf,
    trackOfWalk,
  })
  const result: TotalsFolded<T> = {
    folded: true,
    threshold,
    ...(cluster && snap > 0 ? { snap } : {}),
    haplotypes: haplotypesOf(tracks),
    nodes: fold.nodes.nodeList(),
    tracks: [referenceTrack, ...haplotypeTracks],
    members: fold.nodes.memberLists(),
    branches,
    ...(hasTotals
      ? {}
      : foldedSites(drawn, frame, haplotypesIn, walk =>
          haplotypeKey(tracks, walk),
        )),
    walks: tracks.map((_, index) => walkOfInput.get(index) ?? refWalk),
  }
  return result
}
