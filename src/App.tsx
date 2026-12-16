import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckSquare,
  Database,
  Download,
  FolderOpen,
  Grid3X3,
  History,
  Mic,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ALL_DAYS, formatDateISO } from '../shared/grid';
import type {
  AppSettings,
  CellWithStats,
  Chart,
  ChartBundle,
  DatabaseInfo,
  PaperThemeId,
  Reminder,
  Snapshot,
  UpdateCheckResult,
} from '../shared/types';
import { InsightsView } from './components/InsightsView';
import { MandalaGridView } from './components/MandalaGridView';
import { RemindersView } from './components/RemindersView';
import { SettingsView } from './components/SettingsView';
import { SnapshotsView } from './components/SnapshotsView';
import { TodayView } from './components/TodayView';
import { YouAgentDrawer } from './components/YouAgentDrawer';
import { applyThemeToDocument, getThemeById, PAPER_THEMES } from './themes';
import { IS_MAC, MOD_KEY } from './utils/platform';

type TabId = 'grid' | 'today' | 'reminders' | 'insights' | 'snapshots' | 'settings';

export function App() {
  const [tab, setTab] = useState<TabId>('grid');
  const [dbInfo, setDbInfo] = useState<DatabaseInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    theme: 'washi-cream',
    paperGrain: 42,
    decayDays: 5,
    notificationsEnabled: true,
    keepInTray: true,
    aiProvider: 'openai',
    aiEndpoint: 'https://api.openai.com/v1',
    aiApiKey: '',
    aiModel: 'gpt-4o-mini',
    voiceEngine: 'auto',
    voiceEndpoint: '',
    voiceApiKey: '',
    voiceModel: 'whisper-1',
    voiceAutoSend: true,
    fontScale: 'comfortable',
    activeChartId: null,
    picturesDir: '',
    mcpEnabled: true,
    mcpPort: 47821,
  });
  const [charts, setCharts] = useState<Chart[]>([]);
  const [activeChartId, setActiveChartId] = useState<number | null>(null);
  const [bundle, setBundle] = useState<ChartBundle | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [selectedCellId, setSelectedCellId] = useState<number | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
  const [agentOpen, setAgentOpen] = useState<boolean>(false);
  const [selectedDate, setSelectedDate] = useState<string>(formatDateISO());

  // New Sheet modal (clean blank sheet — zero mock templates)
  const [showNewChartModal, setShowNewChartModal] = useState(false);
  const [newChartTitle, setNewChartTitle] = useState('');
  const [appVersion, setAppVersion] = useState('1.4.0');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  // Toast feedback (with optional action button like "Show in Finder")
  const [toast, setToast] = useState<{
    msg: string;
    tone: 'info' | 'success' | 'error';
    action?: { label: string; onClick: () => void };
  } | null>(null);

  const notifyToast = useCallback(
    (
      msg: string,
      tone: 'info' | 'success' | 'error' = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      setToast({ msg, tone, action });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 6000 : 3600);
    return () => clearTimeout(t);
  }, [toast]);

  const activeTheme = getThemeById(settings.theme);

  useEffect(() => {
    applyThemeToDocument(activeTheme, settings.paperGrain);
  }, [activeTheme, settings.paperGrain]);

  const loadChartDetails = useCallback(
    async (chartId: number, refDate: string) => {
      const [nextBundle, nextReminders, nextSnapshots] = await Promise.all([
        window.you.getChartBundle(chartId, refDate),
        window.you.listReminders(chartId),
        window.you.listSnapshots(chartId),
      ]);
      setBundle(nextBundle);
      setReminders(nextReminders);
      setSnapshots(nextSnapshots);
    },
    []
  );

  const refreshAll = useCallback(
    async (preferredChartId?: number, preferLoadedDbSelection = false) => {
      const [info, loadedSettings, chartList] = await Promise.all([
        window.you.getDatabaseInfo(),
        window.you.getSettings(),
        window.you.listCharts(),
      ]);
      setDbInfo(info);
      setSettings(loadedSettings);
      setCharts(chartList);

      const savedChartId = loadedSettings.activeChartId;
      const chosenId =
        preferredChartId && chartList.some((c) => c.id === preferredChartId)
          ? preferredChartId
          : preferLoadedDbSelection && savedChartId && chartList.some((c) => c.id === savedChartId)
          ? savedChartId
          : !preferLoadedDbSelection && activeChartId && chartList.some((c) => c.id === activeChartId)
          ? activeChartId
          : savedChartId && chartList.some((c) => c.id === savedChartId)
          ? savedChartId
          : chartList[0]?.id ?? null;

      setActiveChartId(chosenId);
      if (chosenId !== null) {
        await loadChartDetails(chosenId, selectedDate);
      } else {
        setBundle(null);
      }
    },
    [activeChartId, loadChartDetails, selectedDate]
  );

  useEffect(() => {
    refreshAll();
  }, []);

  useEffect(() => {
    if (activeChartId !== null) {
      loadChartDetails(activeChartId, selectedDate);
    }
  }, [activeChartId, selectedDate, loadChartDetails]);

  // Global Cmd+K shortcut to open YOU Agent
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAgentOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    window.you
      .getAppMeta()
      .then((meta) => {
        if (meta?.version) setAppVersion(meta.version);
      })
      .catch(() => {});
  }, []);

  const handleCheckForUpdates = useCallback(
    async (silent = false) => {
      setCheckingUpdates(true);
      try {
        const res = await window.you.checkForUpdates();
        setUpdateInfo(res);
        if (res.status === 'update-available') {
          notifyToast(`YOU v${res.latestVersion} is available!`, 'info', {
            label: 'Download Update',
            onClick: () => window.you.openExternalUrl(res.downloadUrl || res.releaseUrl),
          });
        } else if (res.status === 'up-to-date' && !silent) {
          notifyToast(`You're up to date on YOU v${res.currentVersion}.`, 'success');
        } else if (res.status === 'error' && !silent) {
          notifyToast(res.error || 'Could not check for updates right now.', 'error', {
            label: 'Open Releases',
            onClick: () => window.you.openExternalUrl(res.releaseUrl),
          });
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [notifyToast]
  );

  // Listen to Electron Main events (double-clicked .mmb, notification clicks, missed wake reminders, updates)
  useEffect(() => {
    const offDb = window.you.onDatabaseSwitched((info) => {
      setDbInfo(info);
      setSelectedCellId(null);
      refreshAll(undefined, true);
      notifyToast(`Loaded ${info.fileName} (all data & theme restored)`, 'success');
    });
    const offNotif = window.you.onNotificationClicked((ev) => {
      if (ev.kind === 'evening_journal' || ev.kind === 'morning_sheet') {
        setTab('today');
      } else if (ev.cellId) {
        setSelectedCellId(ev.cellId);
        setInspectorOpen(true);
        setTab('grid');
      } else {
        setTab('today');
      }
      notifyToast(`Reminder: ${ev.title}`, 'info');
    });
    const offMissed = window.you.onMissedReminders((items) => {
      if (!items || items.length === 0) return;
      const summary =
        items.length === 1
          ? `Missed ${items[0].time_hhmm} reminder: ${items[0].title}`
          : `You missed ${items.length} reminders while away (${items
              .slice(0, 2)
              .map((i) => `${i.time_hhmm} ${i.title}`)
              .join(', ')})`;
      notifyToast(summary, 'info', {
        label: 'Open Today',
        onClick: () => setTab('today'),
      });
    });
    const offUpdate = window.you.onUpdateStatus((res) => {
      setUpdateInfo(res);
      if (res.status === 'update-available') {
        notifyToast(`New update available: YOU v${res.latestVersion}`, 'info', {
          label: 'View Update',
          onClick: () => setTab('settings'),
        });
      }
    });
    const offNav = window.you.onNavigateTab((nextTab) => {
      setTab(nextTab as TabId);
    });
    const offExternalUpdate = window.you.onWorkspaceUpdated(() => {
      refreshAll(undefined, true);
    });
    return () => {
      offDb();
      offNotif();
      offMissed();
      offUpdate();
      offNav();
      offExternalUpdate();
    };
  }, [refreshAll, notifyToast]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const updated = await window.you.updateSettings(patch);
    setSettings(updated);
    if (patch.decayDays !== undefined && activeChartId !== null) {
      await loadChartDetails(activeChartId, selectedDate);
    }
  };

  const handleUpdateCell = async (
    cellId: number,
    patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string }
  ) => {
    await window.you.updateCell(cellId, patch);
    if (activeChartId !== null) {
      await loadChartDetails(activeChartId, selectedDate);
    }
  };

  const handleBulkColorBlock = async (blockX: number, blockY: number, colorHex: string) => {
    if (activeChartId === null) return;
    await window.you.bulkColorBlock(activeChartId, blockX, blockY, colorHex);
    await loadChartDetails(activeChartId, selectedDate);
  };

  const handleToggleHabit = async (cellId: number, dateISO: string = selectedDate) => {
    await window.you.toggleHabitLog(cellId, dateISO);
    if (activeChartId !== null) {
      await loadChartDetails(activeChartId, selectedDate);
    }
    const info = await window.you.getDatabaseInfo();
    setDbInfo(info);
  };

  const handleUpdateHabitNotes = async (cellId: number, dateISO: string, notes: string) => {
    await window.you.updateHabitLogNotes(cellId, dateISO, notes);
    if (activeChartId !== null) {
      await loadChartDetails(activeChartId, selectedDate);
    }
  };

  const handleCreateChart = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await window.you.createChart({
      title: newChartTitle.trim() || 'My Harada Sheet',
      year: new Date().getFullYear(),
    });
    setShowNewChartModal(false);
    setNewChartTitle('');
    setSelectedCellId(null);
    await refreshAll(created.id);
    setTab('grid');
    notifyToast(`Created blank sheet "${created.title}".`, 'success');
  };

  const handleDeleteChart = async (chartId: number) => {
    try {
      await window.you.deleteChart(chartId);
      setSelectedCellId(null);
      await refreshAll();
      notifyToast('Sheet deleted.', 'info');
    } catch (err: any) {
      notifyToast(err?.message || 'Cannot delete last sheet.', 'error');
    }
  };

  const handleQuickBackup = async () => {
    const res = await window.you.exportBackupDialog();
    if (!res.canceled) {
      if (res.error) notifyToast(res.error, 'error');
      else notifyToast('Backup .mmb saved (includes all sheets, habits & theme)!', 'success');
    }
  };

  const handleQuickOpenDb = async () => {
    const res = await window.you.openDatabaseDialog();
    if (!res.canceled) {
      if (res.error) notifyToast(res.error, 'error');
      else await refreshAll(undefined, true);
    }
  };

  const handleCreateQuickReminder = async (cell: CellWithStats, timeHHMM: string) => {
    if (!activeChartId) return;
    await window.you.createReminder({
      chart_id: activeChartId,
      cell_id: cell.id,
      title: cell.text || 'Habit Reminder',
      body: `Pillar: ${cell.pillar_name}`,
      time_hhmm: timeHHMM,
      days: [...ALL_DAYS],
      enabled: true,
      sound: true,
      kind: 'habit',
    });
    const list = await window.you.listReminders(activeChartId);
    setReminders(list);
    notifyToast(`Daily reminder set for ${timeHHMM}.`, 'success');
  };

  const focusedTodayCount = bundle
    ? bundle.cells.filter((c) => c.type === 'action' && c.is_active_focus === 1 && c.completed_today).length
    : 0;
  const focusedTotalCount = bundle
    ? bundle.cells.filter((c) => c.type === 'action' && c.is_active_focus === 1 && c.text.trim()).length
    : 0;
  const enabledRemindersCount = reminders.filter((r) => r.enabled).length;

  return (
    <div className="relative flex h-screen w-screen overflow-hidden" style={{ backgroundColor: 'var(--desk-bg)' }}>
      {/* Subtle Cotton Paper Grain Layer */}
      <div className="paper-grain-layer" aria-hidden="true" />

      {/* LEFT PAPER FOLIO SIDEBAR (Hidden in Full Screen Mandala mode) */}
      {!(isFullScreen && tab === 'grid') && (
      <aside
        className="no-print flex h-full w-[236px] shrink-0 flex-col border-r select-none"
        style={{
          backgroundColor: 'var(--sidebar-bg)',
          borderColor: 'var(--rule-hairline)',
        }}
      >
        {/* macOS Traffic Lights Clearance (macOS only) + Brand Header */}
        <div className={`titlebar-drag px-4 pb-4 ${IS_MAC ? 'pt-9' : 'pt-4'}`}>
          <div className="titlebar-no-drag flex items-center gap-2.5">
            <img
              src="./you-icon.png"
              alt="YOU"
              className="h-9 w-9 rounded-lg shadow-sm"
            />
            <div>
              <div
                className="font-serif text-lg font-bold leading-none tracking-[0.14em]"
                style={{ color: 'var(--ink)' }}
              >
                YOU
              </div>
              <div className="mt-1 text-[10px] tracking-wide" style={{ color: 'var(--ink-muted)' }}>
                Arrange your life
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-0.5 px-2.5">
          {/* Prominent YOU Agent + Voice Control Button */}
          <button
            onClick={() => setAgentOpen((v) => !v)}
            className="mb-2 flex w-full items-center justify-between rounded-md border px-3 py-2 text-xs font-semibold transition hover:opacity-90"
            style={{
              backgroundColor: agentOpen ? 'var(--accent)' : 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: agentOpen ? 'var(--accent-text)' : 'var(--accent)',
            }}
          >
            <span className="flex items-center gap-2">
              <Sparkles size={14} />
              YOU Agent
            </span>
            <span className="flex items-center gap-1 font-mono text-[10px]">
              <Mic size={11} />
              {MOD_KEY}K
            </span>
          </button>
          {[
            { id: 'grid' as const, label: 'Mandala Sheet', icon: Grid3X3, badge: null },
            {
              id: 'today' as const,
              label: 'Today & Journal',
              icon: CheckSquare,
              badge: focusedTotalCount > 0 ? `${focusedTodayCount}/${focusedTotalCount}` : null,
            },
            {
              id: 'reminders' as const,
              label: 'Reminders',
              icon: Bell,
              badge: enabledRemindersCount > 0 ? String(enabledRemindersCount) : null,
            },
            { id: 'insights' as const, label: '365-Day Insights', icon: BarChart3, badge: null },
            { id: 'snapshots' as const, label: 'Time Travel', icon: History, badge: snapshots.length > 0 ? String(snapshots.length) : null },
            { id: 'settings' as const, label: 'Themes & .mmb', icon: Settings, badge: null },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-medium transition"
                style={{
                  backgroundColor: active ? 'var(--paper-elevated)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06), inset 0 0 0 1px var(--rule-hairline)' : 'none',
                }}
              >
                <span className="flex items-center gap-2.5">
                  <Icon size={15} />
                  {item.label}
                </span>
                {item.badge && (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--paper-muted)',
                      color: active ? 'var(--accent)' : 'var(--ink-muted)',
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sheets inside current .mmb */}
        <div className="mt-5 flex min-h-0 flex-1 flex-col border-t px-3 pt-4" style={{ borderColor: 'var(--rule-hairline)' }}>
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--ink-muted)' }}>
              Sheets in .mmb
            </span>
            <button
              onClick={() => setShowNewChartModal(true)}
              className="rounded p-1 transition hover:opacity-80"
              style={{ color: 'var(--accent)' }}
              title="New 9×9 Sheet"
            >
              <Plus size={13} />
            </button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
            {charts.map((c) => {
              const active = c.id === activeChartId;
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    setActiveChartId(c.id);
                    setSelectedCellId(null);
                    handleUpdateSettings({ activeChartId: c.id });
                  }}
                  className="group flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--ink-secondary)',
                  }}
                >
                  <span className="truncate font-serif font-medium">{c.title}</span>
                  {charts.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteChart(c.id);
                      }}
                      className="opacity-0 transition group-hover:opacity-75 hover:!opacity-100"
                      title="Delete sheet"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Quick Paper Theme Swatches + .mmb Backup Footer */}
        <div className="border-t p-3 space-y-3" style={{ borderColor: 'var(--rule-hairline)' }}>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              <span>Paper Stock</span>
              <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                {activeTheme.name}
              </span>
            </div>
            <div className="flex items-center justify-between gap-1">
              {PAPER_THEMES.map((t) => {
                const selected = settings.theme === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => handleUpdateSettings({ theme: t.id as PaperThemeId })}
                    title={t.name}
                    className="relative h-6 w-6 rounded-full border transition hover:scale-110"
                    style={{
                      backgroundColor: t.swatchPaper,
                      borderColor: selected ? 'var(--accent)' : 'rgba(128,128,128,0.4)',
                      boxShadow: selected ? '0 0 0 2px var(--accent)' : undefined,
                    }}
                  >
                    <span
                      className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full"
                      style={{ backgroundColor: t.swatchAccent }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="rounded-md border p-2.5"
            style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
          >
            <div
              className="flex items-center gap-1.5 text-[11px] font-mono truncate"
              style={{ color: 'var(--ink)' }}
              title={dbInfo?.filePath ?? ''}
            >
              <Database size={12} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="truncate">{dbInfo?.fileName ?? 'you-life.mmb'}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button
                onClick={handleQuickOpenDb}
                className="flex items-center justify-center gap-1 rounded border py-1.5 text-[10px] font-semibold transition hover:opacity-85"
                style={{
                  backgroundColor: 'var(--paper-elevated)',
                  borderColor: 'var(--rule-hairline)',
                  color: 'var(--ink)',
                }}
                title="Load any .mmb file from a folder or flash drive"
              >
                <FolderOpen size={11} />
                Load .mmb
              </button>
              <button
                onClick={handleQuickBackup}
                className="flex items-center justify-center gap-1 rounded py-1.5 text-[10px] font-semibold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                title="Save a clean single-file .mmb backup"
              >
                <Download size={11} />
                Backup
              </button>
            </div>
          </div>

          {/* Quiet Version & Check for Updates Button */}
          <button
            type="button"
            onClick={() => {
              if (updateInfo?.status === 'update-available') {
                setTab('settings');
              } else {
                handleCheckForUpdates(false);
              }
            }}
            disabled={checkingUpdates}
            className="flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-[10px] font-medium transition hover:opacity-85 disabled:opacity-60"
            style={{
              backgroundColor:
                updateInfo?.status === 'update-available' ? 'var(--accent-soft)' : 'var(--paper-bg)',
              borderColor:
                updateInfo?.status === 'update-available' ? 'var(--accent)' : 'var(--rule-hairline)',
              color:
                updateInfo?.status === 'update-available' ? 'var(--accent)' : 'var(--ink-muted)',
            }}
            title="Check GitHub Releases for the latest YOU desktop version"
          >
            <span className="font-mono">v{appVersion}</span>
            <span className="flex items-center gap-1 font-semibold">
              <RefreshCw size={10} className={checkingUpdates ? 'animate-spin' : ''} />
              {checkingUpdates
                ? 'Checking…'
                : updateInfo?.status === 'update-available'
                ? `Update v${updateInfo.latestVersion}`
                : 'Check Updates'}
            </span>
          </button>
        </div>
      </aside>
      )}

      {/* ACTIVE MAIN VIEW */}
      <main className="flex min-w-0 flex-1 overflow-hidden">
        {tab === 'grid' && bundle && (
          <MandalaGridView
            chart={bundle.chart}
            cells={bundle.cells}
            pillarTelemetry={bundle.pillarTelemetry}
            reminders={reminders}
            theme={activeTheme}
            isFullScreen={isFullScreen}
            onToggleFullScreen={(next) => {
              setIsFullScreen((prev) => {
                const target = next !== undefined ? next : !prev;
                if (target) setInspectorOpen(false);
                return target;
              });
            }}
            onChangeTheme={(themeId) => handleUpdateSettings({ theme: themeId })}
            selectedCellId={selectedCellId}
            inspectorOpen={inspectorOpen}
            onSelectCell={(cellId, openInspector = false) => {
              setSelectedCellId(cellId);
              if (cellId === null) {
                setInspectorOpen(false);
              } else if (openInspector) {
                setInspectorOpen(true);
              }
            }}
            onCloseInspector={() => setInspectorOpen(false)}
            onUpdateCell={handleUpdateCell}
            onBulkColorBlock={handleBulkColorBlock}
            onUpdateChartTitle={async (title, subtitle) => {
              await window.you.updateChart(bundle.chart.id, { title, subtitle });
              await refreshAll(bundle.chart.id);
            }}
            onToggleToday={(cellId) => handleToggleHabit(cellId, formatDateISO())}
            onCreateQuickReminder={handleCreateQuickReminder}
            onNavigateReminders={() => setTab('reminders')}
            onOpenAgent={() => setAgentOpen(true)}
            onApplyStarterTemplate={async (templateId) => {
              const res = await window.you.applyStarterTemplate(bundle.chart.id, templateId);
              if (res.ok) {
                await refreshAll(bundle.chart.id);
                notifyToast('Starter blueprint applied! Click any box to customize it.', 'success');
              } else {
                notifyToast(res.error || 'Could not apply blueprint.', 'error');
              }
            }}
            onNotifyToast={notifyToast}
          />
        )}

        {tab === 'today' && bundle && (
          <TodayView
            chart={bundle.chart}
            cells={bundle.cells}
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            onToggleHabit={handleToggleHabit}
            onUpdateHabitNotes={handleUpdateHabitNotes}
            onToggleFocus={(cellId, nextFocus) => handleUpdateCell(cellId, { is_active_focus: nextFocus })}
            onNotifyToast={notifyToast}
          />
        )}

        {tab === 'reminders' && bundle && (
          <RemindersView
            chart={bundle.chart}
            cells={bundle.cells}
            reminders={reminders}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onRefreshReminders={async () => {
              const list = await window.you.listReminders(bundle.chart.id);
              setReminders(list);
              const info = await window.you.getDatabaseInfo();
              setDbInfo(info);
            }}
            onNotifyToast={notifyToast}
          />
        )}

        {tab === 'insights' && bundle && (
          <InsightsView
            chart={bundle.chart}
            cells={bundle.cells}
            pillarTelemetry={bundle.pillarTelemetry}
            onInspectCell={(cellId) => {
              setSelectedCellId(cellId);
              setInspectorOpen(true);
              setIsFullScreen(false);
              setTab('grid');
            }}
          />
        )}

        {tab === 'snapshots' && bundle && (
          <SnapshotsView
            chart={bundle.chart}
            liveCells={bundle.cells}
            snapshots={snapshots}
            onCreateSnapshot={async (label, note) => {
              await window.you.createSnapshot(bundle.chart.id, label, note);
              const snaps = await window.you.listSnapshots(bundle.chart.id);
              setSnapshots(snaps);
              notifyToast(`Saved snapshot "${label}".`, 'success');
            }}
            onDeleteSnapshot={async (id) => {
              await window.you.deleteSnapshot(id);
              const snaps = await window.you.listSnapshots(bundle.chart.id);
              setSnapshots(snaps);
              notifyToast('Snapshot deleted.', 'info');
            }}
            onRestoreSnapshot={async (id) => {
              await window.you.createSnapshot(
                bundle.chart.id,
                `Auto-Backup before restore (${formatDateISO()})`,
                'Safety checkpoint'
              );
              await window.you.restoreSnapshot(id);
              await loadChartDetails(bundle.chart.id, selectedDate);
              notifyToast('Snapshot restored (a safety backup of your previous sheet was saved).', 'success');
            }}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            dbInfo={dbInfo}
            appVersion={appVersion}
            updateInfo={updateInfo}
            checkingUpdates={checkingUpdates}
            onCheckForUpdates={() => handleCheckForUpdates(false)}
            onUpdateSettings={handleUpdateSettings}
            onRefreshAll={() => refreshAll(undefined, true)}
            onNotifyToast={notifyToast}
          />
        )}
      </main>

      {/* NEW SHEET MODAL */}
      {showNewChartModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]">
          <div className="paper-sheet w-full max-w-md rounded-lg p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                New 9×9 Harada Sheet
              </h3>
              <button
                onClick={() => setShowNewChartModal(false)}
                style={{ color: 'var(--ink-muted)' }}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateChart} className="space-y-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Sheet Title
                </label>
                <input
                  autoFocus
                  value={newChartTitle}
                  onChange={(e) => setNewChartTitle(e.target.value)}
                  placeholder="e.g. 2026 Life Blueprint"
                  className="w-full rounded-md border px-3 py-2 text-sm outline-none"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                />
                <p className="mt-1.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Creates a fresh, clean 9×9 paper sheet. You can write directly inside any square or ask <strong>YOU Agent</strong> ({MOD_KEY}K) by voice to build it with you.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewChartModal(false)}
                  className="rounded-md border px-3.5 py-2 text-xs"
                  style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md px-4 py-2 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  Create Sheet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* YOU AGENT SLIDE-OVER DRAWER (100% Workspace Control + Voice Input) */}
      {activeChartId !== null && (
        <YouAgentDrawer
          open={agentOpen}
          activeChartId={activeChartId}
          settings={settings}
          onClose={() => setAgentOpen(false)}
          onOpenAiSettings={() => setTab('settings')}
          onUpdateSettings={handleUpdateSettings}
          onNotifyToast={notifyToast}
          onAgentCompleted={async (res) => {
            await refreshAll(res.activeChartId ?? activeChartId, true);
            if (res.navigateTab) {
              setTab(res.navigateTab as TabId);
            }
            if (typeof res.setFullScreen === 'boolean') {
              setIsFullScreen(res.setFullScreen);
            }
          }}
        />
      )}

      {/* FLOATING TOP-RIGHT TOAST NOTIFICATION (Never shifts or blocks underlying screen) */}
      {toast && (
        <div
          role="status"
          className="no-print paper-sheet fixed right-4 top-12 z-[9999] flex max-w-[400px] items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg"
          style={{
            backgroundColor: 'var(--paper-elevated)',
            borderColor:
              toast.tone === 'error'
                ? 'var(--accent)'
                : toast.tone === 'success'
                ? 'var(--done-ink)'
                : 'var(--rule-strong)',
            color:
              toast.tone === 'error'
                ? 'var(--accent)'
                : toast.tone === 'success'
                ? 'var(--done-ink)'
                : 'var(--ink)',
          }}
        >
          <div className="min-w-0 flex-1 break-words leading-snug">
            <span>{toast.msg}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  setToast(null);
                }}
                className="ml-2 inline-block rounded border px-2 py-0.5 text-[11px] font-semibold hover:underline"
                style={{
                  borderColor: 'currentColor',
                  backgroundColor: 'var(--paper-bg)',
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="mt-0.5 shrink-0 rounded p-0.5 opacity-60 transition hover:opacity-100"
            title="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
export default App;
