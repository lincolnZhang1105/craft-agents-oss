/**
 * MoLink OEM rebrand pass. Idempotent text replacements over upstream files
 * that cannot reasonably carry a `// OEM:` marker on every line (≈300 config
 * folder literals across ≈80 files, including regexes and agent-facing docs).
 *
 *   bun oem/scripts/rebrand.ts          apply
 *   bun oem/scripts/rebrand.ts --check  exit 1 if anything is left to replace
 *
 * Run it after every upstream merge (see OEM_PATCHES.md, "Scripted rebrand").
 * On a merge conflict in a file this script touches: take the upstream side,
 * then re-run the script.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..', '..')

interface Rule {
  name: string
  /** Files the rule applies to (tracked paths, forward slashes). */
  include: (path: string) => boolean
  pattern: RegExp
  replacement: string
}

const TEXT_FILE = /\.(ts|tsx|js|cjs|mjs|json|md|sh|ps1|yml|yaml|html)$/
const NEVER = [
  /^bun\.lock$/,
  /^(TRADEMARK|NOTICE|LICENSE|README|CONTRIBUTING|SECURITY|CODE_OF_CONDUCT)(\.md)?$/,
  /^OEM_PATCHES\.md$/,
  /(^|\/)(CLAUDE|AGENTS)\.md$/,
  /^Dockerfile/,
  /^apps\/electron\/resources\/release-notes\//,
  /^scripts\/install-(app|server)\./,
  /^scripts\/build-server\.ts$/,
  /^packages\/molink-oem\//,
  /^oem\//,
]
const eligible = (path: string) => TEXT_FILE.test(path) && !NEVER.some((re) => re.test(path))
const only = (...paths: string[]) => (path: string) => paths.includes(path)

const rules: Rule[] = [
  {
    // ~/.craft-agent -> ~/.molink-agent everywhere it names the config folder,
    // including regexes (`\.craft-agent\/`) and Windows paths in tests.
    name: 'config folder',
    include: eligible,
    pattern: /(?<![\w])\.craft-agent(?![\w])/g,
    replacement: '.molink-agent',
  },
  {
    // craftagents:// -> molink-workbench://, so the OS never routes links to an
    // installed official Craft Agents (and vice versa). Only code: docs, the
    // thecraftagents.com domain and the Docker user stay as they are.
    name: 'deep link scheme',
    include: (path) => /^(apps\/electron\/src|apps\/webui\/src|packages\/[^/]+\/src)\//.test(path) && /\.(ts|tsx)$/.test(path) && !path.startsWith('packages/molink-oem/'),
    pattern: /(?<![.\w])craftagents(?=:|'|`|")/g,
    replacement: 'molink-workbench',
  },
  {
    name: 'agent identity',
    include: only('packages/shared/src/prompts/system.ts'),
    // Product identity only. Legal attribution stays in the distribution.
    pattern: /(You are|[Rr]efer to yourself as|edits in|include|to the|inspect or update) Craft Agents?\b/g,
    replacement: '$1 MoLink Workbench',
  },
  {
    name: 'product docs pointer',
    include: only('packages/shared/src/prompts/system.ts'),
    pattern: /(?:The Craft Agents docs live at|MoLink Workbench is based on Craft Agents, whose docs live at)/g,
    replacement: 'For shared desktop features, consult the upstream documentation at',
  },
  {
    name: 'commit trailer',
    include: only('packages/shared/src/prompts/system.ts', 'packages/shared/src/prompts/__tests__/system.test.ts'),
    pattern: /Co-Authored-By: Craft Agent <agents-noreply@craft\.do>/g,
    replacement: 'Co-Authored-By: MoLink Workbench <noreply@getmolinkapi.com>',
  },
  {
    name: 'user-visible product name',
    include: only(
      'apps/electron/src/renderer/index.html',
      'apps/electron/src/renderer/hooks/useNotifications.ts',
      'apps/electron/src/main/menu.ts',
      'apps/electron/src/main/index.ts',
      'apps/electron/src/main/window-manager.ts',
      'apps/electron/src/renderer/components/icons/CraftAppIcon.tsx',
    ),
    pattern: /(['"`>])Craft Agents?(?=['"`<\s])/g,
    replacement: '$1MoLink Workbench',
  },
  {
    name: 'backend label',
    include: only(
      'packages/shared/src/agent/pi-agent.ts',
      'packages/shared/src/agent/diagnostics.ts',
      'packages/server-core/src/domain/connection-setup-logic.ts',
      'packages/server-core/src/handlers/rpc/llm-connections.ts',
      'apps/electron/src/renderer/lib/provider-icons.ts',
      'apps/electron/src/renderer/pages/settings/AiSettingsPage.tsx',
      'apps/electron/src/renderer/components/apisetup/ApiKeyInput.tsx',
      'apps/electron/src/renderer/components/app-shell/input/model-picker-helpers.ts',
    ),
    pattern: /Craft Agents Backend/g,
    replacement: 'MoLink',
  },
  {
    name: 'user-facing recovery instructions',
    include: only(
      'packages/shared/src/agent/claude-agent.ts',
      'packages/shared/src/agent/errors.ts',
      'packages/shared/src/agent/pi-agent.ts',
      'packages/server-core/src/sessions/RemoteBrowserPaneManager.ts',
    ),
    pattern: /(Reinstalling |required for |from the )Craft Agents?(?= typically|\.| desktop app)/g,
    replacement: '$1MoLink Workbench',
  },
  {
    name: 'mcp client name',
    include: only('packages/shared/src/mcp/client.ts'),
    pattern: /name: 'craft-agent'/g,
    replacement: "name: 'molink-workbench'",
  },
]

function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
}

const check = process.argv.includes('--check')
let pending = 0
for (const path of trackedFiles()) {
  const applicable = rules.filter((rule) => rule.include(path))
  if (applicable.length === 0) continue
  const full = join(root, path)
  let text: string
  try {
    text = readFileSync(full, 'utf8')
  } catch {
    continue
  }
  let next = text
  for (const rule of applicable) {
    const matches = next.match(rule.pattern)
    if (!matches) continue
    pending += matches.length
    if (check) console.log(`${path}: ${matches.length} × ${rule.name}`)
    next = next.replace(rule.pattern, rule.replacement)
  }
  if (!check && next !== text) writeFileSync(full, next)
}
if (check) {
  console.log(pending === 0 ? 'rebrand: clean' : `rebrand: ${pending} replacements pending`)
  process.exit(pending === 0 ? 0 : 1)
}
console.log(`rebrand: applied ${pending} replacements`)
