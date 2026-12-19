import { expect, test } from 'bun:test'
import type { MolinkStatus } from '@molink/oem/account'
import { accountDisplay } from './account-display'

const account = {
  userId: 7, username: 'lin', displayName: 'Lin Zhou', group: 'default',
  balanceUsd: 12345.678, quota: 12345678, usedQuota: 10,
}
const status: MolinkStatus = {
  signedIn: true, profile: { username: 'lin', displayName: '林', expiresAt: 0 },
  account, groups: [],
}

test('displays live identity, initials and USD balances including zero', () => {
  expect(accountDisplay(status)).toMatchObject({ state: 'signedIn', initials: 'LZ', amount: '$12,345.68' })
  for (const [balanceUsd, amount] of [[0, '$0.00'], [0.001, '$0.001'], [NaN, null]] as const) {
    expect(accountDisplay({ ...status, account: { ...account, balanceUsd } }).amount).toBe(amount)
  }
})

test('daily check-in needs an enabled site and a live account', () => {
  const enabled = { ...status, checkinActive: true }
  expect(accountDisplay(enabled).showCheckin).toBe(true)
  for (const unavailable of [null, status, { ...status, checkinActive: false },
    { ...enabled, signedIn: false }, { ...enabled, needsSignIn: true }, { ...enabled, error: 'offline' }]) {
    expect(accountDisplay(unavailable).showCheckin).toBe(false)
  }
})

test('offline and expired profiles hide stale balances', () => {
  expect(accountDisplay({ ...status, error: 'offline' })).toMatchObject({ state: 'offline', amount: null, name: '林' })
  expect(accountDisplay({ ...status, needsSignIn: true })).toMatchObject({ state: 'expired', amount: null })
  expect(accountDisplay({ ...status, account: null })).toMatchObject({ state: 'offline', initials: '林' })
  expect(accountDisplay({ ...status, signedIn: false, profile: null })).toMatchObject({ state: 'signedOut', amount: null })
  expect(accountDisplay(null).state).toBe('loading')
})
