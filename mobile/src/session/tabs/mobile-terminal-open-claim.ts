import { pendingSelectionTabId, type PendingSessionSelection } from './pending-session-selection'

export function clearPendingTabApplicationClaims(scope: {
  pendingInitialSessionClaimRef?: { current: boolean }
  pendingUserTabClaimIdRef?: { current: string | null }
}): void {
  if (scope.pendingInitialSessionClaimRef) {
    scope.pendingInitialSessionClaimRef.current = false
  }
  if (scope.pendingUserTabClaimIdRef) {
    scope.pendingUserTabClaimIdRef.current = null
  }
}

export function consumeTabApplicationClaim(
  scope: {
    pendingInitialSessionClaimRef?: { current: boolean }
    pendingUserTabClaimIdRef?: { current: string | null }
    pendingSelectionRef: { current: PendingSessionSelection | null }
  },
  followsHost: boolean,
  active: { id: string; type: string },
  nextHandle: string | null
): { claim: true } | undefined {
  if (followsHost) {
    clearPendingTabApplicationClaims(scope)
    return undefined
  }
  const pendingTabId = pendingSelectionTabId(scope.pendingSelectionRef.current)
  let shouldClaim = false
  if (scope.pendingInitialSessionClaimRef?.current) {
    if (active.type !== 'terminal') {
      scope.pendingInitialSessionClaimRef.current = false
    } else if (nextHandle) {
      scope.pendingInitialSessionClaimRef.current = false
      shouldClaim = true
    }
  }
  const pendingUserTabId = scope.pendingUserTabClaimIdRef?.current ?? null
  if (pendingUserTabId !== null && scope.pendingUserTabClaimIdRef) {
    if (active.id === pendingUserTabId) {
      if (active.type !== 'terminal') {
        scope.pendingUserTabClaimIdRef.current = null
      } else if (nextHandle) {
        scope.pendingUserTabClaimIdRef.current = null
        shouldClaim = true
      }
    } else if (pendingTabId !== pendingUserTabId) {
      scope.pendingUserTabClaimIdRef.current = null
    }
  }
  return shouldClaim ? { claim: true } : undefined
}

export function commitAppliedSessionTabTerminal(
  scope: {
    activeHandleRef: { current: string | null }
    setActiveHandle: (handle: string | null) => void
    visibleTerminalHandlesRef?: { current: readonly string[] }
    pendingInitialSessionClaimRef?: { current: boolean }
    pendingUserTabClaimIdRef?: { current: string | null }
    pendingSelectionRef: { current: PendingSessionSelection | null }
  },
  followsHost: boolean,
  active: { id: string; type: string; terminal?: string | null },
  keepsVisible: (handle: string, visible: readonly string[] | undefined) => boolean,
  unsubscribeTerminal: (handle: string) => void,
  subscribeToTerminal: (handle: string, options?: { claim?: boolean }) => void
): void {
  const nextHandle =
    active.type === 'terminal' && typeof active.terminal === 'string' ? active.terminal : null
  const previous = scope.activeHandleRef.current
  if (
    previous &&
    previous !== nextHandle &&
    !keepsVisible(previous, scope.visibleTerminalHandlesRef?.current)
  ) {
    unsubscribeTerminal(previous)
  }
  scope.activeHandleRef.current = nextHandle
  scope.setActiveHandle(nextHandle)
  const claimOptions = consumeTabApplicationClaim(scope, followsHost, active, nextHandle)
  if (nextHandle) {
    subscribeToTerminal(nextHandle, claimOptions)
  }
}

export function claimConfirmedCloseLanding(
  scope: {
    activeSessionTabIdRef: { current: string | null }
    subscribeToTerminal: (handle: string, options?: { claim?: boolean }) => void
    pendingUserTabClaimIdRef?: { current: string | null }
  },
  landing: { id: string; type: string; terminal?: string | null } | undefined
): void {
  if (landing?.type !== 'terminal' || scope.activeSessionTabIdRef.current !== landing.id) {
    return
  }
  if (typeof landing.terminal === 'string') {
    scope.subscribeToTerminal(landing.terminal, { claim: true })
  } else if (scope.pendingUserTabClaimIdRef) {
    scope.pendingUserTabClaimIdRef.current = landing.id
  }
}
