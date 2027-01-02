export interface InputNode {
  name: string
  sequenceLength?: number
  seq?: string
  lengthOnly?: boolean
}

export interface WalkFields {
  name?: string
  count?: number
  haplotype?: string
  indexOfFirstBase?: number
  sourceTrackID?: number
}

export interface InputTrack extends WalkFields {
  sequence: string[]
}

export type EndKind = 'beyond' | 'elsewhere' | 'edge' | 'nowhere'

export interface EndTable {
  kinds: ArrayLike<EndKind> | ArrayLike<number>
  pos: ArrayLike<number>
  reversed: ArrayLike<number>
  ownBp: ArrayLike<number>
  missingBp: ArrayLike<number>
}

export interface WalkEnds {
  before: EndTable
  after: EndTable
}

export interface ReferenceNode {
  name: string
  sequenceLength: number
}

export interface RunsReference<T extends WalkFields = WalkFields> {
  track: T
  nodes: ReferenceNode[]
  starts: ArrayLike<number>
}

// one of the length-only nodes a walk steps between two stretches, in walk
// order, and its bp
export interface LengthOnlyStretch {
  name: string
  bp: number
}

export interface RunsStretches {
  starts: ArrayLike<number>
  bp: ArrayLike<number>
  against: ArrayLike<number>
  offBefore: ArrayLike<number>
  // where all of a stretch's offBefore is stretches the caller knows the
  // length of and holds no sequence of: the name of the one length-only node
  // it is, or the length-only nodes it is in walk order, each with its bp,
  // which sum to offBefore, as foldGraph takes nodes marked lengthOnly
  lengthOnlyBefore?: ArrayLike<
    string | readonly LengthOnlyStretch[] | undefined
  >
}

// What a caller left out of the stretches because the fold would hide it. A
// stretch spans the reference skipped in it, so its bp hold that, and do not
// hold the bp added in it
export type RunsFoldedAway = FoldedChanges | FoldedTotals

// The rule the caller folded by. A fold is refused under `threshold`, and where
// `apart`, the bp of reference read that part two changes, is not `APART_BP`
export interface FoldedBy {
  threshold: number
  apart: number
}

// Each change by itself, with its place. Change `c` leaves the reference at
// `starts[c]`, skips `skippedBp[c]` of it and adds `addedBp[c]`. `order` holds
// the numbers of the changes inside stretch `k`, in the walk's order, at
// `from[k]` up to `to[k]`
export interface FoldedChanges extends FoldedBy {
  kind: 'changes'
  from: ArrayLike<number>
  to: ArrayLike<number>
  order: ArrayLike<number>
  starts: ArrayLike<number>
  skippedBp: ArrayLike<number>
  addedBp: ArrayLike<number>
}

// The bp added and skipped inside each stretch, in all, with no places
export interface FoldedTotals extends FoldedBy {
  kind: 'totals'
  addedBp: ArrayLike<number>
  skippedBp: ArrayLike<number>
}

// `F` is the form of `foldedAway`. `foldRuns` gives a `TotalsFoldResult` of an
// input whose `F` can be `FoldedTotals`, and a `FoldResult` of any other
export interface RunsInput<
  T extends WalkFields = WalkFields,
  F extends RunsFoldedAway = FoldedChanges,
> {
  reference: RunsReference<T>
  tracks: T[]
  offsets: ArrayLike<number>
  stretches: RunsStretches
  foldedAway?: F
  leadBp: ArrayLike<number>
  tailBp: ArrayLike<number>
  ends?: WalkEnds
}

// A site: where the walks of its alleles leave the reference and rejoin it, in
// reference bp, an open arm's far position filling the side past the window
export interface SiteRef {
  leaves: number
  rejoins: number
}

export interface MergedSite extends SiteRef {
  haplotypes: number
}

