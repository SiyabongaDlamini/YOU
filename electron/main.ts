import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  systemPreferences,
  Tray,
} from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PILLAR_BLOCKS, formatDateISO } from '../shared/grid';
import { STARTER_TEMPLATES } from '../shared/templates';
import type { McpStatusInfo, RecentDatabaseEntry, UpdateCheckResult } from '../shared/types';
import {
  brainstormActionsWithProvider,
  listProviderModels,
  resolveYouAgentApproval,
  runYouAgent,
  testAiProviderConnection,
  transcribeWavAudio,
} from './agent';
import { YouDatabase } from './database';
import { registerMacWidgetExtension, syncNativeMacWidgets } from './macWidgetSync';
import { DEFAULT_MCP_PORT, YouMcpHttpServer } from './mcpHttpServer';
import { ReminderScheduler } from './notifications';
import { checkForAppUpdates } from './updater';

// Required on Windows 10/11 so native Electron notifications display in Action Center
if (process.platform === 'win32') {
  app.setAppUserModelId('org.youapp.harada');
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: YouDatabase;
let scheduler: ReminderScheduler;
let mcpServer: YouMcpHttpServer | null = null;
let lastUpdateResult: UpdateCheckResult | null = null;
let isQuitting = false;
let pendingOpenFilePath: string | null = null;

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev'));

function getDefaultDbPath(): string {
  // Store in a visible, easy-to-backup folder inside the user's Documents directory
  return path.join(app.getPath('documents'), 'YOU', 'you-life.mmb');
}

function getLegacyDefaultDbPath(): string {
  return path.join(app.getPath('userData'), 'you-life.mmb');
}

function getLastDbPointerPath(): string {
  return path.join(app.getPath('userData'), 'last-db.json');
}

interface LastDbStore {
  filePath?: string;
  recent?: Array<{ filePath: string; lastOpenedAt: string }>;
}

function readLastDbStore(): LastDbStore {
  try {
    const raw = fs.readFileSync(getLastDbPointerPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed ? parsed : {};
  } catch {
    return {};
  }
}

function loadLastDbPath(): string {
  const store = readLastDbStore();
  const defaultVisible = getDefaultDbPath();
  const legacyPath = getLegacyDefaultDbPath();

  // If user was on the old hidden Application Support path, migrate cleanly to ~/Documents/YOU/you-life.mmb
  if (
    (!store.filePath || path.resolve(store.filePath) === path.resolve(legacyPath)) &&
    !fs.existsSync(defaultVisible) &&
    fs.existsSync(legacyPath)
  ) {
    try {
      fs.mkdirSync(path.dirname(defaultVisible), { recursive: true });
      fs.copyFileSync(legacyPath, defaultVisible);
      return defaultVisible;
    } catch {
      return legacyPath;
    }
  }

  if (store.filePath && fs.existsSync(store.filePath)) {
    return store.filePath;
  }
  return defaultVisible;
}

function saveLastDbPath(filePath: string): void {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const store = readLastDbStore();
    const resolved = path.resolve(filePath);
    const existingRecent = Array.isArray(store.recent) ? store.recent : [];
    const nextRecent = [
      { filePath: resolved, lastOpenedAt: new Date().toISOString() },
      ...existingRecent.filter((r) => r?.filePath && path.resolve(r.filePath) !== resolved),
    ].slice(0, 8);
    fs.writeFileSync(
      getLastDbPointerPath(),
      JSON.stringify({ filePath: resolved, recent: nextRecent }, null, 2)
    );
  } catch (err) {
    console.error('[YOU] Could not persist last-db.json', err);
  }
}

function getRecentDatabases(): RecentDatabaseEntry[] {
  const store = readLastDbStore();
  const list = Array.isArray(store.recent) ? store.recent : [];
  return list.map((item) => ({
    filePath: item.filePath,
    fileName: path.basename(item.filePath),
    folderPath: path.dirname(item.filePath),
    lastOpenedAt: item.lastOpenedAt,
    exists: fs.existsSync(item.filePath),
  }));
}

function getResourcePath(fileName: string): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, fileName);
  }
  return path.join(__dirname, '../../build', fileName);
}

function notifyAllWorkspaceChanged(): void {
  refreshTrayMenu();
  if (db) {
    syncNativeMacWidgets(db, getResourcePath('you-widget-reload'));
  }
}

function notifyExternalWorkspaceMutated(): void {
  notifyAllWorkspaceChanged();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('you:workspace-updated');
  }
}

