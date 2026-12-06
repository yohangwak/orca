import { describe, expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../../rpc/dispatcher'
import { TERMINAL_SUBSCRIBE_METHODS } from '../../rpc/methods/terminal/terminal-subscribe-method'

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
  }
  const handle = internals.issuePtyHandle(internals.ptysById.get('pty-1'))
  return { runtime, sizes, handle }
}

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

  it('preserves an explicit mobile Switch-to-desktop choice across desktop reclaim and later explicit opens', async () => {
    const { runtime, sizes } = createRuntimeWithPty()
    try {
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      runtime.setMobileDisplayMode('pty-1', 'desktop')
      await runtime.applyMobileDisplayMode('pty-1')
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })

      await runtime.reclaimTerminalForDesktop('pty-1')
      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')

      await runtime.handleMobileSubscribe(
        'pty-1',
        'phone-1',
        { cols: 50, rows: 30 },
        { claim: true }
      )
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('keeps headless hosts passive on explicit mobile open', async () => {
    const { runtime, sizes } = createRuntimeWithPty({ headless: true })
    try {
      await runtime.handleMobileSubscribe(
        'pty-1',
        'phone-1',
        { cols: 50, rows: 30 },
        { claim: true }
      )
      expect(sizes.get('pty-1')).toEqual({ cols: 120, rows: 40 })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('releases Restore hold when claim arrives before viewport measurement so the follow-up measured subscribe fits', async () => {
    const { runtime, sizes } = createRuntimeWithPty()
    try {
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      await runtime.reclaimTerminalForDesktop('pty-1')
      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')

      // Unclaimed unmeasured lease stays passive.
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', undefined)
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('desktop')
      runtime.handleMobileUnsubscribe('pty-1', 'phone-1')

      // Claimed unmeasured open switches mode to auto so the follow-up measured subscribe fits.
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', undefined, { claim: true })
      expect(runtime.getMobileDisplayMode('pty-1')).toBe('auto')
      await runtime.handleMobileSubscribe('pty-1', 'phone-1', { cols: 50, rows: 30 })
      expect(sizes.get('pty-1')).toEqual({ cols: 50, rows: 30 })
    } finally {
      await runtime.onPtyExit('pty-1', 0)
    }
  })

  it('forwards claim through terminal.subscribe RPC to phone-fit a desktop-reclaimed PTY', async () => {
    const { runtime, sizes, handle } = createRuntimeWithPty()
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: [...TERMINAL_SUBSCRIBE_METHODS]
    })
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
        {
          callerScope: { kind: 'mobile', delegated: false },
          pairedDeviceId: 'dev-mobile-1',
          clientId: 'dev-mobile-1',
          clientKind: 'mobile',
          caller: { kind: 'paired-device', deviceId: 'dev-mobile-1' },
          signal: controller.signal,
          sendBinary: () => {},
          registerBinaryStreamHandler: () => () => {}
        }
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
