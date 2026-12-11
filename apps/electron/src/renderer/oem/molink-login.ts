/**
 * Renderer side of the MoLink login (OEM). The server returns from start at
 * once; this polls molinkWaitLogin (each call well under the 30 s RPC timeout)
 * until the browser approval and the background sign-in finish.
 */
import type { MolinkStatus } from '@molink/oem/account'

async function collect(): Promise<MolinkStatus> {
  for (;;) {
    const result = await window.electronAPI.molinkWaitLogin()
    if (result.done) return result.status
  }
}

export async function molinkBrowserLogin(): Promise<MolinkStatus> {
  await window.electronAPI.molinkStartLogin()
  return collect()
}

export async function molinkTokenLogin(token: string): Promise<MolinkStatus> {
  await window.electronAPI.molinkSignInWithToken(token)
  return collect()
}