export interface FoldOptions {
  threshold?: number
  // every allele of a site that carries sequence of its own is one band,
  // whatever its length; those of a site in `openSites`, or of every site
  // where it is 'all', join only where their lengths differ by less than the
  // threshold. Sequence between two runs of a walk joins where its lengths are
  // that near or within a tenth of the longer, unless `clusterJunctions` is
  // false, and only 'all' opens it
  cluster?: boolean
  openSites?: SiteRef[] | 'all'
  // with `cluster`, how far apart in bp the breakpoints of two alleles may lie
  // for the less carried to be drawn at the other's: each of the two this far
  // at most, and together moved by less than the threshold. 0, no walk is drawn
  // leaving or rejoining the reference but where it does
  snap?: number
  // whether a change the graph breaks into pieces, each under the threshold, is
  // one detour. false folds each piece away
  joinPieces?: boolean
  // whether `cluster` joins sequence between two runs of a walk. false draws a
  // branch for each length it has
  clusterJunctions?: boolean
  reference?: number
  referenceRevisits?: number
  inversions?: 'walk' | 'box'
  ends?: WalkEnds
}

export type RunsFoldOptions = Omit<FoldOptions, 'reference' | 'ends'>

export interface LengthGroup {
  length: number
  minLength: number
  maxLength: number
}

export interface ClusterInfo {
  members: number
  minLength: number
  maxLength: number
  haplotypes: number
  // on a site drawn closed: the nodes the site draws open, each at its most
  // carried length, with the least and most own sequence of the alleles it
  // holds, shortest first
  groups?: LengthGroup[]
}

export interface FoldedNode {
  name: string
  sequenceLength: number
  kind: 'reference' | 'branch'
  refStart?: number
  refEnd?: number
  cluster?: ClusterInfo
  invertedOf?: string
  replaces?: { refStart: number; refEnd: number }
  site?: SiteRef
  lengthOnly?: boolean
}

export interface BpSpread {
  min: number
  median: number
  max: number
}

export interface TrackVariation {
  foldedAwayBp: BpSpread
  insertedBp: BpSpread
  skippedBp: BpSpread
  lengthOnlyBp: BpSpread
}

export interface FoldedTrackFields {
  id: number
  name: string
  label: string
  sequence: string[]
  count: number
  haplotypes: number
  sourceTrackID: number
  names: string[]
  variation: TrackVariation
}

export type FoldedTrack<T extends WalkFields = InputTrack> = T &
  FoldedTrackFields

export type BranchKind = 'insertion' | 'deletion' | 'inversion' | 'other'

export type BranchForm =
  | 'detour'
  | 'departure'
  | 'walk-end'
  | 'strand-switch'
  | 'repeat'
  | 'out-of-order'
  | 'inversion'
  | 'overhang'
  | 'junction'
  | 'length-only'

export interface BranchAllele {
  refStart: number
  refEnd: number
  insertedBp: number
  deletedBp: number
  haplotypes: number
}

export interface BranchCopies {
  passes: number
  reversed: number
  haplotypes: number
  tracks: number[]
}

export interface Branch {
  kind: BranchKind
  form: BranchForm
  insertedBp: number
  deletedBp: number
  refStart: number
  refEnd: number
  haplotypes: number
  tracks: number[]
  anchored: boolean
  nodes: string[]
  from?: string
  to?: string
  open?: boolean
  beyond?: number
  cluster?: ClusterInfo
  alleles?: BranchAllele[]
  copies?: BranchCopies[]
  site?: SiteRef
}

// branches of one form and kind whose places and sizes are near those of the
// most carried of them, under one label
export interface BranchGroup {
  // the most carried first
  branches: Branch[]
  // the alleles of the group's branches, a cluster's each counted
  alleles: number
  // the distinct haplotypes that carry any of them
  haplotypes: number
  tracks: number[]
  label: string
}

export interface BranchGroupOptions {
  // how far apart, in bp, two branches' breakpoints may lie in one group
  within?: number
}

export interface CommonTracks<T extends WalkFields = InputTrack> {
  nodes: FoldedNode[]
  // the reference, then the most carried first, each with the `id` it has in
  // the fold
  tracks: FoldedTrack<T>[]
  // those a track here carries, each counting its carriers in the whole fold
  branches: Branch[]
  hidden: { tracks: number; haplotypes: number; branches: number }
  label: string
}

