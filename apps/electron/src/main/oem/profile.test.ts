import { test, expect } from 'bun:test'
import { mkdtempSync, mkdirSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { reuseWorkbenchProfile } from './profile'

test('Agent upgrades reopen the Workbench profile without moving data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'molink-profile-'))
  const old = join(dir, 'MoLink Workbench')
  const paths: Record<string, string> = {}
  const app = {
    isPackaged: true,
    getPath: () => dir,
    setPath(key: string, path: string) { paths[key] = path },
  }
  try {
    reuseWorkbenchProfile(app)
    expect(paths).toEqual({})
    mkdirSync(old)
    reuseWorkbenchProfile({ ...app, isPackaged: false })
    expect(paths).toEqual({})
    reuseWorkbenchProfile(app)
    expect(paths).toEqual({ userData: old, sessionData: old })
  } finally {
    rmdirSync(old)
    rmdirSync(dir)
  }
})
