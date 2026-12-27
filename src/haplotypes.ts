import type { WalkFields } from './types.ts'

export function haplotypeKey(tracks: WalkFields[], index: number) {
  return tracks[index]?.haplotype ?? index
}

// counts the haplotypes of walks given by index, each by the most any of its
// walks among them stands for
export function haplotypeCounter(tracks: WalkFields[]) {
  const numbers = new Map<string | number, number>()
  const numberOf = tracks.map((_, index) => {
    const key = haplotypeKey(tracks, index)
    const number = numbers.get(key) ?? numbers.size
    numbers.set(key, number)
    return number
  })
  const countOf = tracks.map(track => track.count ?? 1)
  // the call each haplotype was last counted in, and what it counted
  const countedIn = new Float64Array(numbers.size)
  const counted = new Float64Array(numbers.size)
  let call = 0
  return (indices: Iterable<number>) => {
    call += 1
    let sum = 0
    for (const index of indices) {
      const number = numberOf[index]!
      const before = countedIn[number] === call ? counted[number]! : 0
      const count = Math.max(before, countOf[index]!)
      sum += count - before
      countedIn[number] = call
      counted[number] = count
    }
    return sum
  }
}

export function haplotypesOf(tracks: WalkFields[]) {
  return haplotypeCounter(tracks)(tracks.keys())
}
