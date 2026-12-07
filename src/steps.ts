export function nodeName(step: string) {
  return step.charCodeAt(0) === 45 ? step.slice(1) : step
}

export function stepText(name: string, reversed: boolean) {
  return reversed ? `-${name}` : name
}

export function bpOf(items: { length: number }[]) {
  return items.reduce((sum, item) => sum + item.length, 0)
}
