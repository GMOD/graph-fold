# How a window folds

## The rule

- The reference track is the backbone. Each other walk is read as runs: steps on
  reference nodes in one direction and in reference order. Small gaps do not end
  a run, so SNPs inside an inversion leave it one run
- Inside a run, a detour between two consecutive reference steps is big when its
  own length, or the reference it replaces, reaches the threshold. A big detour
  is kept; every other one is merged into the reference
  - own length big, no reference replaced: an insertion
  - replaced reference big, own length small: a deletion, a jump between two
    backbone nodes
  - own length big and any reference replaced, however little: a replacement,
    kind `other`
  - a kept detour leaves the backbone where the walk leaves it and rejoins it
    where the walk rejoins it, so the few bp an insertion replaces are a
    backbone node of their own that its walks go round
- A run in the other direction is an inversion. It stays a block the walk takes
  reversed, `A -B C`, and is never a deletion
- Reference a walk passes more than once is a repeat, kind `other`, with the
  number of passes each carrier makes in `copies`. A reversed pass over
  reference the walk also passes another time is one of those passes and not an
  inversion: `A B -B C` walks `B` twice, once reversed. A reversed run is an
  inversion over the reference it alone walks
- A run that steps back onto reference the run before it spans, from the first
  reference step of the one to the last of the other, passes that reference
  again. One that steps back to reference wholly before it, `C D A B`, takes the
  reference out of order, form `out-of-order`, however short the step back, and
  each of its runs is judged as any run is
- Reference a walk leaves unwalked between two of its runs, as beside an
  inversion in `A -C -B E`, is a deletion when it reaches the threshold
