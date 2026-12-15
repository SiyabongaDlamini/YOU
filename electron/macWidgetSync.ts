import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ALL_DAYS, formatDateISO, shiftDateISO } from '../shared/grid';
import type { PaperThemeId } from '../shared/types';
import type { YouDatabase } from './database';

interface WidgetPaletteHex {
  paperBg: string;
  paperElevated: string;
  paperMuted: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  ruleHairline: string;
  ruleStrong: string;
  accent: string;
  coreBg: string;
  pillarBg: string;
  doneInk: string;
  doneBg: string;
  decayInk: string;
  heat0: string;
  heat1: string;
  heat2: string;
  heat3: string;
  heat4: string;
  isDark: boolean;
}

const THEME_PALETTES: Record<PaperThemeId, { name: string; palette: WidgetPaletteHex; pillarTints?: Record<number, { headerBg: string; cellBg: string }> }> = {
  'washi-cream': {
    name: 'Washi Cream',
    palette: {
      paperBg: '#FBF8F1',
      paperElevated: '#FFFDF8',
      paperMuted: '#F3ECE0',
      ink: '#1F1B16',
      inkSecondary: '#4E463D',
      inkMuted: '#887E72',
      ruleHairline: '#DDD4C3',
      ruleStrong: '#4A4035',
      accent: '#B5382A',
      coreBg: '#FDF3EF',
      pillarBg: '#F5EFE3',
      doneInk: '#2F6B48',
      doneBg: '#E6F2EB',
      decayInk: '#B45309',
      heat0: '#ECE5D8',
      heat1: '#E8BFB4',
      heat2: '#DC8E7E',
      heat3: '#C85E4E',
      heat4: '#9E2D20',
      isDark: false,
    },
  },
  'muji-grid': {
    name: 'Muji Grid',
    palette: {
      paperBg: '#FFFFFF',
      paperElevated: '#FFFFFF',
      paperMuted: '#F6F6F3',
      ink: '#1E242B',
      inkSecondary: '#4C5663',
      inkMuted: '#8B939E',
      ruleHairline: '#D8DADE',
      ruleStrong: '#2C333C',
      accent: '#B84A39',
      coreBg: '#FDF5F3',
      pillarBg: '#F7F7F5',
      doneInk: '#236B52',
      doneBg: '#E6F3EE',
      decayInk: '#B45309',
      heat0: '#ECEEEB',
      heat1: '#C5D8CE',
      heat2: '#89B49F',
      heat3: '#4E8E72',
      heat4: '#236B52',
      isDark: false,
    },
  },
  'archival-kraft': {
    name: 'Archival Kraft',
    palette: {
      paperBg: '#F1E8D6',
      paperElevated: '#F6EFE0',
      paperMuted: '#E7DCC6',
      ink: '#2B1F16',
      inkSecondary: '#584536',
      inkMuted: '#8B7765',
      ruleHairline: '#CFC0A6',
      ruleStrong: '#4D3929',
      accent: '#9A3F1F',
      coreBg: '#ECDBC8',
      pillarBg: '#E9DEC9',
      doneInk: '#3A5F3D',
      doneBg: '#E0E8DB',
      decayInk: '#9A3412',
      heat0: '#E2D6BF',
      heat1: '#D8B398',
      heat2: '#C78863',
      heat3: '#AE5F39',
      heat4: '#8A3718',
      isDark: false,
    },
  },
  'sage-ledger': {
    name: 'Sage Ledger',
    palette: {
      paperBg: '#F0F5EE',
      paperElevated: '#F7FAF5',
      paperMuted: '#E5EEE3',
      ink: '#172920',
      inkSecondary: '#41594D',
      inkMuted: '#788E82',
      ruleHairline: '#C9D8C6',
      ruleStrong: '#2C4A3B',
      accent: '#2A6347',
      coreBg: '#E4EFE3',
      pillarBg: '#E8F0E6',
      doneInk: '#1F6A4A',
      doneBg: '#DCECE2',
      decayInk: '#A16207',
      heat0: '#DDE8DB',
      heat1: '#B3D2BC',
      heat2: '#7CB390',
      heat3: '#478E67',
      heat4: '#236343',
      isDark: false,
    },
  },
  'pastel-mandala': {
    name: 'Pastel Mandala',
    palette: {
      paperBg: '#FFFFFF',
      paperElevated: '#FFFFFF',
      paperMuted: '#F7F6FA',
      ink: '#1A1A22',
      inkSecondary: '#4B4B5B',
      inkMuted: '#86869A',
      ruleHairline: '#D4D6DC',
      ruleStrong: '#525866',
      accent: '#7C3AED',
      coreBg: '#FDE047',
      pillarBg: '#F6F5F9',
      doneInk: '#15803D',
      doneBg: '#E6F7EC',
      decayInk: '#B45309',
      heat0: '#EEECEF',
      heat1: '#DDD6FE',
      heat2: '#C4B5FD',
      heat3: '#9F7AEA',
      heat4: '#6D28D9',
      isDark: false,
    },
    pillarTints: {
      0: { headerBg: '#C6F2D6', cellBg: '#F4FCF7' },
      1: { headerBg: '#EAF4B8', cellBg: '#FBFDF2' },
      2: { headerBg: '#FAD9D5', cellBg: '#FEF7F6' },
      3: { headerBg: '#CBE8FA', cellBg: '#F4FAFE' },
      4: { headerBg: '#E4D8FA', cellBg: '#FAF7FE' },
      5: { headerBg: '#FBE1B8', cellBg: '#FEF9F1' },
      6: { headerBg: '#FBC9CA', cellBg: '#FFF6F6' },
      7: { headerBg: '#D4DCFB', cellBg: '#F5F7FE' },
    },
  },
  'kyoto-indigo': {
    name: 'Kyoto Indigo',
    palette: {
      paperBg: '#171D27',
      paperElevated: '#1E2532',
      paperMuted: '#1B222E',
      ink: '#ECE6DA',
      inkSecondary: '#B9B2A5',
      inkMuted: '#787E8B',
      ruleHairline: '#2A3343',
      ruleStrong: '#647087',
      accent: '#E07A52',
      coreBg: '#261E1E',
      pillarBg: '#1E2533',
      doneInk: '#6EE7B7',
      doneBg: '#1D332D',
      decayInk: '#FBBF24',
      heat0: '#212836',
      heat1: '#4D322A',
      heat2: '#7A4634',
      heat3: '#B15E42',
      heat4: '#E07A52',
      isDark: true,
    },
  },
};

