import { unusedNamer } from './backbone.ts'
import { siteKeyOf } from './sites.ts'

import type { Backbone } from './backbone.ts'
import type { Allele } from './cluster.ts'
import type { LengthOnlyStep } from './length-only.ts'
import type { ReferenceFrame } from './reference.ts'
import type { ClusterInfo, FoldedNode, SiteRef } from './types.ts'

export function nodeRegistry(
  { refNames, refPos, siteOf }: ReferenceFrame,
  { segments, names: backbone, unusedName }: Backbone,
  taken: (name: string) => boolean,
) {
  const folded = new Map<string, FoldedNode>()
  const members = new Map<string, Set<string>>()
  for (const { name, start, end, length } of segments) {
    folded.set(name, {
      name,
      sequenceLength: length,
      kind: 'reference',
      refStart: refPos(start),
      refEnd: refPos(end),
    })
    members.set(name, new Set(refNames.slice(start, end)))
  }

  const replacedBy = new Map<string, { refStart: number; refEnd: number }>()
  const unlike = new Set<string>()
  const replaces = (name: string, refStart: number, refEnd: number) => {
    const seen = replacedBy.get(name)
    if (seen === undefined) {
      replacedBy.set(name, { refStart, refEnd })
    } else if (seen.refStart !== refStart || seen.refEnd !== refEnd) {
      unlike.add(name)
    }
  }

  // of each open node, the least bp any walk on it lacks
  const lacking = new Map<string, number>()
  const lacks = (name: string, bp: number) => {
    lacking.set(name, Math.min(lacking.get(name) ?? bp, bp))
  }

  const placedAt = new Map<string, string>()
  const unplaced = new Set<string>()
  const placeNode = (
    name: string,
    length: number,
    at: Allele | undefined,
    lengthOnly: boolean,
  ) => {
    const place = at === undefined ? '' : siteKeyOf(siteOf(at))
    if ((placedAt.get(name) ?? place) !== place) {
      unplaced.add(name)
      unlike.add(name)
    }
    placedAt.set(name, place)
    if (!folded.has(name)) {
      folded.set(name, {
        name,
        sequenceLength: length,
        kind: 'branch',
        ...(at === undefined
          ? {}
          : {
              refStart: refPos(at.left),
              refEnd: refPos(at.right),
              site: siteOf(at),
            }),
        ...(lengthOnly ? { lengthOnly } : {}),
      })
      members.set(name, new Set())
    }
    return name
  }
  const branchNode = (name: string, length: number, at?: Allele) =>
    placeNode(unusedName(name), length, at, false)

  const joinedNames = new Map<string, string>()
  const joinedTaken = new Set<string>()
  const unusedJoinedName = unusedNamer(
    name => taken(name) || backbone.has(name) || joinedTaken.has(name),
  )
  const joinedName = (steps: LengthOnlyStep[]) => {
    const key = steps.map(step => step.name).join('\0')
    const name =
      joinedNames.get(key) ??
      unusedJoinedName(`${steps[0]!.name}~${steps.at(-1)!.name}`)
    joinedNames.set(key, name)
    joinedTaken.add(name)
    return name
  }

  const invertedCopy = (name: string) => {
    const original = folded.get(name)!
    const copy = unusedName(`inv:${name}`)
    if (!folded.has(copy)) {
      folded.set(copy, {
        ...original,
        name: copy,
        kind: 'branch',
        invertedOf: name,
      })
      members.set(copy, new Set(members.get(name)))
    }
    return copy
  }

  return {
    replaces,
    branchNode,
    lengthOnlyNode: (name: string, length: number, at?: Allele) =>
      placeNode(name, length, at, true),
    joinedName,
    invertedCopy,
    insideInversion: (name: string, length: number, at: Allele) =>
      branchNode(`inv:${name}`, length, at),
    lacks,
    lengthOf: (name: string) => folded.get(name)!.sequenceLength,
    hold: (name: string, held: Iterable<string>) => {
      const holding = members.get(name)!
      for (const member of held) {
        holding.add(member)
      }
    },
    placeSite: (name: string, site: SiteRef) => {
      const node = folded.get(name)
      if (node !== undefined) {
        node.site = site
      }
    },
    setCluster: (name: string, cluster: ClusterInfo) => {
      const node = folded.get(name)
      if (node !== undefined) {
        node.cluster = cluster
      }
    },
    nodeList: () =>
      [...folded.values()].map(node => {
        const replaced = replacedBy.get(node.name)
        const { refStart: _, refEnd: __, site: ___, ...unsited } = node
        const missingBp = lacking.get(node.name) ?? 0
        const placed = {
          ...(unplaced.has(node.name) ? unsited : node),
          ...(missingBp > 0 ? { missingBp } : {}),
        }
        return replaced === undefined || unlike.has(node.name)
          ? placed
          : { ...placed, replaces: replaced }
      }),
    memberLists: () =>
      Object.fromEntries([...members].map(([name, held]) => [name, [...held]])),
  }
}

export type NodeRegistry = ReturnType<typeof nodeRegistry>
