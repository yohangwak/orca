import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { TerminalWebViewHandle } from '../../webview/terminal-webview-contract'

/** A retired stream stays retired even when a cache clear reuses its numeric sequence. */
export function createMobileTerminalStreamLifetime(args: {
  isSubscriptionCurrent: () => boolean
  currentTerminal: () => TerminalWebViewHandle | undefined
  scheduleDelayedAction: (fn: () => void, ms: number) => void
  onEnd: () => void
}) {
  let ended = false
  let pendingFit = 0
  const isCurrent = () => !ended && args.isSubscriptionCurrent()
  return {
    isCurrent,
    end() {
      if (!ended) {
        ended = true
        args.onEnd()
      }
    },
    wrapUnsubscribe(unsubscribe: () => void) {
      return () => {
        ended = true
        unsubscribe()
      }
    },
    scheduleSettledFit(ref: TerminalWebViewHandle | undefined) {
      const requestedFit = ++pendingFit
      if (!ref) {
        return
      }
      // Only the latest accepted layout may refit the same document after settling.
      args.scheduleDelayedAction(() => {
        if (isCurrent() && pendingFit === requestedFit && args.currentTerminal() === ref) {
          ref.resetZoom()
        }
      }, 200)
    }
  }
}

export function subscribeMobileTerminalSafely(
  client: Pick<RpcClient, 'subscribe'>,
  params: unknown,
  onData: Parameters<RpcClient['subscribe']>[2],
  onSynchronousError: () => void
): () => void {
  try {
    return client.subscribe('terminal.subscribe', params, onData)
  } catch {
    // Synchronous subscribe failures still need to release the subscribing marker.
    onSynchronousError()
    return () => {}
  }
}

export function buildMobileTerminalSubscribeParams(args: {
  handle: string
  clientId: string
  viewport: { cols: number; rows: number } | undefined
  claim: boolean
  capabilities: Record<string, unknown>
  resumeParams: Record<string, unknown>
  snapshotByteBudget: number | undefined
}): Record<string, unknown> {
  return {
    terminal: args.handle,
    client: { id: args.clientId, type: 'mobile' as const },
    viewport: args.viewport,
    ...(args.claim ? { claim: true } : {}),
    capabilities: args.capabilities,
    ...args.resumeParams,
    ...(args.snapshotByteBudget === undefined
      ? {}
      : { snapshotByteBudget: args.snapshotByteBudget })
  }
}

export function syncVisibleMobileTerminalStreams(
  scope: {
    visibleTerminalHandlesRef: { current: readonly string[] }
    connState: string
    routeShownRef: { current: boolean }
    pendingClaimHandlesRef: { current: Set<string> }
    terminalUnsubsRef: { current: Map<string, () => void> }
    terminalResume: { canResume: (handle: string) => boolean }
    unsubscribeTerminal: (handle: string) => void
    subscribeToTerminal: (handle: string, options?: { claim?: boolean }) => void
  },
  connStateSeenRef: { current: string },
  routeShownSeenRef: { current: boolean }
): void {
  const lostConnection = connStateSeenRef.current === 'connected' && scope.connState !== 'connected'
  connStateSeenRef.current = scope.connState
  const routeShown = scope.routeShownRef.current
  const returnedToRoute = !routeShownSeenRef.current && routeShown
  routeShownSeenRef.current = routeShown
  if (lostConnection || !routeShown) {
    scope.pendingClaimHandlesRef.current.clear()
  }
  const visible = scope.visibleTerminalHandlesRef.current
  for (const handle of scope.terminalUnsubsRef.current.keys()) {
    if (!visible.includes(handle) || (lostConnection && scope.terminalResume.canResume(handle))) {
      scope.unsubscribeTerminal(handle)
    }
  }
  if (scope.connState === 'connected') {
    for (const handle of visible) {
      scope.subscribeToTerminal(handle, returnedToRoute ? { claim: true } : undefined)
    }
  }
}
