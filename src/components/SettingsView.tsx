import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderInput,
  FolderOpen,
  Heart,
  Lock,
  Mic,
  Palette,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Unlock,
  Zap,
} from 'lucide-react';
import { AI_PROVIDER_PRESETS, getAiProviderPreset } from '../../shared/aiProviders';
import type {
  AiProviderId,
  AppSettings,
  DatabaseInfo,
  McpStatusInfo,
  PaperThemeId,
  RecentDatabaseEntry,
  UpdateCheckResult,
  VoiceEngineId,
} from '../../shared/types';
import { PAPER_THEMES } from '../themes';
import { FILE_MANAGER_NAME, IS_MAC, OS_FRIENDLY_NAME, TRAY_NAME } from '../utils/platform';

interface SettingsViewProps {
  settings: AppSettings;
  dbInfo: DatabaseInfo | null;
  appVersion: string;
  updateInfo: UpdateCheckResult | null;
  checkingUpdates: boolean;
  onCheckForUpdates: () => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshAll: () => Promise<void>;
  onNotifyToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  dbInfo,
  appVersion,
  updateInfo,
  checkingUpdates,
  onCheckForUpdates,
  onUpdateSettings,
  onRefreshAll,
  onNotifyToast,
}) => {
  const [encryptPassphrase, setEncryptPassphrase] = useState('');
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [aiEndpoint, setAiEndpoint] = useState(settings.aiEndpoint);
  const [aiApiKey, setAiApiKey] = useState(settings.aiApiKey);
  const [aiModel, setAiModel] = useState(settings.aiModel);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [modelFilter, setModelFilter] = useState('');
  const [voiceEndpoint, setVoiceEndpoint] = useState(settings.voiceEndpoint);
  const [voiceApiKey, setVoiceApiKey] = useState(settings.voiceApiKey);
  const [voiceModel, setVoiceModel] = useState(settings.voiceModel);
  const [recentDbs, setRecentDbs] = useState<RecentDatabaseEntry[]>([]);
  const [defaultPicturesDir, setDefaultPicturesDir] = useState('');
  const [mcpStatus, setMcpStatus] = useState<McpStatusInfo | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [installingClaude, setInstallingClaude] = useState(false);
  const [showMcpJson, setShowMcpJson] = useState(false);

  useEffect(() => {
    setAiEndpoint(settings.aiEndpoint);
    setAiApiKey(settings.aiApiKey);
    setAiModel(settings.aiModel);
    setVoiceEndpoint(settings.voiceEndpoint);
    setVoiceApiKey(settings.voiceApiKey);
    setVoiceModel(settings.voiceModel);
  }, [
    settings.aiEndpoint,
    settings.aiApiKey,
    settings.aiModel,
    settings.voiceEndpoint,
    settings.voiceApiKey,
    settings.voiceModel,
  ]);

  const activePreset = getAiProviderPreset(settings.aiProvider);

  const handleSelectProvider = async (providerId: AiProviderId) => {
    const preset = getAiProviderPreset(providerId);
    setAiEndpoint(preset.endpoint);
    setAiModel(preset.defaultModel);
    setLiveModels([]);
    setModelFilter('');
    await onUpdateSettings({
      aiProvider: providerId,
      aiEndpoint: preset.endpoint,
      aiModel: preset.defaultModel,
    });
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    try {
      await onUpdateSettings({ aiEndpoint, aiApiKey, aiModel });
      const res = await window.you.listAiModels();
      if (res.ok && res.models) {
        setLiveModels(res.models);
        onNotifyToast(`Loaded ${res.models.length} live models from ${activePreset.name}.`, 'success');
      } else {
        onNotifyToast(res.error || 'Could not fetch models.', 'error');
      }
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    try {
      await onUpdateSettings({ aiEndpoint, aiApiKey, aiModel });
      const res = await window.you.testAiConnection();
      if (res.ok) {
        onNotifyToast(`Connected to ${activePreset.name} (${res.model}) in ${res.latencyMs}ms!`, 'success');
      } else {
        onNotifyToast(res.error || 'AI connection failed.', 'error');
      }
    } finally {
      setTestingAi(false);
    }
  };

  useEffect(() => {
    window.you.getRecentDatabases().then(setRecentDbs).catch(() => setRecentDbs([]));
  }, [dbInfo?.filePath]);

  useEffect(() => {
    window.you.getDefaultPicturesDir().then(setDefaultPicturesDir).catch(() => {});
  }, []);

  const refreshMcpStatus = () => {
    window.you.getMcpStatus().then(setMcpStatus).catch(() => {});
  };

  useEffect(() => {
    refreshMcpStatus();
  }, [settings.mcpEnabled, settings.mcpPort]);

  const copyToClipboard = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotifyToast(`Copied ${label} to clipboard.`, 'success');
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      onNotifyToast('Could not access clipboard.', 'error');
    }
  };

  const handleInstallClaudeDesktop = async () => {
    setInstallingClaude(true);
    try {
      const res = await window.you.installClaudeDesktopMcp();
      if (res.ok) {
        onNotifyToast('Connected YOU MCP to Claude Desktop! Restart Claude Desktop to start using it.', 'success');
      } else {
        onNotifyToast(res.error || 'Could not update Claude Desktop config.', 'error');
      }
    } finally {
      setInstallingClaude(false);
    }
  };

  const effectivePicturesDir = settings.picturesDir || defaultPicturesDir;

  const handleChoosePicturesFolder = async () => {
    const res = await window.you.choosePicturesFolderDialog();
    if (!res.canceled && res.folderPath) {
      await onUpdateSettings({ picturesDir: res.folderPath });
      onNotifyToast('Pictures will now save as .png files to the selected folder.', 'success');
    }
  };

  const handleMoveToFolder = async () => {
    const res = await window.you.moveDatabaseToFolderDialog();
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else {
        await onRefreshAll();
        onNotifyToast('Saved & moved your live .mmb into the selected folder!', 'success');
      }
    }
  };

  const handleSwitchRecent = async (entry: RecentDatabaseEntry) => {
    const res = await window.you.switchDatabaseByPath(entry.filePath);
    if (!res.ok) {
      onNotifyToast(res.error || 'Could not open that .mmb file.', 'error');
      return;
    }
    await onRefreshAll();
    onNotifyToast(`Loaded ${entry.fileName} with all sheets, habits & theme settings!`, 'success');
  };

  const handleOpenDb = async () => {
    const res = await window.you.openDatabaseDialog();
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else {
        await onRefreshAll();
        onNotifyToast('Opened .mmb database.', 'success');
      }
    }
  };

  const handleCreateDb = async () => {
    const res = await window.you.createDatabaseDialog();
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else {
        await onRefreshAll();
        onNotifyToast('Created and switched to new .mmb database.', 'success');
      }
    }
  };

  const handleExportBackup = async () => {
    const res = await window.you.exportBackupDialog();
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else onNotifyToast('Exported clean, flash-drive-safe .mmb backup!', 'success');
    }
  };

  const handleExportEncrypted = async () => {
    if (encryptPassphrase.length < 4) {
      onNotifyToast('Enter a passphrase of at least 4 characters first.', 'error');
      return;
    }
    const res = await window.you.exportEncryptedBackupDialog(encryptPassphrase);
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else {
        setEncryptPassphrase('');
        onNotifyToast('Exported AES-256 encrypted .mmb.enc backup!', 'success');
      }
    }
  };

  const handleImportEncrypted = async () => {
    if (decryptPassphrase.length < 4) {
      onNotifyToast('Enter the backup passphrase to unlock.', 'error');
      return;
    }
    const res = await window.you.importEncryptedBackupDialog(decryptPassphrase);
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else {
        setDecryptPassphrase('');
        await onRefreshAll();
        onNotifyToast('Decrypted and opened restored .mmb database!', 'success');
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-2.5">
          <Palette size={15} style={{ color: 'var(--accent)' }} />
          <span className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
            Paper Studio, .mmb Vault & Preferences
          </span>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto max-w-[960px] space-y-6">
          {/* PAPER THEMES & TEXTURE */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                Stationery & Tactile Finish
              </p>
              <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                Paper Themes
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PAPER_THEMES.map((t) => {
                const active = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => onUpdateSettings({ theme: t.id as PaperThemeId })}
                    className="flex flex-col items-start rounded-md border p-3.5 text-left transition hover:opacity-90"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--paper-bg)',
                      borderColor: active ? 'var(--accent)' : 'var(--rule-hairline)',
                    }}
                  >
                    <div className="mb-2.5 flex w-full items-center justify-between">
                      {/* Tactile paper + ink + seal swatch */}
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-6 w-10 rounded border shadow-sm"
                          style={{ backgroundColor: t.swatchPaper, borderColor: 'rgba(128,128,128,0.35)' }}
                        />
                        <span
                          className="h-4 w-4 rounded-full"
                          style={{ backgroundColor: t.swatchInk }}
                        />
                        <span
                          className="h-4 w-4 rounded-full"
                          style={{ backgroundColor: t.swatchAccent }}
                        />
                      </div>
                      {active && (
                        <span
                          className="flex h-5 w-5 items-center justify-center rounded-full"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                        >
                          <Check size={11} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div className="font-serif text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                      {t.name}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--ink-muted)' }}>
                      {t.tagline}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Paper Grain & Blind Spot Decay Threshold */}
            <div className="mt-6 grid grid-cols-1 gap-5 border-t pt-5 md:grid-cols-2" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium" style={{ color: 'var(--ink)' }}>
                    Cotton Paper Fiber Grain
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {settings.paperGrain}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.paperGrain}
                  onChange={(e) => onUpdateSettings({ paperGrain: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
                <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Subtle archival grain overlay across your desk and sheets.
                </p>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium" style={{ color: 'var(--ink)' }}>
                    Blind Spot Radar Threshold
                  </span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {settings.decayDays} days idle
                  </span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={14}
                  value={settings.decayDays}
                  onChange={(e) => onUpdateSettings({ decayDays: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
                <p className="mt-1 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Highlight focused habits after this many days without a check-in.
                </p>
              </div>
            </div>
          </section>

          {/* .MMB LOCAL DATABASE & FLASH-DRIVE BACKUPS */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  <Database size={12} />
                  Local-First SQLite Engine
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                  .mmb Database & Flash-Drive Backups
                </h2>
              </div>
              {dbInfo && (
                <span className="font-mono text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {formatBytes(dbInfo.fileSizeBytes)}
                </span>
              )}
            </div>

            {dbInfo && (
              <div
                className="mb-4 rounded-md border p-3.5 text-xs"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div className="font-mono font-semibold break-all" style={{ color: 'var(--ink)' }}>
                  {dbInfo.filePath}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  <span>{dbInfo.chartCount} sheets</span>
                  <span>·</span>
                  <span>{dbInfo.habitLogCount} habit stamps</span>
                  <span>·</span>
                  <span>{dbInfo.snapshotCount} snapshots</span>
                  <span>·</span>
                  <span>{dbInfo.reminderCount} reminders</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={handleMoveToFolder}
                className="flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <FolderInput size={14} />
                Choose Folder for Live .mmb…
              </button>
              <button
                onClick={handleExportBackup}
                className="flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition hover:opacity-85"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                <Download size={14} />
                Export Backup Copy (.mmb)
              </button>
              <button
                onClick={handleOpenDb}
                className="flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-medium transition hover:opacity-85"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
              >
                <FolderOpen size={14} />
                Reload / Open .mmb…
              </button>
              <button
                onClick={handleCreateDb}
                className="flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-medium transition hover:opacity-85"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
              >
                <Plus size={14} />
                New .mmb File…
              </button>
              <button
                onClick={() => window.you.revealDatabaseInFinder()}
                className="flex items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-medium transition hover:opacity-85"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
              >
                Show in {FILE_MANAGER_NAME}
              </button>
            </div>

            <p className="mt-3 text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              <strong>Everything lives inside one clean <code>.mmb</code> file:</strong> your 9×9 sheets, habits, streaks, 3-line journals, snapshots, reminders, active paper theme, and grain settings. YOU writes atomically with zero <code>-wal</code>/<code>-shm</code> sidecar files, so you can save it in any folder, sync it, or copy it to a flash drive anytime—and reload it later to get every detail back.
            </p>

            {/* Recent .mmb Files Quick Switcher */}
            {recentDbs.length > 0 && (
              <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--rule-hairline)' }}>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  <RefreshCw size={11} />
                  Recent .mmb Vaults (One-Click Reload)
                </div>
                <div className="space-y-1.5">
                  {recentDbs.map((entry) => {
                    const isCurrent = dbInfo?.filePath === entry.filePath;
                    return (
                      <div
                        key={entry.filePath}
                        className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs"
                        style={{
                          backgroundColor: isCurrent ? 'var(--accent-soft)' : 'var(--paper-bg)',
                          borderColor: isCurrent ? 'var(--accent)' : 'var(--rule-hairline)',
                          opacity: entry.exists ? 1 : 0.55,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold truncate" style={{ color: 'var(--ink)' }}>
                            {entry.fileName} {isCurrent ? '(Active)' : ''}
                          </div>
                          <div className="font-mono text-[10px] truncate" style={{ color: 'var(--ink-muted)' }}>
                            {entry.folderPath}
                          </div>
                        </div>
                        {!isCurrent && (
                          <button
                            disabled={!entry.exists}
                            onClick={() => handleSwitchRecent(entry)}
                            className="shrink-0 rounded border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85 disabled:opacity-40"
                            style={{
                              backgroundColor: 'var(--paper-elevated)',
                              borderColor: 'var(--rule-hairline)',
                              color: 'var(--ink)',
                            }}
                          >
                            {entry.exists ? 'Load' : 'Missing'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Encrypted Flash-Drive Backups */}
            <div className="mt-5 grid grid-cols-1 gap-4 border-t pt-5 md:grid-cols-2" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div
                className="rounded-md border p-4"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  <Lock size={13} style={{ color: 'var(--accent)' }} />
                  Encrypted Flash-Drive Export (AES-256-GCM)
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={encryptPassphrase}
                    onChange={(e) => setEncryptPassphrase(e.target.value)}
                    placeholder="Passphrase (min 4 chars)…"
                    className="flex-1 rounded border px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                  />
                  <button
                    onClick={handleExportEncrypted}
                    className="rounded px-3 py-1.5 text-xs font-medium"
                    style={{ backgroundColor: 'var(--ink)', color: 'var(--paper-bg)' }}
                  >
                    Lock & Export
                  </button>
                </div>
              </div>

              <div
                className="rounded-md border p-4"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  <Unlock size={13} style={{ color: 'var(--accent)' }} />
                  Restore Encrypted Backup (.mmb.enc)
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={decryptPassphrase}
                    onChange={(e) => setDecryptPassphrase(e.target.value)}
                    placeholder="Enter backup passphrase…"
                    className="flex-1 rounded border px-2.5 py-1.5 text-xs outline-none"
                    style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                  />
                  <button
                    onClick={handleImportEncrypted}
                    className="rounded border px-3 py-1.5 text-xs font-medium"
                    style={{ borderColor: 'var(--rule-strong)', color: 'var(--ink)' }}
                  >
                    Unlock
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* PICTURES FOLDER (SAVED OUTSIDE .MMB) */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                <Camera size={12} />
                Saved Outside .mmb
              </p>
              <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                Pictures Folder (.png Captures)
              </h2>
            </div>

            <div
              className="mb-3 rounded-md border p-3 font-mono text-xs break-all"
              style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
            >
              {effectivePicturesDir || '~/Pictures/YOU'}
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={handleChoosePicturesFolder}
                className="flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <FolderOpen size={14} />
                Choose Pictures Folder…
              </button>
              {effectivePicturesDir && (
                <button
                  onClick={() => window.you.revealPathInFinder(effectivePicturesDir)}
                  className="rounded-md border px-3.5 py-2 text-xs font-medium transition hover:opacity-85"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                >
                  Open in {FILE_MANAGER_NAME}
                </button>
              )}
            </div>

            <p className="mt-2.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              When you click the <strong>Take Pic</strong> camera button on your Mandala Sheet, YOU saves a standalone high-resolution <code>.png</code> picture directly to this folder—never inside your <code>.mmb</code> database.
            </p>
          </section>

          {/* UNIVERSAL AI AGENT PROVIDER (NVIDIA, OPENAI, ANTHROPIC, GEMINI, GROQ, OPENROUTER, OLLAMA, CUSTOM) */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  <Cpu size={12} />
                  Any API · Full Workspace Control
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                  YOU Agent AI Provider & Voice Input
                </h2>
              </div>
              <button
                onClick={handleTestAi}
                disabled={testingAi}
                className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--paper-bg)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                }}
              >
                <Zap size={12} />
                {testingAi ? 'Testing…' : 'Test Connection'}
              </button>
            </div>

            {/* Provider Preset Pills */}
            <div className="mb-4">
              <label className="mb-2 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Select Provider (or Custom OpenAI-Compatible API)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {AI_PROVIDER_PRESETS.map((p) => {
                  const active = settings.aiProvider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectProvider(p.id)}
                      className="rounded-md border px-3 py-1.5 text-xs font-medium transition"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'var(--paper-bg)',
                        borderColor: active ? 'var(--accent)' : 'var(--rule-hairline)',
                        color: active ? 'var(--accent-text)' : 'var(--ink)',
                      }}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {activePreset.hint}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  API Base URL
                </label>
                <input
                  value={aiEndpoint}
                  onChange={(e) => setAiEndpoint(e.target.value)}
                  onBlur={() => onUpdateSettings({ aiEndpoint })}
                  placeholder={activePreset.endpoint}
                  className="w-full rounded-md border px-3 py-2 font-mono text-xs outline-none"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  API Key {activePreset.requiresKey ? '' : '(Optional)'}
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    value={aiApiKey}
                    onChange={(e) => setAiApiKey(e.target.value)}
                    onBlur={() => onUpdateSettings({ aiApiKey })}
                    placeholder={activePreset.keyPlaceholder}
                    className="w-full rounded-md border py-2 pl-3 pr-9 font-mono text-xs outline-none"
                    style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-2 text-xs"
                    style={{ color: 'var(--ink-muted)' }}
                    title={showApiKey ? 'Hide key' : 'Show key'}
                  >
                    {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              <div className="md:col-span-2">
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Model ID
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchModels}
                    disabled={fetchingModels}
                    className="flex items-center gap-1 text-[11px] font-semibold hover:underline disabled:opacity-50"
                    style={{ color: 'var(--accent)' }}
                  >
                    <RefreshCw size={11} className={fetchingModels ? 'animate-spin' : ''} />
                    {fetchingModels ? 'Fetching…' : 'Fetch Live Models'}
                  </button>
                </div>
                <input
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  onBlur={() => onUpdateSettings({ aiModel })}
                  placeholder={activePreset.defaultModel}
                  className="w-full rounded-md border px-3 py-2 font-mono text-xs outline-none"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                />

                {liveModels.length > 0 && (
                  <div
                    className="mt-2 rounded-md border p-2.5"
                    style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <input
                        value={modelFilter}
                        onChange={(e) => setModelFilter(e.target.value)}
                        placeholder={`Search ${liveModels.length} live models (e.g. llama, nemotron, qwen, gpt)…`}
                        className="flex-1 rounded border px-2.5 py-1 text-xs outline-none"
                        style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setLiveModels([])}
                        className="text-[11px] hover:underline"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                      {liveModels
                        .filter((m) => !modelFilter.trim() || m.toLowerCase().includes(modelFilter.trim().toLowerCase()))
                        .slice(0, 60)
                        .map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setAiModel(m);
                              onUpdateSettings({ aiModel: m });
                              setLiveModels([]);
                            }}
                            className="block w-full rounded px-2 py-1 text-left font-mono text-[11px] transition hover:opacity-85"
                            style={{
                              backgroundColor: aiModel === m ? 'var(--accent-soft)' : 'transparent',
                              color: aiModel === m ? 'var(--accent)' : 'var(--ink)',
                            }}
                          >
                            {m}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {activePreset.suggestedModels.length > 0 && liveModels.length === 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {activePreset.suggestedModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setAiModel(m);
                          onUpdateSettings({ aiModel: m });
                        }}
                        className="rounded border px-2 py-0.5 font-mono text-[10px] transition hover:opacity-85"
                        style={{
                          backgroundColor: aiModel === m ? 'var(--accent-soft)' : 'var(--paper-muted)',
                          borderColor: aiModel === m ? 'var(--accent)' : 'var(--rule-hairline)',
                          color: aiModel === m ? 'var(--accent)' : 'var(--ink-secondary)',
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* VOICE INPUT ENGINE */}
            <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                <Mic size={13} style={{ color: 'var(--accent)' }} />
                Voice Command Engine (Mic Input)
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Transcription Engine
                  </label>
                  <select
                    value={settings.voiceEngine}
                    onChange={(e) => onUpdateSettings({ voiceEngine: e.target.value as VoiceEngineId })}
                    className="w-full rounded-md border px-3 py-2 text-xs outline-none"
                    style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                  >
                    <option value="auto">
                      {IS_MAC
                        ? 'Auto (Whisper if key available, else macOS Native Speech)'
                        : 'Auto (OpenAI / Groq / Custom Whisper)'}
                    </option>
                    {IS_MAC && (
                      <option value="macos">macOS Native Speech (Free, Built-in, Zero API Key)</option>
                    )}
                    <option value="openai-whisper">OpenAI Whisper (whisper-1)</option>
                    <option value="groq-whisper">Groq Whisper (whisper-large-v3-turbo)</option>
                    <option value="custom-whisper">Custom / Local whisper.cpp Endpoint</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Voice Model (For Whisper)
                  </label>
                  <input
                    value={voiceModel}
                    onChange={(e) => setVoiceModel(e.target.value)}
                    onBlur={() => onUpdateSettings({ voiceModel })}
                    placeholder="whisper-1 or whisper-large-v3-turbo"
                    className="w-full rounded-md border px-3 py-2 font-mono text-xs outline-none"
                    style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                  />
                </div>

                {(settings.voiceEngine === 'openai-whisper' ||
                  settings.voiceEngine === 'groq-whisper' ||
                  settings.voiceEngine === 'custom-whisper') && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                        Voice API Key Override (Optional)
                      </label>
                      <input
                        type="password"
                        value={voiceApiKey}
                        onChange={(e) => setVoiceApiKey(e.target.value)}
                        onBlur={() => onUpdateSettings({ voiceApiKey })}
                        placeholder="Leave blank to reuse AI API key"
                        className="w-full rounded-md border px-3 py-2 font-mono text-xs outline-none"
                        style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                      />
                    </div>
                    {settings.voiceEngine === 'custom-whisper' && (
                      <div>
                        <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                          Custom Whisper Base URL
                        </label>
                        <input
                          value={voiceEndpoint}
                          onChange={(e) => setVoiceEndpoint(e.target.value)}
                          onBlur={() => onUpdateSettings({ voiceEndpoint })}
                          placeholder="http://localhost:8080/v1"
                          className="w-full rounded-md border px-3 py-2 font-mono text-xs outline-none"
                          style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                        />
                      </div>
                    )}
                  </>
                )}
              </div>

              <p className="mt-2.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {IS_MAC ? (
                  <>
                    In <strong>Auto</strong> mode, YOU automatically uses Whisper when you have an OpenAI or Groq key—and seamlessly uses Apple’s built-in <strong>macOS Native Speech</strong> when you use NVIDIA NIM, Anthropic, Gemini, OpenRouter, or Ollama!
                  </>
                ) : (
                  <>
                    On <strong>{OS_FRIENDLY_NAME}</strong>, voice commands work with <strong>OpenAI Whisper</strong>, <strong>Groq Whisper</strong> (free tier), or a local <strong>whisper.cpp</strong> server.
                  </>
                )}
              </p>
            </div>
          </section>

          {/* MCP SERVER — ONE-LINE EXTERNAL AI INTEGRATION */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  Model Context Protocol · Full Read & Write Powers
                </p>
                <h2 className="mt-0.5 flex items-center gap-2 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                  <Plug size={18} style={{ color: 'var(--accent)' }} />
                  YOU MCP Server (Claude, Cursor & Any AI)
                </h2>
              </div>

              <div className="flex items-center gap-2">
                {mcpStatus && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium"
                    style={{
                      backgroundColor: mcpStatus.running ? 'var(--done-bg)' : 'var(--paper-muted)',
                      color: mcpStatus.running ? 'var(--done-ink)' : 'var(--ink-muted)',
                    }}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: mcpStatus.running ? 'var(--done-ink)' : 'var(--ink-muted)' }}
                    />
                    {mcpStatus.running
                      ? `Live · ${mcpStatus.toolCount} Tools`
                      : mcpStatus.enabled
                      ? 'Starting…'
                      : 'Paused'}
                  </span>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateSettings({ mcpEnabled: !settings.mcpEnabled });
                    setTimeout(refreshMcpStatus, 150);
                  }}
                  className="rounded-md border px-2.5 py-1 text-xs font-medium transition hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--paper-bg)',
                    borderColor: 'var(--rule-hairline)',
                    color: 'var(--ink)',
                  }}
                >
                  {settings.mcpEnabled ? 'Disable HTTP' : 'Enable HTTP'}
                </button>
              </div>
            </div>

            <p className="mb-4 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              Give <strong>Claude Desktop</strong>, <strong>Claude Code</strong>, <strong>Cursor</strong>, <strong>Windsurf</strong>, or any MCP-compatible AI full read & write access to your 9×9 Harada sheets, habits, streaks, reminders, micro-journals, and snapshots — 100% locally on your machine with instant live UI sync.
            </p>

            {mcpStatus?.error && (
              <div
                className="mb-4 rounded-md border px-3 py-2 text-xs"
                style={{ backgroundColor: 'var(--decay-bg)', borderColor: 'var(--decay-ink)', color: 'var(--decay-ink)' }}
              >
                {mcpStatus.error}
              </div>
            )}

            {mcpStatus && (
              <div className="space-y-3.5">
                {/* 1-Line Live HTTP Endpoint */}
                <div
                  className="rounded-md border p-3.5"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                      Option 1 · One-Line Live URL (Streamable HTTP — Instant Sync)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('http-url', mcpStatus.httpUrl, 'MCP URL')}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                    >
                      {copiedKey === 'http-url' ? <Check size={11} /> : <Copy size={11} />}
                      {copiedKey === 'http-url' ? 'Copied' : 'Copy URL'}
                    </button>
                  </div>
                  <div
                    className="overflow-x-auto rounded px-2.5 py-1.5 font-mono text-xs"
                    style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink)' }}
                  >
                    {mcpStatus.httpUrl}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <code
                      className="flex-1 overflow-x-auto rounded px-2.5 py-1.5 font-mono text-[11px]"
                      style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink-secondary)' }}
                    >
                      {mcpStatus.claudeCodeHttpCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('claude-http', mcpStatus.claudeCodeHttpCommand, '1-line HTTP command')}
                      className="inline-flex shrink-0 items-center gap-1 rounded px-2.5 py-1.5 text-[11px] font-semibold transition hover:opacity-90"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      {copiedKey === 'claude-http' ? <Check size={11} /> : <Terminal size={11} />}
                      {copiedKey === 'claude-http' ? 'Copied' : 'Copy 1-Line'}
                    </button>
                  </div>
                </div>

                {/* 1-Line Stdio (works even when YOU is closed) */}
                <div
                  className="rounded-md border p-3.5"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                      Option 2 · One-Line Stdio Command (Works Even When YOU Is Closed)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('claude-stdio', mcpStatus.claudeCodeStdioCommand, '1-line Stdio command')}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent)' }}
                    >
                      {copiedKey === 'claude-stdio' ? <Check size={11} /> : <Copy size={11} />}
                      {copiedKey === 'claude-stdio' ? 'Copied' : 'Copy 1-Line'}
                    </button>
                  </div>
                  <code
                    className="block overflow-x-auto rounded px-2.5 py-1.5 font-mono text-[11px]"
                    style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink)' }}
                  >
                    {mcpStatus.claudeCodeStdioCommand}
                  </code>
                </div>

                {/* One-Click Claude Desktop Auto-Connect + JSON Config */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleInstallClaudeDesktop}
                      disabled={installingClaude}
                      className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                    >
                      <Plug size={13} />
                      {installingClaude ? 'Connecting…' : 'One-Click Connect Claude Desktop'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowMcpJson((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                    >
                      {showMcpJson ? 'Hide JSON Config' : 'Show JSON Config (Cursor / Desktop)'}
                    </button>
                  </div>

                  <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    Localhost only (127.0.0.1) · Zero cloud · API keys never exposed
                  </span>
                </div>

                {showMcpJson && (
                  <div className="relative">
                    <pre
                      className="overflow-x-auto rounded-md border p-3 font-mono text-[11px] leading-relaxed"
                      style={{ backgroundColor: 'var(--paper-muted)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                    >
                      {mcpStatus.claudeDesktopConfigJson}
                    </pre>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('mcp-json', mcpStatus.claudeDesktopConfigJson, 'MCP JSON config')}
                      className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                    >
                      {copiedKey === 'mcp-json' ? <Check size={10} /> : <Copy size={10} />}
                      {copiedKey === 'mcp-json' ? 'Copied' : 'Copy JSON'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ABOUT, CHECK FOR UPDATES, TRAY PREFERENCE & OPEN-SOURCE SUPPORT */}
          <section className="paper-sheet rounded-[4px] p-6 space-y-5">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3.5">
                <img
                  src="./you-icon.png"
                  alt="YOU logo"
                  className="h-12 w-12 rounded-xl shadow-sm"
                />
                <div>
                  <h3 className="font-serif text-lg font-bold" style={{ color: 'var(--ink)' }}>
                    YOU — Arrange Your Life{' '}
                    <span className="font-mono text-xs font-normal opacity-60">v{appVersion}</span>
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                    Free, open-source (GPLv3), local-first Harada Method studio for macOS, Windows & Linux.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCheckForUpdates}
                  disabled={checkingUpdates}
                  className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition hover:opacity-85 disabled:opacity-55"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  }}
                >
                  <RefreshCw size={13} className={checkingUpdates ? 'animate-spin' : ''} />
                  {checkingUpdates ? 'Checking…' : 'Check for Updates'}
                </button>
                <button
                  onClick={() => window.you.openExternalUrl('https://github.com/sponsors/SiyabongaDlamini')}
                  className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                >
                  <Heart size={13} style={{ color: 'var(--accent)' }} />
                  Support Open Source
                </button>
                <span
                  className="flex items-center gap-1 rounded-md px-2.5 py-1.5 font-mono text-[11px]"
                  style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink-muted)' }}
                >
                  <ShieldCheck size={12} />
                  GPLv3
                </span>
              </div>
            </div>

            {/* Software Update Status Panel */}
            {updateInfo && (
              <div
                className="rounded-md border p-3.5 text-xs"
                style={{
                  backgroundColor:
                    updateInfo.status === 'update-available' ? 'var(--accent-soft)' : 'var(--paper-bg)',
                  borderColor:
                    updateInfo.status === 'update-available'
                      ? 'var(--accent)'
                      : updateInfo.status === 'error'
                      ? 'var(--decay-ink)'
                      : 'var(--rule-hairline)',
                }}
              >
                {updateInfo.status === 'update-available' ? (
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="font-semibold" style={{ color: 'var(--accent)' }}>
                        New version available: YOU v{updateInfo.latestVersion} (you have v{updateInfo.currentVersion})
                      </div>
                      <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                        {updateInfo.downloadFileName
                          ? `Ready for ${OS_FRIENDLY_NAME}: ${updateInfo.downloadFileName}`
                          : `Latest release ready for ${OS_FRIENDLY_NAME} on GitHub Releases.`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => window.you.openExternalUrl(updateInfo.downloadUrl || updateInfo.releaseUrl)}
                        className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                      >
                        <Download size={12} />
                        Download for {OS_FRIENDLY_NAME}
                      </button>
                      <button
                        type="button"
                        onClick={() => window.you.openExternalUrl(updateInfo.releaseUrl)}
                        className="rounded-md border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--paper-elevated)',
                          borderColor: 'var(--rule-hairline)',
                          color: 'var(--ink)',
                        }}
                      >
                        Release Notes
                      </button>
                    </div>
                  </div>
                ) : updateInfo.status === 'up-to-date' ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--done-ink)' }}>
                      <Check size={13} />
                      You’re up to date! Running latest YOU v{updateInfo.currentVersion}.
                    </span>
                    <button
                      type="button"
                      onClick={() => window.you.openExternalUrl(updateInfo.releaseUrl)}
                      className="text-[11px] underline opacity-75 hover:opacity-100"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      View GitHub Releases
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--decay-ink)' }}>
                      {updateInfo.error || 'Could not check for updates.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => window.you.openExternalUrl(updateInfo.releaseUrl)}
                      className="shrink-0 rounded border px-2.5 py-1 text-[11px] font-medium"
                      style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                    >
                      Open Releases
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Background Tray Behavior Toggle (macOS, Windows & Linux) */}
            <label
              className="flex cursor-pointer items-center justify-between gap-3 border-t pt-4 text-xs"
              style={{ borderColor: 'var(--rule-hairline)' }}
            >
              <div>
                <div className="font-medium" style={{ color: 'var(--ink)' }}>
                  Keep YOU resting in your {TRAY_NAME} when closing the window
                </div>
                <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Keeps scheduled reminders & your local MCP server running quietly in the background. Use Quit in the tray or File menu to exit completely.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.keepInTray}
                onChange={(e) => onUpdateSettings({ keepInTray: e.target.checked })}
                className="h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
};
