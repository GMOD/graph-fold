import type { Anchor } from './chain.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type { WalkFields } from './types.ts'

export interface CoreWalk {
  index: number
  row: number
  name: string
  freq: number
  anchors: Anchor[]
  steps: number
  bp: number
  hold: (from: number, to: number) => Iterable<string>
  lengthOnly: (from: number, to: number) => LengthOnlyStep[]
}

export interface FoldWindow<T extends WalkFields> {
  tracks: T[]
  reference: number
  refNames: string[]
  refLengths: number[]
  refBase: number
  walks: CoreWalk[]
  taken: (name: string) => boolean
}
