import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import { mountFixture } from '../../../test-support/rpc-recording/react-mounting/recorder-fixture-shape'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { TerminalFrame } from '../../webview/terminal-webview-messages'
import type { TerminalWebViewHandle } from '../../webview/terminal-webview-contract'
import { useMobileSessionTerminalSubscriptionFoundation } from './use-mobile-session-terminal-subscription-foundation'
import { useMobileSessionTerminalSubscription } from './use-mobile-session-terminal-subscription'

let renderer: ReactTestRenderer | null = null

afterEach(() => {
  act(() => renderer?.unmount())
  renderer = null
})

function mountSubscription() {
  const sentParams: Array<Record<string, unknown>> = []
  const client = mountFixture<RpcClient>({
    subscribe: (_method, params) => {
      if (typeof params === 'object' && params !== null) {
        sentParams.push(Object.fromEntries(Object.entries(params)))
      }
      return () => {}
    }
  })
  const webViewRef = mountFixture<TerminalWebViewHandle>({
    fitDimensions: () => ({ cols: 50, rows: 30 }),
    init: () => {},
    write: () => {},
    resize: () => {},
    reflow: () => {},
    resetZoom: () => {},
    clear: () => {}
  })
  const terminalRefs = { current: new Map<string, TerminalWebViewHandle>([['term-1', webViewRef]]) }
  const terminalUnsubsRef = { current: new Map<string, () => void>() }
  const subscribingHandlesRef = { current: new Set<string>() }
  const leaseOnlyHandlesRef = { current: new Set<string>() }
  const initializedHandlesRef = { current: new Set<string>() }
  const webReadyHandlesRef = { current: new Set<string>() }
  const activeHandleRef: { current: string | null } = { current: 'term-1' }
  const showNativeChatRef = { current: false }
  const routeShownRef = { current: true }
  const terminalFrameRef: { current: TerminalFrame | null } = {
    current: { width: 390, height: 600 }
  }
  const viewportRef: { current: { cols: number; rows: number } | null } = { current: null }
  const viewportMeasuredRef = { current: false }
  let model!: ReturnType<typeof useMobileSessionTerminalSubscriptionFoundation> &
    ReturnType<typeof useMobileSessionTerminalSubscription>

  function Harness() {
    const base = mountFixture<Parameters<typeof useMobileSessionTerminalSubscriptionFoundation>[0]>(
      {
        client,
        clientId: 'phone-1',
        setTerminalModes: () => {},
        setCoveredStreamRevision: () => {},
        setTerminalKeyboardMetrics: () => {},
        terminalCwdRef: { current: new Map() },
        terminalRefs,
        terminalUnsubsRef,
        subscribingHandlesRef,
        leaseOnlyHandlesRef,
        initializedHandlesRef,
        terminalDiagnosticsRef: {
          current: {
            streamSkipped: () => {},
            viewportMeasured: () => {},
            streamArmed: () => {},
            firstStreamEvent: () => {},
            streamScrollback: () => {},
            streamResized: () => {},
            terminalUnsubscribed: () => {},
            clearTerminalCache: () => {}
          }
        },
        viewportResubscribeBudgetRef: { current: { clear: () => {} } },
        webReadyHandlesRef,
        activeHandleRef,
        subscribeSeqRef: { current: new Map() },
        layoutSeqRef: { current: new Map() },
        nativeChatInputLeaseReadyRef: { current: false },
        clearNativeChatInputLease: () => false,
        scheduleDelayedAction: () => {},
        showToast: () => {},
        markNativeChatInputLeaseReady: () => {},
        showNativeChatRef,
        routeShownRef,
        terminalFrameRef,
        viewportRef,
        viewportMeasuredRef,
        signalTerminalInventoryRecovery: () => {}
      }
    )
    const foundation = Object.assign(base, useMobileSessionTerminalSubscriptionFoundation(base))
    const subscription = useMobileSessionTerminalSubscription(foundation)
    model = { ...foundation, ...subscription }
    return null
  }

  act(() => {
    renderer = create(createElement(Harness))
  })

  return {
    get model() {
      return model
    },
    sentParams,
    webReadyHandlesRef,
    showNativeChatRef
  }
}

it('carries claim: true across deferred WebView readiness once and leaves subsequent passive resubscribes unclaimed', () => {
  const harness = mountSubscription()

  // Explicit open arrives before WebView is ready: deferred, not dropped.
  expect(harness.model.subscribeToTerminal('term-1', { claim: true })).toBe(false)
  expect(harness.sentParams).toEqual([])

  // Deferred readiness callback calls passive subscribeToTerminal: consumes claim once.
  harness.webReadyHandlesRef.current.add('term-1')
  expect(harness.model.subscribeToTerminal('term-1')).toBe(true)
  expect(harness.sentParams).toHaveLength(1)
  expect(harness.sentParams[0].claim).toBe(true)

  // Later passive resubscribe (e.g. reconnect or foreground recovery) omits claim.
  harness.model.unsubscribeTerminal('term-1')
  expect(harness.model.subscribeToTerminal('term-1')).toBe(true)
  expect(harness.sentParams).toHaveLength(2)
  expect(harness.sentParams[1].claim).toBeUndefined()
})

it('drops a deferred claim on unsubscribe or disconnect clear so a later passive subscribe stays passive', () => {
  const harness = mountSubscription()

  expect(harness.model.subscribeToTerminal('term-1', { claim: true })).toBe(false)
  harness.model.unsubscribeTerminal('term-1')

  harness.webReadyHandlesRef.current.add('term-1')
  expect(harness.model.subscribeToTerminal('term-1')).toBe(true)
  expect(harness.sentParams).toHaveLength(1)
  expect(harness.sentParams[0].claim).toBeUndefined()

  harness.model.unsubscribeTerminal('term-1')
  harness.webReadyHandlesRef.current.delete('term-1')
  expect(harness.model.subscribeToTerminal('term-1', { claim: true })).toBe(false)
  harness.model.pendingClaimHandlesRef.current.clear()

  harness.webReadyHandlesRef.current.add('term-1')
  expect(harness.model.subscribeToTerminal('term-1')).toBe(true)
  expect(harness.sentParams).toHaveLength(2)
  expect(harness.sentParams[1].claim).toBeUndefined()
})

it('never sends or queues claim while native chat covers the terminal', () => {
  const harness = mountSubscription()
  harness.showNativeChatRef.current = true

  expect(harness.model.subscribeToTerminal('term-1', { claim: true })).toBe(true)
  expect(harness.sentParams).toHaveLength(1)
  expect(harness.sentParams[0].claim).toBeUndefined()
  expect(harness.sentParams[0].viewport).toBeUndefined()
  expect(harness.model.pendingClaimHandlesRef.current.has('term-1')).toBe(false)
})
