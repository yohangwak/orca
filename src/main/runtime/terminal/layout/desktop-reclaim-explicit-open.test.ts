import { describe, expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../../rpc/dispatcher'
import { TERMINAL_SUBSCRIBE_METHODS } from '../../rpc/methods/terminal/terminal-subscribe-method'
import { TERMINAL_VIEWPORT_METHODS_BEFORE_STREAMS } from '../../rpc/methods/terminal/terminal-viewport-methods'

function createRuntimeWithPty(options?: { headless?: boolean }) {
  const runtime = new OrcaRuntimeService()
  if (options?.headless) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test configures headless mode on a fresh runtime.
    ;(runtime as unknown as { servesHeadlessGraph: boolean }).servesHeadlessGraph = true
  }
  const sizes = new Map<string, { cols: number; rows: number }>([
    ['pty-1', { cols: 120, rows: 40 }]
  ])
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    resize: (ptyId, cols, rows) => {
      sizes.set(ptyId, { cols, rows })
      return true
    },
    getSize: (ptyId) => sizes.get(ptyId) ?? null,
    getForegroundProcess: async () => 'agy'
  })
  runtime.registerPty('pty-1', 'wt-1')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test registers a PTY and reads its runtime handle.
  const internals = runtime as unknown as {
    issuePtyHandle: (pty: unknown) => string
    ptysById: Map<string, unknown>
    mobileSubscribers: Map<
      string,
      Map<string, { subscribedAt: number; wasResizedToPhone: boolean }>
    >
  }
  const handle = internals.issuePtyHandle(internals.ptysById.get('pty-1'))
  return { runtime, sizes, handle, internals }
}

function createDispatcher(runtime: OrcaRuntimeService) {
  return new RpcDispatcher({
    runtime,
    methods: [...TERMINAL_VIEWPORT_METHODS_BEFORE_STREAMS, ...TERMINAL_SUBSCRIBE_METHODS]
  })
}

const mobileCallerContext = (signal: AbortSignal) => ({
  callerScope: { kind: 'mobile' as const, delegated: false },
  pairedDeviceId: 'dev-mobile-1',
  clientId: 'dev-mobile-1',
  clientKind: 'mobile' as const,
  caller: { kind: 'paired-device' as const, deviceId: 'dev-mobile-1' },
  signal,
  sendBinary: () => {},
  registerBinaryStreamHandler: () => () => {}
})

