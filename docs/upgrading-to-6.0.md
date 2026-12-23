# From 5.x to 6.0.0

- With `cluster`, sequence between two runs of a walk, a branch of form
  `junction`, joins at any length where its walks leave and enter the reference
  by the same nodes, as the alleles of a site do, see
  [Clustering](folding.md#clustering). Such a branch and its node have `cluster`
  and the branch `alleles`, which only a `detour` or a `departure` had, and its
  walks can share a track. It has no `site`, so `openSites` opens it only as
  `'all'`. On AMY1 at 5000 bp, 164 branches are 74 and 166 tracks 99
- `foldRuns` refuses, with a reason, `offsets` that run backwards, a column of
  `stretches` shorter than the last of them, and own bp that are negative or not
  finite, which it folded as if they were not there
- `snap`, 0 by default, draws an allele at the breakpoints of a more carried one
  a few bp away, see [Near breakpoints](folding.md#near-breakpoints). Without it
  every walk is still drawn leaving and rejoining the reference where it does
