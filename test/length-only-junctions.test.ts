import { expect, test } from 'vitest'

import { foldGraph, foldProblems } from '../src/index.ts'

import type { InputNode, InputTrack } from '../src/index.ts'

// The shape of HG01123#1 across the 17q21.31 inversion on the HPRC graph: a
// record forward to the end of b, the contig the file holds no step of, a
// record reversed from f back to d, more of the contig not in the file, and a
// record forward from h. The walk steps neither c nor g, each 1 kb between the
// ends of two of its runs
const lengths = { a: 1000, b: 1000, c: 1000, d: 1000, e: 1000, f: 1000 }
const more = { g: 1000, h: 1000, i: 1000 }

function foldAcross(lengthOnly: boolean, gaps = { u: 1670, v: 1760 }) {
  const nodes: InputNode[] = Object.entries({
    ...lengths,
    ...more,
    ...gaps,
  }).map(([name, sequenceLength]) => ({
    name,
    sequenceLength,
    ...(lengthOnly && (name === 'u' || name === 'v') ? { lengthOnly } : {}),
  }))
  const tracks: InputTrack[] = [
    { name: 'ref', sequence: 'a b c d e f g h i'.split(' ') },
    { name: 'hap1', sequence: 'a b u -f -e -d v h i'.split(' ') },
  ]
  const result = foldGraph(nodes, tracks, { threshold: 50 })
  expect(foldProblems(nodes, tracks, result)).toEqual([])
  if (!result.folded) {
    throw new Error(result.reason)
  }
  return result.branches.map(
    b => `${b.kind} ${b.form} ${b.refStart}-${b.refEnd} [${b.nodes.join(' ')}]`,
  )
}

test('the reference a walk leaves unwalked beside a junction it crosses through length-only steps is no deletion', () => {
  expect(foldAcross(true)).toEqual([
    'other length-only 2000-2000 [u]',
    'other length-only 3000-3000 [v]',
    'inversion inversion 3000-6000 [d~f]',
  ])
})

test('the same reference beside a junction crossed by sequence the caller read is a deletion', () => {
  const branches = foldAcross(false)
  expect(branches).toContain('deletion detour 2000-3000 []')
  expect(branches).toContain('deletion detour 6000-7000 []')
})

test('length-only steps under the threshold, which the fold leaves out, leave that reference a deletion', () => {
  const branches = foldAcross(true, { u: 20, v: 20 })
  expect(branches).toContain('deletion detour 2000-3000 []')
  expect(branches).toContain('deletion detour 6000-7000 []')
})
