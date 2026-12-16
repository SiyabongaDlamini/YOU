import { contextBridge, ipcRenderer } from 'electron';
import type {
  DatabaseInfo,
  MissedReminderSummary,
  ReminderNotificationEvent,
  UpdateCheckResult,
  YouApi,
} from '../shared/types';

const api: YouApi = {
  platform: process.platform,

  // Database & .mmb file operations
  getDatabaseInfo: () => ipcRenderer.invoke('db:info'),
  getRecentDatabases: () => ipcRenderer.invoke('db:recent'),
  openDatabaseDialog: () => ipcRenderer.invoke('db:open-dialog'),
  createDatabaseDialog: () => ipcRenderer.invoke('db:create-dialog'),
  moveDatabaseToFolderDialog: () => ipcRenderer.invoke('db:move-folder'),
  switchDatabaseByPath: (filePath) => ipcRenderer.invoke('db:switch-path', filePath),
  exportBackupDialog: () => ipcRenderer.invoke('db:export-backup'),
  exportEncryptedBackupDialog: (passphrase) => ipcRenderer.invoke('db:export-encrypted', passphrase),
  importEncryptedBackupDialog: (passphrase) => ipcRenderer.invoke('db:import-encrypted', passphrase),
  revealDatabaseInFinder: () => ipcRenderer.invoke('db:reveal'),

  // Charts
  listCharts: () => ipcRenderer.invoke('charts:list'),
  getChartBundle: (chartId, referenceDate) => ipcRenderer.invoke('charts:bundle', chartId, referenceDate),
  createChart: (params) => ipcRenderer.invoke('charts:create', params),
  updateChart: (chartId, params) => ipcRenderer.invoke('charts:update', chartId, params),
  deleteChart: (chartId) => ipcRenderer.invoke('charts:delete', chartId),
  applyStarterTemplate: (chartId, templateId) =>
    ipcRenderer.invoke('charts:apply-template', chartId, templateId),

  // Cells
  updateCell: (cellId, patch) => ipcRenderer.invoke('cells:update', cellId, patch),
  bulkColorBlock: (chartId, blockX, blockY, colorHex) =>
    ipcRenderer.invoke('cells:bulk-color-block', chartId, blockX, blockY, colorHex),
  bulkFillPillarActions: (chartId, blockX, blockY, actions) =>
    ipcRenderer.invoke('cells:bulk-fill-pillar', chartId, blockX, blockY, actions),

  // Habit Logs & Telemetry
  toggleHabitLog: (cellId, date, completed, notes) =>
    ipcRenderer.invoke('habits:toggle', cellId, date, completed, notes),
  updateHabitLogNotes: (cellId, date, notes) => ipcRenderer.invoke('habits:notes', cellId, date, notes),
  getCellHeatmap: (cellId, days) => ipcRenderer.invoke('habits:cell-heatmap', cellId, days),
  getChartHeatmap: (chartId, days) => ipcRenderer.invoke('habits:chart-heatmap', chartId, days),

  // Micro-Journal
  getJournalEntry: (chartId, date) => ipcRenderer.invoke('journal:get', chartId, date),
  saveJournalEntry: (chartId, date, data) => ipcRenderer.invoke('journal:save', chartId, date, data),
  listJournalEntries: (chartId, limit) => ipcRenderer.invoke('journal:list', chartId, limit),

  // Snapshots
  listSnapshots: (chartId) => ipcRenderer.invoke('snapshots:list', chartId),
  createSnapshot: (chartId, label, note) => ipcRenderer.invoke('snapshots:create', chartId, label, note),
  deleteSnapshot: (snapshotId) => ipcRenderer.invoke('snapshots:delete', snapshotId),
  restoreSnapshot: (snapshotId) => ipcRenderer.invoke('snapshots:restore', snapshotId),

  // Reminders
  listReminders: (chartId) => ipcRenderer.invoke('reminders:list', chartId),
  createReminder: (input) => ipcRenderer.invoke('reminders:create', input),
  updateReminder: (id, patch) => ipcRenderer.invoke('reminders:update', id, patch),
  deleteReminder: (id) => ipcRenderer.invoke('reminders:delete', id),
  sendTestNotification: (title, body) => ipcRenderer.invoke('reminders:test', title, body),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  // Exports & Pictures
  exportSvgFile: (svgMarkup, defaultName) => ipcRenderer.invoke('export:svg', svgMarkup, defaultName),
  exportPngFile: (dataUrl, defaultName) => ipcRenderer.invoke('export:png', dataUrl, defaultName),
  savePictureToFolder: (dataUrl, baseName) => ipcRenderer.invoke('export:save-picture', dataUrl, baseName),
  choosePicturesFolderDialog: () => ipcRenderer.invoke('export:choose-pictures-folder'),
  getDefaultPicturesDir: () => ipcRenderer.invoke('export:default-pictures-dir'),
  revealPathInFinder: (targetPath) => ipcRenderer.invoke('app:reveal-path', targetPath),
  exportPdfFile: (defaultName) => ipcRenderer.invoke('export:pdf', defaultName),

  // YOU Agent & Voice Input
  runAgent: (params) => ipcRenderer.invoke('ai:run-agent', params),
  resolveAgentApproval: (params) => ipcRenderer.invoke('ai:resolve-approval', params),
  testAiConnection: () => ipcRenderer.invoke('ai:test-connection'),
  listAiModels: () => ipcRenderer.invoke('ai:list-models'),
  transcribeAudio: (wavBase64) => ipcRenderer.invoke('voice:transcribe', wavBase64),
  requestMicrophoneAccess: () => ipcRenderer.invoke('voice:request-mic'),
  brainstormPillarActions: (params) => ipcRenderer.invoke('ai:brainstorm', params),

  // Local MCP Server
  getMcpStatus: () => ipcRenderer.invoke('mcp:status'),
  installClaudeDesktopMcp: () => ipcRenderer.invoke('mcp:install-claude-desktop'),

  // App Metadata & Updates
  getAppMeta: () => ipcRenderer.invoke('app:meta'),
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),

  // External & Events
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external', url),
  onDatabaseSwitched: (cb) => {
    const handler = (_e: unknown, info: DatabaseInfo) => cb(info);
    ipcRenderer.on('you:db-switched', handler);
    return () => ipcRenderer.removeListener('you:db-switched', handler);
  },
  onWorkspaceUpdated: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('you:workspace-updated', handler);
    return () => ipcRenderer.removeListener('you:workspace-updated', handler);
  },
  onNotificationClicked: (cb) => {
    const handler = (_e: unknown, ev: ReminderNotificationEvent) => cb(ev);
    ipcRenderer.on('you:notification-clicked', handler);
    return () => ipcRenderer.removeListener('you:notification-clicked', handler);
  },
  onMissedReminders: (cb) => {
    const handler = (_e: unknown, items: MissedReminderSummary[]) => cb(items);
    ipcRenderer.on('you:missed-reminders', handler);
    return () => ipcRenderer.removeListener('you:missed-reminders', handler);
  },
  onUpdateStatus: (cb) => {
    const handler = (_e: unknown, result: UpdateCheckResult) => cb(result);
    ipcRenderer.on('you:update-status', handler);
    return () => ipcRenderer.removeListener('you:update-status', handler);
  },
  onNavigateTab: (cb) => {
    const handler = (_e: unknown, tab: string) => cb(tab);
    ipcRenderer.on('you:navigate-tab', handler);
    return () => ipcRenderer.removeListener('you:navigate-tab', handler);
  },
};

contextBridge.exposeInMainWorld('you', api);
