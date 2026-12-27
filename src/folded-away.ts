import type { Anchor } from './chain.ts'

// The changes a caller read inside its stretches and lists apart, as reference
// steps and bp: change `c` leaves the reference at step `left[c]`, comes back
// at `right[c]` and has `own[c]` bp of its own between. `list` holds the
// numbers of each stretch's changes, one stretch after another
export interface ChangeTable {
  left: ArrayLike<number>
  right: ArrayLike<number>
  own: ArrayLike<number>
  list: ArrayLike<number>
  // the most bp any of them adds or skips
  largestBp: number
}

// The changes inside one stretch of reference: entries `lo` to `hi` of the
// table's list, which run down the reference where `descending`. `netBp` is
// what they add to the walk, less the reference they skip. A stretch with
// some spans the reference they skip too, and its steps count that reference
export interface FoldedAway {
  table: ChangeTable
  lo: number
  hi: number
  descending: boolean
  netBp: number
}

export type HoldingAnchor = Anchor & { folded: FoldedAway }

// What a caller folded away inside a stretch where it gives no places
export interface Totals {
  addedBp: number
  skippedBp: number
}

export const changesIn = ({ folded }: { folded?: FoldedAway }) =>
  folded === undefined ? 0 : folded.hi - folded.lo

export const netBpOf = ({
  folded,
  totals,
}: {
  folded?: FoldedAway
  totals?: Totals
}) =>
  folded !== undefined
    ? folded.netBp
    : totals !== undefined
      ? totals.addedBp - totals.skippedBp
      : 0

// the part of `totals` that `bp` of the `ofBp` they lie in hold, taking them to
// lie evenly over it
export const shareOf = (
  { addedBp, skippedBp }: Totals,
  bp: number,
  ofBp: number,
): Totals => ({
  addedBp: Math.round((addedBp * bp) / ofBp),
  skippedBp: Math.round((skippedBp * bp) / ofBp),
})

// change `i` of a stretch, counted along the reference
export const changeAt = (
  { table, lo, hi, descending }: FoldedAway,
  i: number,
) => table.list[descending ? hi - 1 - i : lo + i]!

