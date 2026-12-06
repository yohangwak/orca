import { describe, expect, it } from 'vitest'
import { createStableLogicalRpcClient } from './stable-logical-rpc-client'
import type { ConnectionState } from './connection-state'
import type { RpcClient } from '../rpc/rpc-client-contract'
import { RpcClientStreamRegistry } from '../rpc/rpc-client-stream-registry'
import type { RpcRequestFrame } from '../rpc/rpc-envelope-fields'
import type { RpcResponse } from '../rpc/rpc-wire-types'
import { syncVisibleMobileTerminalStreams } from '../../terminal/session/streaming/mobile-terminal-stream-subscribe'

function createRegistryBackedSession(sentFrames: RpcRequestFrame[]) {
  let state: ConnectionState = 'connected'
  let nextId = 0
  const stateListeners = new Set<(next: ConnectionState) => void>()
  const registry = new RpcClientStreamRegistry({
    getState: () => state,
    nextId: () => `req-${++nextId}`,
    sendFrame: (frame) => {
      if (state !== 'connected') {
        return false
      }
      sentFrames.push(frame)
      return true
    },
    isDeviceKeyAuthenticated: () => true
  })

  const session: RpcClient & {
    setState(next: ConnectionState): void
    registry: RpcClientStreamRegistry
  } = {
    registry,
    setState(next) {
      state = next
      for (const listener of stateListeners) {
        listener(next)
      }
    },
    sendRequest: async (): Promise<RpcResponse> => ({ id: 'req', ok: true, result: {} }),
    subscribe: (method, params, listener, options) =>
      registry.subscribe(method, params, listener, options),
    updateTerminalSubscriptionViewport: (terminal, viewport) =>
      registry.updateTerminalViewport(terminal, viewport),
    getState: () => state,
    getReconnectAttempt: () => 0,
    getLastConnectedAt: () => Date.now(),
    onStateChange: (listener) => {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    notifyForeground: () => {},
    close: () => {
      state = 'disconnected'
    }
  }
  return session
}

function readClaim(params: unknown): unknown {
  return params && typeof params === 'object' && 'claim' in params ? params.claim : undefined
}

describe('terminal.subscribe claim one-shot boundary', () => {
  it('sends claim only on the initial attach and strips it across socket replay and LAN-to-relay migration', async () => {
    const lanFrames: RpcRequestFrame[] = []
    const relayFrames: RpcRequestFrame[] = []
    const lanSession = createRegistryBackedSession(lanFrames)
    const relaySession = createRegistryBackedSession(relayFrames)
    const logical = createStableLogicalRpcClient(lanSession, 'lan')

    try {
      const stop = logical.subscribe(
        'terminal.subscribe',
        {
          terminal: 'term-1',
          client: { id: 'phone-1', type: 'mobile' },
          viewport: { cols: 50, rows: 30 },
          claim: true
        },
        () => {}
      )

      expect(lanFrames).toHaveLength(1)
      expect(readClaim(lanFrames[0].params)).toBe(true)

      // Direct socket drop + reconnect replay must stay passive (#28487).
      lanSession.setState('reconnecting')
      lanSession.registry.markForReplay()
      lanSession.setState('connected')
      lanSession.registry.replayAfterAuthentication()

      expect(lanFrames).toHaveLength(2)
      expect(readClaim(lanFrames[1].params)).toBeUndefined()

      // Logical LAN -> relay path migration must also stay passive (#28487).
      await logical.migrateTo(relaySession, 'relay')
      expect(relayFrames).toHaveLength(1)
      expect(readClaim(relayFrames[0].params)).toBeUndefined()

      stop()
    } finally {
      logical.close()
    }
  })

  it('preserves explicit route-return claim across reconnecting until connected, while dropping hidden or disconnected claims', () => {
    const pendingClaimHandlesRef = { current: new Set<string>() }
    const pendingUserTabClaimIdRef: { current: string | null } = { current: null }
    const pendingManualTerminalViewTabIdRef: { current: string | null } = { current: null }
    const terminalUnsubsRef = { current: new Map<string, () => void>() }
    const connStateSeenRef = { current: 'connected' }
    const routeShownSeenRef = { current: true }
    const subscribeClaims: Array<{ handle: string; claimed: boolean }> = []

    const runSync = (connState: string, routeShown: boolean, visible: string[]) => {
      syncVisibleMobileTerminalStreams(
        {
          visibleTerminalHandlesRef: { current: visible },
          connState,
          routeShown,
          showNativeChatRef: { current: false },
          pendingSelectionRef: { current: null },
          pendingClaimHandlesRef,
          pendingUserTabClaimIdRef,
          pendingManualTerminalViewTabIdRef,
          terminalUnsubsRef,
          terminalResume: { canResume: () => true },
          unsubscribeTerminal: (handle) => {
            terminalUnsubsRef.current.delete(handle)
            pendingClaimHandlesRef.current.delete(handle)
          },
          subscribeToTerminal: (handle) => {
            const claimed = pendingClaimHandlesRef.current.delete(handle)
            subscribeClaims.push({ handle, claimed })
            terminalUnsubsRef.current.set(handle, () => {})
          }
        },
        connStateSeenRef,
        routeShownSeenRef
      )
    }

    // Leave route, drop connection, then return to route while still reconnecting.
    runSync('connected', false, [])
    runSync('reconnecting', false, [])
    runSync('reconnecting', true, ['term-1'])
    expect(subscribeClaims).toEqual([])
    expect(pendingClaimHandlesRef.current.has('term-1')).toBe(true)

    // Connection recovers: the route-return intent fires once on the first subscribe.
    runSync('connected', true, ['term-1'])
    expect(subscribeClaims).toEqual([{ handle: 'term-1', claimed: true }])

    // Later disconnect and reconnect while staying on screen stays passive.
    runSync('reconnecting', true, ['term-1'])
    runSync('connected', true, ['term-1'])
    expect(subscribeClaims).toEqual([
      { handle: 'term-1', claimed: true },
      { handle: 'term-1', claimed: false }
    ])
  })
})
