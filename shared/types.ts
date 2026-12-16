export type CellType = 'core' | 'pillar_center' | 'pillar_outer' | 'action';

export type PaperThemeId =
  | 'washi-cream'
  | 'muji-grid'
  | 'archival-kraft'
  | 'sage-ledger'
  | 'kyoto-indigo'
  | 'pastel-mandala';

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface Chart {
  id: number;
  title: string;
  subtitle: string;
  year: number;
  created_at: string;
  updated_at: string;
}

export interface Cell {
  id: number;
  chart_id: number;
  grid_x: number;
  grid_y: number;
  block_x: number;
  block_y: number;
  type: CellType;
  text: string;
  notes: string;
  is_active_focus: number; // 0 or 1
  color_tag: string;
  updated_at: string;
}

export interface HabitLog {
  id: number;
  cell_id: number;
  date: string; // YYYY-MM-DD
  completed: number; // 0 or 1
  notes: string;
  completed_at: string | null;
}

export interface CellWithStats extends Cell {
  completed_today: boolean;
  today_notes: string;
  current_streak: number;
  best_streak: number;
  total_completions: number;
  last_completed_date: string | null;
  days_since_last: number | null;
  is_decaying: boolean;
  pillar_name: string;
  pillar_index: number; // 0..7 or -1 for core
}

export interface JournalEntry {
  id: number;
  chart_id: number;
  date: string; // YYYY-MM-DD
  win: string;
  bottleneck: string;
  tomorrow_priority: string;
  mood: string;
  updated_at: string;
}

export interface Snapshot {
  id: number;
  chart_id: number;
  label: string;
  note: string;
  payload_json: string;
  created_at: string;
}

export interface SnapshotPayload {
  chart_title: string;
  chart_subtitle: string;
  chart_year: number;
  cells: Array<{
    grid_x: number;
    grid_y: number;
    type: CellType;
    text: string;
    notes: string;
    is_active_focus: number;
    color_tag: string;
  }>;
}

export interface Reminder {
  id: number;
  chart_id: number;
  cell_id: number | null;
  title: string;
  body: string;
  time_hhmm: string; // "08:30"
  days: DayKey[];
  enabled: boolean;
  sound: boolean;
  kind: 'habit' | 'morning_sheet' | 'evening_journal' | 'custom';
  last_fired_date: string | null;
  created_at: string;
  cell_text?: string;
}

export type AiProviderId =
  | 'openai'
  | 'nvidia'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export type VoiceEngineId =
  | 'auto'
  | 'macos'
  | 'openai-whisper'
  | 'groq-whisper'
  | 'custom-whisper';

export interface AppSettings {
  theme: PaperThemeId;
  paperGrain: number; // 0..100
  decayDays: number; // default 5
  notificationsEnabled: boolean;
  keepInTray: boolean;
  aiProvider: AiProviderId;
  aiEndpoint: string;
  aiApiKey: string;
  aiModel: string;
  voiceEngine: VoiceEngineId;
  voiceEndpoint: string;
  voiceApiKey: string;
  voiceModel: string;
  voiceAutoSend: boolean;
  fontScale: 'comfortable' | 'compact' | 'large';
  activeChartId: number | null;
  picturesDir: string;
  mcpEnabled: boolean;
  mcpPort: number;
}

export interface McpStatusInfo {
  enabled: boolean;
  running: boolean;
  port: number;
  httpUrl: string;
  stdioCommandPath: string;
  claudeCodeHttpCommand: string;
  claudeCodeStdioCommand: string;
  claudeDesktopConfigJson: string;
  toolCount: number;
  error: string | null;
}

export interface AgentActionResult {
  tool: string;
  summary: string;
  ok: boolean;
  error?: string;
}

export interface AgentPendingActionItem {
  tool: string;
  severity: 'destructive' | 'overwrite' | 'normal';
  description: string;
}

