import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// The windows the suites fold: those in test/fixtures always, and with
// FOLD_DATA=1 the larger ones `pnpm fetch` writes to data/, which must then
// all be there
export const committedWindows = [
  'test/fixtures/chr15-92768150-92768700.json',
  'test/fixtures/ecoli-pggb.json',
  'test/fixtures/chr1-72298000-72349000.json.gz',
  'test/fixtures/chr16-75204000-75225000.json.gz',
]

const fetched = [
  'data/chr14-34543000-34562000.json',
  'data/chr6-31970000-32050000.json',
  'data/chr1-103550000-103800000.json',
]

export const withData = process.env.FOLD_DATA === '1'

const missing = withData ? fetched.filter(file => !existsSync(file)) : []
if (missing.length > 0) {
  throw new Error(
    `FOLD_DATA=1 and ${missing.join(', ')} missing; run pnpm fetch`,
  )
}

export const windowFiles = withData
  ? [...committedWindows, ...fetched]
  : committedWindows

export function readWindow<T>(file: string): T {
  const bytes = readFileSync(file)
  return JSON.parse(
    (file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8'),
  )
}
