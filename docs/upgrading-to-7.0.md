# From 6.x to 7.0.0

- **The labels say what a walk does.** `branchLabel`, `branchLabels` and
  `branchGroups` give `skips 45.5 kb, 306 haplotypes` and
  `adds 4.9 kb, 1 haplotype`, where they gave `deletion 45.5 kb` and
  `insertion 4.9 kb`. A walk can skip the reference's copy of a stretch that the
  haplotype has elsewhere, so a skip is not always a deletion. Code that matches
  the text of a label needs the new words, and a host that replaced the old ones
  can stop
- `kind` is still `deletion`, `insertion`, `inversion` or `other`, and no other
  label changes
- A walk that turns onto the other strand past the window has a `strand-switch`
  branch wherever no `inversion` branch reaches the turn. In 6.4.0 it had none
  where its last stretch goes back over reference that it also reads forward, as
  in an inverted repeat
