# @jbrowse/graph-fold

In a pangenome graph, many people's genomes share one reference genome, and in a
tube map every difference, even a single letter, is a branch of its own.
`@jbrowse/graph-fold` merges every difference smaller than a threshold into the
reference and keeps the large ones, the structural variants. It takes and
returns the nodes and tracks of
[@jbrowse/tubemap-core](https://github.com/GMOD/tubemap-core)'s `layoutTubeMap`.

![Before: three people's DNA drawn along a gray reference genome, covered in tiny bumps wherever they differ, even by one letter. After: straight lines with only a deletion, an insertion and an inversion left. A panel on the right gives the rule: every difference sorted by size, and those under a line you pick, here 1,000 letters, merge into the reference while bigger ones are kept](docs/hero.svg)

## Install

```bash
npm install @jbrowse/graph-fold
```

## Usage

```ts
import { foldGraph } from '@jbrowse/graph-fold'
import { layoutTubeMap } from '@jbrowse/tubemap-core'

const fold = foldGraph(nodes, tracks, {
  threshold: 1000,
  referenceRevisits: tables.revisited,
})
const layout = layoutTubeMap(fold.nodes, fold.tracks, [], layoutOptions)
if (fold.folded) {
  for (const branch of fold.branches) {
    console.log(branch.form, branch.kind, branch.deletedBp, branch.haplotypes) // detour deletion 45516 306
  }
}
```

- `nodes` and `tracks` are what `layoutTubeMap` takes, the reference track
  first, and `fold.nodes` and `fold.tracks` go straight back into it
- A node marked `lengthOnly: true`, a stretch whose sequence the caller did not
  read, comes back as itself wherever the fold keeps it, shared only by walks
  that step that same node, and the bp of those it folds away are the walk's
  `lengthOnlyBp`, see [Length-only nodes](docs/folding.md#length-only-nodes)
- `branch.form` says what a branch is, a `detour`, `inversion`, `repeat` and so
  on, and `kind` what its sizes make it, see [Result](docs/result.md#folded).
  Node names are opaque: classify a node by its fields and the `form` of the
  branch that lists it, see [Node names](docs/result.md#node-names)
- `tables` is the cut's tables from
  [@gmod/gfa-tabix](https://github.com/GMOD/gfa-tabix-js)
- `foldRuns` takes the same walks as stretches of the reference instead of node
  steps, and `ends` says what lies past each end of a walk's piece in the
  window, see [Runs and open ends](docs/runs.md)

## Docs

- [Input and result](docs/result.md): every field in and out, the options, and
  labels
- [How a window folds](docs/folding.md): what is kept and what is merged
- [Runs and open ends](docs/runs.md): walks as stretches, and what lies past a
  window's edge
- [Windows folded](docs/windows.md): real examples, before and after
- [Limits](docs/limits.md): what the fold can't tell apart
- [Upgrading to 2.3](docs/upgrading-to-2.3.md): what changed since 2.2.0
- [Migrating to 0.1.0](docs/migrating-to-0.1.0.md): what changed in 0.1.0

## License

MIT
