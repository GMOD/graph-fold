import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'

export const update = process.env.UPDATE_GOLDEN === '1'

export const goldenDirectory = 'test/golden'

export type Results = Record<string, unknown>

export interface Case {
  name: string
  fold: () => unknown
}

export function readGolden(file: string) {
  const stored: Results = existsSync(file)
    ? JSON.parse(brotliDecompressSync(readFileSync(file)).toString('utf8'))
    : {}
  return stored
}

function writeGolden(file: string, results: Results) {
  const text = JSON.stringify(results)
  mkdirSync(goldenDirectory, { recursive: true })
  writeFileSync(
    file,
    brotliCompressSync(text, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_LGWIN]: 24,
        [constants.BROTLI_PARAM_SIZE_HINT]: text.length,
      },
    }),
  )
}

function differences(stored: Results, found: Results) {
  const names = [...new Set([...Object.keys(found), ...Object.keys(stored)])]
  return {
    added: names.filter(name => !Object.hasOwn(stored, name)),
    removed: names.filter(name => !Object.hasOwn(found, name)),
    changed: names.filter(
      name =>
        Object.hasOwn(stored, name) &&
        Object.hasOwn(found, name) &&
        JSON.stringify(stored[name]) !== JSON.stringify(found[name]),
    ),
  }
}

type Differences = ReturnType<typeof differences>

function summary(
  file: string,
  diff: Differences,
  groupOf: (name: string) => string,
) {
  const groups = new Map<string, Record<keyof Differences, number>>()
  for (const kind of ['added', 'removed', 'changed'] as const) {
    for (const name of diff[kind]) {
      const group = groupOf(name)
      const counts = groups.get(group) ?? { added: 0, removed: 0, changed: 0 }
      counts[kind] += 1
      groups.set(group, counts)
    }
  }
  return [
    `${file}: ${groups.size === 0 ? 'unchanged' : 'rewritten'}`,
    ...[...groups].map(
      ([group, { added, removed, changed }]) =>
        `  ${group}: ${added} added, ${removed} removed, ${changed} changed`,
    ),
  ].join('\n')
}

export const seedGroup = (name: string) => name.replace(/ \d+$/, '')

export function goldenFailure(
  file: string,
  found: Results,
  groupOf: (name: string) => string,
  explain: (differing: string[], stored: Results) => string,
) {
  const stored = readGolden(file)
  const diff = differences(stored, found)
  const { added, removed, changed } = diff
  const differing = [...changed, ...added, ...removed]
  if (update) {
    if (differing.length > 0 || !existsSync(file)) {
      writeGolden(file, found)
    }
    console.warn(summary(file, diff, groupOf))
  }
  return update || differing.length === 0
    ? ''
    : [
        `${differing.length} cases differ from ${file} (${changed.length} changed, ${added.length} not stored, ${removed.length} no longer folded), first ${differing.slice(0, 5).join('; ')}`,
        explain(differing, stored),
        'if the change is meant, UPDATE_GOLDEN=1 pnpm vitest --run golden',
      ].join('\n')
}
