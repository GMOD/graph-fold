import { isBp } from './steps.ts'

import type { EndTable, WalkEnds } from './types.ts'

export const END_KINDS = ['beyond', 'elsewhere', 'edge', 'nowhere'] as const

// undefined where no ends are given
export function endKind(table: EndTable | undefined, row: number) {
  const kind = table?.kinds[row]
  return typeof kind === 'number' ? END_KINDS[kind] : kind
}

// `unread` is the row no walk is folded by, the reference's among foldGraph's
// tracks, which may hold anything
export function whyEndsUnreadable(
  ends: WalkEnds | undefined,
  walks: number,
  nameOf: (row: number) => string,
  unread?: number,
) {
  const problems = (['before', 'after'] as const).flatMap(side => {
    const table = ends?.[side]
    const columns =
      table === undefined
        ? []
        : ([
            ['kinds', table.kinds.length],
            ['pos', table.pos.length],
            ['reversed', table.reversed.length],
            ['ownBp', table.ownBp.length],
            ['missingBp', table.missingBp.length],
          ] as const)
    const short = columns.find(([, length]) => length !== walks)
    const rows = Array.from(
      { length: table === undefined || short !== undefined ? 0 : walks },
      (_, row) => row,
    ).filter(row => row !== unread)
    const unknown = rows.find(
      row =>
        table !== undefined &&
        !END_KINDS.some(kind => kind === endKind(table, row)),
    )
    const departs = (row: number) => {
      const kind = endKind(table, row)
      return kind === 'beyond' || kind === 'elsewhere'
    }
    const unplaced = rows.find(
      row =>
        table !== undefined &&
        departs(row) &&
        !(
          Number.isFinite(table.pos[row]) &&
          isBp(table.ownBp[row]) &&
          isBp(table.missingBp[row])
        ),
    )
    // the file can lack no more of a departure's own bp than there are
    const overstated = rows.find(
      row =>
        table !== undefined &&
        departs(row) &&
        table.missingBp[row]! > table.ownBp[row]!,
    )
    return short !== undefined
      ? [`ends.${side} has ${short[1]} ${short[0]} for ${walks} walks`]
      : unknown !== undefined
        ? [
            `ends.${side} gives ${nameOf(unknown)} the end kind ${String(table?.kinds[unknown])}`,
          ]
        : unplaced !== undefined
          ? [
              `ends.${side} gives ${nameOf(unplaced)} a departure without a finite position and own bp`,
            ]
          : overstated !== undefined
            ? [
                `ends.${side} gives ${nameOf(overstated)} ${table?.missingBp[overstated]} bp missing of ${table?.ownBp[overstated]} bp of its own`,
              ]
            : []
  })
  return problems[0]
}