export interface FoldedStep {
  step: number
  node: string
  insertedBp: number
  skippedBp: number
  clippedBp: number
  largestInsertedBp: number
  largestSkippedBp: number
  // of skippedBp and clippedBp, the bp the walk does read, in a run the fold
  // dropped anywhere in the walk, as an inversion under the threshold is, and
  // of those the bp it reads the other way than the step; absent where it
  // passes none. A walk is on a reference node of 1 bp or more, or its
  // inverted copy, where it reads 1 bp or more of it, length - skippedBp -
  // clippedBp + passedBp above 0, and on a zero-length one only where it lists
  // it in `passedNodes`
  passedBp?: number
  turnedBp?: number
}

// a folded reference node the walk is among the walkers of, though no step of
// its track counts it there: one of 1 bp or more that it reads only in runs the
// fold dropped or between the pieces of one change, where its track has no step
// on the node nor on its inverted copy, and every zero-length one its input
// steps, in a run kept or dropped, whatever its track steps. The walk takes no
// route there and none of its bp are counted there. `reversed` where it reads
// the node reverse complemented, against the reference: more of the node's bp
// that way than along it, each counted once whichever runs read it, or, of a
// zero-length node, at every step it takes on it
export interface PassedNode {
  node: string
  reversed: boolean
}

export interface FoldedWalk {
  name: string
  count: number
  track: number
  originalBp: number
  foldedBp: number
  insertedBp: number
  skippedBp: number
  clippedBp: number
  outerBp: number
  lengthOnlyBp: number
  steps: FoldedStep[]
  passedNodes?: PassedNode[]
}

interface FoldSummary {
  threshold: number
  haplotypes: number
  members: Record<string, string[]>
  branches: Branch[]
  walks: FoldedWalk[]
}

export interface Folded<T extends WalkFields = InputTrack> extends FoldSummary {
  folded: true
  // where the fold was given one above 0, with `cluster`
  snap?: number
  nodes: FoldedNode[]
  tracks: FoldedTrack<T>[]
  mergedSites: MergedSite[]
  // the sites some walks draw a branch at and others fold into the backbone,
  // with the haplotypes that only fold there
  partlyMergedSites: MergedSite[]
}

export interface Unfolded<
  N extends InputNode = InputNode,
  T extends WalkFields = InputTrack,
> extends FoldSummary {
  folded: false
  reason: string
  nodes: N[]
  tracks: T[]
}

export type FoldResult<
  N extends InputNode = InputNode,
  T extends WalkFields = InputTrack,
> = Folded<T> | Unfolded<N, T>

type PartlyKnown<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>

// A step of a fold of `FoldedTotals`. The bp that can't be known from them are
// absent: `insertedBp` and `skippedBp` where a stretch that adds or skips some
// covers other nodes too, the largest where any were added or skipped in one,
// and `skippedBp`, `passedBp` and `turnedBp` where the walk passes the node in a
// dropped run that skips some. So without `skippedBp` how many bp of the node
// the walk reads is not known (docs/runs.md)
export type TotalsStep = PartlyKnown<
  FoldedStep,
  'insertedBp' | 'skippedBp' | 'largestInsertedBp' | 'largestSkippedBp'
>

// `reversed` is absent where the walk reads the node both ways and skips some bp
// there
export type TotalsPassedNode = PartlyKnown<PassedNode, 'reversed'>

export interface TotalsWalk extends Omit<FoldedWalk, 'steps' | 'passedNodes'> {
  steps: TotalsStep[]
  passedNodes?: TotalsPassedNode[]
}

// A fold of runs whose `foldedAway` can be `FoldedTotals`: a number it can't
// know from them is absent. `mergedSites` and `partlyMergedSites` are there only
// where it was given none
export interface TotalsFolded<T extends WalkFields = InputTrack> extends Omit<
  Folded<T>,
  'walks' | 'mergedSites' | 'partlyMergedSites'
> {
  walks: TotalsWalk[]
  mergedSites?: MergedSite[]
  partlyMergedSites?: MergedSite[]
}

export type TotalsFoldResult<
  N extends InputNode = InputNode,
  T extends WalkFields = InputTrack,
> = TotalsFolded<T> | Unfolded<N, T>
