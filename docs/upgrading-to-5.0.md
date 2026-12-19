# From 4.x to 5.0.0

A walk that leaves the window for reference past its edge is drawn whether or
not the file holds all of its own sequence there, and a deletion past the edge
gets a node of 0 bp to end on. Results folded without `ends` are unchanged.

- A `beyond` departure past the window whose own bp the file lacks some or all
  of opens as any other does, with a node of all its own bp, where it drew
  nothing before. The fold says nothing of what the file lacks: a host that
  draws only the nodes draws that sequence as solid. To draw it apart, as a
  hollow node, read `missingBp` from the `ends` you passed in
- A departure past the window of fewer own bp than the threshold, a deletion
  running past the edge, steps a branch node of 0 bp where its walk leaves the
  window, `open:<node>:<side>:0:<beyond>`, in `nodes`, in its walk's track and
  in the branch's `nodes`. Count a walk on such a node as on any other, though
  it reads none of its bp, and give the node no length when drawing it
- The own bp of a departure that either change opens count as its walk's
  `clippedBp`, or as `insertedBp`, which `variation.foldedAwayBp` and
  `variationLabel` include, where they were its `outerBp`
- A branch or cluster can count more haplotypes, the departures that now open
  joining it: at chr1:2.63 Mb in HPRC v2.1 at 1 kb a cluster of 5 haplotypes is
  171
- `ends` that state more bp missing than a departure's own bp are refused with a
  reason, and `foldProblems` lists a departure whose own bp less those missing
  are fewer than the loaded sequence its walk holds past that end
