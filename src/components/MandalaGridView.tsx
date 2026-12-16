import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Download,
  Eye,
  FileImage,
  FileText,
  Maximize2,
  Mic,
  Minimize2,
  Palette,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { PILLAR_BLOCKS } from '../../shared/grid';
import { STARTER_TEMPLATES } from '../../shared/templates';
import type { CellWithStats, Chart, PaperThemeId, PillarTelemetry, Reminder } from '../../shared/types';
import { PAPER_THEMES, type PaperTheme } from '../themes';
import { BOX_COLOR_SWATCHES, getReadableInkForHex, isCustomHexColor } from '../utils/cellColors';
import { buildChartSvg, svgToPngDataUrl } from '../utils/exportChart';
import { FILE_MANAGER_NAME, IS_MAC, MOD_KEY } from '../utils/platform';
import { CellInspector } from './CellInspector';

interface MandalaGridViewProps {
  chart: Chart;
  cells: CellWithStats[];
  pillarTelemetry: PillarTelemetry[];
  reminders: Reminder[];
  theme: PaperTheme;
  isFullScreen: boolean;
  onToggleFullScreen: (next?: boolean) => void;
  onChangeTheme: (themeId: PaperThemeId) => void;
  selectedCellId: number | null;
  inspectorOpen: boolean;
  onSelectCell: (cellId: number | null, openInspector?: boolean) => void;
  onCloseInspector: () => void;
  onUpdateCell: (
    cellId: number,
    patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string }
  ) => Promise<void>;
  onBulkColorBlock: (blockX: number, blockY: number, colorHex: string) => Promise<void>;
  onUpdateChartTitle: (title: string, subtitle: string) => Promise<void>;
  onToggleToday: (cellId: number) => Promise<void>;
  onCreateQuickReminder: (cell: CellWithStats, timeHHMM: string) => Promise<void>;
  onNavigateReminders: () => void;
  onOpenAgent: () => void;
  onApplyStarterTemplate: (templateId: string) => Promise<void>;
  onNotifyToast: (
    msg: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onClick: () => void }
  ) => void;
}

interface BrainstormIdeaItem {
  id: string;
  text: string;
  placedSlotNumber?: number;
}

interface BrainstormPadState {
  blockKey: string;
  bx: number;
  by: number;
  pillarName: string;
  ideas: BrainstormIdeaItem[];
  loading: boolean;
  error?: string;
}

