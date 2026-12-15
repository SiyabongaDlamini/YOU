import { contextBridge, ipcRenderer } from 'electron';
import type {
  DatabaseInfo,
  ReminderNotificationEvent,
  WidgetId,
  WidgetInstanceState,
  YouApi,
} from '../shared/types';

const api: YouApi = {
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
  testAiConnection: () => ipcRenderer.invoke('ai:test-connection'),
  listAiModels: () => ipcRenderer.invoke('ai:list-models'),
  transcribeAudio: (wavBase64) => ipcRenderer.invoke('voice:transcribe', wavBase64),
  requestMicrophoneAccess: () => ipcRenderer.invoke('voice:request-mic'),
  brainstormPillarActions: (params) => ipcRenderer.invoke('ai:brainstorm', params),

  // Desktop Widgets
  listWidgetStates: () => ipcRenderer.invoke('widgets:list'),
  openWidget: (widgetId) => ipcRenderer.invoke('widgets:open', widgetId),
  closeWidget: (widgetId) => ipcRenderer.invoke('widgets:close', widgetId),
  closeAllWidgets: () => ipcRenderer.invoke('widgets:close-all'),
  setWidgetAlwaysOnTop: (widgetId, alwaysOnTop) => ipcRenderer.invoke('widgets:set-top', widgetId, alwaysOnTop),
  syncNativeMacWidgets: () => ipcRenderer.invoke('widgets:sync-native'),
  focusMainWindow: (tab, cellId) => ipcRenderer.invoke('app:focus-main', tab, cellId),

  // External & Events
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external', url),
  onDatabaseSwitched: (cb) => {
    const handler = (_e: unknown, info: DatabaseInfo) => cb(info);
    ipcRenderer.on('you:db-switched', handler);
    return () => ipcRenderer.removeListener('you:db-switched', handler);
  },
  onNotificationClicked: (cb) => {
    const handler = (_e: unknown, ev: ReminderNotificationEvent) => cb(ev);
    ipcRenderer.on('you:notification-clicked', handler);
    return () => ipcRenderer.removeListener('you:notification-clicked', handler);
  },
  onNavigateTab: (cb) => {
    const handler = (_e: unknown, tab: string) => cb(tab);
    ipcRenderer.on('you:navigate-tab', handler);
    return () => ipcRenderer.removeListener('you:navigate-tab', handler);
  },
  onWorkspaceUpdated: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('you:workspace-updated', handler);
    return () => ipcRenderer.removeListener('you:workspace-updated', handler);
  },
  onWidgetStatesChanged: (cb) => {
    const handler = (_e: unknown, states: Record<WidgetId, WidgetInstanceState>) => cb(states);
    ipcRenderer.on('you:widgets-changed', handler);
    return () => ipcRenderer.removeListener('you:widgets-changed', handler);
  },
  onFocusCell: (cb) => {
    const handler = (_e: unknown, cellId: number) => cb(cellId);
    ipcRenderer.on('you:focus-cell', handler);
    return () => ipcRenderer.removeListener('you:focus-cell', handler);
  },
};

contextBridge.exposeInMainWorld('you', api);