export interface AgentPendingApproval {
  proposalId: string;
  items: AgentPendingActionItem[];
  willAutoSnapshot: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'revised';
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AgentActionResult[];
  pendingApproval?: AgentPendingApproval;
  timestamp: string;
}

export interface AgentRunResponse {
  ok: boolean;
  reply: string;
  actions: AgentActionResult[];
  pendingApproval?: AgentPendingApproval;
  activeChartId?: number;
  navigateTab?: string;
  setFullScreen?: boolean;
  error?: string;
}

export interface RecentDatabaseEntry {
  filePath: string;
  fileName: string;
  folderPath: string;
  lastOpenedAt: string;
  exists: boolean;
}

export interface DatabaseInfo {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  chartCount: number;
  habitLogCount: number;
  snapshotCount: number;
  reminderCount: number;
  isDefaultLocation: boolean;
}

export interface HeatmapDay {
  date: string;
  count: number;
}

export interface PillarTelemetry {
  pillarIndex: number;
  blockX: number;
  blockY: number;
  name: string;
  totalActions: number;
  filledActions: number;
  focusedActions: number;
  completionsLast30Days: number;
  decayingCount: number;
}

export interface ChartBundle {
  chart: Chart;
  cells: CellWithStats[];
  pillarTelemetry: PillarTelemetry[];
}

export interface ReminderNotificationEvent {
  reminderId: number;
  cellId: number | null;
  kind: Reminder['kind'];
  title: string;
  body: string;
}

export interface MissedReminderSummary {
  id: number;
  cellId: number | null;
  kind: Reminder['kind'];
  title: string;
  time_hhmm: string;
  body: string;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string;
  downloadFileName: string;
  publishedAt: string;
  checkedAt: string;
  error?: string;
}

export interface AppMetaInfo {
  version: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
}

export interface YouApi {
  // Platform info (darwin | win32 | linux)
  platform: string;