export const MandalaGridView: React.FC<MandalaGridViewProps> = ({
  chart,
  cells,
  reminders,
  theme,
  isFullScreen,
  onToggleFullScreen,
  onChangeTheme,
  selectedCellId,
  inspectorOpen,
  onSelectCell,
  onCloseInspector,
  onUpdateCell,
  onBulkColorBlock,
  onUpdateChartTitle,
  onToggleToday,
  onCreateQuickReminder,
  onNavigateReminders,
  onOpenAgent,
  onApplyStarterTemplate,
  onNotifyToast,
}) => {
  const [focusMode, setFocusMode] = useState(false);
  const [dismissedQuickStart, setDismissedQuickStart] = useState(false);
  const [applyingTemplateId, setApplyingTemplateId] = useState<string | null>(null);
  const [zoomedBlock, setZoomedBlock] = useState<{ bx: number; by: number } | null>(null);
  const [editingCellId, setEditingCellId] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [colorPickerState, setColorPickerState] = useState<{
    cell: CellWithStats;
    x: number;
    y: number;
  } | null>(null);
  const [savingPicture, setSavingPicture] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [brainstorming, setBrainstorming] = useState(false);
  const [brainstormPad, setBrainstormPad] = useState<BrainstormPadState | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(chart.title);
  const [subtitleDraft, setSubtitleDraft] = useState(chart.subtitle);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const colorPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTitleDraft(chart.title);
    setSubtitleDraft(chart.subtitle);
  }, [chart.id, chart.title, chart.subtitle]);

  useEffect(() => {
    if (!zoomedBlock) {
      setBrainstormPad(null);
      return;
    }
    const key = `${zoomedBlock.bx},${zoomedBlock.by}`;
    setBrainstormPad((prev) => (prev && prev.blockKey === key ? prev : null));
  }, [zoomedBlock, chart.id]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
      if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
        setColorPickerState(null);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const cellMap = useMemo(() => {
    const map = new Map<string, CellWithStats>();
    for (const c of cells) {
      map.set(`${c.grid_x},${c.grid_y}`, c);
    }
    return map;
  }, [cells]);

  const selectedCell = useMemo(
    () => cells.find((c) => c.id === selectedCellId) ?? null,
    [cells, selectedCellId]
  );

  const stats = useMemo(() => {
    const actionCells = cells.filter((c) => c.type === 'action');
    const focused = actionCells.filter((c) => c.is_active_focus === 1);
    const doneToday = focused.filter((c) => c.completed_today).length;
    const decaying = actionCells.filter((c) => c.is_decaying).length;
    const filled = actionCells.filter((c) => c.text.trim().length > 0).length;
    return { focusedCount: focused.length, doneToday, decaying, filled };
  }, [cells]);

  const startInlineEdit = (cell: CellWithStats) => {
    onSelectCell(cell.id, false);
    setEditingCellId(cell.id);
    setEditingDraft(cell.text);
  };

  const commitInlineEdit = async (cell: CellWithStats, keepSelection = true) => {
    const draftToSave = editingDraft;
    setEditingCellId((curr) => (curr === cell.id ? null : curr));
    if (!keepSelection) {
      onSelectCell(null, false);
    }
    if (draftToSave !== cell.text) {
      await onUpdateCell(cell.id, { text: draftToSave });
    }
  };

  const moveAndEditAdjacent = async (cell: CellWithStats, dx: number, dy: number) => {
    const draftToSave = editingDraft;
    if (draftToSave !== cell.text) {
      await onUpdateCell(cell.id, { text: draftToSave });
    }
    let nx = cell.grid_x + dx;
    let ny = cell.grid_y + dy;
    if (nx > 8) {
      nx = 0;
      ny = (ny + 1) % 9;
    } else if (nx < 0) {
      nx = 8;
      ny = (ny + 8) % 9;
    }
    nx = Math.max(0, Math.min(8, nx));
    ny = Math.max(0, Math.min(8, ny));
    const next = cellMap.get(`${nx},${ny}`);
    if (next) {
      startInlineEdit(next);
    }
  };

  // Global keyboard shortcuts (Escape, F for Full Screen, Arrow keys when not editing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const inInput =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onToggleFullScreen();
        return;
      }

      if (e.key === 'Escape') {
        if (colorPickerState) {
          setColorPickerState(null);
          return;
        }
        if (editingCellId !== null) {
          setEditingCellId(null);
          return;
        }
        if (inspectorOpen) {
          onCloseInspector();
          return;
        }
        if (brainstormPad) {
          setBrainstormPad(null);
          return;
        }
        if (zoomedBlock) {
          setZoomedBlock(null);
          return;
        }
        if (isFullScreen) {
          onToggleFullScreen(false);
          return;
        }
        onSelectCell(null, false);
        return;
      }

      if (inInput) return;

      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        onToggleFullScreen();
        return;
      }

      if (!selectedCell) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        startInlineEdit(selectedCell);
        return;
      }

      if (e.key === ' ' && selectedCell.type === 'action') {
        e.preventDefault();
        onToggleToday(selectedCell.id);
        return;
      }

      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowRight') dx = 1;
      if (e.key === 'ArrowLeft') dx = -1;
      if (e.key === 'ArrowDown') dy = 1;
      if (e.key === 'ArrowUp') dy = -1;
      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        const nx = Math.max(0, Math.min(8, selectedCell.grid_x + dx));
        const ny = Math.max(0, Math.min(8, selectedCell.grid_y + dy));
        const next = cellMap.get(`${nx},${ny}`);
        if (next) onSelectCell(next.id, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedCell,
    colorPickerState,
    editingCellId,
    inspectorOpen,
    brainstormPad,
    zoomedBlock,
    isFullScreen,
    cellMap,
    onSelectCell,
    onCloseInspector,
    onToggleFullScreen,
    onToggleToday,
  ]);

  const handleSavePictureToFolder = async () => {
    setSavingPicture(true);
    try {
      const svg = buildChartSvg(chart, cells, theme);
      const dataUrl = await svgToPngDataUrl(svg, 1.5);
      const res = await window.you.savePictureToFolder(dataUrl, chart.title);
      if (res.ok && res.filePath) {
        const fileName = res.filePath.split(/[\\/]/).pop() || 'picture.png';
        onNotifyToast(`Picture saved to Pictures folder (${fileName})`, 'success', {
          label: `Show in ${FILE_MANAGER_NAME}`,
          onClick: () => window.you.revealPathInFinder(res.filePath!),
        });
      } else {
        onNotifyToast(res.error || 'Could not save picture.', 'error');
      }
    } catch (err: any) {
      onNotifyToast(err?.message || 'Picture capture failed.', 'error');
    } finally {
      setSavingPicture(false);
    }
  };

  const openColorPickerForCell = (cell: CellWithStats, e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const popoverW = 248;
    const popoverH = 260;
    const x = Math.max(12, Math.min(window.innerWidth - popoverW - 12, rect.left - popoverW + 24));
    const y = Math.max(12, Math.min(window.innerHeight - popoverH - 12, rect.bottom + 6));
    setColorPickerState({ cell, x, y });
  };

  const handleExportSvg = async () => {
    setShowExportMenu(false);
    const svg = buildChartSvg(chart, cells, theme);
    const slug = chart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'you-chart';
    const res = await window.you.exportSvgFile(svg, `${slug}.svg`);
    if (!res.canceled) {
      if (res.error) onNotifyToast(res.error, 'error');
      else onNotifyToast('Saved crisp SVG vector print.', 'success');
    }
  };

  const handleExportPng = async () => {
    setShowExportMenu(false);
    try {
      const svg = buildChartSvg(chart, cells, theme);
      const dataUrl = await svgToPngDataUrl(svg, 1.5);
      const slug = chart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'you-chart';
      const res = await window.you.exportPngFile(dataUrl, `${slug}-wallpaper.png`);
      if (!res.canceled) {
        if (res.error) onNotifyToast(res.error, 'error');
        else onNotifyToast('Saved high-res PNG wallpaper.', 'success');
      }
    } catch (err: any) {
      onNotifyToast(err?.message || 'PNG export failed', 'error');
    }
  };

  const handleExportPdf = async () => {
    setShowExportMenu(false);
    if (zoomedBlock) setZoomedBlock(null);
    setTimeout(async () => {
      const slug = chart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'you-chart';
      const res = await window.you.exportPdfFile(`${slug}-wall-print.pdf`);
      if (!res.canceled) {
        if (res.error) onNotifyToast(res.error, 'error');
        else onNotifyToast('Saved A4 printable PDF.', 'success');
      }
    }, 120);
  };

  // The 8 outer action slots for the currently zoomed pillar (in reading order 1..8)
  const zoomedActionSlots = useMemo(() => {
    if (!zoomedBlock || (zoomedBlock.bx === 1 && zoomedBlock.by === 1)) return [];
    const slots: Array<{ slotNumber: number; cell: CellWithStats }> = [];
    let num = 1;
    for (let ly = 0; ly < 3; ly++) {
      for (let lx = 0; lx < 3; lx++) {
        if (lx === 1 && ly === 1) continue;
        const cell = cellMap.get(`${zoomedBlock.bx * 3 + lx},${zoomedBlock.by * 3 + ly}`);
        if (cell) {
          slots.push({ slotNumber: num, cell });
        }
        num++;
      }
    }
    return slots;
  }, [zoomedBlock, cellMap]);

  const emptyZoomedSlots = useMemo(
    () => zoomedActionSlots.filter((s) => !s.cell.text.trim()),
    [zoomedActionSlots]
  );

  const handleBrainstormZoomedPillar = async () => {
    if (!zoomedBlock || (zoomedBlock.bx === 1 && zoomedBlock.by === 1)) return;
    const bx = zoomedBlock.bx;
    const by = zoomedBlock.by;
    const blockKey = `${bx},${by}`;
    const coreCell = cellMap.get('4,4');
    const centerCell = cellMap.get(`${bx * 3 + 1},${by * 3 + 1}`);
    const pillarName = centerCell?.text.trim() || 'Life Pillar';
    const existing: string[] = [];
    for (let ly = 0; ly < 3; ly++) {
      for (let lx = 0; lx < 3; lx++) {
        if (lx === 1 && ly === 1) continue;
        const c = cellMap.get(`${bx * 3 + lx},${by * 3 + ly}`);
        if (c?.text.trim()) existing.push(c.text.trim());
      }
    }
    setBrainstorming(true);
    setBrainstormPad({
      blockKey,
      bx,
      by,
      pillarName,
      ideas: [],
      loading: true,
    });
    try {
      const res = await window.you.brainstormPillarActions({
        goal: coreCell?.text || chart.title,
        pillar: pillarName,
        existingActions: existing,
      });
      if (res.ok && res.actions && res.actions.length > 0) {
        const stamp = Date.now();
        setBrainstormPad({
          blockKey,
          bx,
          by,
          pillarName,
          ideas: res.actions.map((text, idx) => ({
            id: `${stamp}-${idx}`,
            text,
          })),
          loading: false,
        });
        onNotifyToast(
          `Brainstormed ${res.actions.length} ideas on the separate pad — your grid boxes were not changed.`,
          'success'
        );
      } else {
        const errMsg = res.error || 'AI could not generate habit ideas. Please try again.';
        setBrainstormPad({
          blockKey,
          bx,
          by,
          pillarName,
          ideas: [],
          loading: false,
          error: errMsg,
        });
        onNotifyToast(errMsg, 'error');
      }
    } finally {
      setBrainstorming(false);
    }
  };

  const handlePlaceIdeaInNextEmpty = async (idea: BrainstormIdeaItem) => {
    const nextEmpty = emptyZoomedSlots[0];
    if (!nextEmpty) {
      onNotifyToast('All 8 boxes in this pillar are already filled. Use "Replace box…" to swap a specific box.', 'info');
      return;
    }
    await onUpdateCell(nextEmpty.cell.id, { text: idea.text });
    setBrainstormPad((prev) =>
      prev
        ? {
            ...prev,
            ideas: prev.ideas.map((it) =>
              it.id === idea.id ? { ...it, placedSlotNumber: nextEmpty.slotNumber } : it
            ),
          }
        : null
    );
  };

  const handlePlaceIdeaInSpecificSlot = async (idea: BrainstormIdeaItem, slotNumber: number) => {
    const target = zoomedActionSlots.find((s) => s.slotNumber === slotNumber);
    if (!target) return;
    await onUpdateCell(target.cell.id, { text: idea.text });
    setBrainstormPad((prev) =>
      prev
        ? {
            ...prev,
            ideas: prev.ideas.map((it) =>
              it.id === idea.id ? { ...it, placedSlotNumber: slotNumber } : it
            ),
          }
        : null
    );
  };

  const handleFillEmptyBoxesOnly = async () => {
    if (!brainstormPad || emptyZoomedSlots.length === 0) return;
    const unplaced = brainstormPad.ideas.filter((it) => !it.placedSlotNumber);
    if (unplaced.length === 0) return;

    const count = Math.min(emptyZoomedSlots.length, unplaced.length);
    const placedMap = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const slot = emptyZoomedSlots[i];
      const idea = unplaced[i];
      await onUpdateCell(slot.cell.id, { text: idea.text });
      placedMap.set(idea.id, slot.slotNumber);
    }
    setBrainstormPad((prev) =>
      prev
        ? {
            ...prev,
            ideas: prev.ideas.map((it) =>
              placedMap.has(it.id) ? { ...it, placedSlotNumber: placedMap.get(it.id) } : it
            ),
          }
        : null
    );
    onNotifyToast(
      `Added ${count} ${count === 1 ? 'idea' : 'ideas'} into empty ${count === 1 ? 'box' : 'boxes'} (existing habits untouched).`,
      'success'
    );
  };

  const handleDismissBrainstormIdea = (ideaId: string) => {
    setBrainstormPad((prev) =>
      prev ? { ...prev, ideas: prev.ideas.filter((it) => it.id !== ideaId) } : null
    );
  };

  const getCellStyle = (cell: CellWithStats, isZoomed = false): React.CSSProperties => {
    const tint =
      theme.pillarTints && cell.pillar_index >= 0 ? theme.pillarTints[cell.pillar_index] : null;
    const customHex = isCustomHexColor(cell.color_tag) ? cell.color_tag : null;
    const isEditing = editingCellId === cell.id;
    const isSelected = cell.id === selectedCellId;
    const dimmed = focusMode && cell.type === 'action' && cell.is_active_focus !== 1;

    let bg = 'var(--paper-bg)';
    if (customHex) {
      bg = customHex;
    } else if (cell.type === 'core') {
      bg = 'var(--core-bg)';
    } else if (cell.type === 'pillar_center' || cell.type === 'pillar_outer') {
      bg = tint ? tint.headerBg : 'var(--pillar-bg)';
    } else if (cell.completed_today && !dimmed) {
      bg = 'var(--done-bg)';
    } else if (tint) {
      bg = tint.cellBg;
    } else if (cell.is_active_focus === 1) {
      bg = 'var(--focus-bg)';
    }

    return {
      backgroundColor: bg,
      opacity: dimmed ? 0.28 : 1,
      boxShadow: isEditing
        ? `inset 0 0 0 2px var(--accent)`
        : isSelected
        ? `inset 0 0 0 1.5px var(--accent)`
        : cell.is_decaying && !dimmed
        ? `inset 0 0 0 1.5px var(--decay-ink)`
        : undefined,
      transition: 'opacity 160ms ease, background-color 160ms ease, box-shadow 120ms ease',
      minHeight: isZoomed ? 148 : undefined,
    };
  };

  const renderCellContent = (cell: CellWithStats, isZoomed = false) => {
    const isEditing = editingCellId === cell.id;
    const isCore = cell.type === 'core';
    const isPillar = cell.type === 'pillar_center' || cell.type === 'pillar_outer';
    const isPastel = Boolean(theme.pillarTints);
    const customHex = isCustomHexColor(cell.color_tag) ? cell.color_tag : null;

    const textColor = customHex
      ? getReadableInkForHex(customHex)
      : isCore
      ? isPastel
        ? 'var(--ink)'
        : 'var(--accent)'
      : cell.type === 'pillar_outer'
      ? isPastel
        ? 'var(--ink)'
        : 'var(--accent)'
      : cell.text.trim()
      ? 'var(--ink)'
      : 'var(--ink-muted)';

    const fontSize = isZoomed
      ? isCore
        ? 22
        : isPillar
        ? 19
        : 15.5
      : isFullScreen
      ? isCore
        ? 14
        : isPillar
        ? 13
        : 11.5
      : isCore
      ? 12.5
      : isPillar
      ? 11.5
      : 10.5;

    return (
      <div
        key={cell.id}
        onClick={() => {
          if (editingCellId !== cell.id) {
            startInlineEdit(cell);
          }
        }}
        style={getCellStyle(cell, isZoomed)}
        className={`group relative flex h-full w-full cursor-text flex-col items-center justify-center overflow-hidden text-center ${
          isZoomed ? 'p-4' : isFullScreen ? 'px-2 py-1.5' : 'p-1.5'
        }`}
      >
        {/* Top-left Quick Check Stamp (action cells) */}
        {cell.type === 'action' && cell.text.trim().length > 0 && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleToday(cell.id);
            }}
            title={cell.completed_today ? 'Completed today (click to undo)' : 'Stamp done today'}
            className={`no-print absolute left-1 top-1 z-20 flex items-center justify-center rounded-full border transition ${
              isZoomed ? 'h-6 w-6' : 'h-4 w-4'
            } ${
              cell.completed_today
                ? 'opacity-100 animate-ink-stamp'
                : isZoomed
                ? 'opacity-45 hover:opacity-100'
                : 'opacity-0 group-hover:opacity-85'
            }`}
            style={{
              borderColor: cell.completed_today ? 'var(--done-ink)' : 'var(--ink-muted)',
              backgroundColor: cell.completed_today ? 'var(--done-ink)' : 'var(--paper-elevated)',
              color: '#fff',
            }}
          >
            {cell.completed_today && <Check size={isZoomed ? 13 : 10} strokeWidth={3} />}
          </button>
        )}

        {/* Top-right Micro Controls: Decay alert, Focus Star toggle, and Details Drawer trigger */}
        <div className="no-print absolute right-1 top-1 z-20 flex items-center gap-0.5">
          {cell.type === 'action' && cell.is_decaying && (
            <span
              title={`Unchecked for ${cell.days_since_last ?? '5+'} days (Blind Spot Radar)`}
              className="flex items-center rounded px-0.5 py-0.5"
              style={{ backgroundColor: 'var(--decay-bg)', color: 'var(--decay-ink)' }}
            >
              <AlertTriangle size={9} />
            </span>
          )}

          {cell.type === 'action' && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                onUpdateCell(cell.id, { is_active_focus: cell.is_active_focus === 1 ? 0 : 1 });
              }}
              title={cell.is_active_focus === 1 ? 'Active Daily Focus (click to unpin)' : 'Pin to Daily Focus'}
              className={`flex h-4 w-4 items-center justify-center rounded transition ${
                cell.is_active_focus === 1
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-75 hover:!opacity-100'
              }`}
              style={{ color: cell.is_active_focus === 1 ? 'var(--accent)' : 'var(--ink-muted)' }}
            >
              {cell.is_active_focus === 1 ? (
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
              ) : (
                <Star size={10} />
              )}
            </button>
          )}

          {/* Box Color Picker trigger — give ANY box a custom color */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openColorPickerForCell(cell, e)}
            title="Choose color for this box"
            className="flex h-4 w-4 items-center justify-center rounded opacity-0 transition group-hover:opacity-80 hover:!opacity-100"
            style={{
              backgroundColor: 'var(--paper-elevated)',
              color: customHex ? customHex : 'var(--ink-secondary)',
            }}
          >
            <Palette size={9} />
          </button>

          {/* Optional Details / Heatmap / Reminder Inspector button — NEVER auto-opens when editing */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              if (editingCellId === cell.id) {
                commitInlineEdit(cell, true);
              }
              onSelectCell(cell.id, true);
            }}
            title="Open habit streak, reminder & notes"
            className="flex h-4 w-4 items-center justify-center rounded opacity-0 transition group-hover:opacity-75 hover:!opacity-100"
            style={{
              backgroundColor: 'var(--paper-elevated)',
              color: 'var(--ink-secondary)',
            }}
          >
            <SlidersHorizontal size={9} />
          </button>
        </div>

        {/* DIRECT IN-BOX CLICK-TO-EDIT TEXTAREA */}
        {isEditing ? (
          <textarea
            autoFocus
            value={editingDraft}
            onChange={(e) => setEditingDraft(e.target.value)}
            onBlur={() => commitInlineEdit(cell, true)}
            onFocus={(e) => {
              const val = e.currentTarget.value;
              e.currentTarget.setSelectionRange(val.length, val.length);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                moveAndEditAdjacent(cell, e.shiftKey ? -1 : 1, 0);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitInlineEdit(cell, true);
                return;
              }
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditingCellId(null);
                return;
              }
            }}
            onClick={(e) => e.stopPropagation()}
            placeholder={isCore ? 'Main goal…' : isPillar ? 'Pillar…' : 'Write habit…'}
            className="h-full w-full resize-none bg-transparent text-center outline-none"
            style={{
              color: textColor,
              fontFamily: isCore || isPillar ? 'Iowan Old Style, Palatino, Georgia, serif' : 'inherit',
              fontSize,
              lineHeight: 1.25,
              fontWeight: isCore || isPillar ? 700 : cell.is_active_focus === 1 ? 600 : 400,
              paddingTop: isZoomed ? 22 : isFullScreen ? 8 : 4,
            }}
          />
        ) : (
          <div
            className={`w-full break-words leading-snug ${
              isCore || isPillar ? 'font-serif font-bold' : ''
            }`}
            style={{
              color: textColor,
              fontSize,
              fontWeight: isCore || isPillar ? 700 : cell.is_active_focus === 1 ? 600 : 400,
            }}
          >
            {cell.text.trim() || (
              <span className="opacity-30 text-[10px]">
                {isZoomed ? 'Click to write…' : '·'}
              </span>
            )}
          </div>
        )}

        {/* Zoomed view footer metadata */}
        {isZoomed && !isEditing && cell.type === 'action' && cell.text.trim() && (
          <div className="mt-2 flex items-center gap-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            {cell.current_streak > 0 && <span>{cell.current_streak}d streak</span>}
            {cell.is_active_focus === 1 && (
              <span className="flex items-center gap-0.5 font-medium" style={{ color: 'var(--accent)' }}>
                <Star size={10} fill="currentColor" /> Focus
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const zoomedTitle = useMemo(() => {
    if (!zoomedBlock) return '';
    if (zoomedBlock.bx === 1 && zoomedBlock.by === 1) return 'Core Goal & 8 Pillars';
    const center = cellMap.get(`${zoomedBlock.bx * 3 + 1},${zoomedBlock.by * 3 + 1}`);
    return center?.text || 'Pillar Block';
  }, [zoomedBlock, cellMap]);

  const renderNineByNineGrid = (edgeToEdge: boolean) => (
    <div
      className={`grid grid-cols-3 border-2 ${edgeToEdge ? 'h-full w-full flex-1' : ''}`}
      style={{
        borderColor: 'var(--rule-strong)',
        backgroundColor: 'var(--rule-strong)',
        gap: 2,
      }}
    >
      {[0, 1, 2].map((by) =>
        [0, 1, 2].map((bx) => {
          const isCenterBlock = bx === 1 && by === 1;
          return (
            <div
              key={`${bx}-${by}`}
              className="group/block relative grid grid-cols-3 grid-rows-3"
              style={{
                backgroundColor: 'var(--rule-hairline)',
                gap: 1,
                aspectRatio: edgeToEdge ? undefined : '1 / 1',
                height: edgeToEdge ? '100%' : undefined,
              }}
            >
              {/* Subtle hover Zoom button at bottom-right of each 3x3 block so it never collides with cell top-right icons */}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingCellId(null);
                  setZoomedBlock({ bx, by });
                }}
                title={isCenterBlock ? 'Zoom to Core 3×3' : 'Zoom into this 3×3 Pillar'}
                className="no-print absolute bottom-1 right-1 z-30 flex h-5 w-5 items-center justify-center rounded border opacity-0 shadow-sm transition group-hover/block:opacity-90 hover:!opacity-100"
                style={{
                  backgroundColor: 'var(--paper-elevated)',
                  borderColor: 'var(--rule-hairline)',
                  color: 'var(--ink-secondary)',
                }}
              >
                <Maximize2 size={10} />
              </button>

              {[0, 1, 2].map((ly) =>
                [0, 1, 2].map((lx) => {
                  const gx = bx * 3 + lx;
                  const gy = by * 3 + ly;
                  const cell = cellMap.get(`${gx},${gy}`);
                  if (!cell) return <div key={`${gx}-${gy}`} />;
                  return renderCellContent(cell, false);
                })
              )}
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Main Desk + Paper Sheet Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Paper Toolbar — ultra-slim & traffic-light padded on macOS Full Screen */}
        <header
          className={`no-print titlebar-drag flex shrink-0 items-center justify-between border-b ${
            isFullScreen ? (IS_MAC ? 'py-2 pl-20 pr-4' : 'py-2 px-4') : 'px-6 py-3'
          }`}
          style={{
            backgroundColor: 'var(--sidebar-bg)',
            borderColor: 'var(--rule-hairline)',
          }}
        >
          <div className="titlebar-no-drag flex items-center gap-3 min-w-0">
            {zoomedBlock ? (
              <button
                onClick={() => setZoomedBlock(null)}
                className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: 'var(--paper-bg)',
                  borderColor: 'var(--rule-hairline)',
                  color: 'var(--ink)',
                }}
              >
                <ArrowLeft size={13} />
                Full 9×9
              </button>
            ) : null}

            {isFullScreen ? (
              <div className="flex items-center gap-3 min-w-0">
                <span className="truncate font-serif text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                  {chart.title}
                </span>
                <span className="hidden sm:inline font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Click any square to type · Tab for next
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                <span className="font-mono">{stats.filled}/64 actions</span>
                <span style={{ color: 'var(--rule-hairline)' }}>|</span>
                <span className="font-mono">
                  {stats.doneToday}/{stats.focusedCount} focus today
                </span>
                {stats.decaying > 0 && (
                  <>
                    <span style={{ color: 'var(--rule-hairline)' }}>|</span>
                    <span
                      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--decay-bg)', color: 'var(--decay-ink)' }}
                    >
                      <AlertTriangle size={11} />
                      {stats.decaying} blind {stats.decaying === 1 ? 'spot' : 'spots'}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="titlebar-no-drag flex items-center gap-2">
            {/* Compact Paper Theme dots visible in Full Screen for instant switching */}
            {isFullScreen && (
              <div className="mr-1 hidden md:flex items-center gap-1">
                {PAPER_THEMES.map((t) => {
                  const active = theme.id === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => onChangeTheme(t.id as PaperThemeId)}
                      title={t.name}
                      className="relative h-5 w-5 rounded-full border transition hover:scale-110"
                      style={{
                        backgroundColor: t.swatchPaper,
                        borderColor: active ? 'var(--accent)' : 'rgba(128,128,128,0.45)',
                        boxShadow: active ? '0 0 0 1.5px var(--accent)' : undefined,
                      }}
                    >
                      <span
                        className="absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: t.swatchAccent }}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Focus Mode Toggle */}
            <button
              onClick={() => setFocusMode((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition"
              style={{
                backgroundColor: focusMode ? 'var(--accent)' : 'var(--paper-bg)',
                borderColor: focusMode ? 'var(--accent)' : 'var(--rule-hairline)',
                color: focusMode ? 'var(--accent-text)' : 'var(--ink)',
              }}
              title="Dim non-focused cells to spotlight your daily priorities"
            >
              <Eye size={13} />
              {focusMode ? 'Focus: ON' : 'Focus'}
            </button>

            {/* Take Picture -> saves real PNG image file OUTSIDE .mmb */}
            <button
              onClick={handleSavePictureToFolder}
              disabled={savingPicture}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--paper-bg)',
                borderColor: 'var(--rule-hairline)',
                color: 'var(--ink)',
              }}
              title="Take a crisp PNG picture of this sheet and save it to your Pictures folder (outside .mmb)"
            >
              <Camera size={13} style={{ color: 'var(--accent)' }} />
              {!isFullScreen && (savingPicture ? 'Saving…' : 'Take Pic')}
            </button>

            {/* Export Menu */}
            <div className="relative" ref={exportMenuRef}>
              <button
                onClick={() => setShowExportMenu((v) => !v)}
                className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: 'var(--paper-bg)',
                  borderColor: 'var(--rule-hairline)',
                  color: 'var(--ink)',
                }}
                title="Export PNG, SVG, or PDF"
              >
                <Download size={13} />
                {!isFullScreen && 'Export'}
              </button>

              {showExportMenu && (
                <div
                  className="paper-sheet absolute right-0 top-9 z-50 w-56 rounded-lg p-1.5"
                  style={{ backgroundColor: 'var(--paper-elevated)' }}
                >
                  <button
                    onClick={handleExportPng}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs transition hover:opacity-80"
                    style={{ color: 'var(--ink)' }}
                  >
                    <FileImage size={14} style={{ color: 'var(--accent)' }} />
                    <div>
                      <div className="font-medium">PNG Wallpaper (2700px)</div>
                      <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                        High-res desktop & sharing
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={handleExportSvg}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs transition hover:opacity-80"
                    style={{ color: 'var(--ink)' }}
                  >
                    <FileText size={14} style={{ color: 'var(--accent)' }} />
                    <div>
                      <div className="font-medium">SVG Vector Sheet</div>
                      <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                        Infinite print resolution
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={handleExportPdf}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs transition hover:opacity-80"
                    style={{ color: 'var(--ink)' }}
                  >
                    <Printer size={14} style={{ color: 'var(--accent)' }} />
                    <div>
                      <div className="font-medium">Printable Wall PDF (A4)</div>
                      <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                        Landscape sheet for your wall
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* YOU Agent + Voice Command trigger */}
            <button
              onClick={onOpenAgent}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
              title={`Open YOU Agent with Voice Control (${MOD_KEY}K)`}
            >
              <Mic size={13} />
              {!isFullScreen && 'YOU Agent'}
            </button>

            {/* FULL SCREEN EDGE-TO-EDGE TOGGLE */}
            <button
              onClick={() => onToggleFullScreen()}
              className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
              style={{
                backgroundColor: isFullScreen ? 'var(--accent)' : 'var(--ink)',
                borderColor: isFullScreen ? 'var(--accent)' : 'var(--ink)',
                color: isFullScreen ? 'var(--accent-text)' : 'var(--paper-bg)',
              }}
              title="Toggle edge-to-edge Full Screen 9×9 board (Shortcut: F)"
            >
              {isFullScreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
            </button>
          </div>
        </header>

        {/* EDGE-TO-EDGE FULL SCREEN MODE (Pic 2 layout!) */}
        {isFullScreen && !zoomedBlock ? (
          <div
            className="flex min-h-0 flex-1 flex-col p-1.5"
            style={{ backgroundColor: 'var(--paper-bg)' }}
          >
            {renderNineByNineGrid(true)}
          </div>
        ) : (
          /* STANDARD PAPER SHEET ON DESK MODE (or Zoomed 3x3 Pillar Card) */
          <div className="flex-1 overflow-auto p-5 md:p-7">
            <div
              className={`print-sheet-wrapper mx-auto ${
                zoomedBlock && brainstormPad ? 'max-w-[1160px]' : 'max-w-[980px]'
              }`}
            >
              <div className="paper-sheet relative rounded-[4px] p-5 md:p-7">
                {/* Architectural Corner Crop Marks */}
                <span
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3 w-3 border-l border-t"
                  style={{ borderColor: 'var(--rule-hairline)' }}
                />
                <span
                  className="pointer-events-none absolute right-2.5 top-2.5 h-3 w-3 border-r border-t"
                  style={{ borderColor: 'var(--rule-hairline)' }}
                />
                <span
                  className="pointer-events-none absolute bottom-2.5 left-2.5 h-3 w-3 border-b border-l"
                  style={{ borderColor: 'var(--rule-hairline)' }}
                />
                <span
                  className="pointer-events-none absolute bottom-2.5 right-2.5 h-3 w-3 border-b border-r"
                  style={{ borderColor: 'var(--rule-hairline)' }}
                />

                {/* Paper Sheet Folio Header */}
                <div
                  className="mb-4 flex items-end justify-between border-b pb-3"
                  style={{ borderColor: 'var(--rule-hairline)' }}
                >
                  <div>
                    {editingTitle ? (
                      <div className="flex flex-col gap-1">
                        <input
                          autoFocus
                          value={titleDraft}
                          onChange={(e) => setTitleDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              setEditingTitle(false);
                              onUpdateChartTitle(titleDraft, subtitleDraft);
                            }
                          }}
                          className="rounded border bg-transparent px-1.5 py-0.5 font-serif text-xl font-semibold outline-none"
                          style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                        />
                        <input
                          value={subtitleDraft}
                          onChange={(e) => setSubtitleDraft(e.target.value)}
                          onBlur={() => {
                            setEditingTitle(false);
                            onUpdateChartTitle(titleDraft, subtitleDraft);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              setEditingTitle(false);
                              onUpdateChartTitle(titleDraft, subtitleDraft);
                            }
                          }}
                          className="rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none"
                          style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink-muted)' }}
                        />
                      </div>
                    ) : (
                      <div
                        onClick={() => setEditingTitle(true)}
                        className="cursor-text"
                        title="Click to rename sheet"
                      >
                        <h1
                          className="font-serif text-2xl font-semibold tracking-tight"
                          style={{ color: 'var(--ink)' }}
                        >
                          {zoomedBlock ? `${chart.title} · ${zoomedTitle}` : chart.title}
                        </h1>
                        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                          {chart.subtitle || 'Harada 9×9 Life Sheet'} · {chart.year} — Click any box to edit directly inside
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <div
                      className="font-serif text-sm font-bold tracking-[0.26em]"
                      style={{ color: 'var(--accent)' }}
                    >
                      YOU
                    </div>
                    <div
                      className="text-[10px] uppercase tracking-[0.16em]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {zoomedBlock ? '3×3 Pillar Focus' : '9×9 Master Sheet'}
                    </div>
                  </div>
                </div>

                {/* 5-Minute Quick Start Strip — shown ONLY on completely blank sheets so new users get value in seconds */}
                {!zoomedBlock && !dismissedQuickStart && stats.filled === 0 && !cells.some((c) => c.type === 'core' && c.text.trim()) && (
                  <div
                    className="no-print mb-4 rounded-md border border-dashed p-3.5"
                    style={{ backgroundColor: 'var(--paper-muted)', borderColor: 'var(--accent)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--accent)' }}>
                          <Sparkles size={11} />
                          5-Minute Quick Start · Blank Sheet
                        </div>
                        <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                          Pick a 1-click editable Harada blueprint to see your 9×9 grid & Today Check Sheet come alive immediately — or click any square to write from scratch.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDismissedQuickStart(true)}
                        className="rounded px-2 py-0.5 text-[11px] transition hover:opacity-80"
                        style={{ color: 'var(--ink-muted)' }}
                        title="Keep blank paper"
                      >
                        Start blank ×
                      </button>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {STARTER_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          disabled={applyingTemplateId !== null}
                          onClick={async () => {
                            setApplyingTemplateId(tpl.id);
                            try {
                              await onApplyStarterTemplate(tpl.id);
                            } finally {
                              setApplyingTemplateId(null);
                            }
                          }}
                          className="rounded-md border px-3 py-1.5 text-left transition hover:opacity-85 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--paper-elevated)',
                            borderColor: 'var(--rule-hairline)',
                          }}
                        >
                          <div className="text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                            {applyingTemplateId === tpl.id ? 'Applying…' : tpl.name}
                          </div>
                          <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                            {tpl.tagline}
                          </div>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={onOpenAgent}
                        className="rounded-md border px-3 py-2 text-xs font-semibold transition hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent)',
                          color: 'var(--accent)',
                        }}
                      >
                        Build Custom With YOU Agent ({MOD_KEY}K)
                      </button>
                    </div>
                  </div>
                )}

                {/* EITHER 9x9 GOD VIEW OR ZOOMED 3x3 PILLAR VIEW */}
                {!zoomedBlock ? (
                  renderNineByNineGrid(false)
                ) : (
                  <div>
                    {/* Pillar Quick Jump Bar */}
                    <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          onClick={() => setZoomedBlock({ bx: 1, by: 1 })}
                          className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition"
                          style={{
                            backgroundColor:
                              zoomedBlock.bx === 1 && zoomedBlock.by === 1
                                ? 'var(--accent)'
                                : 'var(--paper-muted)',
                            borderColor:
                              zoomedBlock.bx === 1 && zoomedBlock.by === 1
                                ? 'var(--accent)'
                                : 'var(--rule-hairline)',
                            color:
                              zoomedBlock.bx === 1 && zoomedBlock.by === 1
                                ? 'var(--accent-text)'
                                : 'var(--ink-secondary)',
                          }}
                        >
                          Center Goal
                        </button>
                        {PILLAR_BLOCKS.map((pb) => {
                          const center = cellMap.get(`${pb.outerCenterX},${pb.outerCenterY}`);
                          const active = zoomedBlock.bx === pb.blockX && zoomedBlock.by === pb.blockY;
                          return (
                            <button
                              key={pb.pillarIndex}
                              onClick={() => setZoomedBlock({ bx: pb.blockX, by: pb.blockY })}
                              className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition"
                              style={{
                                backgroundColor: active ? 'var(--accent)' : 'var(--paper-muted)',
                                borderColor: active ? 'var(--accent)' : 'var(--rule-hairline)',
                                color: active ? 'var(--accent-text)' : 'var(--ink-secondary)',
                              }}
                            >
                              {center?.text || `Pillar ${pb.pillarIndex + 1}`}
                            </button>
                          );
                        })}
                      </div>

                      {!(zoomedBlock.bx === 1 && zoomedBlock.by === 1) && (
                        <button
                          onClick={handleBrainstormZoomedPillar}
                          disabled={brainstorming}
                          title="Draft 8 habit ideas on a separate scratchpad — never overwrites your boxes"
                          className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition hover:opacity-85 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent)',
                          }}
                        >
                          <Sparkles size={13} />
                          {brainstorming ? 'Brainstorming…' : 'AI: Brainstorm Ideas'}
                        </button>
                      )}
                    </div>

                    {/* Spacious 3x3 Grid + Optional Separate Brainstorm Scratchpad */}
                    <div
                      className={
                        brainstormPad
                          ? 'grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]'
                          : ''
                      }
                    >
                      <div
                        className={`grid grid-cols-3 border-2 ${
                          brainstormPad ? 'w-full' : 'mx-auto max-w-[700px]'
                        }`}
                        style={{
                          borderColor: 'var(--rule-strong)',
                          backgroundColor: 'var(--rule-hairline)',
                          gap: 1.5,
                        }}
                      >
                        {[0, 1, 2].map((ly) =>
                          [0, 1, 2].map((lx) => {
                            const gx = zoomedBlock.bx * 3 + lx;
                            const gy = zoomedBlock.by * 3 + ly;
                            const cell = cellMap.get(`${gx},${gy}`);
                            if (!cell) return <div key={`${gx}-${gy}`} />;
                            return renderCellContent(cell, true);
                          })
                        )}
                      </div>

                      {/* SEPARATE BRAINSTORM SCRATCHPAD — never auto-overwrites cells */}
                      {brainstormPad && (
                        <aside
                          className="no-print flex flex-col rounded-lg border border-dashed p-4"
                          style={{
                            backgroundColor: 'var(--paper-muted)',
                            borderColor: 'var(--accent)',
                          }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <Sparkles size={12} style={{ color: 'var(--accent)' }} />
                                <span
                                  className="text-[10px] font-semibold uppercase tracking-[0.14em]"
                                  style={{ color: 'var(--accent)' }}
                                >
                                  Brainstorm Pad
                                </span>
                              </div>
                              <h3
                                className="mt-0.5 truncate font-serif text-base font-semibold"
                                style={{ color: 'var(--ink)' }}
                              >
                                {brainstormPad.pillarName}
                              </h3>
                              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                                Separate scratchpad — pick ideas to add; existing boxes stay safe.
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={handleBrainstormZoomedPillar}
                                disabled={brainstorming}
                                title="Generate a fresh batch of ideas"
                                className="flex h-7 w-7 items-center justify-center rounded border transition hover:opacity-80 disabled:opacity-40"
                                style={{
                                  backgroundColor: 'var(--paper-elevated)',
                                  borderColor: 'var(--rule-hairline)',
                                  color: 'var(--ink-secondary)',
                                }}
                              >
                                <RefreshCw size={12} className={brainstorming ? 'animate-spin' : ''} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setBrainstormPad(null)}
                                title="Close Brainstorm Pad"
                                className="flex h-7 w-7 items-center justify-center rounded border transition hover:opacity-80"
                                style={{
                                  backgroundColor: 'var(--paper-elevated)',
                                  borderColor: 'var(--rule-hairline)',
                                  color: 'var(--ink-secondary)',
                                }}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          </div>

                          {/* Open slots status & safe "Fill Empty Only" action */}
                          {!brainstormPad.loading && !brainstormPad.error && brainstormPad.ideas.length > 0 && (
                            <div
                              className="mt-3 flex items-center justify-between gap-2 border-y py-2"
                              style={{ borderColor: 'var(--rule-hairline)' }}
                            >
                              <span className="font-mono text-[11px]" style={{ color: 'var(--ink-secondary)' }}>
                                {emptyZoomedSlots.length}/8 boxes open
                              </span>
                              <button
                                type="button"
                                onClick={handleFillEmptyBoxesOnly}
                                disabled={
                                  emptyZoomedSlots.length === 0 ||
                                  brainstormPad.ideas.every((it) => Boolean(it.placedSlotNumber))
                                }
                                className="rounded px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-90 disabled:opacity-40"
                                style={{
                                  backgroundColor: 'var(--accent)',
                                  color: 'var(--accent-text)',
                                }}
                                title={
                                  emptyZoomedSlots.length === 0
                                    ? 'No empty boxes left — existing habits are protected'
                                    : 'Fill only blank boxes; never overwrites existing habits'
                                }
                              >
                                Fill Empty Boxes Only
                              </button>
                            </div>
                          )}

                          {/* Body: Loading, Error, or Idea Cards */}
                          <div className="mt-3 flex flex-col gap-2">
                            {brainstormPad.loading ? (
                              <div
                                className="rounded-md border p-4 text-center text-xs"
                                style={{
                                  backgroundColor: 'var(--paper-elevated)',
                                  borderColor: 'var(--rule-hairline)',
                                  color: 'var(--ink-secondary)',
                                }}
                              >
                                <Sparkles
                                  size={16}
                                  className="mx-auto mb-2 animate-pulse"
                                  style={{ color: 'var(--accent)' }}
                                />
                                Drafting 8 habit ideas on scratch paper…
                                <div className="mt-1 text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                                  Nothing on your sheet will be overwritten.
                                </div>
                              </div>
                            ) : brainstormPad.error ? (
                              <div
                                className="rounded-md border p-3 text-xs"
                                style={{
                                  backgroundColor: 'var(--paper-elevated)',
                                  borderColor: 'var(--decay-ink)',
                                  color: 'var(--ink)',
                                }}
                              >
                                <div className="font-medium" style={{ color: 'var(--decay-ink)' }}>
                                  Could not draft ideas
                                </div>
                                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                                  {brainstormPad.error}
                                </p>
                                <button
                                  type="button"
                                  onClick={handleBrainstormZoomedPillar}
                                  className="mt-2.5 rounded border px-2.5 py-1 text-[11px] font-medium transition hover:opacity-85"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    borderColor: 'var(--accent)',
                                    color: 'var(--accent)',
                                  }}
                                >
                                  Try Again
                                </button>
                              </div>
                            ) : brainstormPad.ideas.length === 0 ? (
                              <div
                                className="rounded-md border p-4 text-center text-xs"
                                style={{
                                  backgroundColor: 'var(--paper-elevated)',
                                  borderColor: 'var(--rule-hairline)',
                                  color: 'var(--ink-muted)',
                                }}
                              >
                                All ideas cleared. Click Regenerate for fresh suggestions.
                              </div>
                            ) : (
                              brainstormPad.ideas.map((idea, index) => (
                                <div
                                  key={idea.id}
                                  className="rounded-md border p-2.5 transition"
                                  style={{
                                    backgroundColor: 'var(--paper-elevated)',
                                    borderColor: idea.placedSlotNumber
                                      ? 'var(--done-ink)'
                                      : 'var(--rule-hairline)',
                                    opacity: idea.placedSlotNumber ? 0.72 : 1,
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                      <span
                                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold"
                                        style={{
                                          backgroundColor: 'var(--paper-muted)',
                                          color: 'var(--ink-muted)',
                                        }}
                                      >
                                        {index + 1}
                                      </span>
                                      <span
                                        className="text-xs font-medium leading-snug break-words"
                                        style={{ color: 'var(--ink)' }}
                                      >
                                        {idea.text}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleDismissBrainstormIdea(idea.id)}
                                      title="Dismiss idea"
                                      className="shrink-0 rounded p-0.5 opacity-55 transition hover:opacity-100"
                                      style={{ color: 'var(--ink-muted)' }}
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>

                                  <div className="mt-2 flex items-center justify-between gap-1.5 pl-6">
                                    {idea.placedSlotNumber ? (
                                      <span
                                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                        style={{
                                          backgroundColor: 'var(--done-bg)',
                                          color: 'var(--done-ink)',
                                        }}
                                      >
                                        <Check size={10} />
                                        Placed in Box {idea.placedSlotNumber}
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handlePlaceIdeaInNextEmpty(idea)}
                                        disabled={emptyZoomedSlots.length === 0}
                                        className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition hover:opacity-85 disabled:opacity-40"
                                        style={{
                                          backgroundColor: 'var(--accent-soft)',
                                          borderColor: 'var(--accent)',
                                          color: 'var(--accent)',
                                        }}
                                        title={
                                          emptyZoomedSlots.length > 0
                                            ? `Place in next empty box (Box ${emptyZoomedSlots[0].slotNumber})`
                                            : 'All 8 boxes are filled — pick a specific box to replace'
                                        }
                                      >
                                        <Plus size={10} />
                                        Add to Empty
                                      </button>
                                    )}

                                    <select
                                      aria-label="Place in specific box"
                                      value=""
                                      onChange={(e) => {
                                        const slotNum = Number(e.target.value);
                                        if (slotNum >= 1 && slotNum <= 8) {
                                          handlePlaceIdeaInSpecificSlot(idea, slotNum);
                                        }
                                      }}
                                      className="max-w-[135px] cursor-pointer rounded border px-1.5 py-0.5 text-[10px] outline-none"
                                      style={{
                                        backgroundColor: 'var(--paper-bg)',
                                        borderColor: 'var(--rule-hairline)',
                                        color: 'var(--ink-secondary)',
                                      }}
                                    >
                                      <option value="">Replace box…</option>
                                      {zoomedActionSlots.map((slot) => {
                                        const preview = slot.cell.text.trim();
                                        const shortText = preview
                                          ? preview.length > 18
                                            ? `${preview.slice(0, 18)}…`
                                            : preview
                                          : '(empty)';
                                        return (
                                          <option key={slot.slotNumber} value={slot.slotNumber}>
                                            Box {slot.slotNumber}: {shortText}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </aside>
                      )}
                    </div>
                  </div>
                )}

                {/* Subtle Paper Footer Legend */}
                <div
                  className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: 'var(--accent)' }}
                      />
                      Active Daily Focus
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: 'var(--done-ink)' }}
                      />
                      Stamped Today
                    </span>
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle size={11} style={{ color: 'var(--decay-ink)' }} />
                      Blind Spot
                    </span>
                  </div>
                  <span className="no-print font-mono text-[10px]">
                    Click box: edit inside · Tab: next box · F: Full Screen
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* FLOATING PER-BOX COLOR PICKER POPOVER */}
      {colorPickerState && (
        <div
          ref={colorPickerRef}
          className="no-print paper-sheet fixed z-50 w-[248px] rounded-lg p-3.5"
          style={{
            left: colorPickerState.x,
            top: colorPickerState.y,
            backgroundColor: 'var(--paper-elevated)',
          }}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              Box Color ({colorPickerState.cell.grid_x + 1}, {colorPickerState.cell.grid_y + 1})
            </span>
            <button
              type="button"
              onClick={async () => {
                await onUpdateCell(colorPickerState.cell.id, { color_tag: '' });
                setColorPickerState(null);
              }}
              className="flex items-center gap-1 text-[10px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
              title="Reset to theme default"
            >
              <RotateCcw size={10} />
              Reset
            </button>
          </div>

          {/* 14 Curated Stationery Swatches */}
          <div className="grid grid-cols-7 gap-1.5">
            {BOX_COLOR_SWATCHES.map((sw) => {
              const active = colorPickerState.cell.color_tag?.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={async () => {
                    await onUpdateCell(colorPickerState.cell.id, { color_tag: sw.hex });
                    setColorPickerState((prev) =>
                      prev ? { ...prev, cell: { ...prev.cell, color_tag: sw.hex } } : null
                    );
                  }}
                  className="h-6 w-6 rounded-full border transition hover:scale-110"
                  style={{
                    backgroundColor: sw.hex,
                    borderColor: active ? 'var(--ink)' : 'rgba(120,120,120,0.35)',
                    boxShadow: active ? '0 0 0 2px var(--accent)' : undefined,
                  }}
                />
              );
            })}
          </div>

          {/* Full Custom Color Wheel */}
          <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--rule-hairline)' }}>
            <label className="flex flex-1 cursor-pointer items-center gap-2 text-xs font-medium" style={{ color: 'var(--ink)' }}>
              <input
                type="color"
                value={isCustomHexColor(colorPickerState.cell.color_tag) ? colorPickerState.cell.color_tag : '#FDE047'}
                onChange={async (e) => {
                  const hex = e.target.value;
                  await onUpdateCell(colorPickerState.cell.id, { color_tag: hex });
                  setColorPickerState((prev) =>
                    prev ? { ...prev, cell: { ...prev.cell, color_tag: hex } } : null
                  );
                }}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span>Any Custom Color</span>
            </label>
          </div>

          {/* Apply to entire 3x3 block shortcut */}
          <div className="mt-2.5 flex gap-1.5">
            <button
              type="button"
              onClick={async () => {
                const hex = isCustomHexColor(colorPickerState.cell.color_tag)
                  ? colorPickerState.cell.color_tag
                  : '#FEF3C7';
                await onBulkColorBlock(colorPickerState.cell.block_x, colorPickerState.cell.block_y, hex);
                setColorPickerState(null);
                onNotifyToast('Applied color to entire 3×3 block.', 'success');
              }}
              className="flex-1 rounded border px-2 py-1 text-[10px] font-medium transition hover:opacity-85"
              style={{
                backgroundColor: 'var(--paper-bg)',
                borderColor: 'var(--rule-hairline)',
                color: 'var(--ink-secondary)',
              }}
            >
              Color Whole 3×3 Block
            </button>
            <button
              type="button"
              onClick={async () => {
                await onBulkColorBlock(colorPickerState.cell.block_x, colorPickerState.cell.block_y, '');
                setColorPickerState(null);
              }}
              className="rounded border px-2 py-1 text-[10px] font-medium transition hover:opacity-85"
              style={{
                backgroundColor: 'var(--paper-bg)',
                borderColor: 'var(--rule-hairline)',
                color: 'var(--ink-muted)',
              }}
            >
              Reset 3×3
            </button>
          </div>
        </div>
      )}

      {/* Right Paper Margin Inspector — ONLY opens when user explicitly clicks a cell's Details icon */}
      {inspectorOpen && selectedCell && (
        <CellInspector
          cell={selectedCell}
          chartId={chart.id}
          reminders={reminders}
          onClose={onCloseInspector}
          onUpdateCell={onUpdateCell}
          onToggleToday={onToggleToday}
          onZoomBlock={(bx, by) => {
            onCloseInspector();
            setZoomedBlock({ bx, by });
          }}
          onCreateQuickReminder={onCreateQuickReminder}
          onNavigateReminders={onNavigateReminders}
        />
      )}
    </div>
  );
};
