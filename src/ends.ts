import type { EndTable, WalkEnds } from './types.ts'

export const END_KINDS = ['beyond', 'elsewhere', 'edge', 'nowhere'] as const

export function endKind(table: EndTable, row: number) {
  const kind = table.kinds[row]
  return typeof kind === 'number' ? END_KINDS[kind] : kind
}

export function whyEndsUnreadable(
  ends: WalkEnds | undefined,
  walks: number,
  nameOf: (row: number) => string,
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
    )
    const unknown = rows.find(
      row =>
        table !== undefined &&
        !END_KINDS.some(kind => kind === endKind(table, row)),
    )
    const unplaced = rows.find(row => {
      const kind = table === undefined ? undefined : endKind(table, row)
      return (
        table !== undefined &&
        (kind === 'beyond' || kind === 'elsewhere') &&
        !(
          Number.isFinite(table.pos[row]) &&
          table.ownBp[row]! >= 0 &&
          table.missingBp[row]! >= 0
        )
      )
    })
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
          : []
  })
  return problems[0]
}
