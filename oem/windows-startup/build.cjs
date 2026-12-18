// Windows afterPack only. Generate recovery resources from this exact Electron build.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const dataFiles = [
  'icudtl.dat', 'resources.pak', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
  'snapshot_blob.bin', 'v8_context_snapshot.bin',
];

function buildLauncher(dir, version, icon) {
  if (process.platform !== 'win32' || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(version)) {
    throw new Error('Workbench needs a Windows build host and a numeric release version');
  }
  // Match the FileVersion electron-builder writes with rcedit, including a CI build number.
  const assemblyVersion = version.split('.').length === 3 ? version + '.0' : version;
  const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'molink-launcher-'));
  try {
    const flags = ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/checked+',
      '/codepage:65001', '/win32icon:' + path.resolve(icon),
      '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
      '/out:' + path.resolve(dir, 'MoLinkLauncher.exe')];
    const rows = dataFiles.map(name => {
      const source = path.join(dir, name);
      if (!fs.lstatSync(source).isFile()) throw new Error('Invalid runtime asset: ' + name);
      const bytes = fs.readFileSync(source);
      if (!bytes.length) throw new Error('Empty runtime asset: ' + name);
      const hash = createHash('sha256').update(bytes).digest('base64');
      fs.writeFileSync(path.join(temp, name + '.gz'), gzipSync(bytes, { level: 9 }));
      flags.push('/resource:' + name + '.gz,' + name);
      return 'new Asset("' + name + '", ' + bytes.length + ', "' + hash + '")';
    });
    fs.writeFileSync(path.join(temp, 'Bundle.cs'), [
      'using System.Reflection;',
      '[assembly: AssemblyVersion("' + assemblyVersion + '")]',
      '[assembly: AssemblyFileVersion("' + assemblyVersion + '")]',
      '[assembly: AssemblyProduct("MoLink Workbench")]',
      '[assembly: AssemblyTitle("MoLink Workbench Launcher")]',
      'namespace MoLink { internal static partial class Startup {',
      'internal static readonly Asset[] Assets = { ' + rows.join(',\n') + ' };',
      '}}',
    ].join('\n'));
    execFileSync(compiler, [...flags, path.join(__dirname, 'Startup.cs'), 'Bundle.cs'],
      { cwd: temp, windowsHide: true, stdio: 'inherit' });
  } finally {
    // Only our own compiler inputs live here. Never descend into a subdirectory or a junction.
    for (const name of [...dataFiles.map(f => f + '.gz'), 'Bundle.cs']) {
      fs.rmSync(path.join(temp, name), { force: true });
    }
    fs.rmdirSync(temp);
  }
}

module.exports = { buildLauncher };
