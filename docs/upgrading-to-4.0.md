# From 3.0.0 to 4.0.0

The number of haplotypes a track or walk stands for is `count`, where it was
`freq`, to match `@jbrowse/tubemap-core` 6.0.0.

- `InputTrack.count`, `WalkFields.count`, `FoldedTrack.count` and the walk
  records of a result carry it; rename the key on tracks going in and read the
  new one coming out
- A track that still states `freq` is refused with an error naming the track,
  where it would have counted as 1
- Tube widths in a `TubeMapSpec` read `field: 'count'`
- The dev dependency on `@jbrowse/tubemap-core` is `^6.0.0`
