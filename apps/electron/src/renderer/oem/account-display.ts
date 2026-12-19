import type { MolinkStatus } from '@molink/oem/account'

export function accountDisplay(status: MolinkStatus | null) {
  const account = status?.signedIn && !status.needsSignIn && !status.error ? status.account : null
  const username = account?.username || status?.profile?.username || ''
  const name = account?.displayName.trim() || status?.profile?.displayName.trim() || username
  const state = !status ? 'loading'
    : status.needsSignIn ? 'expired'
    : account ? 'signedIn'
    : status.signedIn || status.error ? 'offline'
    : 'signedOut'
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
  const balance = account && Number.isFinite(account.balanceUsd) ? account.balanceUsd : null
  const amount = balance === null ? null : balance.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(balance) < 1 ? 3 : 2,
  })
  const showCheckin = !!account && status?.checkinActive === true
  return { state, account, username, name, initials, balance, amount, showCheckin }
}