// how many of the first changes along the reference pass `test`, which none
// passes after one that does not
function countWhile(folded: FoldedAway, test: (change: number) => boolean) {
  let low = 0
  let high = folded.hi - folded.lo
  while (low < high) {
    const mid = (low + high) >>> 1
    if (test(changeAt(folded, mid))) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

function netBetween(
  folded: FoldedAway,
  i: number,
  j: number,
  offsets: number[],
) {
  const { left, right, own } = folded.table
  let bp = 0
  for (let k = i; k < j; k++) {
    const c = changeAt(folded, k)
    bp += own[c]! - (offsets[right[c]!]! - offsets[left[c]!]!)
  }
  return bp
}

// `anchor` over reference steps `from` to `to` of it, with its changes `i` to
// `j` along the reference, those that lie inside
function cutTo(
  anchor: HoldingAnchor,
  { from, to, i, j }: { from: number; to: number; i: number; j: number },
  offsets: number[],
): Anchor {
  const folded = anchor.folded
  const { lo, hi, descending } = folded
  const n = hi - lo
  const { folded: _, ...bare } = anchor
  const kept = {
    ...folded,
    lo: descending ? hi - j : lo + i,
    hi: descending ? hi - i : lo + j,
    netBp: netBetween(folded, i, j, offsets),
  }
  return {
    ...bare,
    from,
    to,
    at: anchor.at + (anchor.reversed ? anchor.to - to : from - anchor.from),
    bp:
      anchor.bp +
      (anchor.reversed
        ? offsets[anchor.to]! - offsets[to]! + netBetween(folded, j, n, offsets)
        : offsets[from]! -
          offsets[anchor.from]! +
          netBetween(folded, 0, i, offsets)),
    ...(j > i ? { folded: kept } : {}),
  }
}

// what `anchor` reads of the reference from `at` on. Where `at` lies in a
// change, that is the reference from where the change comes back
export function readFrom(
  anchor: HoldingAnchor,
  at: number,
  offsets: number[],
): Anchor[] {
  const { folded, from, to } = anchor
  const { left, right } = folded.table
  const i = countWhile(folded, c => left[c]! <= at)
  const start =
    i === 0 ? Math.max(from, at) : Math.max(at, right[changeAt(folded, i - 1)]!)
  return at <= from
    ? [anchor]
    : start >= to
      ? []
      : [cutTo(anchor, { from: start, to, i, j: changesIn(anchor) }, offsets)]
}

// what it reads up to `at`, short of a change `at` lies in
export function readUpTo(
  anchor: HoldingAnchor,
  at: number,
  offsets: number[],
): Anchor[] {
  const { folded, from, to } = anchor
  const { left, right } = folded.table
  const j = countWhile(folded, c => right[c]! < at)
  const end =
    j === changesIn(anchor)
      ? Math.min(to, at)
      : Math.min(at, left[changeAt(folded, j)]!)
  return at >= to
    ? [anchor]
    : end <= from
      ? []
      : [cutTo(anchor, { from, to: end, i: 0, j }, offsets)]
}

// the stretches between the changes of `anchor` that lie wholly from `at` on,
// as one, or wholly before it
export function wholeFrom(
  anchor: HoldingAnchor,
  at: number,
  offsets: number[],
): Anchor[] {
  const { folded, to } = anchor
  const { right } = folded.table
  const i = countWhile(folded, c => right[c]! < at)
  return at <= anchor.from
    ? [anchor]
    : i === changesIn(anchor)
      ? []
      : [
          cutTo(
            anchor,
            {
              from: right[changeAt(folded, i)]!,
              to,
              i: i + 1,
              j: changesIn(anchor),
            },
            offsets,
          ),
        ]
}

export function wholeUpTo(
  anchor: HoldingAnchor,
  at: number,
  offsets: number[],
): Anchor[] {
  const { folded, from } = anchor
  const { left } = folded.table
  const j = countWhile(folded, c => left[c]! <= at)
  return at >= anchor.to
    ? [anchor]
    : j === 0
      ? []
      : [
          cutTo(
            anchor,
            { from, to: left[changeAt(folded, j - 1)]!, i: 0, j: j - 1 },
            offsets,
          ),
        ]
}

export const holdsChanges = (anchor: Anchor): anchor is HoldingAnchor =>
  anchor.folded !== undefined

// `anchor` as the stretches either side of each of its changes `isOpen` takes,
// numbered along the reference, in the walk's order
export function openChanges(
  anchor: HoldingAnchor,
  isOpen: (i: number) => boolean,
  offsets: number[],
): Anchor[] {
  const { folded, from, to, reversed } = anchor
  const { left, right, own } = folded.table
  const n = changesIn(anchor)
  const { folded: _, ...bare } = anchor
  const parts: Anchor[] = []
  let start = from
  let i = 0
  // the net bp of the changes before the part, and of those in it
  let before = 0
  let inside = 0
  const close = (end: number, j: number) => {
    const { lo, hi, descending } = folded
    const above = folded.netBp - before - inside
    parts.push({
      ...bare,
      from: start,
      to: end,
      at: anchor.at + (reversed ? to - end : start - from),
      bp:
        anchor.bp +
        (reversed
          ? offsets[to]! - offsets[end]! + above
          : offsets[start]! - offsets[from]! + before),
      ...(j > i
        ? {
            folded: {
              ...folded,
              lo: descending ? hi - j : lo + i,
              hi: descending ? hi - i : lo + j,
              netBp: inside,
            },
          }
        : {}),
    })
  }
  for (let k = 0; k < n; k++) {
    const c = changeAt(folded, k)
    const net = own[c]! - (offsets[right[c]!]! - offsets[left[c]!]!)
    if (isOpen(k)) {
      close(left[c]!, k)
      before += inside + net
      inside = 0
      start = right[c]!
      i = k + 1
    } else {
      inside += net
    }
  }
  if (parts.length === 0) {
    return [anchor]
  }
  // what is left past the last change opened
  close(to, n)
  return reversed ? parts.reverse() : parts
}

// calls `visit` with each piece of reference steps `from` to `to` that
// `stretch` reads, along the reference
export function eachRead(
  stretch: { folded?: FoldedAway },
  from: number,
  to: number,
  visit: (from: number, to: number) => void,
) {
  const { folded } = stretch
  let start = from
  if (folded !== undefined) {
    const { left, right } = folded.table
    const n = folded.hi - folded.lo
    for (let i = countWhile(folded, c => right[c]! <= from); i < n; i++) {
      const c = changeAt(folded, i)
      if (left[c]! >= to) {
        break
      }
      if (right[c]! > left[c]!) {
        if (left[c]! > start) {
          visit(start, left[c]!)
        }
        start = right[c]!
      }
    }
  }
  if (to > start) {
    visit(start, to)
  }
}

// whether a stretch with `folded` reads any of reference steps `from` to `to`
export function readsAny(folded: FoldedAway, from: number, to: number) {
  let read = false
  eachRead({ folded }, from, to, () => {
    read = true
  })
  return read
}

// `anchors` with each change of `threshold` bp or more opened, since the fold
// reads those as changes of the walk from the start
export function withLargeOpened(
  anchors: Anchor[],
  offsets: number[],
  threshold: number,
): Anchor[] {
  return anchors.some(a => (a.folded?.table.largestBp ?? 0) >= threshold)
    ? anchors.flatMap(anchor => {
        if (!holdsChanges(anchor)) {
          return [anchor]
        }
        const { folded } = anchor
        const { left, right, own } = folded.table
        return openChanges(
          anchor,
          i => {
            const c = changeAt(folded, i)
            return (
              own[c]! >= threshold ||
              offsets[right[c]!]! - offsets[left[c]!]! >= threshold
            )
          },
          offsets,
        )
      })
    : anchors
}
