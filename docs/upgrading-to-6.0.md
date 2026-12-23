# From 5.x to 6.0.0

From 6.1.0, `joinPieces: false` and `clusterJunctions: false` turn off the first
and the fourth of these changes, for a host whose other views do not read
changes so yet.

From 6.2.0 a junction's lengths join only where they are less than the threshold
apart or within a tenth of the longer, at the length most haplotypes are near,
where they joined at any length: on AMY1 at 5000 bp the 95 junctions are 7 and
the 166 tracks 102.

- A change the graph breaks into pieces, each under the threshold, with a little
  reference the walk reads between them, is [one detour](folding.md#the-rule)
  where it folded away: a deletion of 1.4 kb whose walk keeps 2 bp in its middle
  is drawn at 1000 bp. Of six HPRC v2.1 windows, the four without a long tandem
  repeat fold as before at 50 to 5000 bp. A short repeat gains branches of few
  haplotypes: clustered, chr14:34,543,000-34,562,000 goes from 11 to 13 at 1000
  bp and from 46 to 74 at 50 bp. The sites of the pieces leave `mergedSites`
- `members` of a branch node, or of the backbone node before a deletion, can
  list reference nodes a walk reads between the pieces of such a change, which
  the backbone node there lists too. A host that maps an original node to the
  one folded node that holds it now finds more than one
- A walk's `passedNodes` can list a node it jumps, where it reads a little of it
  between the pieces of a deletion, so a deletion's carrier can be among the
  walkers of the reference it deletes
- With `cluster`, sequence between two runs of a walk, a branch of form
  `junction`, joins at any length where its walks leave and enter the reference
  by the same nodes, as the alleles of a site do, see
  [Clustering](folding.md#clustering). Such a branch and its node have `cluster`
  and the branch `alleles`, which only a `detour` or a `departure` had, and its
  walks can share a track. It has no `site`, so `openSites` opens it only as
  `'all'`. On AMY1 at 5000 bp, 95 junctions are 5 and 166 tracks 99
- `snap`, 0 by default, draws an allele at the breakpoints of a more carried one
  a few bp away, see [Near breakpoints](folding.md#near-breakpoints). Without it
  every walk is still drawn leaving and rejoining the reference where it does
- `foldRuns` refuses, with a reason, `offsets` that run backwards, a column of
  `stretches` shorter than the last of them, and own bp that are negative or not
  finite, which it folded as if they were not there
- `foldGraph` leaves the reference's own entry of `ends` unread, where one with
  no end kind refused the window
