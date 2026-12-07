# From 2.2.0 to 3.0.0

What changed for a consumer since 2.2.0. Code that reads a result needs no
change: no field was removed or renamed, and the options are as they were. Code
that builds a `Branch` itself, such as a test fixture or a mock of `foldGraph`,
must add `form`; TypeScript asks for it. Some windows fold differently, as
below, and names the fold makes can differ, which is why they are
[opaque](result.md#node-names).

## Added

- **`Branch.form`, required, and the type `BranchForm`.** Every branch from
  `foldGraph` and `foldRuns` says what it is: `detour`, `departure`, `walk-end`,
  `repeat`, `out-of-order`, `inversion`, `overhang`, `junction` or
  `length-only`, see [Result](result.md#folded). Tell branches of kind `other`
  apart by `form`, where code tested which fields were there or how a node's
  name began
- **`bpLabel` prints Mb** from 999,500 bp: `2.5 Mb` where it printed `2500 kb`,
  and `1 Mb` for 999,999 bp
- **`foldProblems` checks more:** a branch whose fields are not those of its
  `form`; a branch whose carrier does not step its nodes between its `from` and
  `to`; a track that steps a branch node no branch lists; a track whose
  `variation` is not that of its walks; reference nodes that do not tile the
  reference; a branch outside the reference or whose `deletedBp` is not its
  span; two nodes of one name; a walk step that names another node than its
  track steps there; and a stepped node no folded node holds. It no longer
  reports a step no walk has a base on where a walk's only step on a backbone
  node is a 0 bp reference node

## Changed

- **A walk stored back to front folds like its twin stored forward.** It steps
  the same nodes reversed and carries the same branches, where the two drew
  apart. `r1 r2 z` and `-z -r2 -r1` share `tail:r2:<bp>`, where the second drew
  `lead:r2:<bp>`, and `r1 x -r3` and `r3 -x -r1` share `join:r1:-r3:<bp>`. Twins
  share each walk-end, out-of-order, overhang, junction and length-only branch,
  so those count more haplotypes and tracks and there are fewer of them. Ties
  fall the same way for both, so a fold can keep another run: the twin of
  `r0 x r0 r1`, `r0` 10 bp at 50 bp, drew `-r1 -r0 tail:r0:110`, an overhang,
  and now draws `-r1 -ins:r0:110 -r0`, the walk's insertion reversed
- **Sequence off the reference is named by its place on the reference.**
  `lead:<node>` hangs before the node's start in reference order and
  `tail:<node>` past its end, however the walk is stored. `y r1 r2` and
  `z -r1 -r0`, which enter `r1` at its two ends, shared `lead:r1:<bp>` and now
  draw `lead:r1:<bp>` and `tail:r1:<bp>`, two nodes and two branches. Short
  length-only stretches joined into one node are named alike for a walk and its
  twin: `r0 q -p r1` steps `-p~q`, where it stepped `q~p`
- **A length-only node at several places is a branch at each.** An unread node
  of a repeat array at two sites reports both, each with its carriers there,
  where one branch at the first site held every walk that stepped it. Such a
  node has no `site`, `refStart`, `refEnd` or `replaces`
- **A walk that steps a length-only node in place of reference at or over the
  threshold does not carry the deletion there.** It does not jump that
  reference. Its length-only branch states the reference in `deletedBp`, kind
  `other`, whichever walk came first, so the branch's `kind` no longer depends
  on walk order
- **A name the fold makes never takes another node's.** A merged node, branch
  node, `inv:` copy or join of length-only nodes whose name an input or merged
  node has takes a `'` more, `ins:r0:80'`, where the two were one node and the
  walk's bp did not match its track
- **A run that steps back to reference wholly before the run before it is judged
  as any run.** Under the threshold it was dropped as a repeat: of `r1 r0`, `r1`
  40 bp and `r0` 20 bp at 100 bp, `r0` was `tail:r1:20`, and now the walk passes
  `r0~r1` twice. Where the backbone is cut there, the branch is `out-of-order`
- **With `inversions: 'box'`, a copy marks only reversed reference a branch
  reports.** Reversed reference a repeat covers, or that the walk alone takes
  under the threshold, is drawn as the walk steps it, where it stepped `inv:`
  copies no branch listed: `a b c -d -c -b`, `d` 40 bp at 50 bp, draws
  `a b~c -d inv:b~c`, where it stepped `inv:d`
- Length-only nodes and tracks whose names hold commas are no longer mistaken
  for others whose names join to the same text

## Docs

- A short run beside a `beyond` end is kept, as it was in 2.2.0; the docs said
  it was dropped
- Walks that step one length-only node between the same two reference steps
  share it and its branch, as they did in 2.2.0; the docs said each was a track
  of its own
- [Node names](result.md#node-names) are opaque, and the result doc lists their
  shapes for debugging
