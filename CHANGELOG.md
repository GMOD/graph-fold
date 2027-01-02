## [7.0.0](https://github.com/GMOD/graph-fold/compare/v6.4.0...v7.0.0) (2027-01-02)

### Features

- **BREAKING** Labels say skips and adds, not deletion and insertion ([896366b](https://github.com/GMOD/graph-fold/commit/896366b130f8c8d0528400046e655309f2b35a7c))

## [6.4.0](https://github.com/GMOD/graph-fold/compare/v6.3.2...v6.4.0) (2027-01-02)

### Chores

- Take @gmod/gfa-tabix 14.11.1 and @jbrowse/tubemap-core 10.1.0 ([89c3779](https://github.com/GMOD/graph-fold/commit/89c37792de7a5015fdbfff76cb0faf0442a4d2e7))

### Features

- A turn onto the other strand past the window has a label ([edd46ed](https://github.com/GMOD/graph-fold/commit/edd46ed5d14bd38353895788d30b05b64ea214fa))

## [6.3.2](https://github.com/GMOD/graph-fold/compare/v6.3.1...v6.3.2) (2026-12-31)

### Bug Fixes

- Input the fold cannot read is refused with the reason, and no longer hangs a clustered fold, throws or folds to garbage ([7191471](https://github.com/GMOD/graph-fold/commit/71914715edc9fd7e8aea33e84bdc5848c8596e04))

### Chores

- Take @gmod/gfa-tabix 14.9.0 ([4a5dade](https://github.com/GMOD/graph-fold/commit/4a5dade1136ad47906b902730afe373427bacb43))

### Performance Improvements

- Placing a walk's detours no longer compares each of its runs with every other ([ebac45c](https://github.com/GMOD/graph-fold/commit/ebac45c752ac0391782f0ae6a98cca29004e9ef3))
- Only the runs of a walk that share reference are compared for what they move ([242097f](https://github.com/GMOD/graph-fold/commit/242097fecfc5c60f7a7b830a04203c9710539e9e))
- A walk of thousands of runs folds in time that grows with them, not with their square ([6b1fdc6](https://github.com/GMOD/graph-fold/commit/6b1fdc6605bfc6f2f93954366db8fd60ee6e325d))
- A walk of many repeats, moves or deletions is reported without reading them all again for each run ([15d9fdb](https://github.com/GMOD/graph-fold/commit/15d9fdb61d9778b6c0a9bb30a65b9a85a3132d9f))

### Refactoring

- A run the end rule brings back comes back whole, without the cuts no walk could reach ([3ca477f](https://github.com/GMOD/graph-fold/commit/3ca477f01d5e2aba45354786cc8917e1ab119f96))

### Tests

- A walk that keeps its runs is long enough to time out where folding it is quadratic ([c6e7d69](https://github.com/GMOD/graph-fold/commit/c6e7d69babdb0e5f9dd357f98de257788da7cc6b))

## [6.3.1](https://github.com/GMOD/graph-fold/compare/v6.3.0...v6.3.1) (2026-12-28)

### Bug Fixes

- Two passes of the same reference that differ at many small places are a repeat, and no longer thousands of out-of-order branches of 1 bp ([5c4f53c](https://github.com/GMOD/graph-fold/commit/5c4f53cdf7d4c0e9a43e3b821397103a43907c86))

### Chores

- Take @gmod/gfa-tabix 14.8.0 ([a68a419](https://github.com/GMOD/graph-fold/commit/a68a4190338f0310bd06300d6f4fc48fca22a294))

## [6.3.0](https://github.com/GMOD/graph-fold/compare/v6.2.1...v6.3.0) (2026-12-28)

### Bug Fixes

- FoldRuns refuses a reference track that states `freq`, as foldGraph does, where it counted a reference of `freq: 7` as 1 haplotype, and names a walk without a name by its place in the result, as its other reasons do ([9266783](https://github.com/GMOD/graph-fold/commit/9266783af06265515ab304eb4e5ec14daa1f7ff3))
- FoldGraph with `cluster` never returned where only a walk of count 0 takes a length ([ccd0930](https://github.com/GMOD/graph-fold/commit/ccd0930b5b708a0768a7d44b6134b5eccead3ed6))
- A small skip no longer picks which side of a walk is called inverted ([87d9bf6](https://github.com/GMOD/graph-fold/commit/87d9bf6e0e91bd2993775f119543e42a67b84023))
- Totals folded away stay with the part of a stretch the fold keeps ([e4cdb60](https://github.com/GMOD/graph-fold/commit/e4cdb601ed6d0c15cd380e1fa48b033b26443ad3))
- Totals folded away stay on the track where a branch is drawn beside its own place ([a065bb9](https://github.com/GMOD/graph-fold/commit/a065bb946a3a5f31f8c0b49e95280b4442d99248))
- FoldRuns refuses runs folded away by another rule, and picks a walk's strand as 6.2.1 does ([bc482e2](https://github.com/GMOD/graph-fold/commit/bc482e25f393cda9cc85f0b927cc9aef06ffe1dc))
- A number a fold can't know from totals folded away is absent ([937a618](https://github.com/GMOD/graph-fold/commit/937a6189b7186c6c8fdeb0d493f5b28a33ca6c94))
- Only a fold of totals has fields that can be absent ([820b0fb](https://github.com/GMOD/graph-fold/commit/820b0fbafc33f0c2619829c069da652350d68c58))
- A fold of totals with a `snap` over APART_BP is refused ([c52eb9e](https://github.com/GMOD/graph-fold/commit/c52eb9e3dfd6636fc381e18f9dc535c1aebaad5e))

### Chores

- Test and draw with @jbrowse/tubemap-core 10.0.0, whose drawings of every window are 9.0.0's ([5c30a08](https://github.com/GMOD/graph-fold/commit/5c30a08cf51b358aee26c3732e3a5c80faa23062))
- Preversion starts with own-deps, and tests read walk files with @gmod/gfa-tabix 14.7.0 ([1f0b331](https://github.com/GMOD/graph-fold/commit/1f0b3311776e65073054a1418335904d70f66be5))

### Documentation

- The `cluster` option joins a junction's near lengths, as it has since 6.2.0, and not every one ([ff58093](https://github.com/GMOD/graph-fold/commit/ff58093694e6d7e5ae88f846684bf535f89276cc))
- FoldRuns takes what a reader folded away from 6.3.0 on ([c402f4e](https://github.com/GMOD/graph-fold/commit/c402f4e849c4f0848c3c60f719aa3f4b03a1260c))

### Features

- FoldRuns takes what a reader folded away already ([49c273f](https://github.com/GMOD/graph-fold/commit/49c273f1fe549d1c65702c1922dbb21a343924a4))

### Refactoring

- EndKind takes the table of ends where none is given, and foldWalkEnd asks an end's state once: an end with no table has no open branch, and of those with one only `nowhere` is a walk's end ([cb54034](https://github.com/GMOD/graph-fold/commit/cb54034ee880f21cba646a2182b82cbb08529cb1))
- A fold without `cluster` tallies no alleles it then drops, and foldedSites looks a step's detour up once ([2a207d8](https://github.com/GMOD/graph-fold/commit/2a207d894013b44f3b6c383fed702f5207281ca3))
- The checks read a step's node name with steps.ts, where each of the three had its own ([de93244](https://github.com/GMOD/graph-fold/commit/de932441db3dd035c764fd7632533b9f644faba1))
- Haplotypes are counted by number and a merged site keeps its walks in a list ([847aae4](https://github.com/GMOD/graph-fold/commit/847aae4800af863cdeea731a127597bafb15c110))
- A fold of many walks over many branches takes half the time ([32528b6](https://github.com/GMOD/graph-fold/commit/32528b6b058ddf14fe672a31fa1e9c19cea03087))

## [6.2.1](https://github.com/GMOD/graph-fold/compare/v6.2.0...v6.2.1) (2026-12-24)

### Bug Fixes

- A label that counts carriers among the haplotypes with a walk across the site says so, `deletion 45.5 kb, 263 of 406 spanning haplotypes`, where `263 of 406 haplotypes` read as a miscount of the haplotypes drawn ([3ae3df3](https://github.com/GMOD/graph-fold/commit/3ae3df32dcda0823e26b7cb01c2bbf37a9f31336))

## [6.2.0](https://github.com/GMOD/graph-fold/compare/v6.1.0...v6.2.0) (2026-12-24)

### Features

- `cluster` joins a junction's lengths only where they are less than the threshold apart or within a tenth of the longer, and draws them at the length most haplotypes are near, where it joined them at any length at the most carried: nine haplotypes with 415 bp and three with 49 kb at chr17:19,063,237 were one box of 418 bp, and AMY1's 72.4 to 116 kb on 39 haplotypes, drawn at 72.4, are three groups. foldProblems reads each junction against the input, the place its walks cross and the length each holds there, where it found none of eight kinds of planted fault ([464af52](https://github.com/GMOD/graph-fold/commit/464af528b5159092e9f7af5a8c83f53710d0758c))

## [6.1.0](https://github.com/GMOD/graph-fold/compare/v6.0.1...v6.1.0) (2026-12-23)

### Features

- `joinPieces: false` folds each piece of a change the graph breaks up away, and `clusterJunctions: false` draws a branch for each length of a junction, as 5.0.0 did, for a host whose other views do not read changes as 6.0.0 does yet; both are on by default ([c1b50dd](https://github.com/GMOD/graph-fold/commit/c1b50dd9db5cf4228e7feb854b2e424bd938d96e))

## [6.0.1](https://github.com/GMOD/graph-fold/compare/v6.0.0...v6.0.1) (2026-12-23)

### Bug Fixes

- A piece of a contig that lies on one strand, with both ends departing to the other, is an inversion that ends where the walk turns, where a cut that splits a contig carrying an inversion into forward, reversed and forward records drew the reversed one as a contig on the reverse strand and no inversion: chr17:44-47 Mb HG01123#1's middle record, 46,444,458 to 45,578,419, is one. foldProblems reads such a walk the same way, by the ends given ([28b3251](https://github.com/GMOD/graph-fold/commit/28b32513d19220e979ffd74edfa230e5cc98e441))
- `snap` draws an insertion only at one whose length is within `snap` bp or a tenth of the longer, as branchGroups groups them, where a 1.6 kb insertion at CYP2D6 was drawn through a 12.2 kb one 1 bp away and counted among its carriers ([19f5942](https://github.com/GMOD/graph-fold/commit/19f59426701eca6cd6d9f8ef947d63883c04d68e))

## [6.0.0](https://github.com/GMOD/graph-fold/compare/v5.0.0...v6.0.0) (2026-12-23)

### Bug Fixes

- FoldGraph leaves the reference's own entry of `ends` unread, as runs.md says, where an entry holding no end kind refused the window ([21dc394](https://github.com/GMOD/graph-fold/commit/21dc3944950d9cbc098808fd5c6a43c9b068435a))
- FoldRuns refuses offsets that run backwards, a column of the stretches shorter than they are and own bp that are negative or not finite, where a missing `against` read as an inversion and the rest folded as if absent ([ea08cb8](https://github.com/GMOD/graph-fold/commit/ea08cb86fd68d02006efe1e38b794767b1204ee8))
- FoldProblems takes a run that starts on the node the run before it ends on for a run of its own, where it joined the two into one stretch and reported the reference turned beside a repeat as an inversion no branch lists ([353541e](https://github.com/GMOD/graph-fold/commit/353541e118e1e6e56b12c83b19167994367074cc))
- FoldProblems takes a step in an inversion's box as walked where a walk takes it outside, and one outside where a walk takes it in the box, an insertion in the box among them ([f026184](https://github.com/GMOD/graph-fold/commit/f0261844177be514085588100ecd8b822bc16d23))
- Which way a walk runs counts the reference it reads between the pieces of a joined change, without which a near tie could take the wrong run for the inversion ([f76da3c](https://github.com/GMOD/graph-fold/commit/f76da3c6cf8e02576fc150044fe09bd065171344))
- `snap` moves no detour over reference another run of its walk covers, so its repeats and inversions stay its own, credits no node with a skip the drawn jump covers, and leaves a haplotype snapped to a site out of those that only fold there ([c5cab19](https://github.com/GMOD/graph-fold/commit/c5cab19596d375bcb4a28e43799e50f74574bc35))

### Chores

- Test and draw with @jbrowse/tubemap-core 9.0.0, whose layouts of every window are 8.0.0's ([7dd566c](https://github.com/GMOD/graph-fold/commit/7dd566c4ee894498c4e03d2cb4a754043a07a363))

### Documentation

- The windows' pictures and widths are tubemap-core 8.0.0's, from 6.3.0: an inversion's tube is as wide round its turns as along its rows, and nodes and columns lie closer ([6355852](https://github.com/GMOD/graph-fold/commit/6355852100a969d688b862ef6bbcba0cbeb97ea2))

### Features

- **BREAKING** With `cluster`, sequence between two runs of a walk joins at any length where its walks leave and enter the reference by the same nodes, as the alleles of a site do ([72f9a1d](https://github.com/GMOD/graph-fold/commit/72f9a1da7c5aae64396eb1623aa2a10cb03095ae))
- `snap`, with `cluster`, draws an allele at the breakpoints of a more carried one that many bp away or less ([8164b42](https://github.com/GMOD/graph-fold/commit/8164b4271d648cdcf1c3963e3a82ae4ab206c56a))
- **BREAKING** A change the graph breaks into pieces, each under the threshold, is one detour from its first piece to its last ([1ddd13b](https://github.com/GMOD/graph-fold/commit/1ddd13bd0febee10d5e8e45d1b1720c9ef88486d))

### Performance Improvements

- An allele looks for its cluster's leader among those of its own breakpoints, not every leader of the window: 4,000 clustered sites fold in 0.4 s of CPU, from 1.7 s ([1734827](https://github.com/GMOD/graph-fold/commit/1734827bed730ab3ef5b1608355243c5843a886b))

### Refactoring

- The gap between two stretches of a run is worked out in one place, gapBetween, and crossing and most-common read a step as the fold does ([022e289](https://github.com/GMOD/graph-fold/commit/022e289fded93f8351b6c3078b55081b70d94ac9))

## [5.0.0](https://github.com/GMOD/graph-fold/compare/v4.8.0...v5.0.0) (2026-12-22)

### Bug Fixes

- A short first or last run at an end the walk is read to comes back where a later drop leaves the threshold or more of the walk's own sequence between it and the run kept, and the repeat trim no longer takes away a last run with that much own sequence before it ([14a8989](https://github.com/GMOD/graph-fold/commit/14a8989c00e09355cc1f3f1a2748d70d7a53881b))
- **BREAKING** Ends that state more bp missing than a departure's own bp are refused, and foldProblems lists a departure whose own bp less those missing are fewer than the loaded sequence its walk holds past that end ([47c9f8b](https://github.com/GMOD/graph-fold/commit/47c9f8bfadc27d95bc76f5dea14e47f790762e32))
- The passes that drop, trim and bring back a walk's runs throw once past a bound instead of looping without end, and the end rule's return takes the outermost run, the one with the most of the walk's sequence before the runs kept ([074ec1c](https://github.com/GMOD/graph-fold/commit/074ec1c7c2e239d166a7c8dafed7ffc91ee93df8))

### Documentation

- Upgrading-to-5.0 lists the breaking changes of the open ends, result.md says a branch node can be 0 bp and lists what foldProblems checks as check.ts does, and runs.md says the window an open branch is clamped to is the reference passed in ([4808ebc](https://github.com/GMOD/graph-fold/commit/4808ebcac85e0968cd875da75b55c77da43eba1b))
- Result.md lists what foldProblems checks as check.ts and check-carriers.ts do, and the random goldens are those of the rebased branch ([cd3c595](https://github.com/GMOD/graph-fold/commit/cd3c595d1950a86c5acc97ca46fdddcfa286682e))
- Upgrading-to-5.0 lists the end rule, the anchored departures and foldRuns' lists of length-only nodes, and result.md the walkers of a 0 bp node ([fb93182](https://github.com/GMOD/graph-fold/commit/fb93182924c305aecce0ecccf553001d077c932e))

### Features

- **BREAKING** A departure past the window is drawn whether or not the file holds its own sequence, and one under the threshold steps a node of 0 bp ([26b888b](https://github.com/GMOD/graph-fold/commit/26b888be4ffb56f321fee19fa9034804ac0c642b))
- FoldRuns takes several length-only nodes before one stretch: `stretches.lengthOnlyBefore[k]` may list `{ name, bp }` in walk order, summing to `offBefore[k]`, each folded as foldGraph folds the same nodes stepped one after another, where a name stood for one node of all `offBefore[k]`; a host that splits HG00128#2's 33,782 bp at chr16:32.28 Mb into 9,050 bp held, 14,378 left out and 10,354 held folds the same three nodes from runs as from steps ([ece8a93](https://github.com/GMOD/graph-fold/commit/ece8a935a0c31589f53ddb7e63044980f7fd1007))

### Tests

- FoldProblems' check of a departure of fewer own bp than its walk holds, and a beyond end whose far end lies on the window's other side or inside it, have named tests ([422f08d](https://github.com/GMOD/graph-fold/commit/422f08dceb240215f5aff81e39df7dbe0a325ba7))

## [4.8.0](https://github.com/GMOD/graph-fold/compare/v4.7.0...v4.8.0) (2026-12-22)

### Bug Fixes

- FoldProblems takes no departure past the window for a branch at the merged site beside a zero-length edge node ([1faaba6](https://github.com/GMOD/graph-fold/commit/1faaba60e26b313e730e3b6d77c5af0f102e9f78))
- A group of replacements is sized by what they insert, mostCommonTracks keeps every node its branches list, and its label says the reference is drawn beside the walks it counts ([c8edb5a](https://github.com/GMOD/graph-fold/commit/c8edb5a8de2f55f437b82ee5ef61c798d2a8a278))

### Features

- BranchGroups labels near branches of like size together, and mostCommonTracks keeps the tracks the most haplotypes take, with what that hides ([0a0a23f](https://github.com/GMOD/graph-fold/commit/0a0a23fc67e6d9bcf2a1efaeec907ba41bc1c228))

## [4.7.0](https://github.com/GMOD/graph-fold/compare/v4.6.1...v4.7.0) (2026-12-21)

### Bug Fixes

- Walks that carry one inversion are one branch where some read less than the threshold beside it, and a branch's tracks hold its carriers alone ([46bb50e](https://github.com/GMOD/graph-fold/commit/46bb50ed39fa73b2df7460cea85ff72009a28d73))

### Features

- PartlyMergedSites lists each site where some walks draw a branch and others leave the reference by too little to keep, with the haplotypes that only fold there ([b3d1c86](https://github.com/GMOD/graph-fold/commit/b3d1c86c340f41cd35adcf10b1235859b664b544))
- FoldProblems finds a track whose steps and branches disagree ([1cc334f](https://github.com/GMOD/graph-fold/commit/1cc334f494f694006a0d82c232bbdabb68e5f00f))

## [4.6.1](https://github.com/GMOD/graph-fold/compare/v4.6.0...v4.6.1) (2026-12-21)

### Bug Fixes

- CrossingHaplotypes counts the haplotypes a reference track stands for beside the reference, and not a second walk of the reference's haplotype ([7bab05d](https://github.com/GMOD/graph-fold/commit/7bab05db799c0d8400390734af35464e21428ef1))

## [4.6.0](https://github.com/GMOD/graph-fold/compare/v4.5.0...v4.6.0) (2026-12-21)

### Bug Fixes

- CrossingHaplotypes leaves out the reference, so a label's "N of M" counts M as a VCF's AN does ([99aa17f](https://github.com/GMOD/graph-fold/commit/99aa17ffbe94e2d2f260b74b422fa8256ad7d323))

## [4.5.0](https://github.com/GMOD/graph-fold/compare/v4.4.0...v4.5.0) (2026-12-20)

### Bug Fixes

- A skip under the threshold over reference the walk reads in another run is a jump, not reference passed, where the two runs pass the threshold or more of the same reference and read less than that of it in common: `a c b d e`, every node 100 bp, at 101 bp drew `a b~c b~c d~e`, a repeat of 2 copies of reference the walk reads once, and is now `a c b d~e`, taking `b` out of order. Where the out-of-order branches between a walk's runs do not hold such a jump, an `out-of-order` branch of its own reports it, and foldProblems takes a forward jump as reported where an out-of-order branch the track carries lists every node it jumps. A site another walk merges stays in `mergedSites` beside a walk that moves the reference there. Of the repeat branches on the 3,000 random graphs, those no carrier reads twice by the threshold go from 44 to 6, and in the random goldens 41 cases change, each losing a repeat or gaining an out-of-order branch; the window goldens are unchanged ([83c0e20](https://github.com/GMOD/graph-fold/commit/83c0e20d10273ad639e06a7ae39efc96e55cb1a3))

### Documentation

- Limits says a replacement folds where its own sequence and the reference it replaces are each under the threshold, never judged by their sum: at 1000 bp a walk that puts 999 bp in place of 999 bp folds into the reference, a difference of 1,998 bp no branch reports, which its step there gives as `insertedBp` and `skippedBp` ([4ce49fc](https://github.com/GMOD/graph-fold/commit/4ce49fc123a2f58ea188a2a0afdc997aa7cbeae3))

### Features

- BranchLabels(result, tracks) gives each branch's label in the words every host of the fold prints, as variationLabel does a track's: `deletion 45.5 kb, 306 haplotypes`, a branch of no size by its place, `walk end at 72,298,388, 46 haplotypes`, and where fewer haplotypes than the fold took cross the site, its carriers among those that do, `deletion 45.5 kb, 263 of 406 haplotypes`. branchLabel(branch, crossing) gives one, a formatter of the result's fields like the 2.0 branchLabel it brings back by name, and crossingHaplotypes(result, tracks) each branch's haplotypes with a walk across its site: those that carry it, those whose track steps the reference across both its breakpoints, and those whose track steps and reads reference on each side of it, with `tracks` one per walk of the result, for foldRuns its reference's track first ([eca7cbc](https://github.com/GMOD/graph-fold/commit/eca7cbc139d283d288f0b5e1f697913184c62f51))

## [4.4.0](https://github.com/GMOD/graph-fold/compare/v4.3.0...v4.4.0) (2026-12-20)

### Bug Fixes

- A walk is among a reference node's walkers only where it reads 1 bp or more of it: the rule is `length - skippedBp - clippedBp + passedBp` above 0, since the node's bp past a walk's end are none it reads, and `passedBp` counts what a dropped run reads of those too ([e81d3b1](https://github.com/GMOD/graph-fold/commit/e81d3b1587216df8653615a1b65ad09a16b775ac))
- A zero-length reference node's walkers are the walks whose input steps it, in a run the fold keeps or one it drops, each listing it in `passedNodes`, and each entry there is `{ node, reversed }`, the way the walk reads the node, where `passedBp - reversedBp` was not the bp it reads forward ([746f89f](https://github.com/GMOD/graph-fold/commit/746f89f8dec2ae1b1baf9e039c601cc6be9d423c))

### Features

- A walk is among the walkers of every reference node it reads 1 bp or more of, also where only a run the fold dropped reads it: its step there passes what it reads, and where its track has no step there the walk lists the node in `passedNodes`, which draws nothing ([46ea3bd](https://github.com/GMOD/graph-fold/commit/46ea3bdc6d46bc606e3ba1863a1029bf8a2dc119))

## [4.3.0](https://github.com/GMOD/graph-fold/compare/v4.2.1...v4.3.0) (2026-12-19)

### Bug Fixes

- Reference a walk leaves unwalked between two runs is no deletion where a junction bounding it is crossed by length-only steps of the threshold or more, whose sequence is not known: a walk read forward, through 167 kb its caller holds no step of, reversed across the 17q21.31 inversion and through 176 kb more had the 129 kb and 45 kb of GRCh38 beside the inversion reported as deletions. A junction crossed by loaded sequence, or by length-only steps under the threshold, still reports one. In the random goldens 180 of the length-only cases change, in their branches alone: each loses a deletion detour, or in 4 a deletion two walks carried is now carried by one; the window goldens are unchanged ([5b4287f](https://github.com/GMOD/graph-fold/commit/5b4287f84e36e1ff983984b0c7f83b5ab8d23085))

### Features

- FoldRuns takes a length-only stretch: `stretches.lengthOnlyBefore[k]` names the node all of a stretch's `offBefore` is where its caller holds only its length, which folds as foldGraph folds a node marked lengthOnly, so a host joining a walk's records across a stretch of contig its file holds no step of folds the same from runs as from steps. The random and window goldens are unchanged ([431b03a](https://github.com/GMOD/graph-fold/commit/431b03a24d1f0a42ead871a09435f93c2ac32bdf))

### Styling

- Docs/runs.md formatted ([dc24b7d](https://github.com/GMOD/graph-fold/commit/dc24b7deb6cc7c0c03e38978af7e5b25289a2344))

## [4.2.1](https://github.com/GMOD/graph-fold/compare/v4.2.0...v4.2.1) (2026-12-18)

### Bug Fixes

- A folded step counts as passed only the reference its walk steps between the two kept stretches that skip it, where a dropped short run anywhere in the walk counted for every gap skipping the same reference: a walk that deletes an 800 bp node and carries an inverted copy of it 10 kb on read as passing and turning the node, the same as an inversion in place. Each dropped stretch now carries the walk step it starts at. In the random goldens 93 of the 982 sampled results change, in passedBp and turnedBp alone; the window goldens are unchanged ([bdd63fe](https://github.com/GMOD/graph-fold/commit/bdd63fe8772d5a5afb09f9aa59b260a499be86be))

## [4.2.0](https://github.com/GMOD/graph-fold/compare/v4.1.1...v4.2.0) (2026-12-17)

### Features

- A folded step says how much of the reference it skips its walk does pass, and how much of that it reads the other way ([0efdf99](https://github.com/GMOD/graph-fold/commit/0efdf99b31dc8df3997996fc3830539284181554))

## [4.1.1](https://github.com/GMOD/graph-fold/compare/v4.1.0...v4.1.1) (2026-12-15)

### Bug Fixes

- A first or last run under the threshold is kept where the threshold or more of the walk's own sequence lies between it and the next run, since dropping it put that sequence before the walk's first reference step or after its last, drawn as nothing ([66317e0](https://github.com/GMOD/graph-fold/commit/66317e07e9f68a8c36fe168dd7700417d01b4046))

## [4.1.0](https://github.com/GMOD/graph-fold/compare/v4.0.0...v4.1.0) (2026-12-13)

### Features

- A folded result lists in mergedSites the sites it merged into the backbone, each { leaves, rejoins } as a branch's site with the haplotypes of its walks: every pair of steps of a run the chain kept whose walk leaves the reference there by less than the threshold, at a site no walk draws a branch at, so a run the chain drops or trims is part of the site around it. A reversed run of 4950 bp drawn as one inversion merges no site, where reading the reference steps alone finds one in its last 50 bp, and a 10 bp reversed run inside a 1.6 kb detour merges none, where reading them finds two. The goldens add the field and are otherwise unchanged ([18cc9b0](https://github.com/GMOD/graph-fold/commit/18cc9b0f132d9301fa7041aa2b83f675725d3286))

### Other Changes

- Dev dependencies move to their latest ahead of the release-age wait, which lets oxlint 1.97.0, oxfmt 0.82.0 and tsrs 7.1.0-rc.2 and their platform binaries past it by name: lint, format check, typecheck and the 253 tests pass on them ([4650ffa](https://github.com/GMOD/graph-fold/commit/4650ffaac700301fb3849d1b6b6fd5105dbac178))

## [4.0.0](https://github.com/GMOD/graph-fold/compare/v3.0.0...v4.0.0) (2026-12-09)

### Bug Fixes

- Prove lays out its pictures with tubemap-core's TubeMapSpec, where it passed nodeWidthOption, layers, basesPerPixel and freqWidth, which tubemap-core 4 and 5 ignore, so every picture and the table's banded columns came out at default widths; it looks for an expected branch among all but departures, where it skipped every open branch and so missed chr16's inversion at 5000 bp, open since 2.0.0 because the 2.2 kb of reference read before it is under the threshold; and a branch with no bp is captioned by its form, walk end, where it read 0 bp. The pictures are redrawn from 3.0.0's folds ([5f33efc](https://github.com/GMOD/graph-fold/commit/5f33efc3dc5adb7ae7f546c27abda68120e065ef))

### Chores

- Typecheck covers scripts/, so an option prove passes that tubemap-core does not take fails the check, as nodeWidthOption, layers, basesPerPixel and freqWidth did unseen ([f25a9f4](https://github.com/GMOD/graph-fold/commit/f25a9f4fcd42c29e70628663e6dd5a7fdd5388e9))

### Documentation

- The windows table and the AMY1, C4 and chr16 lines are those pnpm prove gives on 3.0.0: AMY1 keeps 95 junction branches at every threshold, in groups tens to hundreds of bp wide rather than within a few bp, 25 repeat branches at 5000 bp where it said 23, and 166 distinct folded walks; C4's 26.4 kb copy folds as a replacement; chr16's inversion is open at 5000 bp ([6c93430](https://github.com/GMOD/graph-fold/commit/6c9343058a4b784eacb61fb814444e3b9b14a84f))

### Features

- The haplotypes a track or walk stands for are its count, where they were its freq, as tubemap-core 6.0.0 spells them; a track that still states freq is refused naming the track, where it counted as 1, tubemap-core moves to ^6.0.0 and docs/upgrading-to-4.0.md lists the change; the golden corpus and fixtures carry the new key, and random.json's hashes are recomputed since they cover the key ([13d3517](https://github.com/GMOD/graph-fold/commit/13d351766f105f149feb80fd9ffe2db26b135acb))

## [3.0.0](https://github.com/GMOD/graph-fold/compare/v2.2.0...v3.0.0) (2026-12-07)

### Bug Fixes

- A length-only node a walk steps at two places is a branch at each, where one branch at the first site held every walk that stepped it ([08a515f](https://github.com/GMOD/graph-fold/commit/08a515fff966b8b8d75bed0bd55895b2a58e6a9d))
- BpLabel turns to Mb at 999,500 bp, where kb rounds to 1000, so 999,999 bp is 1 Mb and not 1000 kb ([d12cb64](https://github.com/GMOD/graph-fold/commit/d12cb64f6141d976be67ebb0b3ae5e15b0680bdb))
- FoldProblems no longer finds a step no walk has a base on where a walk's only step on a backbone node is a 0 bp reference node that node holds ([8acc5f4](https://github.com/GMOD/graph-fold/commit/8acc5f48fdbf98f69070fe7344fc88bd75fb22a3))
- A walk that steps a length-only node in place of reference at or over the threshold carries no deletion there, where it counted in the deletion it does not jump ([146bb47](https://github.com/GMOD/graph-fold/commit/146bb47b97f251645432bb8e3c9249e46dd45be5))
- A name the fold makes takes a ' more where an input node or a merged node has it, where a branch or merged node of an input node's name merged with it ([da11fe8](https://github.com/GMOD/graph-fold/commit/da11fe83be4a27d18cdb1b974de5722a2a683be9))
- Sequence off the reference at a walk end or between two of its runs is named by its place on the reference, so a walk and its twin stored back to front share its node and branch, where r1 r2 z drew tail:r2 and -z -r2 -r1 drew lead:-r2 ([0e1c25b](https://github.com/GMOD/graph-fold/commit/0e1c25b798ffec9e3f75460c323dd09baa7b2f7f))
- A walk and its twin stored back to front fold to one route, where the twin of r0 x r0 r1, r0 10 bp at 50 bp, drew lead:r0:110 r0~r1 and the walk r0 ins:r0:110 r1 ([ddd8b84](https://github.com/GMOD/graph-fold/commit/ddd8b845a408f73fd1d66147c612d39b3ecf17e4))
- A run that steps back to reference wholly before the run before it takes that reference out of order and is judged as any run, where a step back under the threshold dropped it as a repeat: r1 r0, r1 40 bp and r0 20 bp at 100 bp, drew r0 as sequence past r1, though a last run whose outer end was not read is never dropped ([25437ee](https://github.com/GMOD/graph-fold/commit/25437eea941c19340107b6ec61517bd282a01c15))
- With inversions boxed, a copy marks only reversed reference a branch reports, so every copy a track steps is in a branch's nodes, and foldProblems no longer exempts copies from the check that a branch lists each branch node a track steps ([8b3cbcb](https://github.com/GMOD/graph-fold/commit/8b3cbcbf12c8852eceea20a2e2cec96d2a77f115))

### Chores

- @gmod/gfa-tabix moves to 13.3.0 and @jbrowse/tubemap-core to 5.0.0, generic-filehandle2 exempt from the release-age quarantine as the other GMOD packages are, and fetch.ts unabridges every walk with unabridged: 'all' where gfa-tabix dropped expand ([99b86c8](https://github.com/GMOD/graph-fold/commit/99b86c8be9683a9ddab79cbcf854956fafbc565c))

### Documentation

- A length-only node inside a boxed inversion stays itself and is stepped as the walk steps it ([d94d915](https://github.com/GMOD/graph-fold/commit/d94d9152d2220f4fdcd88a3c1a6e4fb23df5987c))
- Node names are opaque, each branch form's kind and node names are stated, length-only takes precedence over the form its place would give, and an upgrade note says what changed for consumers since 2.2.0 ([d80d67e](https://github.com/GMOD/graph-fold/commit/d80d67e090526c4d61472d9612580a2cfb1aa8a9))
- The upgrade note is for 3.0.0, a major release, as Branch gains a required field and some windows fold differently ([26fe7a7](https://github.com/GMOD/graph-fold/commit/26fe7a7398356e10ab42196fbf5d65bd9d337987))
- The upgrade note lists every check foldProblems gained and the boxed inversion change ([66373c7](https://github.com/GMOD/graph-fold/commit/66373c78134495f848f14b7ac701d60dcd3837a3))

### Features

- BpLabel prints 1,000,000 bp and over in Mb, to one decimal with a trailing .0 dropped and none from 100 Mb, where 2,000,000 bp was 2000 kb, and the result doc says the units and that a spread's median is the lower one where the weights split evenly ([e7feb72](https://github.com/GMOD/graph-fold/commit/e7feb72d174c474048a6a19f6cb8785bf595eb4c))
- Every branch names what it is in form, detour, departure, walk-end, repeat, out-of-order, inversion, overhang, junction or length-only, where a branch of kind other was told apart only by which of its fields happened to be there ([f48b220](https://github.com/GMOD/graph-fold/commit/f48b22025fdd800efc53ff2eb135610cbab8c5d3))
- FoldProblems finds a track whose variation is not that of its walks by haplotype, reference nodes that do not tile the reference in the reference track's order, a branch outside the reference or whose deletedBp is not the reference it spans, a branch node that a track on the reference steps and no branch lists, a walk's step named for a node its track does not step there, two nodes of one name, and a node of sequence that a walk with no outerBp steps and no node holds; none fires on 192,000 folds of 3,000 random graphs, ends or none, length-only nodes or none, clustered or not, boxed or not, every site open or none, nor on 76,944 folds of them read as runs ([093d9cc](https://github.com/GMOD/graph-fold/commit/093d9cc8339705d683518646573117e7fb886b8c))

### Other Changes

- TypeScript moves to the 7.1 release candidate, 7.1.1-rc, exempt from the release-age quarantine with its native binaries, whose name pattern cannot pin a version ([ed1c3ef](https://github.com/GMOD/graph-fold/commit/ed1c3ef74ab3abf1dd4f1373530d1d7dc37c456a))

### Refactoring

- Split foldWindow's 1,400-line closure into modules that each read on their own, with every output byte for byte the same ([63d445a](https://github.com/GMOD/graph-fold/commit/63d445a4a345e7584dd1a30c1736311a3e791e57))
- Name each module for what it does, and keep the fold's internal types beside foldWindow ([b7b3c45](https://github.com/GMOD/graph-fold/commit/b7b3c4508f6439d06baf133c52f5cff29303d104))
- Share the helpers the modules each wrote for themselves, and change node and branch state through registry methods ([0af72b0](https://github.com/GMOD/graph-fold/commit/0af72b073146583af043560d4e0d2d8bc17549f4))
- The per-walk layer folds a walk's ends, junctions and gaps each in a function of its own, and names length-only steps as the docs do ([20fefd0](https://github.com/GMOD/graph-fold/commit/20fefd0808afe496eedeeeaff3aff26c91c81c75))

### Tests

- An unwalked stretch and a departure's own bp exactly at the threshold are pinned, each failing where >= becomes >; runs.test asserts foldRunsProblems and foldProblems both empty, the latter given the ends the fold had; trackLabel and referenceLabel have tests; nodeName, flip, twinOf, nodesOf, branchNodes and ownBp live in test/helpers.ts, random ends widened to hold each walk's own bp in random.ts, groupProblems beside clusterProblems; the labels test is split and the 0 bp example moves to window edges ([c3db411](https://github.com/GMOD/graph-fold/commit/c3db4110e22596806337db534f80ece9349e06c7))
- A golden corpus replaces the 1.2.0 oracle: 136 window folds stored whole and 25,629 random folds stored as hashes, which catch an unwalked stretch or a departure's own bp exactly at the threshold and a cluster tolerance of the threshold itself, where the oracle skipped every clustered graph; the suite runs in 9 s where it ran in 24 ([bd3e8c2](https://github.com/GMOD/graph-fold/commit/bd3e8c23c4c38b8e332a25813508da2969550d3f))
- The golden corpus holds the folds of boxed inversions whose copies mark only reversed reference a branch reports ([9cc2334](https://github.com/GMOD/graph-fold/commit/9cc2334d809350e539c1cf8f6d002e77bfbaae1f))

## [2.2.0](https://github.com/GMOD/graph-fold/compare/v2.1.1...v2.2.0) (2026-12-05)

### Features

- Between two reference steps a fold judges the loaded steps and the length-only stretches apart, where one stretch not read made the whole detour that stretch: the loaded steps fold as an allele of their own length, which merges with other walks that carry it, and a stretch at or over the threshold sits beside it in walk order, so r1, 5 kb loaded and 2 bp not read, r2, at 1 kb draws the 5 kb allele where it drew a 2 bp length-only box. Short stretches between the same two reference steps join into one length-only node, first~last, where together they reach the threshold; those that stay under it fold away, and each walk states their bp as lengthOnlyBp, its track the spread as variation.lengthOnlyBp, and a walk that folds some away never shares a track with one that folds none. A walk with no reference step draws its loaded steps beside its length-only nodes, and where ends are given an end that holds a length-only node draws it, its loaded bp there being outerBp, where it drew nothing. At the LPA KIV-2 window at 1 kb the fold draws 447 nodes, 420 of them length only, on 312 tracks, and states 291 walks folding away 20,556 bp not read ([479d876](https://github.com/GMOD/graph-fold/commit/479d8761c8bf178cf6b7cbec22041be7fac05401))

## [2.1.1](https://github.com/GMOD/graph-fold/compare/v2.1.0...v2.1.1) (2026-12-05)

### Bug Fixes

- A length-only stretch folds into the reference where loaded sequence of its length would, under the threshold between two reference steps, and is itself only where the fold keeps it, where it was kept at any length: at the LPA KIV-2 window a fold at 1 kb drew 17,218 length-only boxes over 192,000 px, which hung the browser, and now draws 448 nodes, 420 of them length only ([2631446](https://github.com/GMOD/graph-fold/commit/26314460addc6a27f2341476361e1fdc4686d7b0))

## [2.1.0](https://github.com/GMOD/graph-fold/compare/v2.0.0...v2.1.0) (2026-12-05)

### Features

- A node marked lengthOnly, a stretch whose length the caller knows and whose sequence it did not read, comes back as itself, its name, its length and lengthOnly true, on its own walk's track, where it folded as the loaded allele of its length at its site: it is never merged into the reference at any threshold, into another walk's allele or into a cluster, the branch that reports it lists it alone, loaded steps beside it between the same two reference steps count as sequence inserted into it, and an end that holds one draws no open branch. A check on 3,000 random graphs with some nodes marked holds that each is drawn as itself, in no cluster, holding no other ([c7ea837](https://github.com/GMOD/graph-fold/commit/c7ea837a42e79fd42e6807cd1c61d25a53d9bb58))

### Other Changes

- Dev dependencies are at their latest releases past the three-day quarantine: oxlint 1.95.0, oxfmt 0.80.0, oxlint-tsgolint 7.0.2009, tsrs 7.1.0-beta.tsrs5, vitest 5.1.2, @types/node 26.6.11 and @gmod/gfa-tabix 10.1.0 ([3d81473](https://github.com/GMOD/graph-fold/commit/3d81473ae508aa3bd8f14c3771effa09742640fa))
- Simplify the README: intro prose in place of In/Out bullets, and the options table moved to docs/result.md ([3cab1e5](https://github.com/GMOD/graph-fold/commit/3cab1e59649079fa35f78c4b38998a97684e6d45))
- Format with the oxfmt config the GMOD graph repos share: oxfmt 0.81.0, prose wrapped at 80, imports sorted with scripts left as written ([309519a](https://github.com/GMOD/graph-fold/commit/309519afd5e8e6bc47bcf181d5b98eda283c5d3d))
- Update dependencies to their latest versions ([1656264](https://github.com/GMOD/graph-fold/commit/16562649e0c926cf8029b60953cffbcbefbc0f32))

## [2.0.0](https://github.com/GMOD/graph-fold/compare/v1.3.0...v2.0.0) (2026-11-29)

### Bug Fixes

- **BREAKING** Clustering joins only alleles of identical breakpoints whose lengths differ by less than the fold threshold, so every walk is drawn leaving and rejoining the reference where it does; a piece's own bp past its first and last reference steps, at any end the fold draws no open branch for, are its walk's outerBp, in no node's members and no folded-away amount, and foldProblems holds outerBp to them; and the fold writes no sentence and no length for a branch, so branchLabel, Branch.description, Branch.length and clusterTolerance are gone ([16bd317](https://github.com/GMOD/graph-fold/commit/16bd317acd7317de9928b448a75915100a920d43))
- **BREAKING** A branch node states the reference its carriers replace, and a short run is dropped only where both its ends were read ([6068a6a](https://github.com/GMOD/graph-fold/commit/6068a6a266a7fc18de2543ac78024ccd6ca95109))
- **BREAKING** A branch leaves and rejoins the reference where its walks do, however few bp it replaces, and an open branch states the reference it replaces to its far end however little; a run at the edge of a read whose walk goes on along the reference is kept, as the read cannot tell how far it goes; a departure's own bp short of what its piece holds is a problem foldProblems finds, not a silent max; foldProblems finds a step of a track that no walk has a base on both sides of; a site's arms are its sorted lengths joined while the gap is under the threshold, so no two overlap; the docs say a branch node does not compare its haplotypes' sequence ([3742beb](https://github.com/GMOD/graph-fold/commit/3742beb7c17ff3b874150e2e45dfa1a93dfbe64e))
- A node that runs on past the read is walked on its carrier's strand, so carriers that walk it reversed join the reference at the same end as the rest, one link for all of them, not one at each end ([7c43875](https://github.com/GMOD/graph-fold/commit/7c43875ae23a128d7cc0a2223166b38b3ac3838a))

### Features

- **BREAKING** A branch names its site, where its walks leave and rejoin the reference, and clusterBy 'breakpoints' folds every allele of a site that carries sequence into one band with its arms ([a1a1698](https://github.com/GMOD/graph-fold/commit/a1a1698de0d81e74550f79d0e718e4b700b4277e))
- **BREAKING** With cluster on, every allele of a site that carries sequence of its own is one band, at any length, and clusterBy and a site's arms are gone; openSites, a list or 'all', draws a site open, its alleles joined only where their lengths differ by less than the threshold ([5eb5840](https://github.com/GMOD/graph-fold/commit/5eb584027d94eaac83f076fad717185d756e6b3a))

### Other Changes

- A closed band's cluster.groups lists the nodes its site draws open: each at its most carried length, with its alleles' least and most own bp, shortest first; a check on 3,000 random graphs holds that opening the site draws a node per group above 0 bp at its length and changes no other node; the migration note names no clusterTolerance or branchLabel ([17c61b6](https://github.com/GMOD/graph-fold/commit/17c61b64d7635691aa2c6dc658335e3aac68816f))

## [1.3.0](https://github.com/GMOD/graph-fold/compare/v1.2.0...v1.3.0) (2026-11-26)

### Bug Fixes

- A walk with no step on the reference is one node of its own bp, named by the walk and shared with no other, in foldGraph as in foldRuns, where each of its steps was a node of its own; the oracle test names this allowance ([8f9226b](https://github.com/GMOD/graph-fold/commit/8f9226b537858099d29c6bc1863e3ebd4bd8d864))
- The variation line no longer counts distinct walks, which a cut with stand-in nodes overcounts and runs undercount, and a track's variation drops its walks field; the oracle test names this allowance ([ebc2c87](https://github.com/GMOD/graph-fold/commit/ebc2c87857857c069357940e6722935f85ed0323))
- Ends take graph-walks' four kinds, beyond, elsewhere, edge and ends; at an edge, and at a departure the fold does not draw, the walk is neither said to end inside the window nor to continue past it ([d6370c2](https://github.com/GMOD/graph-fold/commit/d6370c2ed2256e8e681e8c263c116f5089dfebdc))
- An open branch whose far end is reversed or out of order states its own bp as its own, not as a size of the reversal or the displacement ([233fe3e](https://github.com/GMOD/graph-fold/commit/233fe3ef10d1ebd7953aeb06f89ba84cb79b763c))
- Walks that differ past an end are separate tracks, so a branch's tracks hold its carriers alone; an inversion at an end the walk truly has is not open; a far end reversed or out of order is one branch whichever way the contig is written, its node named by side; ends are checked and may be graph-walks' END_KINDS numbers; foldRuns takes ends only in its input; and a test holds each open branch to the whole graph's branch the window cuts ([b381cab](https://github.com/GMOD/graph-fold/commit/b381cab9687da56de1477e47358732cde4668b7d))
- The fourth end kind is nowhere, as gfa-tabix now names it, in END_KINDS and the strings accepted; the runs page says elsewhere is every other departure and that a host reads runs contained ([75c9204](https://github.com/GMOD/graph-fold/commit/75c92047cb71eb22c11784cc09b726c7415fae79))
- Only a beyond departure draws an open branch; at every other end given, edge, elsewhere, nowhere or a departure that lacks bp, the piece's own bp past its last reference step fold into the reference node, with no lead or tail node and no event, since that length is the reader's cut and not the haplotype's; a nowhere end keeps its walk-end sentence, which the limits page says is true of the contig ([3099361](https://github.com/GMOD/graph-fold/commit/309936193f3cb8817a405d50b381724f7299194e))

### Chores

- Fetch windows with @gmod/gfa-tabix 10, the renamed @jbrowse/graph-walks ([62c0f1f](https://github.com/GMOD/graph-fold/commit/62c0f1fc460acbd2a522b88144e351eab059d65a))

### Documentation

- Shorten the README and move the rule, result, windows and limits into docs/ ([1a51606](https://github.com/GMOD/graph-fold/commit/1a5160610f97db92d6a569bd75c88d22ab5b2a0f))
- A before-and-after diagram as the README hero, in plain words, and the real windows' pictures move to docs/windows.md ([ac84721](https://github.com/GMOD/graph-fold/commit/ac847214bfea29e24e7d40a5b76bbc7682775fd7))
- The README hero sorts each difference by size against the threshold, drawn by scripts/hero.py ([8e8a430](https://github.com/GMOD/graph-fold/commit/8e8a43047603dbf5518ced3b073a29fe56b27d74))
- The hero's size rule is a vertical panel on the right, so its scale is not read as genome position ([081ff4e](https://github.com/GMOD/graph-fold/commit/081ff4e1c17a26f40da6001568557f2338f486b8))
- Shorter Docs entries in the README ([07fba26](https://github.com/GMOD/graph-fold/commit/07fba262953da3e84d94e9a9bf1a97e2d2346ea6))
- The README's usage and options say less; every input field moves to docs/result.md ([480d5fd](https://github.com/GMOD/graph-fold/commit/480d5fd22f6baecc0a151d2ae0d4ea7a2b16910f))
- A tighter README: shorter intro, no repeated links, plainer usage ([a7aa2ea](https://github.com/GMOD/graph-fold/commit/a7aa2ea70791e13b2fe5e6b4eb070cf6336eaaee))
- Runs, open ends and the off-reference walk rule move to docs, in a new Runs and open ends page, with the README naming foldRuns and ends in a line and linking the page ([ecbf14c](https://github.com/GMOD/graph-fold/commit/ecbf14c5e0457bb659a3b9de6f1b9716d3cf1038))
- Pnpm prove redraws the pictures whose tube lines named a count of distinct walks ([0bd4b7b](https://github.com/GMOD/graph-fold/commit/0bd4b7b4e85722cba14bcf7c53cec6aa6b04ba5a))

### Features

- FoldRuns folds walks given as runs, stretches of the reference and the bp of their own between them, by expanding them to steps on the existing core, and foldRunsProblems checks its result; it equals foldGraph of the same walks as steps outside members and the distinct-walk count on every fixture and 1,450 random graphs ([cf14bdb](https://github.com/GMOD/graph-fold/commit/cf14bdbfe2774a28e2b5d7fe08cb889bfca7d60a))
- Ends, an option of foldGraph and a field of the runs input, says what lies past each end of a walk's piece; a departure whose far breakpoint lies past the window becomes a branch of its true sizes that continues past the window, with beyond, clamped to the window, its own bp a node over the threshold, clustering only with open branches of the same breakpoints, where the piece was said to start or end inside the window ([cc80bfe](https://github.com/GMOD/graph-fold/commit/cc80bfe1f735a34e2a67c18ad1a5f573af7388a7))

### Performance Improvements

- Each anchor is a range of consecutive reference steps, trimmed where a repeat of reference is dropped and walked segment by segment, so the fold's work scales with ranges, and foldRuns builds ranges straight from stretches without steps; foldRuns takes positions from the reference starts and refuses starts that leave a gap, a threshold under 1 bp is refused, and the step reader makes one lookup per step ([6e0c513](https://github.com/GMOD/graph-fold/commit/6e0c5132442a1b69f704c01f876a823b5d61e5bf))

### Tests

- Freeze 1.2.0's fold and its imports under test/oracle, and check foldGraph against it on every fixture at 50, 236, 1000 and 5000 bp, clustered or not, inversions walked or boxed, and on 3,000 seeded random graphs ([534480f](https://github.com/GMOD/graph-fold/commit/534480f7da41bc270c9481093b851c599bfa7e2f))

## [1.2.0](https://github.com/GMOD/graph-fold/compare/v1.1.0...v1.2.0) (2026-11-25)

### Bug Fixes

- A stretch a cut did not load is a node of its own walk, flagged placeholder, never shared with another walk's allele at its site nor clustered with one, so a not-loaded 97 kb no longer draws as a loaded 94 kb two walks wide ([e527f13](https://github.com/GMOD/graph-fold/commit/e527f1364ea4ffae1d52dd08deaf0530648f4347))
- A stretch the caller did not load folds as the loaded allele of its length at its site, since a branch is named by site and bp, so a not-loaded stretch no longer draws its site twice; reverts e527f13 ([e1997b2](https://github.com/GMOD/graph-fold/commit/e1997b2d331075f3c61bcc62b68497df1b534973))
- A cluster's minLength and maxLength are its alleles' own bp, what each inserts or else deletes, and a clustered replacement's label says what it replaces, so 927 and 935 bp in place of 3.9 kb no longer span 3,852 bp ([705d665](https://github.com/GMOD/graph-fold/commit/705d6655125f6c9410f5a4d350f68d444ccdc22e))

### Documentation

- Name a haplotype only on a track that is one walk ([834e88b](https://github.com/GMOD/graph-fold/commit/834e88b69777024f799307f47c8a79a26c19c241))
- Say how a stretch not loaded folds, and what a step's largest hidden pieces are ([47e6ce0](https://github.com/GMOD/graph-fold/commit/47e6ce097ecfdfb6bf06122e386b990e33731190))

### Features

- Each folded step states the largest piece off the reference and the largest skip of it that the fold hid there, and foldProblems fails where either reaches the threshold ([183b2e5](https://github.com/GMOD/graph-fold/commit/183b2e5d7f0937fb67ef4157b2b7c1fcbbfca785))

### Styling

- Format the not-loaded and hidden-piece changes ([a747615](https://github.com/GMOD/graph-fold/commit/a747615f7d2ca539b950b63a0bfb4b03780e2376))

## [1.1.0](https://github.com/GMOD/graph-fold/compare/v1.0.1...v1.1.0) (2026-11-23)

### Features

- A track's haplotype names the haplotype its walk is part of, so the fragments of one haplotype count once ([a4b33c1](https://github.com/GMOD/graph-fold/commit/a4b33c11e3531da4d74d9c1babc0be3c67516856))

## [1.0.1](https://github.com/GMOD/graph-fold/compare/v1.0.0...v1.0.1) (2026-11-23)

### Bug Fixes

- Count a branch's carriers once, and read repeated, reversed and unwalked reference from the passes each walk makes ([1cd9179](https://github.com/GMOD/graph-fold/commit/1cd9179c52d0c3ff4697f0d81a66e2468cdf31c5))

### Documentation

- Prove the fold on chr14, C4 and AMY1, and say what duplications and nested inversions still do ([1c2b7e8](https://github.com/GMOD/graph-fold/commit/1c2b7e8dd170d5f21cd604d3f76bbe5e22c893f9))

## [1.0.0](https://github.com/GMOD/graph-fold/compare/v0.1.2...v1.0.0) (2026-11-23)

## [0.1.2](https://github.com/GMOD/graph-fold/compare/v0.1.1...v0.1.2) (2026-11-23)

### Bug Fixes

- The reference's label names the haplotypes identical to it where its track came with a count over one ([0585fcc](https://github.com/GMOD/graph-fold/commit/0585fcc31cfce8c8e81c2543f1bb2bab212cf2ac))

## [0.1.1](https://github.com/GMOD/graph-fold/compare/v0.1.0...v0.1.1) (2026-11-23)

### Bug Fixes

- A tube's summary gives one size where the least and most folded away round alike ([aa52260](https://github.com/GMOD/graph-fold/commit/aa522607d8a218bcbced3de9967e88b56033a451))

### Other Changes

- Bump deps: the proof scripts run on the released tubemap-core 2.2.0 and graph-walks 9.1.0 ([e1de69d](https://github.com/GMOD/graph-fold/commit/e1de69d79b363ee4ba9b0da0b253fc8d3dbfd65d))

## [0.1.0](https://github.com/GMOD/graph-fold/compare/v0.1.0...v0.1.0) (2026-11-23)

### Documentation

- The chr16 width under tubemap-core main, and the tarball kept out of git ([a4c740f](https://github.com/GMOD/graph-fold/commit/a4c740f51e5bcb635e0dc5196313331e8dd56903))

### Other Changes

- Fold detours under a threshold into the reference of a tube map's nodes and tracks, keeping large insertions, deletions and inversions as branches ([ac896e5](https://github.com/GMOD/graph-fold/commit/ac896e513754a9b30931e9b8bbe79486969ac527))
- Keep sequence that leaves the reference without rejoining in the window, and end a walk where it stops the threshold or more short of the reference ([8100751](https://github.com/GMOD/graph-fold/commit/8100751d601cf1dfb8fdba18d1ed4ae940b71b01))
- A proof script that folds three HPRC windows at 50 and 1000 bp, checks the invariants and draws each before and after, and a README with the rule, the options, the numbers and the limits ([2fa8e7f](https://github.com/GMOD/graph-fold/commit/2fa8e7ff7e55b04774bee945da111b0864897e46))
- An inversions option that steps carriers through a marked copy of the inverted block, a variation summary on every track of what it hides, and proof pictures drawn as one tube per distinct walk with chevrons, so the inversion loop reads ([7420b54](https://github.com/GMOD/graph-fold/commit/7420b546809d4d396be0e5386bf51303fa55fbae))
- The result carries what its consumers rebuilt: input fields and sourceTrackID on each folded track, a label and the bp folded away per track, the tracks that carry each branch, an anchored flag, the haplotype total, exported label text, and the caller's own nodes and tracks back where a window is not folded, a step on a missing node among the reasons ([9855ee7](https://github.com/GMOD/graph-fold/commit/9855ee7df4218869302c876331e7719aaedce964))
- Release setup after tubemap-core: push and publish workflows, git-cliff changelog, release notes and pack test scripts, the repository field, a README for the package and a note on moving from 0.0.0 ([81a8499](https://github.com/GMOD/graph-fold/commit/81a8499244b95cff813bdf47bc7c843a667101ad))
- A cluster's label says it is a cluster and gives one size where its ends round alike, and a whole number of kb drops its .0 ([948ea7a](https://github.com/GMOD/graph-fold/commit/948ea7a65a19b6c1f0fb6d386cfc2c773d84f956))
- A tube's distinct walks are counted by their steps, so the same walk given as two tracks counts once, and a branch the window cuts through says so in its label ([ec9a402](https://github.com/GMOD/graph-fold/commit/ec9a402e6f975c8968560b9814ae7855b2946c9a))

### Tests

- Each fold rule on a synthetic graph, and the chr15 window from a committed cut ([fbc5b32](https://github.com/GMOD/graph-fold/commit/fbc5b32ec6ee7f47a154bdc589246266e2ec0fe9))

