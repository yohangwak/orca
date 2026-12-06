import {
  pendingSelectionWantsHandle,
  type PendingSessionSelection
} from '../../../session/tabs/pending-session-selection'
import * as nativeChatTerminalStream from '../../../session/native-chat/conversation/mobile-native-chat-terminal-stream'
import { terminalViewportUpdate } from '../../host-operations/mobile-terminal-operations'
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

export function gateMobileTerminalSubscribe(
  scope: {
    client: RpcClient | null
    clientId: string | null
    showNativeChatRef: { current: boolean }
    activeHandleRef: { current: string | null }
    terminalModesRef: { current: ReadonlyMap<string, string> }
    terminalUnsubsRef: { current: ReadonlyMap<string, () => void> }
    subscribingHandlesRef: { current: ReadonlySet<string> }
    pendingClaimHandlesRef: { current: Set<string> }
  },
  handle: string,
  claim: boolean,
  viewport: { cols: number; rows: number } | null,
  logSkippedGate: (reason: string) => void
): { proceed: false } | { proceed: true; covered: boolean } {
  const isCovered = () =>
    nativeChatTerminalStream.isTerminalCoveredByNativeChat(
      scope.showNativeChatRef.current,
      scope.activeHandleRef.current,
      handle
    )
  if (!scope.client || scope.clientId === null) {
    if (claim && !isCovered()) {
      scope.pendingClaimHandlesRef.current.add(handle)
    }
    logSkippedGate(!scope.client ? 'no-client' : 'no-client-identity')
    return { proceed: false }
  }
  if (scope.terminalUnsubsRef.current.has(handle)) {
    if (claim && !isCovered()) {
      claimSubscribedMobileTerminal({
        client: scope.client,
        clientId: scope.clientId,
        handle,
        viewport,
        displayMode: scope.terminalModesRef.current.get(handle)
      })
    }
    logSkippedGate('already-subscribed')
    return { proceed: false }
  }
  if (scope.subscribingHandlesRef.current.has(handle)) {
    logSkippedGate('subscribe-in-flight')
    return { proceed: false }
  }
  const covered = isCovered()
  if (claim && !covered) {
    scope.pendingClaimHandlesRef.current.add(handle)
  }
  return { proceed: true, covered }
}

export function claimSubscribedMobileTerminal(args: {
  client: RpcClient
  clientId: string
  handle: string
  viewport: { cols: number; rows: number } | null
  displayMode: string | undefined
}): void {
  if (args.displayMode !== 'desktop' || !args.viewport) {
    return
  }
  void terminalViewportUpdate
    .request(args.client, {
      terminal: args.handle,
      client: { id: args.clientId, type: 'mobile' as const },
      viewport: args.viewport,
      claim: true
    })
    .catch(() => {})
}

export function syncVisibleMobileTerminalStreams(
  scope: {
    visibleTerminalHandlesRef: { current: readonly string[] }
    connState: string
    routeShown: boolean
    showNativeChatRef: { current: boolean }
    pendingSelectionRef: { current: PendingSessionSelection | null }
    pendingClaimHandlesRef: { current: Set<string> }
    pendingUserTabClaimIdRef: { current: string | null }
    pendingManualTerminalViewTabIdRef: { current: string | null }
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
  const routeShown = scope.routeShown
  const returnedToRoute = !routeShownSeenRef.current && routeShown
  routeShownSeenRef.current = routeShown
  if (lostConnection || !routeShown) {
    scope.pendingClaimHandlesRef.current.clear()
    scope.pendingUserTabClaimIdRef.current = null
    scope.pendingManualTerminalViewTabIdRef.current = null
  }
  const visible = scope.visibleTerminalHandlesRef.current
  for (const handle of scope.pendingClaimHandlesRef.current) {
    if (
      !visible.includes(handle) &&
      !pendingSelectionWantsHandle(scope.pendingSelectionRef.current, handle)
    ) {
      scope.pendingClaimHandlesRef.current.delete(handle)
    }
  }
  // Queue route-return intent even while reconnecting so the first subscribe after recovery still claims.
  if (returnedToRoute && !scope.showNativeChatRef.current) {
    for (const handle of visible) {
      scope.pendingClaimHandlesRef.current.add(handle)
    }
  }
  for (const handle of scope.terminalUnsubsRef.current.keys()) {
    if (!visible.includes(handle) || (lostConnection && scope.terminalResume.canResume(handle))) {
      scope.unsubscribeTerminal(handle)
    }
  }
  if (scope.connState === 'connected') {
    for (const handle of visible) {
      scope.subscribeToTerminal(handle)
    }
  }
}
