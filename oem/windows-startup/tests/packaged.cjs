// Exercise a copy of the packaged Windows runtime without starting the user's Workbench.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, dirname, join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { execFileSync } = require('node:child_process');

async function smoke(source) {
  const expected = require('../../../apps/electron/package.json').version;
  const pkg = 'resources/app/package.json';
  const entry = 'resources/app/dist/main.cjs';
  assert.equal(JSON.parse(fs.readFileSync(join(source, pkg), 'utf8')).version, expected);
  assert.ok(fs.statSync(join(source, entry)).size > 0);
  const temp = fs.realpathSync.native(tmpdir());
  const root = fs.mkdtempSync(join(temp, 'molink-smoke-'));
  const dir = join(root, '启动验证');
  const data = ['icudtl.dat', 'resources.pak', 'chrome_100_percent.pak',
    'chrome_200_percent.pak', 'snapshot_blob.bin', 'v8_context_snapshot.bin'];
  try {
    fs.mkdirSync(dirname(join(dir, entry)), { recursive: true });
    for (const name of fs.readdirSync(source)) {
      if (/\.(exe|dll)$/i.test(name)) fs.copyFileSync(join(source, name), join(dir, name));
    }
    fs.cpSync(join(source, 'locales'), join(dir, 'locales'), { recursive: true });
    fs.copyFileSync(join(source, pkg), join(dir, pkg));
    // No Workbench code or profile is used. Check Electron reached JavaScript and loaded ICU.
    fs.writeFileSync(join(dir, entry), [
      "const { app } = require('electron');",
      "const result = { version: app.getVersion(), electron: process.versions.electron,",
      "  locale: new Intl.DateTimeFormat('zh-CN').resolvedOptions().locale };",
      "require('node:fs').writeFileSync(process.env.MOLINK_TEST_RECEIPT, JSON.stringify(result));",
      "app.exit(0);",
    ].join('\n'));
    for (const scenario of ['missing', 'damaged', 'healthy']) {
      const receipt = join(root, scenario + '.json');
      if (scenario === 'damaged') {
        for (const name of data) {
          const path = join(dir, name);
          fs.writeFileSync(path, Buffer.alloc(fs.statSync(path).size));
        }
      }
      const env = { ...process.env, APPDATA: root, LOCALAPPDATA: root, USERPROFILE: root,
        HOME: root, MOLINK_TEST_RECEIPT: receipt };
      delete env.ELECTRON_RUN_AS_NODE;
      execFileSync(join(dir, 'MoLinkLauncher.exe'), [
        '--user-data-dir=' + join(root, scenario), '--disable-background-networking', '--disable-gpu',
      ], { cwd: root, env, windowsHide: true, timeout: 15000 });
      for (let i = 0; i < 150 && !fs.existsSync(receipt); i++) await delay(50);
      const result = JSON.parse(fs.readFileSync(receipt, 'utf8'));
      assert.equal(result.version, expected);
      assert.equal(result.locale, 'zh-CN');
      assert.ok(result.electron);
      for (const name of data) {
        assert.ok(fs.readFileSync(join(dir, name)).equals(fs.readFileSync(join(source, name))), name);
      }
      console.log(scenario, result);
    }
  } finally {
    const target = fs.realpathSync.native(root);
    assert.equal(dirname(target), temp);
    assert.ok(basename(target).startsWith('molink-smoke-'));
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 10 });
  }
}

if (!process.argv[2]) throw new Error('Provide the win-unpacked directory');
smoke(resolve(process.argv[2])).catch(error => { console.error(error); process.exitCode = 1; });
