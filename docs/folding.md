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
- A change the graph breaks into pieces, each under the threshold, with a little
  reference the walk reads between them, is one detour from the first piece to
  the last. Of `a p m q b`, `p` and `q` 700 bp and `m` 2 bp, the walk `a m b` at
  1000 bp is a deletion of 1,402 bp, as the walk `a b` is, and the 2 bp it reads
  are its own sequence there, folded away. The pieces are joined where the bp
  they insert, or the bp they skip, less the reference read between them reach
  the threshold, and nowhere on the way does that figure fall 50 bp from its
  highest: two deletions of 700 bp with 300 bp read between them stay two
  changes, and fold. A detour at or over the threshold by itself, or one that
  holds a [length-only node](#length-only-nodes), is joined to nothing.
  `joinPieces: false` joins none, and folds each piece away
- A run in the other direction is an inversion. It stays a block the walk takes
  reversed, `A -B C`, and is never a deletion
- Reference a walk passes more than once is a repeat, kind `other`, with the
  number of passes each carrier makes in `copies`. A reversed pass over
  reference the walk also passes another time is one of those passes and not an
  inversion: `A B -B C` walks `B` twice, once reversed. A reversed run is an
  inversion over the reference it alone walks
- A run spans the reference from its first reference step to its last. A run
  that steps back into the span of the run before it passes that reference
  again, a repeat. One that steps back to reference wholly before that span,
  `C D A B`, takes the reference out of order however short the step back: each
  run is judged as any run is, and where the backbone is cut between them the
  branch is form `out-of-order`
- A run passes the reference it skips under the threshold, but it can jump a
  skip that the walk reads in another run. Of `a c b d e`, every node 100 bp, at
  101 bp, the walk is drawn `a c b d~e`, taking `b` out of order, and not as
  passing `b c` twice, a repeat of reference it reads once. Two runs on one
  strand are judged so:
  - They jump nothing unless both pass the threshold or more of the same
    reference and read less than that of it in common. Where they read the
    threshold or more in common, it is a repeat, whatever one alone reads
  - Of the reference both pass, the bp both read are set against the bp in skips
    of one that the other reads. Where the first are as many or more, the two
    are copies of one stretch that differ, however many the skips are: nothing
    is jumped, and the stretch is a repeat. At chr14:19.23-19.96 Mb HG002#1
    passes 730 kb twice, and its copies differ at thousands of single bases
  - Where the first are fewer, the largest skips are jumped, by the bp the other
    run reads in each and those of one size together, until they are not. So a
    single base that differs beside a moved piece folds away, and small pieces
    read in turns are jumped where they add up to more than is read twice
  - Reference both skip counts on neither side
- Where the out-of-order branches between a walk's runs do not hold such a jump,
  an `out-of-order` branch of its own reports it, listing what it jumps,
  reference under the threshold the walk reads nowhere included, which no
  deletion reports
- Reference a walk leaves unwalked between two of its runs, as beside an
  inversion in `A -C -B E`, is a deletion when it reaches the threshold
- A run that spans less reference than the threshold is dropped where both its
  ends were read, and its bp count as the walk's own sequence there, or the
  departure's. Nothing is drawn for it, but the walk still reads that reference,
  so it stays among the walkers of the nodes there, as
  [Result](result.md#folded) states. An end was read where another run of the
  walk lies past it, or where the [ends](runs.md#open-ends) say the walk ends
  there (`nowhere`) or departs whole (`elsewhere` with `missingBp` 0). So these
  runs are kept:
  - a first or last run whose outer end was not read, so an inversion whose
    flanks are shorter than the threshold survives, and of `r1 r0`, both under
    the threshold, both runs are drawn
  - a run beside a `beyond` end: the walk goes on along the reference past the
    read, which cannot tell how far
  - a first or last run with the threshold or more of the walk's own sequence
    between it and the next run kept: dropped, that sequence would lie before
    the walk's first reference step or after its last, where it is drawn as
    nothing. The rule is tested again after each drop, so a run dropped while a
    shorter run beside it stood comes back once that run is dropped, and which
    of the two is shorter does not matter. At chr1:103.73 Mb HG03942#1's contig
    starts on 2,099 bp of reference, walks 74,997 bp of its own and turns back
    over the same reference, which a 2,500 bp threshold drew as starting at the
    turn
  - a walk's only run
- Short runs are dropped one at a time, shortest first, and of two equally
  short, the one the walk reaches first, read as below. A step back into the
  span of the run before it, by less than the threshold, folds the same way, at
  a walk's end too: of `r0 r1 r0`, both under the threshold, the second `r0` is
  sequence past the end of `r1`. A last run is not taken away so where the
  threshold or more of the walk's own sequence lies before it: of `a x a` at an
  end read, `x` of the threshold or more, both `a` are kept and `x` is drawn
- Where fewer than the threshold bp of a kept first or last run were read, that
  walk alone cannot tell the flanks of the inversion beside it from a walk that
  turns again. Where another walk was read past both breakpoints of the same
  inversion by the threshold or more, or to where it ends, the two are carriers
  of one branch; where none was, the branch is `open`. A walk that stops at one
  of the breakpoints and reads nothing past it is always in an `open` branch, so
  an inversion can have two branches over the same reference, the `open` one
  counting the walks that were not read past it
- Sequence off the reference before a walk's first reference step or after its
  last never rejoins in the window, so it is kept however short, as one node off
  the end of the reference node it hangs from, an `overhang`. A walk and its
  twin stored back to front share it: `r1 r2 z` steps `tail:r2:<bp>` and
  `-z -r2 -r1` steps `-tail:r2:<bp>`. Walks that enter `r1` at its two ends,
  `y r1` and `z -r1`, hang from two nodes, `lead:r1:<bp>` and `tail:r1:<bp>`. A
  walk that stops the threshold or more short of either end of the reference is
  drawn stopping there. What lies past such an end can be given, see
  [Open ends](runs.md#open-ends)
- Sequence a walk has of its own between two of its runs, as where it enters or
  leaves an inversion, is one node where it reaches the threshold, a `junction`.
  `r1 x -r3` and its twin `r3 -x -r1` share it, `join:r1:-r3:<bp>`, the second
  stepping it reversed, and its branch is at the end of `r1`, where the walk
  that steps it forward leaves the reference. Under the threshold, it folds into
  the reference beside it
- A walk with no step on the reference in the window is one node of its own bp,
  `off:<walk>:<bp>`. No other walk shares it, even one of the same bp or the
  same nodes: with no reference step, there is no site to name it by, and
  [runs](runs.md) carry no node names to tell two such walks apart. No branch
  reports it, since it has no position on the reference, and its bp are those
  the caller loaded
- The backbone is cut at every breakpoint a kept branch or run uses, and each
  piece between two cuts is one merged node, `<first>~<last>` where it holds
  more than one reference node
- Node names are opaque, see [Node names](result.md#node-names)
- A walk folds the same however it is stored. Its twin, stored back to front
  with its steps in reverse order and every `-` flipped, folds to the walk's
  track reversed and flipped, with the same branches. The fold reads a walk as
  stored back to front, and folds it as its twin:
  - where its first and last runs are both reversed
  - where they run opposite ways, and it walks more reference bp reversed than
    forward
  - where it walks as many bp each way, and the twin puts its reference steps,
    with their places in the walk, first in order
- A walk whose runs all lie on one strand, with both [ends](runs.md#open-ends)
  `elsewhere` departures whose far steps lie on the other, is a piece its contig
  enters and leaves on the other strand, as a cut makes of a contig that carries
  an inversion: forward, reversed, forward. It is read the way its contig runs,
  so its runs are an inversion over the reference it alone walks, ending where
  the walk turns and not `open`. Its twin, all forward between two reversed far
  steps, is the same inversion. A walk that turns at one end only, the flank of
  a turn, is read by the rules above, and a `strand-switch` branch marks a turn
  onto reference past the window
- The rules above apply to the walk as read, so a tie they meet, two runs
  equally short, two runs that walk as many bp each way or a walk that turns
  back on one node, falls the same way for the walk and its twin. Of
  `r0 x r0 r1`, with `r0` under the threshold, both keep the first `r0` and draw
  `x r0` as an insertion. A walk whose twin has the same reference steps at the
  same places, `r0 x -r0` and `r0 -x -r0`, cannot be told from it, and folds
  alike stored either way
- Walks that fold to the same steps and carry the same branches become one track
  whose `count` is their sum and whose `haplotypes` counts their distinct
  haplotypes
- Each branch's `form` names which of these it is: a `detour`, an `inversion`, a
  `repeat`, reference taken `out-of-order`, an `overhang` before a walk's first
  reference step or after its last, a `junction` between two of its runs, a
  `walk-end`, or a `departure` or a `strand-switch` past the window. Length-only
  nodes are a branch of form `length-only` wherever they are, in place of the
  form their place would give, see [Result](result.md#folded)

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
- Where the reference between two reference steps reaches the threshold and the
  loaded steps there are too short to keep, the walk jumps that reference, a
  deletion, unless a length-only node is drawn there. A walk that steps a drawn
  length-only node takes no jump and does not carry the deletion. The
  length-only branch states the reference it replaces in `deletedBp`, kind
  `other`, as for a loaded allele of its length: `r0 x p r3`, `x` 10 bp loaded
  and `p` 80 bp not read, in place of 200 bp at 50 bp, carries a `length-only`
  branch of 80 bp in place of 200, and `r0 x r3` the deletion
- A stretch at or over the threshold comes back as itself, its name and its
  length, with `lengthOnly: true`, never merged into another walk's allele or
  into a cluster. It sits beside the loaded allele there, in the order of the
  walk read forward, as [above](#the-rule). Walks that step the same node
  between the same two reference steps share it and its branch
- Short stretches between the same two reference steps, with no stretch at or
  over the threshold between them, join into one length-only node,
  `<first>~<last>`, where together they reach the threshold. Its `members` are
  the stretches it joins. A walk and its twin stored back to front share it:
  `r0 p q r1` steps `p~q` and `-r1 -q -p -r0` steps `-p~q`
- Short stretches that together stay under the threshold fold away, as loaded
  sequence of their length would. A window of a repeat array can hold thousands
  of them, and kept, each would be a box of its own. The fold states their bp as
  the walk's `lengthOnlyBp`, and keeps such a walk off the track of any walk
  that folds away none, so a renderer can mark it
- The walk leaves the reference where it does and rejoins it where it does, and
  the branch that reports the length-only nodes, of form `length-only`, lists
  them alone in `nodes`, with the haplotypes of the walks that step them there.
  A node stepped at more than one place, such as two sites of a repeat array, a
  site and a walk's end, or a site and a walk with no reference step, has no
  `site`, `refStart`, `refEnd` or `replaces`. A branch at each place lists it,
  except on a walk with no reference step, which no branch reports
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
  `count` among them. A walk without one is a haplotype of its own, `count` of
  them, so a caller that passes none gets the counts it always had
- Name a haplotype only on a track that is one walk. A track that already merges
  several walks under its first walk's name, with `count` counting them, stands
  for haplotypes whose names are gone; given that one name, it would merge with
  another of that haplotype's tracks and count as the larger `count` alone.
  Leave `haplotype` off it and it counts as its `count`
- The line above takes `sample#hap` from a PanSN name `sample#hap#contig` and
  leaves a name with fewer fields as it is. The fold reads no names itself,
  since not every name is PanSN
- A folded track's `count` is the walks it holds, each by its `count`, and its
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
- The box marks reference the fold reports reversed, so every copy a track steps
  is in a branch's `nodes`: an inversion's, or a repeat's, which names the
  copies its reversed passes step beside the nodes its other passes step.
  Reference a walk takes reversed that neither reports, under the threshold and
  beside a repeat, is drawn as the walk steps it, so one pass can be part box
  and part loop: at 50 bp, with `d` 40 bp and the rest 100, `a b c -d -c -b`
  steps `a b~c -d inv:b~c`
- **A renderer must mark a copy.** It is the reference box read backwards, not
  new sequence, and `invertedOf` is the only thing that says so. The picture
  above fills it with arrows against the reference and ties it to the box it
  copies
- A copy is named `inv:` and the node's name, `inv:B`
- Which runs are the inverted pass is decided walk by walk: a run against the
  direction of the walk's first and last runs, or, where those run opposite
  ways, against the direction of most of its reference bp, and where it walks as
  many each way, against the way it is read. A walk stored back to front with no
  inversion gets no copy, and one with an inversion steps `-inv:B`
- A block that another kept branch cuts is one copy per piece, in the order the
  carrier walks them. An insertion between two copies becomes a node of its own,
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
- Breakpoints a few bp apart, as in a short repeat, are other sites, and each is
  drawn unless `snap` is given, see [Near breakpoints](#near-breakpoints)
- Sequence between two runs of a walk, a `junction`, joins too, unless
  `clusterJunctions` is false, where the walks leave the reference by one end of
  a node and enter it by one end of another, but not at any length. The length
  with the most haplotypes near it leads, and those near it join it: less than
  the threshold away, or within a tenth of the longer. Of lengths with as many
  near them the most carried leads, then the shortest. On AMY1 at 5000 bp, 55
  lengths from 75 to 77.9 kb on 161 haplotypes, none on more than 13, are one
  node, and 35 from 72.4 to 116 kb at another place are three, on 11, 22 and 6
- Inversions, repeats and overhangs are not clustered

### Sites

- Every branch of a detour or a departure past the window, and its node, has
  `site: { leaves, rejoins }`: where its walks leave the reference and rejoin
  it, in reference bp. A length-only node stepped at more than one place is the
  exception: its branches between two reference steps have a `site`, and the
  node has none. A departure past the window fills the side past it with its far
  position, so a site has the same `site` in a narrow read as in a wide one
- A site in `openSites`, or every site where it is `'all'`, is drawn open: its
  alleles join only where their lengths differ by less than the threshold, the
  most carried leading. A length cluster is no fact of the data and moves with
  the threshold; the band of a closed site does not
- A junction has no site, so naming one in `openSites` does not open it: only
  `'all'` does. Its `cluster.groups` say what it is drawn as then
- A closed band's `cluster.groups` lists the nodes the site would draw open,
  shortest first: each at its most carried length, with the least and most own
  bp of the alleles it holds, all within the threshold of that length. Opening
  the site draws a node for each group longer than 0 bp, at its length, and
  without `snap` changes no other node
- foldProblems holds a band's count to the haplotypes of its tracks and its
  cluster, its range to its alleles' extremes, and every allele to the band's
  site, or a junction's to the sequence each walk holds there in the input

### Near breakpoints

By default every walk is drawn leaving and rejoining the reference where it
does, so the alleles of a short repeat, which break a few bp apart from one
haplotype to the next, are a branch each with a reference node of a few bp
between them. `snap: 50`, with `cluster: true`, draws an allele at the
breakpoints of a more carried one near it:

- Each of its two breakpoints is within `snap` bp of the other's, and the two
  together move by less than the threshold, so a walk is never drawn further off
  its route than a difference the fold hides anywhere
- An insertion joins only insertions, a deletion only deletions and a
  replacement only replacements, and those that insert only where the two
  lengths are within `snap` bp or a tenth of the longer, so a 1.6 kb insertion
  is not drawn as a 12.2 kb one 1 bp away. Of a site's alleles, drawn as one at
  any length, the most carried one's is compared
- The branch is at the most carried allele's breakpoints, and its `alleles` list
  each at its own, with its haplotypes: the count of a snapped branch is of all
  of them, and says no haplotype has that allele alone
- The bp a walk is drawn off its route are in its `steps`, as `insertedBp` and
  `skippedBp`. They can be all of a short reference node, and are not in
  `largestInsertedBp` or `largestSkippedBp`
- An allele stays at its own breakpoints where its walk would step no reference
  between it and the detour beside it, where a length-only node lies in it, and
  at an open site. It stays there too where the reference it would move over
  lies in another run of its walk, so a walk's repeats and inversions are those
  it has without `snap`
- Junctions, departures past the window, inversions, and a deletion between two
  runs of a walk, as beside an inversion, are not snapped
- Opening a site in `openSites` also draws the alleles snapped to it at their
  own breakpoints, which changes nodes beside it, and its `cluster.groups` are
  of the alleles drawn at the site, less any snapped from it to another
- `result.snap` states it, which `foldProblems` reads to hold each allele to it

At 50 bp, clustered, chr14:34,543,000-34,562,000 goes from 74 branches and 116
nodes to 50 branches and 88 nodes. Where it draws no fewer, as on
chr1:72,298,000-72,349,000, nothing is lost by leaving it out. To keep the
drawing exact and only have fewer labels, use
[`branchGroups`](result.md#fewer-labels).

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
  node that is not among the nodes or whose length is negative or not finite;
  `reason` names the track and node. A node no track steps is not checked. Nor
  is it folded at a threshold under 1 bp, where every step on the reference
  would be a breakpoint, or where a track's `count` is negative or not finite; a
  `count` of 0 folds