function getMcpStdioLauncherPath(): string {
  if (app.isPackaged) {
    return process.platform === 'win32'
      ? path.join(process.resourcesPath, 'you-mcp.cmd')
      : path.join(process.resourcesPath, 'you-mcp');
  }
  return process.platform === 'win32'
    ? path.join(__dirname, '../../build/you-mcp.cmd')
    : path.join(__dirname, '../../build/you-mcp');
}

function getClaudeDesktopConfigPath(): string {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude', 'claude_desktop_config.json');
}

function buildMcpStatusInfo(): McpStatusInfo {
  const settings = db.getSettings();
  const status = mcpServer?.getStatus() ?? {
    running: false,
    port: settings.mcpPort || DEFAULT_MCP_PORT,
    url: `http://127.0.0.1:${settings.mcpPort || DEFAULT_MCP_PORT}/mcp`,
    toolCount: 25,
    error: null,
  };
  const stdioPath = getMcpStdioLauncherPath();
  const quotedStdio = stdioPath.includes(' ') ? `"${stdioPath}"` : stdioPath;
  const configObj = {
    mcpServers: {
      you: {
        command: stdioPath,
      },
    },
  };
  return {
    enabled: settings.mcpEnabled !== false,
    running: status.running,
    port: status.port,
    httpUrl: status.url,
    stdioCommandPath: stdioPath,
    claudeCodeHttpCommand: `claude mcp add --transport http you ${status.url}`,
    claudeCodeStdioCommand: `claude mcp add you -- ${quotedStdio}`,
    claudeDesktopConfigJson: JSON.stringify(configObj, null, 2),
    toolCount: status.toolCount,
    error: status.error,
  };
}

async function syncMcpServerWithSettings(): Promise<void> {
  if (!mcpServer || !db) return;
  const settings = db.getSettings();
  if (settings.mcpEnabled === false) {
    await mcpServer.stop();
  } else {
    await mcpServer.start(settings.mcpPort || DEFAULT_MCP_PORT);
  }
}

function switchDatabase(nextFilePath: string): void {
  const defaultPath = getDefaultDbPath();
  const nextDb = new YouDatabase(nextFilePath, defaultPath);
  if (db) {
    db.close();
  }
  db = nextDb;
  saveLastDbPath(nextFilePath);
  refreshTrayMenu();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('you:db-switched', db.getDatabaseInfo());
  }
  syncNativeMacWidgets(db, getResourcePath('you-widget-reload'));
}

function showAndFocusWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (process.platform === 'darwin') {
    app.dock?.show();
  }
}

