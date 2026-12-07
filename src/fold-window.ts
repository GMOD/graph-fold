import { buildBackbone } from './backbone.ts'
import { listBranches } from './branch-list.ts'
import { branchRegistry } from './branches.ts'
import { foldWalk } from './fold-walk.ts'
import { haplotypeCounter, haplotypesOf } from './haplotypes.ts'
import { nodeRegistry } from './node-registry.ts'
import { referenceFrame } from './reference.ts'
import { drawnWalks, openSiteTest, siteLeaders } from './sites.ts'
import { foldedTracks } from './tracks.ts'
import { prepareWalks } from './walk-runs.ts'

import type { Fold } from './fold-state.ts'
import type {
  Folded,
  FoldedWalk,
  SiteRef,
  WalkEnds,
  WalkFields,
} from './types.ts'
import type { FoldWindow } from './window.ts'

export function foldWindow<T extends WalkFields>(
  {
    tracks,
    reference,
    refNames,
    refLengths,
    refBase,
    walks: input,
    taken,
  }: FoldWindow<T>,
  threshold: number,
  cluster: boolean,
  boxed: boolean,
  ends: WalkEnds | undefined,
  openSites: readonly SiteRef[] | 'all' = [],
) {
  const haplotypesIn = haplotypeCounter(tracks)
  const frame = referenceFrame(refNames, refLengths, refBase)
  const isOpen = openSiteTest(openSites, frame.siteOf)
  const walks = prepareWalks(input, frame, threshold, ends)
  const { leaderOf, openLeaderOf } = siteLeaders(
    walks,
    haplotypesIn,
    threshold,
    cluster,
    isOpen,
  )
  const drawn = drawnWalks(walks, leaderOf)
  const backbone = buildBackbone(drawn, frame, threshold, taken)
  const fold: Fold = {
    frame,
    threshold,
    boxed,
    isOpen,
    leaderOf,
    backbone,
    nodes: nodeRegistry(frame, backbone, taken),
    branches: branchRegistry(ends),
  }
  const foldedWalks = drawn.map(walk => foldWalk(fold, walk))
  const { referenceTrack, haplotypeTracks, trackOfWalk } = foldedTracks(
    tracks,
    reference,
    backbone.segments.map(segment => segment.name),
    foldedWalks,
    fold.branches.marked,
    haplotypesIn,
  )
  const refLength = frame.offsets.at(-1)!
  const refWalk: FoldedWalk = {
    name: referenceTrack.name,
    freq: referenceTrack.freq,
    track: 0,
    originalBp: refLength,
    foldedBp: refLength,
    insertedBp: 0,
    skippedBp: 0,
    clippedBp: 0,
    outerBp: 0,
    lengthOnlyBp: 0,
    steps: [],
  }
  const walkOfInput = new Map(
    foldedWalks.map(({ walk, sequence: _, ...amounts }) => {
      const folded: FoldedWalk = {
        name: walk.name,
        freq: walk.freq,
        track: trackOfWalk.get(walk.index) ?? 0,
        ...amounts,
      }
      return [walk.index, folded]
    }),
  )
  const branches = listBranches(fold.branches, fold.nodes, {
    haplotypesIn,
    openLeaderOf,
    trackOfWalk,
  })
  const result: Folded<T> = {
    folded: true,
    threshold,
    haplotypes: haplotypesOf(tracks),
    nodes: fold.nodes.nodeList(),
    tracks: [referenceTrack, ...haplotypeTracks],
    members: fold.nodes.memberLists(),
    branches,
    walks: tracks.map((_, index) => walkOfInput.get(index) ?? refWalk),
  }
  return result
}
