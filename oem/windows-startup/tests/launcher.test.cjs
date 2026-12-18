// Run on Windows with node --test oem/windows-startup/tests/launcher.test.cjs.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, dirname, join } = require('node:path');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const exec = require('node:util').promisify(execFile);

const resources = [
  'icudtl.dat', 'resources.pak', 'chrome_100_percent.pak',
  'chrome_200_percent.pak', 'snapshot_blob.bin', 'v8_context_snapshot.bin',
];
const workbench = 'MoLink Workbench.exe';
const launcher = 'MoLinkLauncher.exe';
const entry = 'resources/app/dist/main.cjs';
const original = file => Buffer.from('resource data: ' + file + '\0\x01\x02');

describe('Windows preflight and repair', { skip: process.platform !== 'win32' }, () => {
  let root, template, probe, options;
  // .NET expands Windows 8.3 paths (e.g. ADMINI~1) to their long names.
  const temp = fs.realpathSync.native(tmpdir());

  before(() => {
    const { buildLauncher } = require('../build.cjs');
    root = fs.mkdtempSync(join(temp, 'molink-launch-test-'));
    template = join(root, '测试 安装目录');
    fs.mkdirSync(dirname(join(template, entry)), { recursive: true });
    options = {
      cwd: root, windowsHide: true, timeout: 15000,
      env: { ...process.env, USERPROFILE: root, APPDATA: root, LOCALAPPDATA: root },
    };
    const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    function compile(output, source, ...flags) {
      execFileSync(csc, ['/nologo', '/out:' + output, ...flags, join(__dirname, source)], options);
    }
    probe = join(root, 'Probe.exe');
    compile(probe, 'Probe.cs');
    compile(join(root, 'old.exe'), 'FakeWorkbench.cs', '/define:OLD', '/target:winexe');
    compile(join(template, workbench), 'FakeWorkbench.cs', '/target:winexe');
    fs.writeFileSync(join(template, 'ffmpeg.dll'), 'fixture');
    fs.writeFileSync(join(template, 'resources/app/package.json'), '{"version":"0.16.14"}');
    fs.writeFileSync(join(template, entry), 'fixture');
    for (const file of resources) fs.writeFileSync(join(template, file), original(file));
    const icon = join(__dirname, '../../../apps/electron/resources/icon.ico');
    buildLauncher(template, '0.16.14', icon);
  });

  after(() => {
    if (!root) return;
    const target = fs.realpathSync.native(root);
    assert.equal(dirname(target), temp);
    assert.ok(basename(target).startsWith('molink-launch-test-'));
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5 });
  });

  function fixture() {
    const dir = fs.mkdtempSync(join(root, '测试 副本 '));
    fs.cpSync(template, dir, { recursive: true });
    return dir;
  }

  function check(dir, expected = 0, ...args) {
    const result = spawnSync(probe, [dir, ...args], options);
    if (result.error) throw result.error;
    assert.equal(result.status, expected, result.stderr.toString());
  }

  async function launch(dir, args) {
    const receipt = join(root, basename(dir) + '.receipt');
    await exec(join(dir, launcher), args, {
      ...options, env: { ...options.env, TEST_WORKBENCH_RECEIPT: receipt },
    });
    // The child may write its receipt after the launcher exits.
    for (let i = 0; i < 100 && !fs.existsSync(receipt); i++) await delay(30);
    const lines = fs.readFileSync(receipt, 'utf8').split(/\r?\n/);
    assert.deepEqual(lines, [dir, ...args, '']);
  }

  it('starts a healthy child with its own working directory and exact arguments', async () => {
    const dir = fixture();
    const icu = join(dir, resources[0]);
    fs.utimesSync(icu, 1000000000, 1000000000);
    await launch(dir, ['--updated', '', '参数 含空格', 'ab"cd', 'a\\"b', 'C:\\space dir\\', 'x\\\\', 'a & b']);
    assert.equal(fs.statSync(icu).mtimeMs, 1000000000000);
  });

  it('starts Workbench on the same click that restores a missing ICU file', async () => {
    const dir = fixture();
    const icu = join(dir, 'icudtl.dat');
    fs.unlinkSync(icu);
    await launch(dir, []);
    assert.deepEqual(fs.readFileSync(icu), original('icudtl.dat'));
  });

  it('restores missing and same-length damaged bytes for every bundled resource', () => {
    const dir = fixture();
    for (const file of resources) fs.unlinkSync(join(dir, file));
    check(dir);
    for (const file of resources) {
      const path = join(dir, file);
      assert.deepEqual(fs.readFileSync(path), original(file));
      fs.writeFileSync(path, Buffer.alloc(original(file).length, 42));
    }
    check(dir);
    for (const file of resources) assert.deepEqual(fs.readFileSync(join(dir, file)), original(file));
    assert.deepEqual(fs.readdirSync(dir).sort(), fs.readdirSync(template).sort());
  });

  it('rejects an exclusive lock and succeeds on retry after release', () => {
    const dir = fixture();
    const path = join(dir, 'icudtl.dat');
    fs.writeFileSync(path, 'damaged');
    check(dir, 2, path);
    assert.equal(fs.readFileSync(path, 'utf8'), 'damaged');
    check(dir);
    assert.deepEqual(fs.readFileSync(path), original('icudtl.dat'));
  });

  it('does not force writes to a read-only file or leave a staging file', () => {
    const dir = fixture();
    const path = join(dir, 'icudtl.dat');
    fs.writeFileSync(path, 'damaged');
    fs.chmodSync(path, 0o444);
    try {
      check(dir, 2);
      assert.equal(fs.readFileSync(path, 'utf8'), 'damaged');
      assert.deepEqual(fs.readdirSync(dir).sort(), fs.readdirSync(template).sort());
    } finally {
      fs.chmodSync(path, 0o666);
    }
  });

  it('requires the same CI file version, including the build number', () => {
    const dir = fixture();
    const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    execFileSync(csc, ['/nologo', '/out:' + join(dir, workbench), '/define:CI_BUILD',
      '/target:winexe', join(__dirname, 'FakeWorkbench.cs')], options);
    check(dir, 2);
    require('../build.cjs').buildLauncher(dir, '0.16.14.42',
      join(__dirname, '../../../apps/electron/resources/icon.ico'));
    check(dir);
    fs.copyFileSync(join(template, workbench), join(dir, workbench));
    check(dir, 2);
  });

  it('never repairs a different Workbench version', () => {
    const dir = fixture();
    fs.copyFileSync(join(root, 'old.exe'), join(dir, workbench));
    fs.unlinkSync(join(dir, 'icudtl.dat'));
    check(dir, 2);
    assert.ok(!fs.existsSync(join(dir, 'icudtl.dat')));
  });

  it('refuses to start with missing or empty program files', () => {
    for (const name of [workbench, 'ffmpeg.dll', entry, 'resources/app/package.json']) {
      const dir = fixture();
      const path = join(dir, name);
      fs.unlinkSync(path);
      check(dir, 2);
      assert.ok(!fs.existsSync(path));
      fs.writeFileSync(path, '');
      check(dir, 2);
      assert.equal(fs.statSync(path).size, 0);
    }
  });

  it('preserves settings and never overwrites a file outside the install directory', () => {
    const dir = fixture();
    const config = join(root, '.molink-agent', 'settings.json');
    fs.mkdirSync(dirname(config), { recursive: true });
    fs.writeFileSync(config, '{"untouched":true}');
    const path = join(dir, 'icudtl.dat');
    fs.unlinkSync(path);
    fs.linkSync(config, path);
    check(dir);
    assert.deepEqual(fs.readFileSync(path), original('icudtl.dat'));
    assert.equal(fs.readFileSync(config, 'utf8'), '{"untouched":true}');
  });

  it('handles concurrent checks of a damaged installation', async () => {
    const dir = fixture();
    for (const name of resources) fs.unlinkSync(join(dir, name));
    const runs = await Promise.allSettled(Array.from({ length: 6 }, () => exec(probe, [dir], options)));
    for (const run of runs) if (run.status === 'rejected') throw run.reason;
    for (const name of resources) assert.deepEqual(fs.readFileSync(join(dir, name)), original(name));
    assert.deepEqual(fs.readdirSync(dir).sort(), fs.readdirSync(template).sort());
  });
});
