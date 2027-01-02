# Runs and open ends

## Walks as runs

The fold reads a walk as stretches of the reference and the bp it has of its own
between them, so it can take the walks in that form too, without a node for
every step:

```ts
import { foldRuns } from '@jbrowse/graph-fold'

const fold = foldRuns(
  {
    reference: { track: { name: 'GRCh38#0#chr6' }, nodes, starts },
    tracks,
    offsets,
    stretches: { starts: stretchStarts, bp, against, offBefore },
    leadBp,
    tailBp,
  },
  { threshold: 1000 },
)
```

- `reference.nodes` are the reference's nodes in its order, each
  `{ name, sequenceLength }` of 1 bp or more, and `starts` where each begins
- `tracks` are the other walks, each
  `{ name, count, haplotype, sourceTrackID, indexOfFirstBase }` as in
  [Input](result.md#input) without `sequence`
- Walk `t`'s stretches are entries `offsets[t]` to `offsets[t + 1]` of the
  `stretches` arrays, in the walk's order. A stretch is reference nodes the walk
  steps one after another: it starts at the start of a reference node,
  `starts[k]`, and covers `bp[k]` of whole nodes. `against[k]` is not 0 where
  the walk takes them against the reference, last node first, and `offBefore[k]`
  is the bp the walk has of its own between the stretch before and this one. A
  walk's first stretch has `offBefore` 0
- `stretches.lengthOnlyBefore[k]`, optional, says where all of `offBefore[k]` is
  stretches whose sequence the caller does not hold, as `foldGraph` takes nodes
  marked `lengthOnly`: the name of the one length-only node it is, or a list of
  the length-only nodes it is in walk order, each `{ name, bp }` of 1 bp or
  more, whose `bp` sum to `offBefore[k]`. The walk steps each forward, and the
  fold judges them as it judges the same nodes stepped one after another by
  `foldGraph`. Leave it undefined elsewhere; `null`, which JSON makes of
  undefined in a list, reads as absent too
- `foldedAway`, optional, is what the caller left out of the stretches because
  the fold would hide it, see [Changes folded away](#changes-folded-away)
- `leadBp[t]` and `tailBp[t]` are the bp the walk has of its own before its
  first stretch and after its last
- The options are `foldGraph`'s, without `reference`
- The result is the one `foldGraph` gives for the same walks as steps, with the
  reference first and the tracks after it, except for `members`, which lists
  only reference nodes: the sequence off the reference has no node names here
- `foldRuns` refuses a stretch that is not on the given reference nodes, so a
  host reading runs with @gmod/gfa-tabix reads them with `contained: true`,
  which splits each walk where it steps onto reference outside the window and
  its context
- Positions are `starts`, so `reference.track.indexOfFirstBase` may be left out;
  given, it must be `starts[0]`
- Runs the fold cannot read come back unfolded, with `reason` naming the walk or
  node: a stretch that does not start and end on reference nodes, own bp before
  a first stretch given in its `offBefore`, a length-only node named before a
  stretch with no own bp before it, listed length-only nodes whose bp are not
  its `offBefore` or one of 0 bp, a `lengthOnlyBefore` that is neither a name
  nor such a list, a reference node of 0 bp, whose position no stretch can tell
  from its neighbour's, one whose length is negative or not finite, reference
  nodes whose starts leave a gap or overlap, `offsets` that run backwards, a
  column of `stretches` shorter than the last of `offsets`, own bp that are
  negative or not finite, and a `count` that is; a `count` of 0 folds
- `foldRunsProblems(input, result)` lists the broken invariants `foldProblems`
  lists
- Its work grows with the stretches and what lies between them, not with the
  reference steps they cover, so a window of many walks over the same reference
  folds without a node for each of their steps. `foldGraph` reads every step
  once and then works the same way

## Changes folded away

Over megabases nearly every stretch ends at a change of a few bp that the fold
then hides. A reader that knows the threshold can leave those out: a stretch
goes on over them, and `foldedAway` says what they were. Its `bp` is then the
reference from its first base to its last, with what the walk skips inside it
and without what the walk adds there. The fold needs `foldedAway` to know how
long each walk is, how much of it was folded away, and what a change drawn
joins.

`foldedAway` takes one of two forms:

```ts
const by = { threshold: 1000, apart: APART_BP }
const foldedAway =
  // each change, with its place
  { ...by, kind: 'changes', from, to, order, starts, skippedBp, addedBp }
// or the bp of each stretch in all
const totals = { ...by, kind: 'totals', addedBp, skippedBp }
```

- `threshold` is the one the caller folded at, and `apart` how many bp of
  reference read part two changes for it. A fold under that threshold, or one
  that joins changes by another distance than `APART_BP`, comes back unfolded
  with the reason, since changes it draws can be among those left out

- In `changes`, change `c` leaves the reference at `starts[c]`, skips
  `skippedBp[c]` of it and adds `addedBp[c]`. It starts and ends on the
  reference's nodes, inside the stretch. Many walks can take one change, which
  is listed once
- `order` holds the numbers of those inside stretch `k`, in the walk's order, at
  `from[k]` up to `to[k]`
- In `totals`, stretch `k` adds `addedBp[k]` and skips `skippedBp[k]` in all
- The arrays by stretch, `from` and `to` or those of `totals`, have the entries
  that the `stretches` arrays have. A host that takes some of the stretches
  picks theirs from each

The fold of `changes` is the one of the same walks with every change a gap
between two stretches, field for field, whichever changes the caller left out. A
change the fold needs is opened again: one that joins another, and one where a
walk reads the reference twice.

`totals` say nothing of where in a stretch a change lies. Where the caller keeps
the changes below, what the fold gives is what it gives for the whole runs, or
it is absent:

| What the fold gives                                 | With `totals`                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `mergedSites` and `partlyMergedSites`               | Absent                                                                                                          |
| A step's `insertedBp` and `skippedBp`               | Absent where a stretch that adds or skips some bp covers other nodes too. The walk's own sums are there         |
| A step's `skippedBp`, `passedBp` and `turnedBp`     | Absent where the walk passes the node in a run that the fold dropped and that skips some bp                     |
| A step's `largestInsertedBp` and `largestSkippedBp` | Absent where bp were added or skipped inside a stretch there                                                    |
| `members`                                           | Can also list reference nodes that no walk reads there: a stretch says which nodes it spans, not which it skips |

A node in `passedNodes` lacks `reversed` where the walk reads it both ways and
skips some bp there.

In TypeScript `foldRuns` gives a `TotalsFoldResult` for an input whose
`foldedAway` is, or can be, `FoldedTotals`. In it these fields are optional. Any
other input gives a `FoldResult`, where they are always there. A program that
holds either form types its input `RunsInput<T, RunsFoldedAway>`. An input of
type `any`, as runs that a worker sends often are, gives a `FoldResult` whatever
it holds, so give those runs their type first.

A fold of totals with a `snap` over `APART_BP` comes back unfolded with the
reason: it could jump changes that the caller did not keep.

### Which walks are on a node, with totals

Do not count or name the walks on a reference node in a fold of `totals`. A
stretch goes on over what was folded away in it, so a walk can skip the whole of
a node that its track steps, or that its `passedNodes` list. Two signs tell a
program that it has such a fold:

- The fold has no `mergedSites`. Nor can it say how many variants it hides
- A step lacks `skippedBp`: how many bp of the node the walk reads is not known.
  Do not take the missing number for 0

So a caller that gives totals has to keep these as gaps between stretches:

- Changes of the threshold or more, and those that together reach it, less than
  `APART_BP` apart
- Changes less than `APART_BP` from one it keeps, from a turn or a jump, or from
  where a walk ends
- Changes that skip the whole of a piece of reference between two places where a
  stretch of any walk starts or ends. Without them more walks skip a node that
  their track steps
- Changes in reference that the walk passes twice the same way
- The change beside each place where the fold can cut a stretch. Where a walk
  passes reference twice the same way, the fold draws the later pass from where
  the earlier one ends, or, read from its other end, the earlier pass from where
  the later one starts. What lies between is drawn as sequence added there, and
  its length is exact only where no change folded away lies between the cut and
  the last gap before it: `totals` don't say on which side of the cut a change
  is, and the fold leaves them all with the part it keeps. So the caller keeps
  the last change that the later pass reaches before the place where the earlier
  ends, and the first that the earlier pass reaches after the place where the
  later starts. A stretch that ends where the next begins, with no change
  between, does as well. The later pass can start before the earlier did: a walk
  that reads 4,000 to 4,400 and then 1,000 on is drawn from 4,400 on, with what
  it read from 1,000 to 4,400 added there

And where it cuts a stretch, at a window's edge for one, it has to say how much
of the stretch's bp lies in the part it gives.

A graph-fold before 6.3.0 ignores `foldedAway`: it draws a walk's sequence at
other lengths than it has, so it lists branches that no haplotype has and misses
others, and says that nothing was folded away. With an older version, give the
runs whole: do not ask a reader for runs folded at a threshold.

## Open ends

A walk's piece in a window can start or end inside it: the walk may truly end
there, or leave the reference outside the window and rejoin it inside, or the
other way round. The tracks alone cannot tell these apart, so without more the
fold lists such a piece as a branch where it starts or ends, with no node
(`anchored: false`). `ends`, an option of `foldGraph` and a field of the runs
input, says what lies past each end:

```ts
const ends = {
  before: { kinds, pos, reversed, ownBp, missingBp },
  after: { kinds, pos, reversed, ownBp, missingBp },
}
```

- `before` describes what lies before each walk's first step, `after` what lies
  after its last, one entry per track: for `foldGraph` per input track, the
  reference's entry unread; for `foldRuns` per walk of `tracks`
- `kinds[t]` is what lies past that end, in the words of the runs reader of
  @gmod/gfa-tabix, formerly @jbrowse/graph-walks: `beyond`, a departure whose
  far end is next on the reference past the stretch read, the same way round;
  `elsewhere`, any other departure: one whose far end is reversed, on the other
  side, or inside the stretch read; `edge`, no departure, and the end lies on
  the edge of the stretch read, so what the walk does next is not known;
  `nowhere`, no departure, and the walk has no further step on the reference
  past it
- For a departure, `pos` is its far breakpoint on the reference, where the walk
  leaves it before the piece or rejoins it after, `reversed` is not 0 where the
  far step runs against the reference, `ownBp` is the bp the walk has of its own
  between the two breakpoints, the piece's own bp before its first or after its
  last reference step among them, and `missingBp` how many of them the file
  lacks

Only a `beyond` departure is drawn, where its far breakpoint lies past the
window on the side the piece comes from or goes to and its far step runs the
same way as the piece, whether or not the file holds all its bp:

- The fold makes a branch of it by the rule's sizes, from its whole own bp and
  the reference between its two breakpoints, of form `departure`, with
  `open: true` and `beyond`, the far breakpoint. `refStart` and `refEnd` are
  clamped to the reference passed in, the window and any context the host read
  past it
- Its own bp are a node, `open:<node>:<side>:<bp>:<beyond>`, `<side>` being
  `left` or `right` of the reference node it hangs from, that the walk steps at
  the breakpoint inside the window in place of the `lead:` or `tail:` node. The
  walk's `clippedBp` there is the departure's own bp that lie outside the piece.
  Under the threshold the node is of 0 bp, `open:<node>:<side>:0:<beyond>`, so
  the walk still steps a node where it leaves the window, and the departure's
  own bp are folded away on that step
- The fold states nothing about how much of a node's sequence the file holds: a
  departure whose own bp the file lacks some or all of opens as one it holds
  whole, and its node is no different. A host that draws sequence the file lacks
  apart, as a hollow node, reads `missingBp` from the `ends` it passed in
- The branch does not depend on which way the contig is written, so both
  directions of one departure are one branch
- With `cluster`, open branches of one breakpoint inside the window and one
  beyond it cluster by own bp as other alleles do. An open branch never joins
  one inside the window

Every other end draws nothing: an `edge`, an `elsewhere` departure, a `beyond`
departure that runs the other way or whose far breakpoint is inside the window
or past its other side, and `nowhere`. The bp the piece has of its own past its
first or last reference step are its walk's `outerBp`, in no node and no branch,
and in none of the amounts the fold hides, since a reader that cuts a window
keeps only so much past a piece's ends and that length is not a fact of the
haplotype. A `nowhere` end, where the walk has no further step on the reference,
is still listed as a `walk-end` branch where the walk starts or ends, and an
inversion at that end is not marked `open`. An `elsewhere` end whose far step is
past the reference given, and on the other strand from the walk's run at that
end, is listed as a `strand-switch` branch,
`strand switch at 75,206,200, 439 haplotypes`. It gives the place alone: from
one breakpoint the fold cannot tell which side of it is inverted, so walks that
read either side are carriers of one branch, or of two where they also skip
reference between its sides. Where the run at that end is itself listed as an
`inversion`, that branch stands for the turn. The place is the end of the last
run the fold keeps, as a `walk-end`'s is. The others are listed as nothing: the
walk is neither said to end there nor to continue past the window. A piece on
one strand whose two ends are both `elsewhere`, with far steps on the other
strand, is an inversion and not two strand switches, see
[Folding](folding.md#the-rule).

- Walks that fold to the same steps but differ past their ends, an open branch,
  a walk end or a strand switch one has and another lacks, are separate tracks,
  so a branch's `tracks` hold its carriers alone
- `kinds` may also be the numbers of that reader's `END_KINDS`, which this
  package exports in the same order
- Ends the fold cannot read come back unfolded with a reason: a table of another
  length than the walks, a kind not among the four, a departure without a finite
  `pos`, `ownBp` and `missingBp`, or one whose `missingBp` is more than its
  `ownBp`
