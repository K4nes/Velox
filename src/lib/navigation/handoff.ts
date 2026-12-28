// Cross-route operator handoffs ride on React Router `location.state` under one
// namespaced key, so a route can read a typed payload it did not receive by URL.

export type MintTasksHandoff = {
  kind: 'mint-tasks'
  collectionInput: string
  walletIds: string[]
}

export type PortfolioActionHandoff = {
  kind: 'portfolio-action'
  collectionInput: string
  walletIds: string[]
  selectedTokenKeys: string[]
}

export type RouteHandoff = MintTasksHandoff | PortfolioActionHandoff

export type HandoffLocationState = {
  veloxHandoff?: RouteHandoff
}

export function createHandoffState(handoff: RouteHandoff): HandoffLocationState {
  return { veloxHandoff: handoff }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function readHandoffPayload(state: unknown): Record<string, unknown> | null {
  if (!isRecord(state)) return null
  const handoff = state.veloxHandoff
  return isRecord(handoff) ? handoff : null
}

export function readMintTasksHandoff(state: unknown): MintTasksHandoff | null {
  const handoff = readHandoffPayload(state)
  if (!handoff || handoff.kind !== 'mint-tasks') return null
  if (typeof handoff.collectionInput !== 'string' || !isStringArray(handoff.walletIds)) {
    return null
  }
  return {
    kind: 'mint-tasks',
    collectionInput: handoff.collectionInput,
    walletIds: handoff.walletIds,
  }
}

export function readPortfolioActionHandoff(state: unknown): PortfolioActionHandoff | null {
  const handoff = readHandoffPayload(state)
  if (!handoff || handoff.kind !== 'portfolio-action') return null
  if (
    typeof handoff.collectionInput !== 'string' ||
    !isStringArray(handoff.walletIds) ||
    !isStringArray(handoff.selectedTokenKeys)
  ) {
    return null
  }
  return {
    kind: 'portfolio-action',
    collectionInput: handoff.collectionInput,
    walletIds: handoff.walletIds,
    selectedTokenKeys: handoff.selectedTokenKeys,
  }
}