function refreshTrayMenu(): void {
  if (!tray || !db) return;
  try {
    const summary = db.getTodayCompletionSummary();
    const info = db.getDatabaseInfo();
    const label =
      summary.total > 0
        ? `Today: ${summary.completed}/${summary.total} focused habits done`
        : 'Today: Set 3–5 focused habits';

    const menu = Menu.buildFromTemplate([
      { label: 'YOU — Arrange Your Life', enabled: false },
      { label: label, enabled: false },
      { label: `File: ${info.fileName}`, enabled: false },
      { type: 'separator' },
      {
        label: 'Open 9×9 Mandala Sheet',
        click: () => {
          showAndFocusWindow();
          mainWindow?.webContents.send('you:navigate-tab', 'grid');
        },
      },
      {
        label: 'Open Today’s Check Sheet',
        click: () => {
          showAndFocusWindow();
          mainWindow?.webContents.send('you:navigate-tab', 'today');
        },
      },
      {
        label: 'Manage Reminders',
        click: () => {
          showAndFocusWindow();
          mainWindow?.webContents.send('you:navigate-tab', 'reminders');
        },
      },
      { type: 'separator' },
      {
        label: 'Export Backup (.mmb)...',
        click: () => {
          showAndFocusWindow();
          handleExportBackup();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit YOU',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.setToolTip(`YOU · ${label}`);
  } catch (err) {
    console.error('[YOU] Tray refresh error:', err);
  }
}

function showOpenDialogSafe(options: Electron.OpenDialogOptions) {
  return mainWindow && !mainWindow.isDestroyed()
    ? dialog.showOpenDialog(mainWindow, options)
    : dialog.showOpenDialog(options);
}

function showSaveDialogSafe(options: Electron.SaveDialogOptions) {
  return mainWindow && !mainWindow.isDestroyed()
    ? dialog.showSaveDialog(mainWindow, options)
    : dialog.showSaveDialog(options);
}

async function runUpdateCheckAndNotify(broadcastEvenIfUpToDate = false): Promise<UpdateCheckResult> {
  const result = await checkForAppUpdates(app.getVersion(), process.platform, process.arch);
  lastUpdateResult = result;
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    (broadcastEvenIfUpToDate || result.status === 'update-available')
  ) {
    mainWindow.webContents.send('you:update-status', result);
  }
  return result;
}

function createTray(): void {
  if (tray) return;
  try {
    let icon = nativeImage.createEmpty();
    if (process.platform === 'darwin') {
      const templatePath = getResourcePath('trayTemplate.png');
      if (fs.existsSync(templatePath)) {
        icon = nativeImage.createFromPath(templatePath);
        icon.setTemplateImage(true);
      }
    } else {
      // On Windows & Linux, monochrome black template icons disappear on dark taskbars/panels — use full-color icon
      const colorIconPath = getResourcePath('icon.png');
      if (fs.existsSync(colorIconPath)) {
        icon = nativeImage.createFromPath(colorIconPath).resize({ width: 20, height: 20 });
      }
    }
    tray = new Tray(icon);
    tray.on('click', () => {
      showAndFocusWindow();
    });
    refreshTrayMenu();
  } catch (err) {
    console.warn('[YOU] System tray unavailable on this desktop environment:', err);
    tray = null;
  }
}

function createApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'YOU',
            submenu: [
              { role: 'about' as const, label: 'About YOU' },
              {
                label: 'Check for Updates…',
                click: () => {
                  showAndFocusWindow();
                  mainWindow?.webContents.send('you:navigate-tab', 'settings');
                  runUpdateCheckAndNotify(true).catch(() => {});
                },
              },
              { type: 'separator' as const },
              {
                label: 'Settings & Themes...',
                accelerator: 'CmdOrCtrl+,',
                click: () => {
                  showAndFocusWindow();
                  mainWindow?.webContents.send('you:navigate-tab', 'settings');
                },
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              {
                label: 'Quit YOU',
                accelerator: 'CmdOrCtrl+Q',
                click: () => {
                  isQuitting = true;
                  app.quit();
                },
              },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Open .mmb Database...',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            showAndFocusWindow();
            handleOpenDatabase();
          },
        },
        {
          label: 'New .mmb Database...',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => {
            showAndFocusWindow();
            handleCreateDatabase();
          },
        },
        { type: 'separator' },
        {
          label: 'Move / Save Active .mmb to Folder...',
          click: () => {
            showAndFocusWindow();
            handleMoveDatabaseToFolder();
          },
        },
        {
          label: 'Export Flash-Drive Backup (.mmb)...',
          accelerator: 'CmdOrCtrl+S',
          click: () => {
            showAndFocusWindow();
            handleExportBackup();
          },
        },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              {
                label: 'Settings & Themes...',
                accelerator: 'CmdOrCtrl+,',
                click: () => {
                  showAndFocusWindow();
                  mainWindow?.webContents.send('you:navigate-tab', 'settings');
                },
              },
            ]
          : []),
        { type: 'separator' },
        isMac
          ? { role: 'close' as const }
          : {
              label: 'Quit YOU',
              accelerator: 'CmdOrCtrl+Q',
              click: () => {
                isQuitting = true;
                app.quit();
              },
            },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: '9×9 Mandala Sheet',
          accelerator: 'CmdOrCtrl+1',
          click: () => mainWindow?.webContents.send('you:navigate-tab', 'grid'),
        },
        {
          label: 'Today Check Sheet & Journal',
          accelerator: 'CmdOrCtrl+2',
          click: () => mainWindow?.webContents.send('you:navigate-tab', 'today'),
        },
        {
          label: 'Reminders & Notifications',
          accelerator: 'CmdOrCtrl+3',
          click: () => mainWindow?.webContents.send('you:navigate-tab', 'reminders'),
        },
        {
          label: '365-Day Heatmaps & Insights',
          accelerator: 'CmdOrCtrl+4',
          click: () => mainWindow?.webContents.send('you:navigate-tab', 'insights'),
        },
        {
          label: 'Time Travel Snapshots',
          accelerator: 'CmdOrCtrl+5',
          click: () => mainWindow?.webContents.send('you:navigate-tab', 'snapshots'),
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' as const }] : [])],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Updates…',
          click: () => {
            showAndFocusWindow();
            mainWindow?.webContents.send('you:navigate-tab', 'settings');
            runUpdateCheckAndNotify(true).catch(() => {});
          },
        },
        {
          label: 'YOU Releases on GitHub',
          click: () => {
            shell.openExternal('https://github.com/SiyabongaDlamini/YOU/releases');
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow(): void {
  const iconPath = getResourcePath('icon.png');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 980,
    minHeight: 680,
    title: 'YOU — Arrange Your Life',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 15 },
    backgroundColor: '#F3EFE6',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.webContents.on('did-finish-load', () => {
    if (lastUpdateResult && lastUpdateResult.status === 'update-available' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('you:update-status', lastUpdateResult);
    }
  });

  mainWindow.on('close', (event) => {
    const keepInTray = db ? db.getSettings().keepInTray : true;
    // Keep resting in Menu Bar (macOS) or System Tray (Windows/Linux when tray is active)
    // so reminders & live MCP continue running reliably!
    if (!isQuitting && keepInTray && (process.platform === 'darwin' || tray !== null)) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function handleOpenDatabase(): Promise<{ canceled: boolean; filePath?: string; error?: string }> {
  const result = await showOpenDialogSafe({
    title: 'Open YOU Database (.mmb)',
    filters: [
      { name: 'YOU Mandala Database (.mmb)', extensions: ['mmb'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };
  try {
    switchDatabase(result.filePaths[0]);
    return { canceled: false, filePath: result.filePaths[0] };
  } catch (err: any) {
    return { canceled: false, error: err?.message || 'Failed to open .mmb database.' };
  }
}

async function handleCreateDatabase(): Promise<{ canceled: boolean; filePath?: string; error?: string }> {
  const result = await showSaveDialogSafe({
    title: 'Create New YOU Database (.mmb)',
    defaultPath: path.join(app.getPath('documents'), 'my-life.mmb'),
    filters: [{ name: 'YOU Mandala Database (.mmb)', extensions: ['mmb'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  try {
    const target = result.filePath.endsWith('.mmb') ? result.filePath : `${result.filePath}.mmb`;
    switchDatabase(target);
    return { canceled: false, filePath: target };
  } catch (err: any) {
    return { canceled: false, error: err?.message || 'Failed to create .mmb database.' };
  }
}

async function handleMoveDatabaseToFolder(): Promise<{ canceled: boolean; filePath?: string; error?: string }> {
  const result = await showOpenDialogSafe({
    title: 'Choose Folder for Your Live .mmb Database',
    defaultPath: path.dirname(db.getFilePath()),
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: 'Save .mmb Here',
  });
  if (result.canceled || result.filePaths.length === 0) return { canceled: true };

  try {
    const targetDir = result.filePaths[0];
    const currentFileName = path.basename(db.getFilePath()) || 'you-life.mmb';
    const targetPath = path.join(targetDir, currentFileName);

    if (path.resolve(targetPath) === path.resolve(db.getFilePath())) {
      return { canceled: false, filePath: targetPath };
    }

    // Export clean compacted snapshot into chosen folder, then switch live DB to it
    await db.exportBackup(targetPath);
    switchDatabase(targetPath);
    return { canceled: false, filePath: targetPath };
  } catch (err: any) {
    return { canceled: false, error: err?.message || 'Failed to save .mmb into selected folder.' };
  }
}

async function handleExportBackup(): Promise<{ canceled: boolean; filePath?: string; error?: string }> {
  const stamp = new Date().toISOString().slice(0, 10);
  const result = await showSaveDialogSafe({
    title: 'Export Flash-Drive Backup (.mmb)',
    defaultPath: path.join(app.getPath('desktop'), `you-backup-${stamp}.mmb`),
    filters: [{ name: 'YOU Mandala Database (.mmb)', extensions: ['mmb'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  try {
    const target = result.filePath.endsWith('.mmb') ? result.filePath : `${result.filePath}.mmb`;
    await db.exportBackup(target);
    return { canceled: false, filePath: target };
  } catch (err: any) {
    return { canceled: false, error: err?.message || 'Backup export failed.' };
  }
}

function registerIpcHandlers(): void {
  // Database operations
  ipcMain.handle('db:info', () => db.getDatabaseInfo());
  ipcMain.handle('db:recent', () => getRecentDatabases());
  ipcMain.handle('db:open-dialog', () => handleOpenDatabase());
  ipcMain.handle('db:create-dialog', () => handleCreateDatabase());
  ipcMain.handle('db:move-folder', () => handleMoveDatabaseToFolder());
  ipcMain.handle('db:switch-path', (_e, filePath: string) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) {
        return { ok: false, error: 'Selected .mmb file no longer exists at that path.' };
      }
      switchDatabase(filePath);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to open .mmb database.' };
    }
  });
  ipcMain.handle('db:export-backup', () => handleExportBackup());

  ipcMain.handle('db:export-encrypted', async (_e, passphrase: string) => {
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await showSaveDialogSafe({
      title: 'Export Encrypted Backup (.mmb.enc)',
      defaultPath: path.join(app.getPath('desktop'), `you-locked-${stamp}.mmb.enc`),
      filters: [{ name: 'Encrypted YOU Backup (.mmb.enc)', extensions: ['enc'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    try {
      const target = result.filePath.endsWith('.mmb.enc') ? result.filePath : `${result.filePath}.mmb.enc`;
      await db.exportEncryptedBackup(target, passphrase);
      return { canceled: false, filePath: target };
    } catch (err: any) {
      return { canceled: false, error: err?.message || 'Encrypted export failed.' };
    }
  });

  ipcMain.handle('db:import-encrypted', async (_e, passphrase: string) => {
    const openRes = await showOpenDialogSafe({
      title: 'Select Encrypted Backup (.mmb.enc)',
      filters: [{ name: 'Encrypted YOU Backup (.mmb.enc)', extensions: ['enc'] }],
      properties: ['openFile'],
    });
    if (openRes.canceled || openRes.filePaths.length === 0) return { canceled: true };

    const saveRes = await showSaveDialogSafe({
      title: 'Save Decrypted .mmb Database As',
      defaultPath: path.join(app.getPath('documents'), 'restored-you.mmb'),
      filters: [{ name: 'YOU Mandala Database (.mmb)', extensions: ['mmb'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { canceled: true };

    try {
      const target = saveRes.filePath.endsWith('.mmb') ? saveRes.filePath : `${saveRes.filePath}.mmb`;
      YouDatabase.decryptBackupToFile(openRes.filePaths[0], passphrase, target);
      switchDatabase(target);
      return { canceled: false, filePath: target };
    } catch (err: any) {
      return { canceled: false, error: err?.message || 'Decryption failed.' };
    }
  });

  ipcMain.handle('db:reveal', () => {
    shell.showItemInFolder(db.getFilePath());
  });

  // Charts
  ipcMain.handle('charts:list', () => db.listCharts());
  ipcMain.handle('charts:bundle', (_e, chartId: number, refDate?: string) => db.getChartBundle(chartId, refDate));
  ipcMain.handle('charts:create', (_e, params) => {
    const created = db.createChart(params);
    notifyAllWorkspaceChanged();
    return created;
  });
  ipcMain.handle('charts:update', (_e, chartId: number, params) => {
    const updated = db.updateChart(chartId, params);
    notifyAllWorkspaceChanged();
    return updated;
  });
  ipcMain.handle('charts:delete', (_e, chartId: number) => {
    db.deleteChart(chartId);
    notifyAllWorkspaceChanged();
  });

  ipcMain.handle('charts:apply-template', (_e, chartId: number, templateId: string) => {
    const tpl = STARTER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return { ok: false, error: 'Starter blueprint not found.' };
    try {
      const today = formatDateISO();
      const before = db.getChartBundle(chartId, today);
      const existingFilled = before.cells.filter((c) => c.text.trim().length > 0).length;
      if (existingFilled >= 2) {
        db.createSnapshot(chartId, `Auto-Backup before "${tpl.name}"`, 'Saved automatically before applying starter blueprint.');
      }

      db.updateChart(chartId, {
        title: tpl.title,
        subtitle: tpl.subtitle,
        year: new Date().getFullYear(),
      });

      const bundle = db.getChartBundle(chartId, today);
      const core = bundle.cells.find((c) => c.type === 'core');
      if (core) {
        db.updateCell(core.id, { text: tpl.coreGoal });
      }

      tpl.pillars.forEach((p, idx) => {
        const pb = PILLAR_BLOCKS[idx];
        if (!pb) return;
        const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
        if (inner) {
          db.updateCell(inner.id, { text: p.name });
        }
        db.bulkFillPillarActions(chartId, pb.blockX, pb.blockY, p.actions);
        if (p.focusIndices.length > 0) {
          const fresh = db.getChartBundle(chartId, today);
          let slot = 0;
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1) continue;
              if (p.focusIndices.includes(slot)) {
                const cell = fresh.cells.find(
                  (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
                );
                if (cell) db.updateCell(cell.id, { is_active_focus: 1 });
              }
              slot++;
            }
          }
        }
      });

      notifyAllWorkspaceChanged();
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to apply starter blueprint.',
      };
    }
  });

  // Cells
  ipcMain.handle('cells:update', (_e, cellId: number, patch) => {
    const res = db.updateCell(cellId, patch);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('cells:bulk-color-block', (_e, chartId: number, bx: number, by: number, colorHex: string) => {
    const res = db.bulkColorBlock(chartId, bx, by, colorHex);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('cells:bulk-fill-pillar', (_e, chartId: number, bx: number, by: number, actions: string[]) => {
    const res = db.bulkFillPillarActions(chartId, bx, by, actions);
    notifyAllWorkspaceChanged();
    return res;
  });

  // Habits
  ipcMain.handle('habits:toggle', (_e, cellId: number, date: string, completed?: boolean, notes?: string) => {
    const res = db.toggleHabitLog(cellId, date, completed, notes);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('habits:notes', (_e, cellId: number, date: string, notes: string) => {
    const res = db.updateHabitLogNotes(cellId, date, notes);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('habits:cell-heatmap', (_e, cellId: number, days?: number) => db.getCellHeatmap(cellId, days));
  ipcMain.handle('habits:chart-heatmap', (_e, chartId: number, days?: number) => db.getChartHeatmap(chartId, days));

  // Micro-Journal
  ipcMain.handle('journal:get', (_e, chartId: number, date: string) => db.getJournalEntry(chartId, date));
  ipcMain.handle('journal:save', (_e, chartId: number, date: string, data) => {
    const res = db.saveJournalEntry(chartId, date, data);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('journal:list', (_e, chartId: number, limit?: number) => db.listJournalEntries(chartId, limit));

  // Snapshots
  ipcMain.handle('snapshots:list', (_e, chartId: number) => db.listSnapshots(chartId));
  ipcMain.handle('snapshots:create', (_e, chartId: number, label: string, note?: string) =>
    db.createSnapshot(chartId, label, note)
  );
  ipcMain.handle('snapshots:delete', (_e, snapshotId: number) => db.deleteSnapshot(snapshotId));
  ipcMain.handle('snapshots:restore', (_e, snapshotId: number) => {
    db.restoreSnapshot(snapshotId);
    notifyAllWorkspaceChanged();
  });

  // Reminders
  ipcMain.handle('reminders:list', (_e, chartId: number) => db.listReminders(chartId));
  ipcMain.handle('reminders:create', (_e, input) => {
    const res = db.createReminder(input);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('reminders:update', (_e, id: number, patch) => {
    const res = db.updateReminder(id, patch);
    notifyAllWorkspaceChanged();
    return res;
  });
  ipcMain.handle('reminders:delete', (_e, id: number) => {
    db.deleteReminder(id);
    notifyAllWorkspaceChanged();
  });
  ipcMain.handle('reminders:test', (_e, title?: string, body?: string) => scheduler.sendTest(title, body));

  // Settings
  ipcMain.handle('settings:get', () => db.getSettings());
  ipcMain.handle('settings:update', async (_e, patch) => {
    const res = db.updateSettings(patch);
    if (patch && ('mcpEnabled' in patch || 'mcpPort' in patch)) {
      await syncMcpServerWithSettings();
    }
    notifyAllWorkspaceChanged();
    return res;
  });

  // Local MCP Server (Claude Desktop, Claude Code, Cursor & any MCP client)
  ipcMain.handle('mcp:status', () => buildMcpStatusInfo());
  ipcMain.handle('mcp:install-claude-desktop', () => {
    try {
      const configPath = getClaudeDesktopConfigPath();
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      let existing: Record<string, unknown> = {};
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf8').trim();
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            existing = parsed as Record<string, unknown>;
          }
        }
      }
      const existingServers =
        typeof existing.mcpServers === 'object' &&
        existing.mcpServers !== null &&
        !Array.isArray(existing.mcpServers)
          ? (existing.mcpServers as Record<string, unknown>)
          : {};
      const nextConfig = {
        ...existing,
        mcpServers: {
          ...existingServers,
          you: {
            command: getMcpStdioLauncherPath(),
          },
        },
      };
      fs.writeFileSync(configPath, `${JSON.stringify(nextConfig, null, 2)}\n`, 'utf8');
      return { ok: true, configPath };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update Claude Desktop config.',
      };
    }
  });

  // App metadata & cross-platform GitHub Releases update checker
  ipcMain.handle('app:meta', () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('app:check-updates', async () => {
    return runUpdateCheckAndNotify(true);
  });

  // Exports
  ipcMain.handle('export:svg', async (_e, svgMarkup: string, defaultName: string) => {
    const res = await showSaveDialogSafe({
      title: 'Export Vector Print (.svg)',
      defaultPath: path.join(app.getPath('desktop'), defaultName.endsWith('.svg') ? defaultName : `${defaultName}.svg`),
      filters: [{ name: 'Scalable Vector Graphics (.svg)', extensions: ['svg'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    try {
      fs.writeFileSync(res.filePath, svgMarkup, 'utf8');
      return { canceled: false, filePath: res.filePath };
    } catch (err: any) {
      return { canceled: false, error: err?.message || 'Failed to save SVG.' };
    }
  });

  ipcMain.handle('export:png', async (_e, dataUrl: string, defaultName: string) => {
    const res = await showSaveDialogSafe({
      title: 'Export Wallpaper / Image (.png)',
      defaultPath: path.join(app.getPath('desktop'), defaultName.endsWith('.png') ? defaultName : `${defaultName}.png`),
      filters: [{ name: 'PNG Image (.png)', extensions: ['png'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    try {
      const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
      fs.writeFileSync(res.filePath, Buffer.from(base64, 'base64'));
      return { canceled: false, filePath: res.filePath };
    } catch (err: any) {
      return { canceled: false, error: err?.message || 'Failed to save PNG.' };
    }
  });

  ipcMain.handle('export:default-pictures-dir', () => {
    return path.join(app.getPath('pictures'), 'YOU');
  });

  ipcMain.handle('export:choose-pictures-folder', async () => {
    const currentSettings = db.getSettings();
    const defaultDir = currentSettings.picturesDir || path.join(app.getPath('pictures'), 'YOU');
    fs.mkdirSync(defaultDir, { recursive: true });
    const res = await showOpenDialogSafe({
      title: 'Choose Folder for Saved Pictures (.png)',
      defaultPath: defaultDir,
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Save Pictures Here',
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const chosen = res.filePaths[0];
    db.updateSettings({ picturesDir: chosen });
    return { canceled: false, folderPath: chosen };
  });

  ipcMain.handle('export:save-picture', async (_e, dataUrl: string, baseName: string) => {
    try {
      const currentSettings = db.getSettings();
      const targetDir = currentSettings.picturesDir || path.join(app.getPath('pictures'), 'YOU');
      fs.mkdirSync(targetDir, { recursive: true });
      const now = new Date();
      const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
      const safeSlug = (baseName || 'you-sheet').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'you-sheet';
      const filePath = path.join(targetDir, `${safeSlug}-${stamp}.png`);
      const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
      fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
      return { ok: true, filePath, folderPath: targetDir };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to save picture.' };
    }
  });

  ipcMain.handle('app:reveal-path', (_e, targetPath: string) => {
    if (targetPath && fs.existsSync(targetPath)) {
      try {
        if (fs.statSync(targetPath).isDirectory()) {
          shell.openPath(targetPath);
        } else {
          shell.showItemInFolder(targetPath);
        }
      } catch {
        shell.showItemInFolder(targetPath);
      }
    }
  });

  ipcMain.handle('export:pdf', async (_e, defaultName: string) => {
    if (!mainWindow) return { canceled: true };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Printable Wall Sheet (.pdf)',
      defaultPath: path.join(app.getPath('desktop'), defaultName.endsWith('.pdf') ? defaultName : `${defaultName}.pdf`),
      filters: [{ name: 'PDF Document (.pdf)', extensions: ['pdf'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    try {
      const pdfBuf = await mainWindow.webContents.printToPDF({
        landscape: true,
        pageSize: 'A4',
        printBackground: true,
        margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
      });
      fs.writeFileSync(res.filePath, pdfBuf);
      return { canceled: false, filePath: res.filePath };
    } catch (err: any) {
      return { canceled: false, error: err?.message || 'Failed to export PDF.' };
    }
  });

  // YOU Agent (Full Workspace Control), Universal AI Provider & Voice Input
  ipcMain.handle('ai:run-agent', async (_e, params) => {
    return runYouAgent(db, params, () => {
      notifyAllWorkspaceChanged();
    });
  });

  ipcMain.handle('ai:resolve-approval', (_e, params) => {
    return resolveYouAgentApproval(db, params, () => {
      notifyAllWorkspaceChanged();
    });
  });

  ipcMain.handle('ai:test-connection', async () => {
    return testAiProviderConnection(db.getSettings());
  });

  ipcMain.handle('ai:list-models', async () => {
    return listProviderModels(db.getSettings());
  });

  ipcMain.handle('voice:request-mic', async () => {
    if (process.platform === 'darwin') {
      const status = systemPreferences.getMediaAccessStatus('microphone');
      if (status === 'granted') return { granted: true, status };
      const granted = await systemPreferences.askForMediaAccess('microphone');
      return { granted, status: granted ? 'granted' : 'denied' };
    }
    return { granted: true, status: 'granted' };
  });

  ipcMain.handle('voice:transcribe', async (_e, wavBase64: string) => {
    const speechBin = getResourcePath('you-speech');
    return transcribeWavAudio(db.getSettings(), wavBase64, speechBin);
  });

  ipcMain.handle(
    'ai:brainstorm',
    async (_e, params: { goal: string; pillar: string; existingActions: string[] }) => {
      return brainstormActionsWithProvider(db.getSettings(), params);
    }
  );

  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
  });
}

// Handle deep links from native macOS WidgetKit widgets (youapp://open?tab=today)
app.on('open-url', (event, urlStr) => {
  event.preventDefault();
  try {
    const parsed = new URL(urlStr);
    const tab = parsed.searchParams.get('tab');
    showAndFocusWindow();
    if (tab && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('you:navigate-tab', tab);
    }
  } catch {
    showAndFocusWindow();
  }
});

// Handle macOS double-click on .mmb file
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (filePath && filePath.toLowerCase().endsWith('.mmb')) {
    if (app.isReady() && db) {
      try {
        switchDatabase(filePath);
        showAndFocusWindow();
      } catch (err) {
        console.error('[YOU] Failed to open .mmb via open-file:', err);
      }
    } else {
      pendingOpenFilePath = filePath;
    }
  }
});

// Single-instance lock so double-clicking a .mmb file focuses existing app
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const mmbArg = argv.find((arg) => arg.toLowerCase().endsWith('.mmb') && fs.existsSync(arg));
    if (mmbArg && db) {
      try {
        switchDatabase(mmbArg);
      } catch (err) {
        console.error('[YOU] second-instance open error:', err);
      }
    }
    const deepLink = argv.find((arg) => arg.startsWith('youapp://'));
    if (deepLink) {
      try {
        const parsed = new URL(deepLink);
        const tab = parsed.searchParams.get('tab');
        if (tab && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('you:navigate-tab', tab);
        }
      } catch {
        // ignore malformed URL
      }
    }
    showAndFocusWindow();
  });

  app.whenReady().then(() => {
    app.setName('YOU');

    const cliMmb = process.argv.find((arg) => arg.toLowerCase().endsWith('.mmb') && fs.existsSync(arg));
    const initialPath = pendingOpenFilePath || cliMmb || loadLastDbPath();

    db = new YouDatabase(initialPath, getDefaultDbPath());
    saveLastDbPath(initialPath);

    scheduler = new ReminderScheduler(
      () => db,
      () => mainWindow,
      () => showAndFocusWindow(),
      getResourcePath('icon.png')
    );
    scheduler.start();

    mcpServer = new YouMcpHttpServer(
      () => db,
      () => notifyExternalWorkspaceMutated()
    );
    syncMcpServerWithSettings().catch((err) => {
      console.error('[YOU] MCP startup error:', err);
    });

    registerIpcHandlers();
    createApplicationMenu();
    createTray();
    createMainWindow();
    syncNativeMacWidgets(db, getResourcePath('you-widget-reload'));
    if (process.platform === 'darwin' && app.isPackaged) {
      const appBundle = path.resolve(app.getPath('exe'), '../../..');
      registerMacWidgetExtension(appBundle).catch(() => {});
    }

    // Quiet, non-intrusive background update check 8 seconds after startup
    setTimeout(() => {
      runUpdateCheckAndNotify(false).catch(() => {});
    }, 8_000);

    app.on('activate', () => {
      showAndFocusWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    scheduler?.stop();
    mcpServer?.stop().catch(() => {});
    db?.close();
  });

  app.on('window-all-closed', () => {
    const keepInTray = db ? db.getSettings().keepInTray : true;
    if (process.platform !== 'darwin' && (!keepInTray || tray === null)) {
      app.quit();
    }
  });
}
