export function isReversedStep(step: string) {
  return step.charCodeAt(0) === 45
}

export function nodeName(step: string) {
  return isReversedStep(step) ? step.slice(1) : step
}

export function stepText(name: string, reversed: boolean) {
  return reversed ? `-${name}` : name
}

export function isBp(bp: number | undefined) {
  return bp !== undefined && bp >= 0 && Number.isFinite(bp)
}

export function bpOf(items: { length: number }[]) {
  return items.reduce((sum, item) => sum + item.length, 0)
}

export function offsetsOf(lengths: number[]) {
  const offsets = [0]
  for (const length of lengths) {
    offsets.push(offsets.at(-1)! + length)
  }
  return offsets
}
