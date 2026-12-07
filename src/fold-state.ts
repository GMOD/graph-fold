import type { Backbone } from './backbone.ts'
import type { BranchRegistry } from './branches.ts'
import type { Allele } from './cluster.ts'
import type { NodeRegistry } from './node-registry.ts'
import type { ReferenceFrame } from './reference.ts'

export interface Fold {
  frame: ReferenceFrame
  threshold: number
  boxed: boolean
  isOpen: (allele: Allele) => boolean
  leaderOf: Map<string, Allele>
  backbone: Backbone
  nodes: NodeRegistry
  branches: BranchRegistry
}
