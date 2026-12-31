// how many of the first of `count` items pass `test`, which none passes after
// one that does not
export function countWhile(count: number, test: (item: number) => boolean) {
  let low = 0
  let high = count
  while (low < high) {
    const mid = (low + high) >>> 1
    if (test(mid)) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

// How many of the spans that start at `starts` and end at `ends`, each longer
// than nothing, share any of `left` to `right`. Of those that start before
// `right`, the ones that end by `left` do not, so two counts answer it, however
// many spans there are
export function overlapCounter(
  starts: readonly number[],
  ends: readonly number[],
) {
  const alongStarts = [...starts].sort((a, b) => a - b)
  const alongEnds = [...ends].sort((a, b) => a - b)
  return (left: number, right: number) =>
    left < right
      ? countWhile(alongStarts.length, k => alongStarts[k]! < right) -
        countWhile(alongEnds.length, k => alongEnds[k]! <= left)
      : 0
}
