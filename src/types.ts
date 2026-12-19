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

export interface RunsStretches {
  starts: ArrayLike<number>
  bp: ArrayLike<number>
  against: ArrayLike<number>
  offBefore: ArrayLike<number>
  // where all of a stretch's offBefore is one stretch the caller knows the
  // length of and holds no sequence of, the name of the length-only node it
  // is, as foldGraph takes a node marked lengthOnly
  lengthOnlyBefore?: ArrayLike<string | undefined>
}

export interface RunsInput<T extends WalkFields = WalkFields> {
  reference: RunsReference<T>
  tracks: T[]
  offsets: ArrayLike<number>
  stretches: RunsStretches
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
  // threshold
  cluster?: boolean
  openSites?: SiteRef[] | 'all'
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
  // of a node of a departure past the window, the bp of it every walk on it
  // lacks in its file: all of it where every walk lacks all its own bp there,
  // else the least, over its walks, of the bp the walk lacks and of the node's
  // bp less those the walk holds; absent where that is none
  missingBp?: number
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

export interface FoldedStep {
  step: number
  node: string
  insertedBp: number
  skippedBp: number
  clippedBp: number
  largestInsertedBp: number
  largestSkippedBp: number
  // of skippedBp, the bp the walk does pass, in a run too short to keep that
  // it steps between the two stretches skipping them, as an inversion under the
  // threshold is, and of those the bp it reads the other way than the step;
  // absent where it passes none
  passedBp?: number
  turnedBp?: number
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
  nodes: FoldedNode[]
  tracks: FoldedTrack<T>[]
  mergedSites: MergedSite[]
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
