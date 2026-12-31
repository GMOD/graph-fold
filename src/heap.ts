// a binary heap. Its `top`, which `pop` takes out, is an item that `isBefore`
// puts no other ahead of
export function heapOf<T>(isBefore: (a: T, b: T) => boolean) {
  const items: T[] = []
  const swap = (i: number, j: number) => {
    const item = items[i]!
    items[i] = items[j]!
    items[j] = item
  }
  const isAhead = (i: number, j: number) =>
    i < items.length && isBefore(items[i]!, items[j]!)
  const leastChild = (i: number) =>
    isAhead(2 * i + 2, 2 * i + 1) ? 2 * i + 2 : 2 * i + 1
  return {
    top: () => items[0],
    push: (item: T) => {
      let i = items.push(item) - 1
      let parent = (i - 1) >> 1
      while (i > 0 && isAhead(i, parent)) {
        swap(i, parent)
        i = parent
        parent = (i - 1) >> 1
      }
    },
    pop: () => {
      const top = items[0]
      const last = items.pop()
      if (last !== undefined && items.length > 0) {
        items[0] = last
        let i = 0
        let child = leastChild(i)
        while (isAhead(child, i)) {
          swap(child, i)
          i = child
          child = leastChild(i)
        }
      }
      return top
    },
  }
}
