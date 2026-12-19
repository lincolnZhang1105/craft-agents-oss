/**
 * MoLink state shared by the sidebar and composer (OEM): account status (balance, groups)
 * fetched from the server, refreshed on focus, on connection changes and on a
 * timer. One store for every composer in the window.
 */
import * as React from 'react'
import type { MolinkStatus } from '@molink/oem/account'

type Listener = () => void

let current: MolinkStatus | null = null
let inflight: Promise<MolinkStatus | null> | null = null
let lastFetch = 0
const listeners = new Set<Listener>()

function emit() {
  for (const listener of listeners) listener()
}

export async function refreshMolinkStatus(force = false): Promise<MolinkStatus | null> {
  if (!window.electronAPI?.molinkGetStatus) return null
  if (!force && inflight) return inflight
  if (!force && Date.now() - lastFetch < 5_000 && current) return current
  // Forced refreshes after login supersede older requests.
  const request: Promise<MolinkStatus | null> = window.electronAPI
    .molinkGetStatus()
    .then((status) => {
      if (request !== inflight) return current
      current = status
      lastFetch = Date.now()
      emit()
      return status
    })
    .catch(() => {
      if (request !== inflight) return current
      // A transport failure must not leave a stale balance marked as live.
      current = {
        signedIn: current?.signedIn ?? false,
        profile: current?.profile ?? null,
        groups: [], account: null, error: 'unavailable',
        needsSignIn: current?.needsSignIn,
      }
      emit()
      return current
    })
    .finally(() => {
      if (request === inflight) inflight = null
    })
  inflight = request
  return request
}

let started = false
function startBackgroundRefresh() {
  if (started) return
  started = true
  window.addEventListener('focus', () => void refreshMolinkStatus())
  setInterval(() => void refreshMolinkStatus(), 60_000)
  window.electronAPI?.onLlmConnectionsChanged?.(() => void refreshMolinkStatus(true))
}

export function useMolinkStatus(): MolinkStatus | null {
  const [, force] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    listeners.add(force)
    startBackgroundRefresh()
    void refreshMolinkStatus()
    return () => {
      listeners.delete(force)
    }
  }, [])
  return current
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return '$—'
  const abs = Math.abs(value)
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : 3
  return `$${value.toFixed(digits)}`
}