- A run that spans less reference than the threshold is not a run when both its
  ends were read: another run of the walk follows it, or the
  [ends](runs.md#open-ends) say the walk ends there (`nowhere`) or departs whole
  (`elsewhere` with `missingBp` 0). Its bp count as the walk's own sequence
  there, or the departure's. A step back onto reference the run before it spans
  folds the same way where it steps back less than the threshold, at a walk's
  end too: of `r0 r1 r0`, both under the threshold, the second `r0` is sequence
  past the end of `r1`. A run beside a `beyond` end is kept: the walk goes on
  along the reference past the read, which cannot tell how far. A walk's only
  run is kept. Of two runs equally short, the one the walk reaches first, read
  as below, goes first
- A first or last run whose outer end was not read is never dropped for being
  short, so an inversion whose flanks are shorter than the threshold survives,
  and of `r1 r0`, both under the threshold, both runs are drawn. Where fewer
  than the threshold bp of such a run were read, the inversion beside it is
  `open`: the read cannot tell its flanks from a walk that turns again
- Sequence off the reference before a walk's first reference step or after its
  last never rejoins in the window, so it is kept however short, as a node named
  by the reference node it hangs from and the side: `lead:<node>:<bp>` before
  the node's start in reference order, `tail:<node>:<bp>` past its end. A walk
  that takes that node reversed steps it reversed, so `r1 r2 z` and its twin
  stored back to front, `-z -r2 -r1`, share one node and one branch,
  `tail:r2:<bp>`, the second stepping it `-tail:r2:<bp>`. Walks that enter `r1`
  at its two ends, `y r1` and `z -r1`, hang from two nodes, `lead:r1:<bp>` and
  `tail:r1:<bp>`. A walk that stops the threshold or more short of either end of
  the reference is drawn stopping there. What lies past such an end can be
  given, see [Open ends](runs.md#open-ends)
- Sequence a walk has of its own between two of its runs, as where it enters or
  leaves an inversion, is a node `join:<from>:<to>:<bp>` where it reaches the
  threshold, `<from>` and `<to>` being the reference steps on either side as the
  walk takes them, or as its twin stored back to front takes them where the twin
  takes fewer reversed. Where each takes one reversed, the name starts at the
  node earlier on the reference. `r1 x -r3` and `r3 -x -r1` both step
  `join:r1:-r3:<bp>`, the second reversed, and its branch is where the walk that
  steps it forward leaves the reference, the end of `r1`. Where the walk turns
  back on one node, `r0 r1 x -r1`, the node is `join:r1:-r1:<bp>`, stepped
  forward by the walk read forward and reversed by its twin. Under the
  threshold, it folds into the reference beside it
- A walk with no step on the reference in the window is one node of its own bp,
  `off:<walk>:<bp>`, `<walk>` being its index among the tracks. No other walk
  shares it, even one of the same bp or the same nodes: with no reference step,
  there is no site to name it by, and [runs](runs.md) carry no node names to
  tell two such walks apart. No branch reports it, since it has no position on
  the reference, and its bp are those the caller loaded
- The backbone is cut at every breakpoint a kept branch or run uses, and each
  piece between two cuts is one merged node, `<first>~<last>` where it holds
  more than one reference node
- A name the fold makes, of a merged node, a branch node such as `ins:…`,
  `lead:…` or `off:…`, a copy or a join of length-only nodes, takes a `'` more
  where an input node or a merged node has it already, until none does, so it
  never merges with another node
- A walk folds the same however it is stored: its twin stored back to front,
  steps in reverse order with every `-` flipped, folds to the walk's track
  reversed and flipped, with the same branches. The fold reads a walk as stored
  back to front where its first and last runs are both reversed, or, where they
  run opposite ways, where it walks more reference bp reversed than forward, and
  then folds it as its twin. Where it walks as many bp each way, it reads the
  walk whichever way puts its reference steps, with their places in the walk,
  first in order. The rules above apply to the walk read that way, so a tie they
  meet, two runs equally short, two runs that walk as many bp each way or a walk
  that turns back on one node, falls the same way for the walk and its twin. Of
  `r0 x r0 r1`, with `r0` under the threshold, both keep the first `r0` and draw
  `x r0` as an insertion. A walk whose twin has the same reference steps at the
  same places, `r0 x -r0` and `r0 -x -r0`, cannot be told from it, and folds
  alike stored either way
- Walks that fold to the same steps become one track whose `freq` is their sum
  and whose `haplotypes` counts their distinct haplotypes
- Each branch's `form` names which of these it is: a `detour`, an `inversion`, a
  `repeat`, reference taken `out-of-order`, an `overhang` before a walk's first
  reference step or after its last, a `junction` between two of its runs, a
  `walk-end`, a `departure` past the window or `length-only` nodes, see
  [Result](result.md#folded)

## Length-only nodes

A caller that cuts a window from a larger file may leave some stretches of a
walk unread and stand one node in for each, with the stretch's length. Mark such
a node `lengthOnly: true`. Its sequence is unknown, so the fold cannot say it
matches any other walk's allele, and it keeps the stretch to the walks that step
that same node:

- Between two reference steps the fold judges the stretches not read apart from
  the loaded steps beside them. The loaded steps fold as any allele of their
  length would, so they merge with another walk that carries them, and the
  stretches not read are judged on their own bp
- Loaded steps too short to keep, in place of reference at or over the
  threshold, are a deletion only where no stretch not read is drawn beside them.
  A walk that steps a length-only node there does not jump, so it carries no
  deletion, and the length-only node's branch states the reference it replaces,
  as one `other` branch would for the stretch loaded
- A stretch at or over the threshold comes back as itself, its name and its
  length, with `lengthOnly: true`, never merged into another walk's allele or
  into a cluster. It sits beside the loaded allele there, in the order of the
  walk read forward, as [above](#the-rule). Walks that step the same node
  between the same two reference steps share it and its branch
- Short stretches between the same two reference steps, with no stretch at or
  over the threshold between them, join into one length-only node,
  `<first>~<last>`, where together they reach the threshold. Its `members` are
  the stretches it joins. `<first>` and `<last>` follow whichever of the two
  ways the stretches can be stored takes fewer of them reversed, or, where both
  take as many, puts its names first in order, or, where the two read alike, the
  way the walk is read, so a walk and its twin stored back to front name it
  alike, one of them stepping it reversed
- Short stretches that together stay under the threshold fold away, as loaded
  sequence of their length would. A window of a repeat array can hold thousands
  of them, and kept, each would be a box of its own. The fold states their bp as
  the walk's `lengthOnlyBp`, and keeps such a walk off the track of any walk
  that folds away none, so a renderer can mark it
- The walk leaves the reference where it does and rejoins it where it does, and
  the branch that reports the length-only nodes, of form `length-only`, lists
  them alone in `nodes`, with the haplotypes of the walks that step them there.
  A node that walks step at more than one place, at two sites, as a repeat array
  can, or at a site and at a walk's end or on a walk with no reference step, is
  a branch at each, and the node itself has no `site`, `refStart`, `refEnd` or
  `replaces`
- Where nothing loaded is there to fold into, on a walk with no reference step,
  before its first reference step or after its last, every stretch not read is
  drawn, short ones joined. Where `ends` are given, an end that holds a
  length-only node draws no open branch: its length-only nodes are drawn and its
  loaded bp there are the walk's `outerBp`

## Fragments

A haplotype can come into a window as several walks: two contigs of one
assembly, or two pieces of one contig. In chr3:162,650,000-163,050,000 HG03654#1
is two walks, so the window has 465 walks of 464 haplotypes. Give each walk its
haplotype and the fold counts it once:

```ts
const named = tracks.map(t => ({
  ...t,
  haplotype: t.name.split('#', 2).join('#'),
}))
```

- Walks that share a `haplotype` are one haplotype, counted once, as the largest
  `freq` among them. A walk without one is a haplotype of its own, `freq` of
  them, so a caller that passes none gets the counts it always had
- Name a haplotype only on a track that is one walk. A track that already merges
  several walks under its first walk's name, with `freq` counting them, stands
  for haplotypes whose names are gone; given that one name, it would merge with
  another of that haplotype's tracks and count as the larger `freq` alone. Leave
  `haplotype` off it and it counts as its `freq`
- The line above takes `sample#hap` from a PanSN name `sample#hap#contig` and
  leaves a name with fewer fields as it is. The fold reads no names itself,
  since not every name is PanSN
- A folded track's `freq` is the walks it holds, each by its `freq`, and its
  `haplotypes` the distinct haplotypes they are. Labels print `haplotypes`
- A haplotype whose walks fold to two tracks counts once on each, so the tracks'
  `haplotypes` can add up to more than the fold's `haplotypes`, which counts it
  once. A branch counts each haplotype once over all its tracks
- A haplotype with several walks on one track differs from it by what they
  differ by together, in `variation`
- Filled from the names, the chr3 window counts 464 haplotypes, and its
  deletions of 114 kb, 21.9 kb and 6.2 kb 239, 88 and 209 of 464. Unfilled, it
  counts 465

## Inversions

By default a carrier's walk is the true one, `A -B C`: it steps the reference
node `B` reversed, and a tube map draws the loop, as in the first picture.

With `inversions: 'box'` the carriers step through a copy of the block instead,
`A inv:B C`, in the direction they travel:

![chr16 folded at 1000 bp with the inversion boxed: a second box under the reference box](chr16-inversion-fold-1000-box.png)

- Use the loop where tubes are drawn one per walk: it is the walk, and nothing
  is drawn twice. Use the box where the picture is banded, since bands are per
  step and draw the loop as two long edges under the block with nothing inside
  it
- A copy node has `kind: 'branch'`, the length and reference span of the node it
  copies, and `invertedOf`, that node's name. The inversion branch's `nodes`
  name the copies, and `members` lists what each holds
- **A renderer must mark a copy.** It is the reference box read backwards, not
  new sequence, and `invertedOf` is the only thing that says so. The picture
  above fills it with arrows against the reference and ties it to the box it
  copies
- A copy is named `inv:` and the node's name. Where an input node has that name
  already, the copy takes a `'` more until none does
- Which steps are the inverted pass is decided walk by walk: a run against the
  direction of the walk's first and last runs, or, where those run opposite
  ways, against the direction of most of its reference bp, and where it walks as
  many each way, against the way it is read. A walk stored back to front with no
  inversion gets no copy, and one with an inversion steps `-inv:B`
- A block that another kept branch cuts is one copy per piece, in the order the
  carrier walks them. An insertion inside the block becomes a node of its own,
  `inv:ins:…`, with no `invertedOf`, listed in the insertion's `nodes` beside
  the node forward carriers take
- A [length-only node](#length-only-nodes) inside the block stays itself, shared
  with every walk that steps it there whichever way, so it has no copy, and the
  carrier steps it as its walk does: `A inv:C -P inv:B D` where the walk is
  `A -C -P -B D`. It is the one step in the box against the way the carrier
  travels, and a renderer draws it as it would in the loop

## Clustering

One site of the chr1 window has insertions of 56 lengths from 8.9 to 9.5 kb on
129 haplotypes. Without clustering each is a box:

![The chr1 window folded at 1000 bp without clustering: 57 insertion boxes in one column](chr1-deletion-fold-1000.png)

- With `cluster: true`, every allele of a site that carries sequence of its own
  joins the most carried of them, at any length: one branch whose `cluster`
  ranges over all of them and counts each haplotype once. Every walk is drawn
  leaving and rejoining the reference where it does, and only an inserted length
  moves. Alleles whose breakpoints differ by any bp stay apart, and so do
  departures past the window to different far positions. An allele with no
  sequence of its own, a deletion, joins only other deletions of its
  breakpoints, which are the same allele
- Every clustered branch, and its node, carries
  `cluster: { members, minLength, maxLength, haplotypes, groups }`, and the
  branch lists its `alleles`. `minLength` and `maxLength` are the shortest and
  longest allele's own bp: what it inserts, or what it deletes where it inserts
  nothing
- A walk drawn through a cluster keeps the difference in its `steps`, so its bp
  still reconcile
- Inversions are not clustered

### Sites

- Every branch of a detour or a departure past the window, and its node, has
  `site: { leaves, rejoins }`: where its walks leave the reference and rejoin
  it, in reference bp. A length-only node that walks step at more than one place
  is the exception: each of its branches has a `site`, and the node has none. A
  departure past the window fills the side past it with its far position, so a
  site has the same `site` in a narrow read as in a wide one
- A site in `openSites`, or every site where it is `'all'`, is drawn open: its
  alleles join only where their lengths differ by less than the threshold, the
  most carried leading. A length cluster is no fact of the data and moves with
  the threshold; the band of a closed site does not
- A closed band's `cluster.groups` lists the nodes the site would draw open,
  shortest first: each at its most carried length, with the least and most own
  bp of the alleles it holds, all within the threshold of that length. Opening
  the site draws a node for each group longer than 0 bp, at its length, and
  changes no other node
- foldProblems holds a band's count to the haplotypes of its tracks and its
  cluster, its range to its alleles' extremes, and every allele to the band's
  site

## The gate

A run off the reference is a variant only when the reference passes each node
once. Where it does not, as in a graph with a collapsed repeat, the run may be a
copy of reference sequence, and the window comes back unfolded.

- `referenceRevisits` is the number of nodes the reference passes more than once
  anywhere in the graph, not in the window.
  [@gmod/gfa-tabix](https://github.com/GMOD/gfa-tabix-js) gives it as
  `tables.revisited`, which is the walk file header's count over the whole file.
  Above 0, the window is not folded
- Absent, 0 or NaN, which @gmod/gfa-tabix gives for a header with no count, the
  fold looks at the window alone: it is not folded if its reference track steps
  a node twice
- The count is 0 for Minigraph-Cactus and minigraph graphs, whose reference is
  acyclic. A pggb graph is refused only where its reference revisits a node: a
  pggb graph of four E. coli genomes whose header counts 0 folds, and is a test
  fixture here
- A window is also not folded when it has no reference track, or a track steps a
  node that is not among the nodes; `reason` names the track and node. Nor is it
  at a threshold under 1 bp, where every step on the reference would be a
  breakpoint
