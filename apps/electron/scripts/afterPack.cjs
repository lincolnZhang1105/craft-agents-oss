/**
 * electron-builder afterPack hook
 *
 * Copies the pre-compiled macOS 26+ Liquid Glass icon (Assets.car) into the
 * app bundle. The Assets.car file is compiled locally using actool with the
 * macOS 26 SDK (not available in CI), then committed to the repo.
 *
 * To regenerate Assets.car after icon changes:
 *   cd apps/electron
 *   xcrun actool "resources/icon.icon" --compile "resources" \
 *     --app-icon AppIcon --minimum-deployment-target 26.0 \
 *     --platform macosx --output-partial-info-plist /dev/null
 *
 * For older macOS versions, the app falls back to icon.icns which is
 * included separately by electron-builder.
 */

const path = require('path');
const fs = require('fs');

module.exports = async function afterPack(context) {
  // OEM: on Windows bun ships once as an extraResource (resources/vendor/bun),
  // which every runtime lookup tries first. The top-level `files` include of
  // vendor/bun still lands a second ~110 MB copy in resources/app/vendor; drop it.
  if (context.electronPlatformName === 'win32') {
    const extra = path.join(context.appOutDir, 'resources', 'vendor', 'bun', 'bun.exe');
    const dup = path.join(context.appOutDir, 'resources', 'app', 'vendor');
    if (fs.existsSync(extra) && fs.existsSync(dup)) {
      fs.rmSync(dup, { recursive: true, force: true });
      console.log(`afterPack: removed duplicate ${dup}`);
    }

    // MoLink OEM: embed this build's startup assets before signing. Remove together
    // with the launcher targets in resources/installer.nsh to restore direct launch.
    const { shortVersion, buildVersion } = context.packager.appInfo;
    require('../../../oem/windows-startup/build.cjs').buildLauncher(
      context.appOutDir, shortVersion || buildVersion,
      path.join(context.packager.projectDir, 'resources', 'icon.ico'),
    );
  }
  // Only process macOS builds
  if (context.electronPlatformName !== 'darwin') {
    console.log('Skipping Liquid Glass icon (not macOS)');
    return;
  }

  const appPath = context.appOutDir;
  const resourcesDir = path.join(appPath, 'Craft Agents.app', 'Contents', 'Resources');
  const precompiledAssets = path.join(context.packager.projectDir, 'resources', 'Assets.car');

  console.log(`afterPack: projectDir=${context.packager.projectDir}`);
  console.log(`afterPack: looking for Assets.car at ${precompiledAssets}`);

  // Check if pre-compiled Assets.car exists
  if (!fs.existsSync(precompiledAssets)) {
    console.log('Warning: Pre-compiled Assets.car not found in resources/');
    console.log('The app will use the fallback icon.icns on all macOS versions');
    return;
  }

  // Copy pre-compiled Assets.car to the app bundle
  const destAssetsCar = path.join(resourcesDir, 'Assets.car');
  try {
    fs.copyFileSync(precompiledAssets, destAssetsCar);
    console.log(`Liquid Glass icon copied: ${destAssetsCar}`);
  } catch (err) {
    // Don't fail the build if Assets.car can't be copied - app will use fallback icon.icns
    console.log(`Warning: Could not copy Assets.car: ${err.message}`);
    console.log('The app will use the fallback icon.icns on all macOS versions');
  }
};
