import { expect, test } from 'vitest'

import { foldGraph } from '../src/index.ts'

// A walk that ends on the other strand from the one it starts on is drawn the
// way most of it runs. A change under the threshold is folded away, so taking it
// out of the walk first must not turn that
function branchesOf(
  lengths: Record<string, number>,
  reference: string,
  walk: string,
) {
  const result = foldGraph(
    Object.entries(lengths).map(([name, sequenceLength]) => ({
      name,
      sequenceLength,
    })),
    [reference, walk].map((steps, i) => ({
      name: `w${i}`,
      sequence: steps.split(' '),
    })),
    { threshold: 1000, referenceRevisits: 0 },
  )
  return result.folded
    ? result.branches.map(b => `${b.form} ${b.refStart}-${b.refEnd}`)
    : result.reason
}

test('a small skip does not pick the strand of a walk near a tie', () => {
  const lengths = { a: 3000, d: 300, s: 300, b: 3000, c: 6200, e: 500 }
  const whole = branchesOf(lengths, 'a d b c e', 'a s b -c')
  expect(whole).toEqual(branchesOf(lengths, 'a d b c e', 'a d b -c'))
  expect(whole).toContain('inversion 6300-12500')
})

test('nor where the fold drops a short run between the two strands', () => {
  const lengths = {
    a: 3000,
    d: 300,
    s: 300,
    b: 3000,
    c2: 3100,
    g: 500,
    c3: 3100,
    e: 500,
  }
  const reference = 'a d b c2 g c3 e'
  expect(branchesOf(lengths, reference, 'a s b -c3 g -c2')).toEqual(
    branchesOf(lengths, reference, 'a d b -c3 g -c2'),
  )
})
