import type { FoldedTrackFields } from './types.ts'

function scaled(value: number) {
  return value.toFixed(value >= 100 ? 0 : 1).replace(/\.0$/, '')
}

export function bpLabel(bp: number) {
  return bp >= 1_000_000
    ? `${scaled(bp / 1_000_000)} Mb`
    : bp >= 1000
      ? `${scaled(bp / 1000)} kb`
      : `${bp} bp`
}

function plural(count: number, noun: string) {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`
}

export function trackLabel(haplotypes: number, names: string[]) {
  return haplotypes === 1 && names[0] !== undefined
    ? names[0]
    : plural(haplotypes, 'haplotype')
}

export function referenceLabel(name: string, haplotypes: number) {
  return haplotypes > 1
    ? `${name} and ${plural(haplotypes - 1, 'identical haplotype')}`
    : name
}

export function variationLabel({
  haplotypes,
  variation,
}: Pick<FoldedTrackFields, 'haplotypes' | 'variation'>) {
  const { foldedAwayBp } = variation
  const least = bpLabel(foldedAwayBp.min)
  const most = bpLabel(foldedAwayBp.max)
  const hidden =
    foldedAwayBp.max === 0
      ? 'nothing folded away'
      : foldedAwayBp.min === foldedAwayBp.max
        ? `${most} folded away in each`
        : least === most
          ? `about ${most} folded away in each`
          : `${least} to ${most} folded away in each`
  return `${plural(haplotypes, 'haplotype')}, ${hidden}`
}
