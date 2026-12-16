const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// electron-builder afterPack hook:
// 1. Ensures the bundled `you-mcp` CLI launcher is executable on both macOS and Linux.
// 2. On macOS, embeds native WidgetKit extension (YOUWidgets.appex) into YOU.app/Contents/PlugIns/
//    and ad-hoc signs both the host app frameworks and the sandboxed WidgetKit extension.
exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'linux') {
    const linuxMcp = path.join(context.appOutDir, 'resources', 'you-mcp');
    if (fs.existsSync(linuxMcp)) {
      fs.chmodSync(linuxMcp, 0o755);
    }
    return;
  }

  if (context.electronPlatformName !== 'darwin') return;

  const projectDir = context.packager.projectDir;
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const mcpLauncher = path.join(appPath, 'Contents', 'Resources', 'you-mcp');
  if (fs.existsSync(mcpLauncher)) {
    fs.chmodSync(mcpLauncher, 0o755);
  }

  const srcAppex = path.join(projectDir, 'build', 'YOUWidgets.appex');
  if (!fs.existsSync(srcAppex)) {
    console.warn('[afterPack] build/YOUWidgets.appex not found — skipping WidgetKit embed.');
    return;
  }

  const plugInsDir = path.join(appPath, 'Contents', 'PlugIns');
  const dstAppex = path.join(plugInsDir, 'YOUWidgets.appex');
  const entitlements = path.join(projectDir, 'native', 'YOUWidgets', 'YOUWidgets.entitlements');

  fs.mkdirSync(plugInsDir, { recursive: true });
  fs.rmSync(dstAppex, { recursive: true, force: true });
  execFileSync('/usr/bin/ditto', [srcAppex, dstAppex], { stdio: 'inherit' });

  console.log('[afterPack] Ad-hoc signing nested Electron frameworks...');
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', appPath], {
    stdio: 'inherit',
  });

  console.log('[afterPack] Ad-hoc signing YOUWidgets.appex with sandbox entitlement...');
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--entitlements', entitlements, dstAppex], {
    stdio: 'inherit',
  });

  console.log('[afterPack] Sealing outer YOU.app signature...');
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', appPath], {
    stdio: 'inherit',
  });
};
