# Input and result

## Input

- `nodes` are `{ name, sequenceLength, lengthOnly }`; a node with `seq` and no
  `sequenceLength` takes its length from `seq`. `lengthOnly: true` marks a
  stretch whose length the caller knows and whose sequence it did not read, see
  [Length-only nodes](folding.md#length-only-nodes)
- `tracks` are
  `{ name, sequence, count, haplotype, indexOfFirstBase, sourceTrackID }`, where
  `sequence` lists node names with a `-` prefix for a reversed step, `count`
  counts the haplotypes that take the walk, 1 when absent, and `haplotype` names
  the haplotype the walk is part of, see [Fragments](folding.md#fragments). Any
  other field a track has comes back on the folded track
- `fold.nodes` and `fold.tracks` are `layoutTubeMap` input whether the window
  folded or not, a branch node of 0 bp among them
- Reads are not folded. Lay a folded window out without its reads
- The reference is the first track
- The package reads node lengths, never a base, and has no dependencies

## Options

| Option              | Default | Effect                                                                                                                                                 |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `threshold`         | 50      | Smallest difference, in bp, kept as a branch; 1 or more                                                                                                |
| `cluster`           | false   | Draw every allele of one site that carries sequence as one branch, and a junction's near lengths as one, see [Clustering](folding.md#clustering)       |
| `openSites`         | none    | Sites `{ leaves, rejoins }`, or `'all'`, whose alleles join only where their lengths differ by less than `threshold`                                   |
| `snap`              | 0       | With `cluster`, draw an allele at the breakpoints of a more carried one this many bp away or less, see [Near breakpoints](folding.md#near-breakpoints) |
| `joinPieces`        | true    | Whether a change the graph breaks into pieces, each under `threshold`, is [one detour](folding.md#the-rule); false folds each piece away               |
| `clusterJunctions`  | true    | Whether `cluster` joins a junction's near lengths; false draws a branch for each, see [Clustering](folding.md#clustering)                              |
| `reference`         | 0       | Index of the reference track                                                                                                                           |
| `referenceRevisits` | none    | Nodes the reference passes twice in the whole graph; above 0 it won't fold, see [the gate](folding.md#the-gate)                                        |
| `inversions`        | 'walk'  | How an inversion is drawn, see [Inversions](folding.md#inversions)                                                                                     |
| `ends`              | none    | What lies past each walk's ends, see [Open ends](runs.md#open-ends)                                                                                    |

## Result

`foldGraph` and `foldRuns` return a `FoldResult`, which is `Folded` or
`Unfolded` by its `folded`. Both have:

- `threshold`, and `haplotypes`, the distinct haplotypes of every input track,
  the reference among them: the summed `count` where no track has a `haplotype`
- `nodes` and `tracks`, `layoutTubeMap` input
- `members`, `branches` and `walks`, empty when `folded` is false

### Unfolded

- `reason` says why the window was not folded
- `nodes` and `tracks` are the arrays the caller passed, untouched

### Folded

- `snap`, only where the fold was given one above 0 with `cluster`
- `nodes`:
  `{ name, sequenceLength, kind, refStart, refEnd, cluster, invertedOf, replaces, site, lengthOnly }`,
  `kind` being `reference` for a backbone node and `branch` for any other. A
  branch node can be of 0 bp: the node a walk steps where it leaves the window
  for a departure of fewer own bp than the threshold, see
  [Open ends](runs.md#open-ends). A walk on it reads none of its bp, so count
  the walk on it as on any node, and give it no length when drawing it.
  `lengthOnly` is on a node that stands for sequence not read: an input node
  marked so, which comes back as itself, under its own name and length, or short
  ones joined into one node named `<first>~<last>`, and is never in a `cluster`,
  see [Length-only nodes](folding.md#length-only-nodes). `replaces` is on a
  branch node whose every carrier leaves the reference at the same base and
  rejoins it at the same base: `{ refStart, refEnd }`, the reference between,
  empty where they rejoin where they left, and for a branch past the window its
  breakpoint to its far end. It is there however little reference that is, below
  the threshold too, and absent where carriers differ. `site`, on a branch node:
  `{ leaves, rejoins }`, where on the reference its carriers leave it and rejoin
  it. A branch node groups haplotypes by those two places and by the length of
  their own sequence between; that sequence is not compared, so haplotypes in
  one node can differ inside it by more than the threshold, see
  [Limits](limits.md). A length-only node stepped at more than one place, such
  as two sites, a site and a walk's end, or a site and a walk with no reference
  step, has no `site`, `refStart`, `refEnd` or `replaces`. A branch at each
  place lists it, except on a walk with no reference step, which no branch
  reports. No node states how much of its sequence the file holds: a host that
  wants that for a departure past the window reads `missingBp` from the `ends`
  it passed in
- `tracks`: the reference first, then one per distinct folded walk. Each is its
  first input walk's own fields, `sourceTrackID` among them, with these set:
  - `id`: its index in `tracks`
  - `name`: the first walk's name, and `names`: every walk's
  - `label`: the one walk's name, the haplotype where several walks of one
    haplotype share the track, or `439 haplotypes`
  - `sequence`
  - `count`: the walks it holds, each by its own `count`, and `haplotypes`: the
    distinct haplotypes they are
  - `sourceTrackID`: its `id` when the input walk had none
  - `variation`: what the track hides, see
    [What a tube hides](#what-a-tube-hides)
- `members`: for each folded node, the original node names it holds. A backbone
  node lists its reference nodes in order and then the nodes of the variants
  folded into it; an insertion lists the nodes of every allele drawn as it.
  Where a change came [in pieces](folding.md#the-rule), the node its own
  sequence is drawn in or folded into, a branch's or the backbone node before a
  deletion, also lists the reference nodes the walk reads between them, so a
  reference node can be in the lists of more than one node
- `branches`, in reference order:
  - `form`: what the branch is. Every branch has one, and it tells apart the
    branches that share kind `other`:
    - `detour`: walks leave the reference and rejoin it inside the window,
      between two reference steps, or over reference a walk leaves unwalked
      between two of its runs. It has `site`, `from` and `to`
    - `departure`: walks leave the reference inside the window and rejoin it
      past the window's edge, or leave it past the edge and rejoin it inside, as
      a `beyond` end says. It has `open` and `beyond`, see
      [Open ends](runs.md#open-ends)
    - `walk-end`: a walk that starts or ends inside the window, with no node and
      no bp, not `anchored`
    - `strand-switch`: where a walk leaves the reference in the window and goes
      on past it on the other strand, as at the one breakpoint of an inversion a
      window holds, with no node and no bp, not `anchored`. Needs `ends`, see
      [Open ends](runs.md#open-ends)
    - `repeat`: reference a walk passes more than once, with `copies`
    - `out-of-order`: reference a walk takes out of order, with no bp and its
      backbone nodes in `nodes`: `a c d b e` takes `b` after `c` and `d`
    - `inversion`: reference a walk takes against its direction, kind
      `inversion`
    - `overhang`: one node of sequence off the reference before a walk's first
      reference step or after its last, which never rejoins in the window
    - `junction`: one node of sequence a walk has of its own between two of its
      runs, as at the breakpoint of an inversion
    - `length-only`: length-only nodes alone, see
      [Length-only nodes](folding.md#length-only-nodes)
  - `length-only` says what a branch holds, where the other forms say where it
    is, and it takes precedence: length-only nodes at a place that would be a
    `detour`, `overhang` or `junction` are a `length-only` branch, so a stretch
    not read at a walk's end is `length-only`, not `overhang`. Loaded sequence
    at the same place is a branch of its own, of that place's form
  - `kind`: `insertion`, `deletion` or `other` by sizes on a `detour`, a
    `departure` or a `length-only` branch between two reference steps:
    `insertion` with only `insertedBp`, `deletion` with only `deletedBp`, and
    `other`, a replacement, with both. `inversion` on an `inversion`. `other` on
    every other form, among them an `overhang`, a `junction` and a `length-only`
    branch at a walk's end or between two runs, though they have `insertedBp`
  - Its label, as every host prints it, is `branchLabels`', see
    [Labels](#labels)
  - `insertedBp`, `deletedBp`, `refStart`, `refEnd`: positions are on the
    reference, counted from the reference track's `indexOfFirstBase`
  - `haplotypes`: the distinct haplotypes of the walks that carry it, each once
    however many of its walks take the branch and however often, and `tracks`:
    the `id` of each folded track that does
  - `copies`, only on a repeat: one `{ passes, reversed, haplotypes, tracks }`
    for each number of passes its carriers make, `reversed` being how many of
    the passes run against the walk's own direction. The track's `sequence`
    steps the nodes that many times, so a tube map draws the loops
  - `nodes`: the folded nodes that are the branch, the insertion's node or the
    inverted backbone nodes
  - `from` and `to`: the backbone nodes on either side of it. A deletion is the
    step from `from` to `to`; an inversion at the edge of the window lacks one
    of them
  - `anchored`: false for a branch with no node and no step of its own to label,
    such as where a walk ends or switches strand inside the window. Its
    `refStart` and `refEnd` are both that position. Place it at that position or
    list it beside the picture
  - `open`: an inversion none of whose walks was read past both its breakpoints
    by the threshold or more, or whose walks stop at one of them, see
    [the rule](folding.md#the-rule), or a departure that continues past the
    window, see [Open ends](runs.md#open-ends)
  - `beyond`, only on a departure that continues past the window: where on the
    reference its far end is
  - `cluster` and `alleles`, only on a clustered branch
- `mergedSites`, in reference order: each site, `{ leaves, rejoins }` as a
  branch's `site`, where every walk that leaves the reference between two steps
  of one of its runs does so by less than the threshold of its own sequence and
  of reference it skips, so the fold merged it into the backbone and drew
  nothing for it, with the `haplotypes` of those walks. A site where any walk
  draws a branch is not merged, and a run the fold drops or trims is part of the
  site between the steps around it, never a site of its own
- `partlyMergedSites`, in reference order: each site where some walks draw a
  branch and others leave the reference by too little to keep, as `mergedSites`
  lists a site where all do, with the `haplotypes` that only fold there. At a
  site whose alleles run from 48 to 82 bp, a 50 bp threshold draws some and
  folds the rest, and a branch's `haplotypes` counts the drawn alone. A site is
  its two exact breakpoints: haplotypes that leave the reference a base away, as
  in a short repeat, are at another site, so one listed nowhere here can still
  fold a change beside a branch
- `walks`: one per input track, in the order of the input: `track` is the `id`
  of its folded track, and
  `originalBp = foldedBp - skippedBp - clippedBp + insertedBp + outerBp`.
  `outerBp` is the walk's own bp before its first reference step and after its
  last where nothing is drawn for them: how much of that a window holds is set
  by how far the caller read past it, so it is no difference the fold hides and
  is in no step. `steps` lists each step of the folded track where the walk
  differs from the node drawn: `insertedBp` it has and the node lacks,
  `skippedBp` of the node it leaves out, `clippedBp` of the node past the walk's
  end, which on the node of a departure past the window is the departure's own
  bp the walk does not hold in the window, and the largest single piece of each
  the fold hid there: `largestInsertedBp`, the most bp off the reference between
  two consecutive reference steps the walk keeps, and `largestSkippedBp`, the
  most reference between two such steps. Both are under the threshold, and count
  loaded sequence only. `passedBp` is how much of what the step does not walk of
  the node, its `skippedBp` and `clippedBp`, the walk does read, in a run under
  the threshold that the fold dropped, wherever in the walk that run lies, as a
  short inversion is, and `turnedBp` how much of that it reads the other way
  than the step. Both are absent where it passes none. `lengthOnlyBp` is the bp
  of the walk's length-only nodes that the fold folded away and draws no node
  for, part of its `insertedBp`. `passedNodes`, absent where there are none,
  lists in reference order, as `{ node, reversed }`, each reference node whose
  walkers, as the next item defines them, include the walk where no step of its
  track counts it: each node of 1 bp or more it reads only in runs the fold
  dropped or between the pieces of [one change](folding.md#the-rule), as the
  carrier of a deletion in pieces reads a little of the node it jumps, where its
  track steps neither the node nor its inverted copy, and each zero-length node
  its input steps. `reversed` is true where the walk reads the node reverse
  complemented, against the reference: more of the node's bp that way than along
  it, each bp counted once however many runs read it, or, of a zero-length node,
  at every step its input takes on it. A listed node is no route: the track need
  not step it, and listing it adds nothing to `foldedBp`, `skippedBp`,
  `insertedBp` or the track's `variation`, as `passedBp` adds nothing to a
  step's: the read's bp count where the rest of the dropped run's do
- A reference node's walkers, the walks to count on it, as a hover's haplotypes
  do, are the walks whose input reads it, anywhere in the walk, in a run the
  fold kept or one it dropped. A walk reads a node of 1 bp or more where its
  input reads 1 bp or more of the reference the node holds, and a zero-length
  node where its input steps it, since a zero-length node has no bp to read. The
  folded track does not decide this: a track can step a zero-length node that
  the walk's input jumps over, or step a longer node only at a zero-length piece
  of it, which reads none of it. In the result, a walk is among the walkers of a
  node of 1 bp or more where it lists it in `passedNodes` or has a step on it,
  or on its inverted copy, with `length - skippedBp - clippedBp + passedBp`
  above 0, a step not in `steps` counting whole; and among those of a
  zero-length node only where it lists it in `passedNodes`. On a node of a
  walk's own sequence, `clippedBp` is that sequence past the read, which the
  walk has, as on an `open:` node: a walk is on it where `skippedBp` is less
  than its length, and on one of 0 bp wherever its track steps it

### Node names

A node's name is unique within a result and otherwise opaque. Names can change
between versions, as `lead:`, `tail:` and `join:` names did in 3.0.0. Classify a
node by its `kind`, `lengthOnly` and `invertedOf` and by the `form` of the
branch whose `nodes` list it, never by its name. To recognise one when
debugging:

- `r1`, `r1~r3`: a backbone node, one reference node or the run of them it
  merges. A `repeat`, `out-of-order` or `inversion` branch lists these
- `ins:r0:80`, `ins:r0:80:r2`: a `detour`'s 80 bp after `r0`, the second
  replacing reference up to `r2`
- `lead:r1:80`, `tail:r2:80`: an `overhang` before the start of `r1` or past the
  end of `r2`
- `join:r1:-r3:80`: a `junction` between a run that leaves `r1` and one that
  enters `r3` reversed
- `open:r1:right:80:5000`: a `departure` off the right of `r1` whose far end is
  at 5000, of 0 bp, `open:r1:right:0:5000`, where its own bp are under the
  threshold
- `p`, `p~q`: a `length-only` branch's node, an input node or the short ones it
  joins
- `inv:r1`, `inv:ins:…`: with `inversions: 'box'`, a copy of `r1` that an
  `inversion` or a `repeat` lists, and an insertion inside the box, which its
  `detour` lists
- `off:2:30`: the 30 bp of input track 2, a walk with no reference step and no
  branch
- `ins:r0:80'`: a name the fold makes takes a `'` more where a node has it
  already, here an input node named `ins:r0:80`

### Labels

Every renderer should print the same text, so the package makes it:

- `variationLabel(track)`: `439 haplotypes, 8 bp to 795 bp folded away in each`
- `bpLabel(bp)`: `584 bp`, `45.5 kb`, `2.5 Mb`. Under 1,000 bp it prints bp;
  from 1,000 bp, kb; from 999,500 bp, where kb would round to 1000, Mb. One
  decimal with a trailing `.0` dropped, none from 100 of the unit
- `track.label`, or `trackLabel(haplotypes, names)`
- The reference's `label` is its name, followed by `and 1 identical haplotype`
  where its track came with a `count` over 1; `referenceLabel(name, haplotypes)`
  gives the same text
- `branchLabels(result, tracks)`, one per branch in the order of
  `result.branches`, with `tracks` as `crossingHaplotypes` takes them:
  `skips 45.5 kb, 306 haplotypes`, `15.7 kb in place of 6.3 kb, 1 haplotype`,
  `adds 8.9 kb to 9.5 kb (cluster of 56 alleles), 129 haplotypes`,
  `inversion 3.2 kb, continues past the window, 37 haplotypes`, and for a branch
  of no size its place, `walk end at 72,298,388, 46 haplotypes`. Where fewer
  haplotypes than the fold took aside from the reference's cross the site, it
  counts the carriers among those that do:
  `skips 45.5 kb, 263 of 406 spanning haplotypes`. A third argument passes the
  counts where the host has them. `branchLabel(branch, crossing)` gives one
  branch's
- `crossingHaplotypes(result, tracks)`: for each branch, the haplotypes aside
  from the reference's with a walk across its site, as a VCF's AN counts called
  haplotypes and not the reference: those that carry it, those whose track steps
  the reference across both its breakpoints, and those whose track steps and
  reads reference on each side of it. Reference a walk reads only in a run the
  fold dropped does not count, since that run may lie anywhere in the walk. A
  walk that reads one side only, as one whose contig ends inside the window, has
  no data there. `tracks` is one per walk of the result: those `foldGraph` took,
  or for `foldRuns` `[reference.track, ...tracks]`. Undefined for a branch with
  no site between two reference nodes: a walk end, a strand switch, an overhang,
  a junction, a departure, a length-only stretch at a walk's end or between two
  runs, one that continues past the window, or one at the window's first or last
  reference node. A walk that steps reference on both sides of a site only by
  jumping back over it, as `f g h a` over a site at `b`, counts as crossing it.
  Without [`ends`](runs.md#open-ends), the end of a contig and the edge of the
  read look alike, so a walk cut by the read counts as no data
- `crossingWalks(result, tracks)`: for each branch of a folded result, the walks
  that `crossingHaplotypes` counts, as indices into `tracks`, for a host that
  leaves some of them out of its count. Undefined where that is
- `haplotypesBesideReference(result, tracks)`: the haplotypes the fold took
  aside from the reference's, counted as `crossingHaplotypes` counts them, which
  a branch's crossing count is of where every haplotype crosses
- `branchGroups(result, tracks, { within })`: the branches under fewer labels,
  see [Fewer labels](#fewer-labels)
- `mostCommonTracks(result, tracks, most)`: the tracks the most haplotypes take,
  see [Fewer tubes](#fewer-tubes)
- Every count of carriers a label prints is of haplotypes, never of walks

### Fewer labels

A breakpoint a few bases away is another site, so a change many haplotypes carry
can be many branches that few carry each. On chr14:34,543,000-34,562,000 at 50
bp, clustered, 15 `detour` branches in one short repeat leave and rejoin the
reference a few bp apart, none on more than 7 haplotypes. `branchGroups` puts
them under one label,
`93 bp to 190 bp in place of 2 bp to 44 bp (34 nearby alleles), 31 of 462 spanning haplotypes`,
and the window's 74 branches under 25.

- Two branches share a label where they have the same `form` and `kind`, both
  continue past the window or neither does, their `refStart`, `refEnd` and
  `beyond` each lie `within` bp of each other, and their `insertedBp` and
  `deletedBp` each differ by `within` bp or less, or by a tenth of the larger or
  less. Two insertions at one base can be 51 bp and 1.8 kb, so near breakpoints
  alone are not enough
- Each is measured against the most carried branch of its group and not against
  the next one along, so a row of near sites does not run together
- `within` is 50 by default. No value is right for every window: AMY1 at 5000 bp
  has 63 labels at any distance from 50 to 200 bp, where chr14 goes from 74
  branches to 25 labels at 50 bp, 20 at 100 and 16 at 200
- A group is `{ branches, alleles, haplotypes, tracks, label }`, `branches` the
  most carried first. Its `haplotypes` counts one that carries several of them
  once. `alleles` counts each of a cluster's
- The label gives the range of the group's sizes. A group of one branch has the
  label `branchLabels` gives it
- No branch, node or walk moves. Every branch is in one group, and the walks
  still leave and rejoin the reference where they do. A group says its changes
  are near each other and alike in size, not that they are one allele

### Fewer tubes

`mostCommonTracks` keeps the reference and the `most` tracks, 16 by default,
that the most haplotypes take, as `{ nodes, tracks, branches, hidden, label }`.
`nodes` and `tracks` go into `layoutTubeMap`, and `branches` are those a kept
track carries, each with its count over the whole window.

- **Print `label`.** What is hidden can be half the window:
  `the reference and the 16 most common of 101 other walks: 358 of 489 haplotypes; 65 of 82 changes not shown`
- `hidden` is `{ tracks, haplotypes, branches }`. A haplotype with one walk
  drawn and another not is hidden
- It takes the whole fold's groups: put a group's label at the first of its
  `branches` that is in the kept `branches`

```ts
const { nodes, tracks: tubes, branches, label } = mostCommonTracks(fold, tracks)
const layout = layoutTubeMap(nodes, tubes, [], layoutOptions)
for (const group of branchGroups(fold, tracks)) {
  const at = group.branches.find(branch => branches.includes(branch))
  if (at) {
    drawLabel(at, group.label)
  }
}
```

`foldProblems(nodes, tracks, result, ends)` lists broken invariants:

- nodes: two nodes of one name; reference nodes that do not tile the reference
  in the reference track's order
- tracks: a step on a node that is not there; a branch node that a track on the
  reference steps and no branch lists; a jump, a repeat, or reference read
  against the walk's direction, the last two of the threshold or more, that no
  branch the track carries lists; a step between two nodes where no walk has a
  base on both; a track whose `haplotypes` or `variation` is not its walks'
- counts: walk records or haplotypes that changed between the input and the
  tracks, the walks or the result's `haplotypes`; walks other in number than the
  input tracks
- walks: a walk whose bp do not reconcile, or whose `originalBp` or `foldedBp`
  is not its input's or its track's; a step named for a node its track does not
  step there; a `passedBp` of 0 or more than `skippedBp`, or a `turnedBp` over
  `passedBp`; a step that hides a piece off the reference or a skip of it at or
  over the threshold; a node of sequence that a walk with no `outerBp` steps and
  no node's `members` hold; an `outerBp` other than 0 without `ends`, or short
  of the bp past an end given as anything but a `beyond` departure
- ends: a departure of fewer own bp than its walk holds past that end, or whose
  own bp less those the file lacks are fewer than the loaded sequence its walk
  holds there, a length-only step there standing for what the file may lack
- branches: one outside the reference, or whose `deletedBp` is not the reference
  it spans, or for a departure less than it; one whose fields are not those of
  its `form`, or that has a field only another form has; one that names no
  track; one whose carrier does not step its nodes between its `from` and `to`;
  one that counts other haplotypes than its tracks hold, or more than its
  `copies`; a deletion, an inversion, an overhang or a junction on a track that
  does not take it; a junction its walks cross at another place, or whose
  alleles are not the lengths they hold there in the input, or too far from the
  one drawn; a detour whose node is not its `insertedBp` long; a cluster whose
  `haplotypes` or length span is not its alleles', or an allele off its site, by
  more than `snap` allows where it was given
- sites: one in `mergedSites` where a branch is, or in `partlyMergedSites` where
  none is

An empty list does not prove every branch is there. It does not find a missing
deletion between two of a walk's runs, as beside an inversion, a missing or
misplaced `out-of-order` or `walk-end` branch, or a wrong `open`.

## What a tube hides

A track groups the walks that fold to the same steps in the same directions, so
it is exact about its route and silent about every difference under the
threshold. On chr16 at 1000 bp the looping track is 439 haplotypes. Lowering the
threshold separates them: at 50 bp the 439 are a track of 413 and a track of 26
that carry a 584 bp deletion as well.

- How many distinct walks a track stands for is not stated, and [runs](runs.md)
  name no nodes to tell them apart. A walk with a length-only node drawn shares
  a track only with walks that step that same node, and a walk whose length-only
  nodes the fold folded away shares a track only with walks that also have some
  folded away
- `variation.foldedAwayBp` is the `min`, `median` and `max`, the median being
  the lower one where the haplotypes' weights split evenly (5 for 5 and 7), over
  the track's haplotypes, of the bp each differs from the nodes drawn: what it
  has and they lack plus what they have and it skips, leaving out its `outerBp`,
  so the figure does not grow with what the caller read past the window. This is
  the figure a renderer should quote, and `variationLabel` does
- `variation.insertedBp` and `variation.skippedBp` are the two halves, each with
  its own spread. Their sums are not `foldedAwayBp`'s, since the walk with the
  most inserted need not be the one with the most skipped
- `variation.lengthOnlyBp` is the spread of the walks' `lengthOnlyBp`: how much
  sequence not read the track folds away. A `max` over 0 marks a track whose
  route is drawn without some of what its walks were not read for

## Drawing conventions

- **Solid where a tube reads a node, pale where it passes one.** A deletion's
  tube is pale over the reference it leaves out, and an inversion's is pale on
  the two passes under the block and solid on the pass back through it
- **Chevrons point the way the tube runs,** so the pass through an inverted
  block points against the reference
- **A clustered box says it is a cluster,** by `cluster` on the node and the
  branch, with its shortest and longest allele
- **A copy box says what it copies,** see [Inversions](folding.md#inversions)
- **An unanchored branch is listed or placed, never dropped**
