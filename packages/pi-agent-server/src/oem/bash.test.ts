import { describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { selectedBashPath } from './bash.ts';

describe('Workbench Pi Bash', () => {
  it('accepts an existing Windows selection, leaving other cases to the SDK', () => {
    const root = mkdtempSync(join(tmpdir(), 'Workbench (x86) '));
    try {
      const file = join(root, 'Bash.EXE');
      writeFileSync(file, '');
      expect(selectedBashPath('win32', ' ' + file + ' ')).toBe(file);
      expect(selectedBashPath('linux', file)).toBeUndefined();
      expect(selectedBashPath('darwin', file)).toBeUndefined();
      expect(selectedBashPath('win32', undefined)).toBeUndefined();
      expect(selectedBashPath('win32', 'bin/bash.exe')).toBeUndefined();
      expect(selectedBashPath('win32', process.execPath)).toBeUndefined();
      expect(selectedBashPath('win32', join(root, 'missing', 'bash.exe'))).toBeUndefined();
      const dir = join(root, 'bin', 'bash.exe');
      mkdirSync(dir, { recursive: true });
      expect(selectedBashPath('win32', dir)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const bash = resolve(import.meta.dir, '../../../../apps/electron/vendor/git/bin/bash.exe');
  it.skipIf(process.platform !== 'win32' || !existsSync(bash))(
    'runs Pi with bundled Git and no system Git in the search path',
    () => {
      // Isolate discovery at process startup. The developer machine may have Git and WSL.
      const result = Bun.spawnSync([process.execPath, '-e', [
        "import { createWorkbenchBashTool } from './bash.ts';",
        "const tool = createWorkbenchBashTool(process.cwd());",
        "const out = await tool.execute('smoke', {command:'echo shell-ready && git --version',timeout:10});",
        "console.log(out.content[0].text);",
      ].join('\n')], {
        cwd: import.meta.dir,
        env: {
          SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
          TEMP: tmpdir(), TMP: tmpdir(), PATH: '', ProgramFiles: '', 'ProgramFiles(x86)': '',
          CLAUDE_CODE_GIT_BASH_PATH: bash,
        },
      });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      expect(result.stdout.toString()).toMatch(/shell-ready\s+git version /);
    }, 20_000,
  );
});
