# Limits

- **Driven by steps, or runs, and by ends only where given.** The fold reads the
  tracks handed to the layout, so it folds a graph from any source. Without
  [`ends`](runs.md#open-ends), a walk whose piece in the window starts or ends
  inside it is listed as a branch where it starts or ends, whatever lies past
  that end
- **An open end is not joined to the walk's other piece in the window.** A
  departure whose far end is inside the window leaves its two pieces as two
  walks. Given `ends`, neither is said to start or end there, and the departure
  draws no branch, so a branch at its site does not count that walk. Without
  `ends`, each is listed as starting or ending inside the window
- **`walk ends inside the window` is true of the contig.** Given a `nowhere`
  end, the contig has no further step on the reference there; the haplotype may
  carry on in another contig
- **A walk whose departure spans the whole window is not in it.** It has no
  piece there, so it is in no count of the window
- **A branch node says where and how long, not what.** It groups haplotypes by
  where they leave the reference, where they rejoin it and how long their own
  sequence is there. Their sequence inside it is never compared: two alleles of
  one length at one site are one branch whatever their sequence, and a clustered
  site joins every length it carries, so two haplotypes in one node can differ
  inside it by much more than the threshold, by kilobases in a large repeat.
  `members` lists the nodes of every allele it holds
- **A replacement folds where each side is under the threshold.** A detour is
  kept where its own sequence or the reference it replaces reaches the
  threshold, never their sum, so at 1000 bp a walk that puts 999 bp in place of
  999 bp folds into the reference, a difference of 1,998 bp that no branch
  reports. The walk's step there says so, with `insertedBp` and `skippedBp` of
  999 each
- **A change in pieces is joined by length alone.** Pieces under the threshold
  with little reference between them are [one detour](folding.md#the-rule), and
  the reference the walk reads between them counts as its own sequence there,
  which its branch does not say. A piece just under the threshold beside one
  over it is not joined: at 1000 bp, 990 bp and 1,010 bp skipped either side of
  2 bp read are a deletion of 1,010 bp and 990 bp folded away. Nor is a piece
  joined to a departure past the window: at 1000 bp, 700 bp and 800 bp skipped
  either side of 2 bp read are a deletion of 1,502 bp, and nothing where the
  window ends inside the 800. In a short repeat the walks break at different
  places, so joined changes there are many branches of few haplotypes:
  chr14:34,543,000-34,562,000 at 50 bp has 233, or 74 clustered, where joining
  none gave 143 and 46. `snap: 50` draws the 74 as 50.
  [`branchGroups`](result.md#fewer-labels) puts the 74 under 25 labels and the
  50 under 24
- **A branch counts the haplotypes of its exact breakpoints.** The alleles of
  one repeat can leave the reference a few bp apart, each a branch with its own
  count, clustered or not, so a count is the least that carry such a change and
  not its allele frequency. `branchGroups` counts the near ones together, see
  [Fewer labels](result.md#fewer-labels), and `snap` draws them as one, see
  [Near breakpoints](folding.md#near-breakpoints)
- **An inversion's length is the reference it spans.** A walk that turns and
  jumps most of what lies between, `a -d -b e` with `b` and `d` 1 bp and 9,998
  bp between them, has an inversion of 10 kb and a deletion of 9,998 bp
- **A duplication the graph holds off the reference is an insertion.** C4 and
  the KIV-2 repeat fold as insertions and replacements; nothing says the
  inserted sequence is a copy
- **A jump is a deletion even where the walk comes back.** On AMY1 a walk jumps
  94.2 kb and later walks part of that reference on another pass. The branch
  says `deletion`, which is the step the walk takes there and not a statement
  that the haplotype lacks the sequence; the repeat branches over the same
  reference say what it walks
- **A repeat is cut where the pass count changes.** A walk with three copies of
  one stretch and two of the next gets two repeat branches, and walks with
  different ends get different branches, so AMY1 at 5000 bp has 26 of them. They
  are not clustered
- **A clustered junction joins near lengths, whatever their sequence.** Those
  less than the threshold apart or within a tenth of the longer are one branch:
  with `cluster`, AMY1's 95 `junction` branches are 7, one of them 55 alleles of
  75 to 77.9 kb on 161 haplotypes. A length between two groups goes with the one
  more haplotypes are in, so one haplotype more can move it. An insertion's
  alleles still join at any length
- **An inversion inside an inversion is two inversions.** `A -D C -B E` reports
  `B` and `D` inverted and `C` not, which is the route and not the nesting. No
  window with one was found: none of the 142 windows over the inversions of the
  HPRC structural record table has a walk of that shape at 50 bp
- **Nothing is nested.** A variant inside a kept insertion changes that
  insertion's length and makes it another allele. A big detour inside an
  inversion is kept
- **A reversed pass can be part box and part loop.** With `inversions: 'box'`,
  where a pass takes a repeat and, beside it, reference it alone walks that is
  under the threshold, the repeat's copies are boxed and the rest is drawn as
  the walk steps it, since no branch reports it reversed
- **Close breakpoints leave short backbone nodes.** The chr1 window keeps a 1 bp
  node between a deletion's end and a replacement's end one bp apart; chr14
  keeps one of 1 bp and C4 ones of 6 and 9 bp. `snap` leaves fewer
- **A walk that lies wholly inside an inversion** takes every step reversed, as
  does a walk written against the reference. The fold cannot tell them apart,
  reports no inversion for either, and draws both reversed over the merged
  nodes, each as its twin stored forward would be drawn. A walk whose two ends
  run opposite ways is read in the direction of most of its reference bp, and a
  tie falls the same way for the walk and its twin, see
  [the rule](folding.md#the-rule)
- **One breakpoint of an inversion is a strand switch.** A window that holds
  only one of the two lists a `strand-switch` branch there where the caller
  gives [`ends`](runs.md#open-ends), and nothing without them. It gives no size,
  and does not say which side is inverted. A window over both gives the
  `inversion`
- **A turn across a gap in a contig can go unlisted.** Where a contig turns onto
  the other strand with sequence the graph lacks between, and both its pieces
  are in the window, each is drawn and no branch marks the turn. Two haplotypes
  were so in 141 windows of 100 kb over HPRC loci rich in inversions
- **A walk folds alike stored either way only where it can be told from its
  twin.** One whose twin steps the same reference nodes at the same places and
  differs only in the direction of sequence off the reference, `r0 x -r0` and
  `r0 -x -r0`, folds to one track both ways, so the twin's track is not the
  walk's reversed. A walk with no reference step is one `off:` node stepped
  forward however it is stored
- **Fragments are walks unless the caller names their haplotype.** Without
  `haplotype`, a haplotype in two walks counts twice in `haplotypes` and in a
  branch both walks carry. The AMY1 window has 490 walks under 464 haplotype
  names, the reference among them, and the windows above are counted by walk
- **Passes are counted walk by walk.** A haplotype whose walks pass a repeat a
  different number of times counts under each of their entries in `copies`, so
  those can add up to more than the branch's `haplotypes`
- **A short run at a walk's end can take an insertion with it.** A run under the
  threshold at an end the walk is read to is dropped where less than the
  threshold of the walk's own sequence lies between it and the next run, and all
  it holds goes to the walk's `outerBp`, an insertion over the threshold inside
  it too. `-a2 x -a1 y p q` starting `nowhere`, `x` of 3,000 bp, `a1`, `a2` and
  `y` of 100, leaves 3,300 bp in `outerBp` at a threshold of 2,500
- **A graph whose reference revisits a node is never folded,** however far the
  revisit is from the window. No pggb window of a human graph was run
