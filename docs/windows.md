# Windows folded

## At a glance

A 21 kb window of the HPRC v2.1 Minigraph-Cactus graph,
chr16:75,204,000-75,225,000, is 1,655 nodes. Folded at 1000 bp it is 3, and the
inversion 439 of its 464 haplotypes carry is a tube that loops back through the
block:

![chr16 folded at 1000 bp: the carriers' tube loops back through the 16.6 kb block](chr16-inversion-fold-1000.png)

A 51 kb window, chr1:72,298,000-72,349,000, lays out 1,385 columns and 115,475
px wide:

![The chr1 window before folding: a hairline at 1.2% scale, and its first screen](chr1-deletion-before.png)

Folded at 1000 bp with clustering it is 8 nodes in 7 columns, and the 306
haplotypes with the deletion pass over 45.5 kb of reference without reading it:

![The chr1 window folded at 1000 bp with clustering: the 45.5 kb deletion and the 9.3 kb insertion site](chr1-deletion-fold-1000-clustered.png)

## Three windows

HPRC v2.1 Minigraph-Cactus, GRCh38, 464 haplotypes, cut with @gmod/gfa-tabix's
figure preset. Layout is tubemap-core's, at its default log node width, banded
by `tubes: { stat: 'band' }` and unbanded.

| window          | graph                               | nodes | distinct walks | columns, banded | px wide, banded | columns, unbanded | px wide, unbanded |
| --------------- | ----------------------------------- | ----- | -------------- | --------------- | --------------- | ----------------- | ----------------- |
| chr15-alleles   | before                              | 439   | 88             | 299             | 20,981          | 299               | 24,099            |
| chr15-alleles   | folded at 50 bp                     | 15    | 7              | 13              | 1,510           | 13                | 1,463             |
| chr15-alleles   | folded at 1000 bp                   | 1     | 2              | 1               | 135             | 1                 | 135               |
| chr1-deletion   | before                              | 1,906 | 279            | 1,385           | 115,475         | 1,385             | 125,245           |
| chr1-deletion   | folded at 50 bp                     | 65    | 64             | 9               | 1,686           | 9                 | 1,385             |
| chr1-deletion   | folded at 1000 bp                   | 63    | 64             | 7               | 1,458           | 7                 | 1,167             |
| chr1-deletion   | folded at 50 bp, clustered          | 10    | 6              | 9               | 1,309           | 9                 | 1,182             |
| chr1-deletion   | folded at 1000 bp, clustered        | 8     | 6              | 7               | 1,081           | 7                 | 982               |
| chr16-inversion | before                              | 1,655 | 377            | 1,106           | 86,768          | 1,106             | 156,725           |
| chr16-inversion | folded at 50 bp                     | 5     | 4              | 5               | 758             | 5                 | 742               |
| chr16-inversion | folded at 1000 bp                   | 3     | 3              | 3               | 504             | 3                 | 491               |
| chr16-inversion | folded at 1000 bp, inversions boxed | 4     | 3              | 3               | 463             | 3                 | 463               |

- chr15, folded at 50 bp: insertions of 50 bp (177 haplotypes), 51 bp (2) and 99
  bp (310), deletions of 74 bp (310), 80 bp (271) and 156 bp (39), and a 159 bp
  replacement (2). The reference is the minority allele at three sites
- chr1: the 45.5 kb deletion on 306 of 464 at every threshold tried
- chr16: the 16.6 kb inversion on 439 of 464 at 50, 1000 and 5000 bp, `open` at
  5000 bp since the 2.2 kb of reference read before it is under the threshold,
  and a 584 bp deletion on 26 at 50 bp
- Every fold passes `foldProblems`: all 464 haplotypes come out, every step is
  on a folded node, every jump is a reported branch, and every walk's bp
  reconcile

![chr15 folded at 50 bp, banded](chr15-alleles-fold-50-banded.png)

![chr16 before](chr16-inversion-before.png)

![chr16 folded at 50 bp](chr16-inversion-fold-50.png)

- The folded pictures are tubes, one per distinct folded walk, laid out with a
  linear node width at a bp to the px that fits the window and a tube width log
  of the count; linear makes the 439 haplotype tube 6,585 px wide
- chr15 reads better banded, above: its seven walks each carry several alleles,
  so a tube cannot take one branch's colour. `chr15-alleles-fold-50.png` is the
  same fold as tubes, and `chr1-deletion-fold-1000-clustered-banded.png` the
  chr1 fold banded
- `pnpm run fetch` cuts the windows and `pnpm prove` prints the table, checks
  the invariants and writes the pictures. `TUBEMAP_CORE` and `GFA_TABIX` name
  another build of either package for the scripts to import

## Duplications, inversions with structure, overlapping branches

Three more windows of the same graph, each folded at 50, 1000 and 5000 bp, with
and without clustering and with inversions boxed. `pnpm prove` checks the counts
below, which are those of @gmod/gfa-tabix's departures over the same
breakpoints.

- **chr14:34,543,000-34,562,000.** A 7.4 kb inversion on 196 haplotypes. Three
  more carry it with a 2.7 kb deletion inside the inverted block, and three
  invert 5 kb of it and leave 2.4 kb and 2.5 kb on either side unwalked, which
  are two deletions
- **chr6:31,970,000-32,050,000, C4A and C4B.** The graph holds the extra copies
  off the reference, so they fold as a 32.7 kb insertion and as 26.4 kb and 32.7
  kb replacing 23 bp to 6.4 kb of reference, and no walk revisits a reference
  node. The 32.7 kb deletion on 155 haplotypes spans the 6.4 kb deletion on 225
- **chr1:103,550,000-103,800,000, AMY1.** Walks pass the same reference up to
  eight times, forward and reversed. 378 walks take the 94.2 kb jump, and at
  5000 bp with clustering 254 of them pass some reference more than once. Of its
  166 distinct folded walks, the reference among them, the picture draws the 16
  most common beside the reference, 242 of 489 haplotypes, and labels its
  branches in groups, see [Fewer labels](result.md#fewer-labels)

![chr14 folded at 1000 bp with clustering](chr14-inversion-fold-1000-clustered.png)

![C4 folded at 1000 bp with clustering](chr6-c4-fold-1000-clustered.png)

![AMY1 folded at 5000 bp with clustering](chr1-amy1-fold-5000-clustered.png)

Also run and not in `pnpm prove`: GSTM1 (chr1:109,680,000-109,715,000), the
KIV-2 repeat of LPA (chr6:160,600,000-160,660,000), a 114 kb deletion holding a
21.9 kb one (chr3:162,650,000-163,050,000), and inversions at chr22:21.44 Mb,
chr7:63.36 Mb, chr16:1.23 Mb, chr11:4.23 Mb and chrX:155.38 Mb. Every fold
passes `foldProblems`, and at 1000 bp every deletion that is one jump has the
carriers, by haplotype name, of the departures over its breakpoints.
