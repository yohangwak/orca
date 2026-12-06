import { buildStreamUnsubscribe } from '../../../../src/shared/remote-runtime/relay/client/relay-stream-unsubscribe'

type TerminalStreamParams = {
  terminal?: unknown
}

type MutableStreamRequest = {
  method: string
  params: unknown
}

export function stripTerminalSubscribeClaim(method: string, params: unknown): unknown {
  if (
    method !== 'terminal.subscribe' ||
    !params ||
    typeof params !== 'object' ||
    !('claim' in params)
  ) {
    return params
  }
  const next: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    if (key !== 'claim') {
      next[key] = value
    }
  }
  return next
}

export function sendStreamAndStripOneShotClaim<TEnvelope>(
  id: string,
  stream: MutableStreamRequest & { envelope?: TEnvelope },
  sendFrame: (frame: {
    id: string
    method: string
    params: unknown
    envelope?: TEnvelope
  }) => boolean
): boolean {
  const { method, params, envelope } = stream
  const sent = sendFrame({ id, method, params, envelope })
  if (sent) {
    stream.params = stripTerminalSubscribeClaim(method, params)
  }
  return sent
}

export function resetStreamsForReplay(
  streams: Iterable<
    MutableStreamRequest & { sent?: boolean; receivedSnapshot?: boolean; subscriptionId?: string }
  >
): void {
  for (const stream of streams) {
    stream.sent = false
    stream.receivedSnapshot = false
    stream.subscriptionId = undefined
    stream.params = stripTerminalSubscribeClaim(stream.method, stream.params)
  }
}

export function updateTerminalSubscriptionViewport(
  streams: Iterable<MutableStreamRequest>,
  terminal: string,
  viewport: { cols: number; rows: number }
): void {
  for (const stream of streams) {
    if (
      stream.method !== 'terminal.subscribe' ||
      !stream.params ||
      typeof stream.params !== 'object'
    ) {
      continue
    }
    const params = stream.params as TerminalStreamParams
    if (params.terminal !== terminal) {
      continue
    }
    stream.params = {
      ...stream.params,
      viewport
    }
  }
}

/** Direct-connection unsubscribe for the stream opened by `requestId`, or null when none is required. */
export function buildRequestStreamUnsubscribe(
  method: string | undefined,
  params: unknown,
  requestId: string
): { method: string; params: Record<string, unknown> } | null {
  if (method !== 'terminal.subscribe') {
    return buildStreamUnsubscribe(method, params, requestId)
  }
  const unsubscribeParams = buildTerminalUnsubscribeParams(params)
  // Why: `requestId` names this exact request; hosts that predate it strip it and use the slot.
  return unsubscribeParams
    ? { method: 'terminal.unsubscribe', params: { ...unsubscribeParams, requestId } }
    : null
}

export function buildTerminalUnsubscribeParams(
  params: unknown
): { subscriptionId: string; client?: { id: string } } | null {
  if (!params || typeof params !== 'object') {
    return null
  }
  const subscribeParams = params as {
    terminal?: unknown
    client?: { id?: unknown }
  }
  if (typeof subscribeParams.terminal !== 'string') {
    return null
  }
  const clientId =
    typeof subscribeParams.client?.id === 'string' ? subscribeParams.client.id : undefined
  return {
    subscriptionId: clientId ? `${subscribeParams.terminal}:${clientId}` : subscribeParams.terminal,
    ...(clientId ? { client: { id: clientId } } : {})
  }
}