describe('desktop reclaim vs explicit mobile open', () => {
  it('keeps passive resubscribes on desktop width after Restore but re-fits on explicit open and preserves baseline', async () => {
    const { runtime, sizes } = createRuntimeWithPty()
    try {
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('auto')

      await runtime.reclaimTerminalForDesktop('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')

      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')

      // Passive reconnect/resume inside soft-leave grace stays on desktop width (#28487).
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
      expect(runtime.getDriver('pty-1')).toEqual({ kind: 'desktop' })

      // Explicit phone open inside soft-leave grace clears Restore hold and captures the desktop restore baseline.
      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')
      await runtime.handleMobileSubscribe(
        'pty-1',
        'phone-1',
        { cols: 50, rows: 30 },
        { claim: true }
      )
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('auto')
      expect(runtime.getDriver('pty-1')).toEqual({ kind: 'mobile', clientId: 'phone-1' })

      // Subsequent desktop Restore returns to the captured 120x40 desktop baseline.
      await runtime.reclaimTerminalForDesktop('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('re-fits an already-subscribed split pane on explicit terminal.updateViewport claim and preserves restore baseline', async () => {
    const { runtime, sizes, handle } = createRuntimeWithPty()
    const dispatcher = createDispatcher(runtime)
    try {
      await runtime.handleMobileSubscribe('pty-1', 'dev-mobile-1', { cols: 50, rows: 30 })
      await runtime.reclaimTerminalForDesktop('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')

      // Passive viewport update while subscribed stays at desktop width.
      const passiveReply = await dispatcher.dispatch(
        {
          id: 'vp-passive',
          authToken: '',
          method: 'terminal.updateViewport',
          params: {
            terminal: handle,
            client: { id: 'dev-mobile-1', type: 'mobile' },
            viewport: { cols: 50, rows: 30 }
          }
        },
        mobileCallerContext(new AbortController().signal)
      )
      expect(passiveReply.ok).toBe(true)
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')

      // Explicit tap/focus sends claim: true on terminal.updateViewport and re-fits without resubscribing.
      const claimReply = await dispatcher.dispatch(
        {
          id: 'vp-claim',
          authToken: '',
          method: 'terminal.updateViewport',
          params: {
            terminal: handle,
            client: { id: 'dev-mobile-1', type: 'mobile' },
            viewport: { cols: 50, rows: 30 },
            claim: true
          }
        },
        mobileCallerContext(new AbortController().signal)
      )
      expect(claimReply.ok).toBe(true)
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('auto')
      expect(runtime.getDriver('pty-1')).toEqual({ kind: 'mobile', clientId: 'dev-mobile-1' })

      // Subsequent desktop Restore returns to the captured 120x40 desktop baseline.
      await runtime.reclaimTerminalForDesktop('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('preserves explicit mobile Switch-to-desktop and headless defaults even when claim is active', async () => {
    const { runtime, sizes } = createRuntimeWithPty()
    const headless = createRuntimeWithPty({ headless: true })
    try {
      // Positive control: a plain desktop Restore hold IS cleared by claim.
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      await runtime.reclaimTerminalForDesktop('pty-1')
      await runtime.updateMobileViewport('pty-1', 'phone-1', { cols: 50, rows: 30 }, true)
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })

      // Explicit mobile Switch-to-desktop survives desktop reclaim, claimed subscribe, and claimed viewport update.
      runtime.setMobileDisplayMode('pty-1', 'desktop')
      await runtime.applyMobileDisplayMode('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })

      await runtime.reclaimTerminalForDesktop('pty-1')
      await runtime.updateMobileViewport('pty-1', 'phone-1', { cols: 50, rows: 30 }, true)
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')

      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')
      await runtime.handleMobileSubscribe(
        'pty-1',
        'phone-1',
        { cols: 50, rows: 30 },
        { claim: true }
      )
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')

      // Headless host defaults to desktop and remains passive on claim subscribe and claim viewport update.
      await headless.runtime.handleMobileSubscribe(
        'pty-1',
        'phone-1',
        { cols: 50, rows: 30 },
        { claim: true }
      )
      await headless.runtime.updateMobileViewport('pty-1', 'phone-1', { cols: 50, rows: 30 }, true)
      expect(headless.sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(headless.runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
    } finally {
      await runtime.onPtyExit('pty-1', 0)
      await headless.runtime.onPtyExit('pty-1', 0)
    }
  })

  it('keeps non-Restore auto-mode soft-leave records unchanged when unmeasured returns measured', async () => {
    const { runtime, sizes, internals } = createRuntimeWithPty()
    try {
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', undefined)
      const originalRecord = internals.mobileSubscribers.get('pty-1')?.get('phone-1')
      expect(originalRecord?.wasResizedToPhone).toBe(false)
      const originalSubscribedAt = originalRecord?.subscribedAt

      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })

      const restoredRecord = internals.mobileSubscribers.get('pty-1')?.get('phone-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
      expect(restoredRecord?.subscribedAt).toBe(originalSubscribedAt)
      expect(restoredRecord?.wasResizedToPhone).toBe(false)
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('forwards claim through terminal.subscribe RPC to phone-fit a desktop-reclaimed PTY', async () => {
    const { runtime, sizes, handle } = createRuntimeWithPty()
    const dispatcher = createDispatcher(runtime)
    try {
      await runtime.handleMobileSubscribe('pty-1', 'dev-mobile-1', { cols: 50, rows: 30 })
      await runtime.reclaimTerminalForDesktop('pty-1')
      runtime.handleMobileUnsubscribe('pty-1', 'dev-mobile-1')

      const controller = new AbortController()
      const emitted: unknown[] = []
      await dispatcher.dispatchStreamingObjects(
        {
          id: 'sub-1',
          authToken: '',
          method: 'terminal.subscribe',
          params: {
            terminal: handle,
            client: { id: 'dev-mobile-1', type: 'mobile' },
            viewport: { cols: 50, rows: 30 },
            claim: true,
            capabilities: { terminalBinaryStream: 1 }
          }
        },
        (response) => {
          if (!response.ok) {
            throw new Error(
              `Unexpected RPC error: ${response.error.code} ${response.error.message}`
            )
          }
          emitted.push(response.result)
          if (
            typeof response.result === 'object' &&
            response.result !== null &&
            'type' in response.result &&
            response.result.type === 'subscribed'
          ) {
            controller.abort()
          }
        },
        mobileCallerContext(controller.signal)
      )

      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('auto')
      expect(emitted).toContainEqual(
        expect.objectContaining({ type: 'subscribed', displayMode: 'auto', cols: 50, rows: 30 })
      )
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })
})