function isHex(val?: string): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function readableInk(hex: string): string {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) / 255;
  const g = parseInt(c.slice(2, 4), 16) / 255;
  const b = parseInt(c.slice(4, 6), 16) / 255;
  const lin = (x: number) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.44 ? '#1A1A22' : '#FBF9F5';
}

let reloadDebounce: NodeJS.Timeout | null = null;

export function syncNativeMacWidgets(db: YouDatabase, reloadBinaryPath: string): void {
  if (process.platform !== 'darwin') return;

  try {
    const settings = db.getSettings();
    const charts = db.listCharts();
    const activeChartId =
      settings.activeChartId && charts.some((c) => c.id === settings.activeChartId)
        ? settings.activeChartId
        : charts[0]?.id;
    if (!activeChartId) return;

    const today = formatDateISO();
    const bundle = db.getChartBundle(activeChartId, today);
    const reminders = db.listReminders(activeChartId);
    const journal = db.getJournalEntry(activeChartId, today);
    const heatRows = db.getChartHeatmap(activeChartId, 70);

    const themeDef = THEME_PALETTES[settings.theme] || THEME_PALETTES['washi-cream'];
    const p = themeDef.palette;
    const isPastel = Boolean(themeDef.pillarTints);

    const mapCell = (c: (typeof bundle.cells)[0]) => {
      const customHex = isHex(c.color_tag) ? c.color_tag : null;
      const tint = themeDef.pillarTints && c.pillar_index >= 0 ? themeDef.pillarTints[c.pillar_index] : null;
      let bgHex = p.paperBg;
      if (customHex) bgHex = customHex;
      else if (c.type === 'core') bgHex = p.coreBg;
      else if (c.type === 'pillar_center' || c.type === 'pillar_outer') bgHex = tint ? tint.headerBg : p.pillarBg;
      else if (c.completed_today) bgHex = p.doneBg;
      else if (tint) bgHex = tint.cellBg;

      let textHex = p.ink;
      if (customHex) textHex = readableInk(customHex);
      else if ((c.type === 'core' || c.type === 'pillar_outer') && !isPastel) textHex = p.accent;

      return {
        gridX: c.grid_x,
        gridY: c.grid_y,
        type: c.type,
        text: c.text,
        bgHex,
        textHex,
        isFocus: c.is_active_focus === 1,
        doneToday: c.completed_today,
        isDecaying: c.is_decaying,
        streak: c.current_streak,
        pillarName: c.pillar_name,
      };
    };

    const allCells = bundle.cells.map(mapCell);
    const cellLookup = new Map(allCells.map((c) => [`${c.gridX},${c.gridY}`, c]));
    const compassCells = [];
    for (let gy = 3; gy <= 5; gy++) {
      for (let gx = 3; gx <= 5; gx++) {
        const found = cellLookup.get(`${gx},${gy}`);
        if (found) compassCells.push(found);
      }
    }

    const actions = bundle.cells.filter((c) => c.type === 'action');
    const focused = actions.filter((c) => c.is_active_focus === 1 && c.text.trim().length > 0);
    const heatMap = new Map(heatRows.map((h) => [h.date, h.count]));
    const heatmapCounts: number[] = [];
    for (let i = 69; i >= 0; i--) {
      const d = shiftDateISO(today, -i);
      heatmapCounts.push(heatMap.get(d) ?? 0);
    }

    const payload = {
      updatedAt: new Date().toISOString(),
      todayISO: today,
      chartTitle: bundle.chart.title,
      chartYear: bundle.chart.year,
      themeName: themeDef.name,
      palette: p,
      coreGoal: bundle.cells.find((c) => c.type === 'core')?.text || bundle.chart.title,
      compassCells,
      allCells,
      focusedHabits: focused.map((h) => ({
        id: h.id,
        text: h.text,
        pillarName: h.pillar_name,
        doneToday: h.completed_today,
        streak: h.current_streak,
        isDecaying: h.is_decaying,
      })),
      completedToday: focused.filter((h) => h.completed_today).length,
      totalFocused: focused.length,
      totalStamps: actions.reduce((acc, c) => acc + c.total_completions, 0),
      bestStreak: actions.reduce((acc, c) => Math.max(acc, c.best_streak), 0),
      blindSpots: actions.filter((c) => c.is_decaying).length,
      heatmapCounts,
      reminders: reminders.map((r) => ({
        id: r.id,
        title: r.title,
        timeHHMM: r.time_hhmm,
        daysLabel: r.days.length === ALL_DAYS.length ? 'Daily' : r.days.join(', '),
        enabled: r.enabled,
      })),
      journal: journal
        ? {
            date: journal.date,
            win: journal.win,
            bottleneck: journal.bottleneck,
            tomorrowPriority: journal.tomorrow_priority,
            mood: journal.mood,
          }
        : null,
    };

    const json = JSON.stringify(payload);
    const home = os.homedir();
    const targets = [
      path.join(
        home,
        'Library/Containers/org.youapp.harada.widgets/Data/Library/Application Support/YOU/widget-state.json'
      ),
      path.join(home, 'Library/Application Support/YOU/widget-state.json'),
    ];

    for (const target of targets) {
      try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, json, 'utf8');
      } catch {
        // ignore if a path is unavailable
      }
    }

    if (fs.existsSync(reloadBinaryPath)) {
      if (reloadDebounce) clearTimeout(reloadDebounce);
      reloadDebounce = setTimeout(() => {
        execFile(reloadBinaryPath, [], () => {});
      }, 250);
    }
  } catch (err) {
    console.error('[YOU] Native macOS widget sync error:', err);
  }
}

export function registerMacWidgetExtension(appBundlePath: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (process.platform !== 'darwin') {
      resolve({ ok: false, error: 'WidgetKit is macOS only.' });
      return;
    }
    const appexPath = path.join(appBundlePath, 'Contents/PlugIns/YOUWidgets.appex');
    if (!fs.existsSync(appexPath)) {
      resolve({ ok: false, error: `Embedded widget extension not found at ${appexPath}` });
      return;
    }
    execFile('/usr/bin/pluginkit', ['-a', appexPath], (err) => {
      if (err) {
        resolve({ ok: false, error: err.message });
        return;
      }
      execFile('/usr/bin/pluginkit', ['-e', 'use', '-i', 'org.youapp.harada.widgets'], () => {
        resolve({ ok: true });
      });
    });
  });
}