  // Database & .mmb file operations
  getDatabaseInfo: () => Promise<DatabaseInfo>;
  getRecentDatabases: () => Promise<RecentDatabaseEntry[]>;
  openDatabaseDialog: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  createDatabaseDialog: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  moveDatabaseToFolderDialog: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  switchDatabaseByPath: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  exportBackupDialog: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  exportEncryptedBackupDialog: (passphrase: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  importEncryptedBackupDialog: (passphrase: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  revealDatabaseInFinder: () => Promise<void>;

  // Charts
  listCharts: () => Promise<Chart[]>;
  getChartBundle: (chartId: number, referenceDate?: string) => Promise<ChartBundle>;
  createChart: (params: { title: string; subtitle?: string; year?: number }) => Promise<Chart>;
  updateChart: (chartId: number, params: { title?: string; subtitle?: string; year?: number }) => Promise<Chart>;
  deleteChart: (chartId: number) => Promise<void>;
  applyStarterTemplate: (chartId: number, templateId: string) => Promise<{ ok: boolean; error?: string }>;

  // Cells
  updateCell: (
    cellId: number,
    patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string }
  ) => Promise<Cell[]>;
  bulkColorBlock: (chartId: number, blockX: number, blockY: number, colorHex: string) => Promise<Cell[]>;
  bulkFillPillarActions: (chartId: number, blockX: number, blockY: number, actions: string[]) => Promise<Cell[]>;

  // Habit Logs & Telemetry
  toggleHabitLog: (cellId: number, date: string, completed?: boolean, notes?: string) => Promise<HabitLog>;
  updateHabitLogNotes: (cellId: number, date: string, notes: string) => Promise<HabitLog>;
  getCellHeatmap: (cellId: number, days?: number) => Promise<HeatmapDay[]>;
  getChartHeatmap: (chartId: number, days?: number) => Promise<HeatmapDay[]>;

  // Micro-Journal
  getJournalEntry: (chartId: number, date: string) => Promise<JournalEntry | null>;
  saveJournalEntry: (
    chartId: number,
    date: string,
    data: { win: string; bottleneck: string; tomorrow_priority: string; mood: string }
  ) => Promise<JournalEntry>;
  listJournalEntries: (chartId: number, limit?: number) => Promise<JournalEntry[]>;

  // Snapshots (Time Travel)
  listSnapshots: (chartId: number) => Promise<Snapshot[]>;
  createSnapshot: (chartId: number, label: string, note?: string) => Promise<Snapshot>;
  deleteSnapshot: (snapshotId: number) => Promise<void>;
  restoreSnapshot: (snapshotId: number) => Promise<void>;

  // Reminders & Native Notifications
  listReminders: (chartId: number) => Promise<Reminder[]>;
  createReminder: (input: {
    chart_id: number;
    cell_id?: number | null;
    title: string;
    body: string;
    time_hhmm: string;
    days: DayKey[];
    enabled?: boolean;
    sound?: boolean;
    kind?: Reminder['kind'];
  }) => Promise<Reminder>;
  updateReminder: (
    id: number,
    patch: Partial<{
      title: string;
      body: string;
      time_hhmm: string;
      days: DayKey[];
      enabled: boolean;
      sound: boolean;
      cell_id: number | null;
      kind: Reminder['kind'];
    }>
  ) => Promise<Reminder>;
  deleteReminder: (id: number) => Promise<void>;
  sendTestNotification: (title?: string, body?: string) => Promise<{ ok: boolean; error?: string }>;

  // Settings
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;

  // Export & Pictures (saved as standalone image files outside .mmb)
  exportSvgFile: (svgMarkup: string, defaultName: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  exportPngFile: (dataUrl: string, defaultName: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  savePictureToFolder: (dataUrl: string, baseName: string) => Promise<{ ok: boolean; filePath?: string; folderPath?: string; error?: string }>;
  choosePicturesFolderDialog: () => Promise<{ canceled: boolean; folderPath?: string }>;
  getDefaultPicturesDir: () => Promise<string>;
  revealPathInFinder: (targetPath: string) => Promise<void>;
  exportPdfFile: (defaultName: string) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;

  // YOU Agent (Full Workspace Control) & Voice Input
  runAgent: (params: {
    activeChartId: number;
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
  }) => Promise<AgentRunResponse>;
  resolveAgentApproval: (params: {
    proposalId: string;
    decision: 'approve' | 'reject';
  }) => Promise<AgentRunResponse>;
  testAiConnection: () => Promise<{ ok: boolean; latencyMs?: number; model?: string; error?: string }>;
  listAiModels: () => Promise<{ ok: boolean; models?: string[]; error?: string }>;
  transcribeAudio: (wavBase64: string) => Promise<{ ok: boolean; text?: string; engine?: string; error?: string }>;
  requestMicrophoneAccess: () => Promise<{ granted: boolean; status: string }>;
  brainstormPillarActions: (params: {
    goal: string;
    pillar: string;
    existingActions: string[];
  }) => Promise<{ ok: boolean; actions?: string[]; error?: string }>;

  // Local MCP Server (Connect Claude Desktop, Claude Code, Cursor & any AI)
  getMcpStatus: () => Promise<McpStatusInfo>;
  installClaudeDesktopMcp: () => Promise<{ ok: boolean; configPath?: string; error?: string }>;

  // App metadata & Updates (macOS, Windows, Linux)
  getAppMeta: () => Promise<AppMetaInfo>;
  checkForUpdates: () => Promise<UpdateCheckResult>;

  // External links & App events
  openExternalUrl: (url: string) => Promise<void>;
  onDatabaseSwitched: (cb: (info: DatabaseInfo) => void) => () => void;
  onWorkspaceUpdated: (cb: () => void) => () => void;
  onNotificationClicked: (cb: (event: ReminderNotificationEvent) => void) => () => void;
  onMissedReminders: (cb: (items: MissedReminderSummary[]) => void) => () => void;
  onUpdateStatus: (cb: (result: UpdateCheckResult) => void) => () => void;
  onNavigateTab: (cb: (tab: string) => void) => () => void;
}
