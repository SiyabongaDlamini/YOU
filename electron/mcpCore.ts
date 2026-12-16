import { ALL_DAYS, PILLAR_BLOCKS, formatDateISO } from '../shared/grid';
import type { AppSettings, DayKey, PaperThemeId, Reminder } from '../shared/types';
import type { YouDatabase } from './database';

export const MCP_SERVER_NAME = 'you-harada-mcp';
export const MCP_SERVER_VERSION = '1.4.0';
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;

const VALID_THEMES: ReadonlySet<PaperThemeId> = new Set([
  'washi-cream',
  'muji-grid',
  'archival-kraft',
  'sage-ledger',
  'kyoto-indigo',
  'pastel-mandala',
]);

const VALID_DAYS: ReadonlySet<DayKey> = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const VALID_REMINDER_KINDS: ReadonlySet<Reminder['kind']> = new Set([
  'habit',
  'morning_sheet',
  'evening_journal',
  'custom',
]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

type JsonObject = Record<string, unknown>;

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonObject;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

function isRecord(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asNonEmptyString(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asBoolean(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

function asInt(v: unknown, min?: number, max?: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.trunc(v);
  if (n !== v) return undefined;
  if (min !== undefined && n < min) return undefined;
  if (max !== undefined && n > max) return undefined;
  return n;
}

function asHexOrEmpty(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  if (trimmed === '') return '';
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function asDays(v: unknown): DayKey[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: DayKey[] = [];
  for (const item of v) {
    if (typeof item === 'string') {
      const low = item.trim().toLowerCase() as DayKey;
      if (VALID_DAYS.has(low) && !out.includes(low)) out.push(low);
    }
  }
  return out.length > 0 ? out : undefined;
}

function asDateISO(v: unknown): string {
  if (typeof v === 'string' && DATE_ISO_RE.test(v.trim())) {
    return v.trim();
  }
  return formatDateISO();
}

function resolveChartId(db: YouDatabase, requestedId: unknown): number {
  const charts = db.listCharts();
  if (charts.length === 0) {
    const created = db.createChart({ title: 'My Harada Sheet', subtitle: '9×9 Life Architecture' });
    return created.id;
  }
  const explicit = asInt(requestedId, 1);
  if (explicit !== undefined) {
    const found = charts.find((c) => c.id === explicit);
    if (!found) {
      throw new Error(`Sheet with chart_id ${explicit} not found. Available sheet IDs: ${charts.map((c) => `${c.id} ("${c.title}")`).join(', ')}`);
    }
    return found.id;
  }
  const settings = db.getSettings();
  if (settings.activeChartId && charts.some((c) => c.id === settings.activeChartId)) {
    return settings.activeChartId;
  }
  return charts[0].id;
}

function sanitizeSettingsForMcp(settings: AppSettings): Record<string, unknown> {
  return {
    theme: settings.theme,
    paperGrain: settings.paperGrain,
    decayDays: settings.decayDays,
    notificationsEnabled: settings.notificationsEnabled,
    keepInTray: settings.keepInTray,
    fontScale: settings.fontScale,
    activeChartId: settings.activeChartId,
    picturesDir: settings.picturesDir,
    mcpEnabled: settings.mcpEnabled,
    mcpPort: settings.mcpPort,
  };
}

function resolveActionCellByPillarSlot(
  db: YouDatabase,
  chartId: number,
  pillarIndex: number,
  slot: number
): number {
  const pb = PILLAR_BLOCKS[pillarIndex];
  if (!pb) throw new Error(`Invalid pillar_index ${pillarIndex}. Must be 0..7.`);
  if (slot < 0 || slot > 7) throw new Error(`Invalid slot ${slot}. Must be 0..7.`);
  const bundle = db.getChartBundle(chartId, formatDateISO());
  let idx = 0;
  for (let ly = 0; ly < 3; ly++) {
    for (let lx = 0; lx < 3; lx++) {
      if (lx === 1 && ly === 1) continue;
      if (idx === slot) {
        const gx = pb.blockX * 3 + lx;
        const gy = pb.blockY * 3 + ly;
        const cell = bundle.cells.find((c) => c.grid_x === gx && c.grid_y === gy);
        if (!cell) throw new Error(`Cell not found at (${gx}, ${gy}).`);
        return cell.id;
      }
      idx++;
    }
  }
  throw new Error(`Could not resolve pillar ${pillarIndex}, slot ${slot}.`);
}

function resolvePillarIndex(
  db: YouDatabase,
  chartId: number,
  pillarIndexRaw: unknown,
  pillarNameRaw: unknown
): number {
  const explicit = asInt(pillarIndexRaw, 0, 7);
  if (explicit !== undefined) return explicit;
  const name = asNonEmptyString(pillarNameRaw)?.toLowerCase();
  if (name) {
    const bundle = db.getChartBundle(chartId, formatDateISO());
    for (const pb of PILLAR_BLOCKS) {
      const center = bundle.cells.find(
        (c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY
      );
      if (center && center.text.trim().toLowerCase() === name) return pb.pillarIndex;
    }
    for (const pb of PILLAR_BLOCKS) {
      const center = bundle.cells.find(
        (c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY
      );
      if (center && center.text.trim().toLowerCase().includes(name)) return pb.pillarIndex;
    }
    throw new Error(`No pillar matched "${pillarNameRaw}". Use pillar_index 0..7 or an existing pillar name.`);
  }
  throw new Error('Provide either pillar_index (0..7) or pillar_name.');
}

function buildOverviewPayload(db: YouDatabase, date?: string): Record<string, unknown> {
  const refDate = asDateISO(date);
  const info = db.getDatabaseInfo();
  const charts = db.listCharts();
  const activeChartId = resolveChartId(db, undefined);
  const bundle = db.getChartBundle(activeChartId, refDate);
  const core = bundle.cells.find((c) => c.type === 'core');
  const focused = bundle.cells.filter((c) => c.type === 'action' && c.is_active_focus === 1);
  const decaying = bundle.cells.filter((c) => c.type === 'action' && c.is_decaying);
  const reminders = db.listReminders(activeChartId);
  const journal = db.getJournalEntry(activeChartId, refDate);
  const snapshots = db.listSnapshots(activeChartId);

  return {
    database: {
      filePath: info.filePath,
      fileName: info.fileName,
      fileSizeBytes: info.fileSizeBytes,
      chartCount: info.chartCount,
      habitLogCount: info.habitLogCount,
      snapshotCount: info.snapshotCount,
      reminderCount: info.reminderCount,
    },
    date: refDate,
    active_sheet: {
      id: bundle.chart.id,
      title: bundle.chart.title,
      subtitle: bundle.chart.subtitle,
      year: bundle.chart.year,
      core_goal: core?.text ?? '',
      core_color: core?.color_tag ?? '',
      filled_actions: bundle.cells.filter((c) => c.type === 'action' && c.text.trim().length > 0).length,
      total_actions: 64,
    },
    all_sheets: charts.map((c) => ({
      id: c.id,
      title: c.title,
      subtitle: c.subtitle,
      year: c.year,
      is_active: c.id === activeChartId,
    })),
    pillars: bundle.pillarTelemetry,
    today_focus: {
      completed: focused.filter((c) => c.completed_today).length,
      total: focused.length,
      habits: focused.map((c) => ({
        cell_id: c.id,
        text: c.text,
        pillar_name: c.pillar_name,
        pillar_index: c.pillar_index,
        completed_today: c.completed_today,
        current_streak: c.current_streak,
        today_notes: c.today_notes,
      })),
    },
    blind_spots: decaying.map((c) => ({
      cell_id: c.id,
      text: c.text,
      pillar_name: c.pillar_name,
      days_since_last: c.days_since_last,
    })),
    today_journal: journal,
    reminders: reminders.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      time_hhmm: r.time_hhmm,
      days: r.days,
      enabled: r.enabled,
      kind: r.kind,
      cell_id: r.cell_id,
      cell_text: r.cell_text,
    })),
    snapshots_count: snapshots.length,
    settings: sanitizeSettingsForMcp(db.getSettings()),
  };
}

function buildStructuredSheetPayload(db: YouDatabase, chartId: number, date?: string): Record<string, unknown> {
  const refDate = asDateISO(date);
  const bundle = db.getChartBundle(chartId, refDate);
  const core = bundle.cells.find((c) => c.type === 'core');

  const pillars = PILLAR_BLOCKS.map((pb) => {
    const outerCenter = bundle.cells.find(
      (c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY
    );
    const actions: Array<Record<string, unknown>> = [];
    let slot = 0;
    for (let ly = 0; ly < 3; ly++) {
      for (let lx = 0; lx < 3; lx++) {
        if (lx === 1 && ly === 1) continue;
        const gx = pb.blockX * 3 + lx;
        const gy = pb.blockY * 3 + ly;
        const cell = bundle.cells.find((c) => c.grid_x === gx && c.grid_y === gy);
        if (cell) {
          actions.push({
            slot,
            cell_id: cell.id,
            grid_x: cell.grid_x,
            grid_y: cell.grid_y,
            text: cell.text,
            notes: cell.notes,
            is_active_focus: cell.is_active_focus === 1,
            color_tag: cell.color_tag,
            completed_today: cell.completed_today,
            current_streak: cell.current_streak,
            best_streak: cell.best_streak,
            total_completions: cell.total_completions,
            is_decaying: cell.is_decaying,
          });
        }
        slot++;
      }
    }
    return {
      pillar_index: pb.pillarIndex,
      block_x: pb.blockX,
      block_y: pb.blockY,
      header_cell_id: outerCenter?.id ?? null,
      name: outerCenter?.text ?? '',
      color_tag: outerCenter?.color_tag ?? '',
      actions,
    };
  });

  return {
    date: refDate,
    sheet: bundle.chart,
    core: core
      ? {
          cell_id: core.id,
          grid_x: core.grid_x,
          grid_y: core.grid_y,
          text: core.text,
          notes: core.notes,
          color_tag: core.color_tag,
        }
      : null,
    pillars,
    telemetry: bundle.pillarTelemetry,
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  // ==================== READ TOOLS ====================
  {
    name: 'get_workspace_overview',
    description:
      'Get a complete overview of the user’s YOU Harada Method workspace (.mmb database info, all sheets, active sheet core goal, 8 pillars telemetry, today’s focused habits, blind spots, today’s micro-journal, reminders, and paper theme settings). Call this first to understand the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Optional reference date in YYYY-MM-DD (defaults to today).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Workspace Overview', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'list_sheets',
    description: 'List all 9×9 Harada Method sheets stored in the current .mmb database.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List Sheets', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'get_sheet',
    description:
      'Read an entire 9×9 Harada sheet with its core goal, all 8 pillars (pillar_index 0..7), all 64 action boxes (slot 0..7) including cell_id, text, notes, custom hex color, focus pin, streaks, and blind-spot status.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD date for habit completion status.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Get 9×9 Sheet', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'get_today_checklist',
    description:
      'Get the Harada Routine Check Sheet for today (or a specified date): focused habits, completion status, daily notes, and completion percentage.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        date: { type: 'string', description: 'Optional date in YYYY-MM-DD (defaults to today).' },
        include_all_filled: {
          type: 'boolean',
          description: 'If true, include all filled action habits instead of only pinned Daily Focus habits.',
        },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Get Today Checklist', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'get_journal',
    description:
      'Read the 3-line daily Micro-Journal (win, bottleneck, tomorrow_priority, mood) for a specific date, or list recent journal entries.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        date: { type: 'string', description: 'Specific YYYY-MM-DD date to fetch.' },
        limit: { type: 'integer', description: 'If date is omitted, number of recent entries to return (default 14, max 90).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Get Micro-Journal', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'list_reminders',
    description: 'List all scheduled desktop reminders & notifications for a sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'List Reminders', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'get_insights_heatmap',
    description:
      'Get 365-day habit execution heatmap data (for the whole sheet or a single habit cell), plus top streaks and Blind Spot Radar items.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        cell_id: { type: 'integer', description: 'Optional specific action cell_id for a per-habit heatmap.' },
        days: { type: 'integer', description: 'Number of days to look back (default 365, range 7..365).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Get 365-Day Insights', readOnlyHint: true, idempotentHint: true },
  },
  {
    name: 'list_snapshots',
    description: 'List all saved Time Travel snapshots for a sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'List Time Travel Snapshots', readOnlyHint: true, idempotentHint: true },
  },

  // ==================== WRITE TOOLS ====================
  {
    name: 'create_sheet',
    description: 'Create a new blank 9×9 Harada sheet inside the .mmb database and optionally switch to it.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the new sheet (e.g. "2027 — Best Year Yet").' },
        subtitle: { type: 'string', description: 'Optional subtitle.' },
        year: { type: 'integer', description: 'Target year (e.g. 2027).' },
        switch_to: { type: 'boolean', description: 'Set as active sheet (default true).' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    annotations: { title: 'Create Sheet', readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'build_full_sheet',
    description:
      'Build or populate a complete 9×9 Harada Method sheet in one atomic operation (core goal, up to 8 pillars, 8 concrete habits per pillar, daily focus pins, custom hex colors, and optional reminders). Automatically saves a Time Travel safety snapshot if overwriting a filled sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional target sheet ID when create_new is false.' },
        create_new: {
          type: 'boolean',
          description: 'If true, create a brand-new sheet instead of editing the active sheet (recommended when the current sheet already has data).',
        },
        title: { type: 'string', description: 'Sheet title.' },
        subtitle: { type: 'string', description: 'Sheet subtitle.' },
        year: { type: 'integer', description: 'Target year.' },
        core_goal: { type: 'string', description: 'Central life goal placed in box (4,4).' },
        core_color: { type: 'string', description: 'Optional #RRGGBB hex color for the center goal box.' },
        pillars: {
          type: 'array',
          description: 'Up to 8 pillars (pillar_index 0..7), each with name, optional hex color, up to 8 concise action habits, and optional focus_indices (0..7).',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              color: { type: 'string', description: 'Optional #RRGGBB color.' },
              actions: { type: 'array', items: { type: 'string' } },
              focus_indices: { type: 'array', items: { type: 'integer' } },
            },
            required: ['name', 'actions'],
          },
        },
        reminders: {
          type: 'array',
          description: 'Optional reminders to schedule for this sheet.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
              time_hhmm: { type: 'string', description: '24-hour HH:MM time (e.g. "07:30").' },
              days: { type: 'array', items: { type: 'string' } },
              kind: { type: 'string', enum: ['habit', 'morning_sheet', 'evening_journal', 'custom'] },
            },
            required: ['title', 'time_hhmm'],
          },
        },
      },
      required: ['title', 'core_goal', 'pillars'],
      additionalProperties: false,
    },
    annotations: { title: 'Build Full 9×9 Sheet', readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'update_sheet',
    description: 'Rename or update metadata (title, subtitle, year) of a sheet, or switch the active sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Target sheet ID (defaults to active sheet).' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        year: { type: 'integer' },
        set_active: { type: 'boolean', description: 'If true, switch YOU’s active sheet to this chart_id.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Update or Switch Sheet', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'delete_sheet',
    description:
      'Delete a Harada sheet by its exact chart_id. Refuses to delete if it is the last remaining sheet in the .mmb file.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Exact chart_id of the sheet to delete.' },
      },
      required: ['chart_id'],
      additionalProperties: false,
    },
    annotations: { title: 'Delete Sheet', readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'set_core_goal',
    description: 'Set the central Core Goal text and/or custom hex color at box (4,4).',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        text: { type: 'string', description: 'Core goal text.' },
        color_tag: { type: 'string', description: 'Optional #RRGGBB hex color, or "" to reset to theme default.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Set Core Goal', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'set_pillar',
    description:
      'Set the name and/or custom hex color of one of the 8 Harada pillars (pillar_index 0..7). Automatically keeps the inner ring and outer 3×3 pillar center in sync.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        pillar_index: { type: 'integer', minimum: 0, maximum: 7, description: 'Pillar index 0..7.' },
        pillar_name: { type: 'string', description: 'Optional existing pillar name to match if pillar_index is omitted.' },
        name: { type: 'string', description: 'New pillar title.' },
        color_tag: { type: 'string', description: 'Optional #RRGGBB hex color, or "" to reset.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Set Pillar', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'fill_pillar_actions',
    description:
      'Populate the 8 action habits of a pillar (pillar_index 0..7). Set only_empty=true to fill only blank boxes without touching existing habits.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        pillar_index: { type: 'integer', minimum: 0, maximum: 7 },
        pillar_name: { type: 'string', description: 'Match existing pillar by name if pillar_index omitted.' },
        actions: { type: 'array', items: { type: 'string' }, description: 'Up to 8 concise, daily-controllable habit strings.' },
        focus_indices: {
          type: 'array',
          items: { type: 'integer', minimum: 0, maximum: 7 },
          description: 'Optional slot indices (0..7) to pin as Daily Focus.',
        },
        only_empty: {
          type: 'boolean',
          description: 'If true, only write into currently empty boxes and preserve existing habits (default false).',
        },
        color_tag: { type: 'string', description: 'Optional #RRGGBB hex color to tint the 3×3 block.' },
      },
      required: ['actions'],
      additionalProperties: false,
    },
    annotations: { title: 'Fill Pillar Actions', readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'update_cell',
    description:
      'Update any single box on the 9×9 grid (text, notes, is_active_focus, or custom hex color_tag). Identify the cell by cell_id, by (grid_x, grid_y) 0..8, or by (pillar_index 0..7, slot 0..7).',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        cell_id: { type: 'integer', description: 'Exact cell_id from get_sheet.' },
        grid_x: { type: 'integer', minimum: 0, maximum: 8 },
        grid_y: { type: 'integer', minimum: 0, maximum: 8 },
        pillar_index: { type: 'integer', minimum: 0, maximum: 7 },
        slot: { type: 'integer', minimum: 0, maximum: 7 },
        text: { type: 'string', description: 'New cell text (pass "" to clear).' },
        notes: { type: 'string', description: 'Detailed notes for this cell.' },
        is_active_focus: { type: 'boolean', description: 'Pin/unpin as Daily Focus habit.' },
        color_tag: { type: 'string', description: '#RRGGBB hex color, or "" to reset to theme default.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Update Cell', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'color_block',
    description: 'Apply a custom #RRGGBB hex color (or "" to reset) to an entire 3×3 block on the sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        pillar_index: { type: 'integer', minimum: 0, maximum: 7, description: 'Pillar index 0..7.' },
        pillar_name: { type: 'string', description: 'Pillar name if pillar_index omitted.' },
        block_x: { type: 'integer', minimum: 0, maximum: 2, description: '3×3 block column 0..2 (use 1,1 for center block).' },
        block_y: { type: 'integer', minimum: 0, maximum: 2, description: '3×3 block row 0..2 (use 1,1 for center block).' },
        color_tag: { type: 'string', description: '#RRGGBB hex color, or "" to reset to theme default.' },
      },
      required: ['color_tag'],
      additionalProperties: false,
    },
    annotations: { title: 'Color 3×3 Block', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'log_habit',
    description:
      'Check off or uncheck a habit for today or any date (YYYY-MM-DD), optionally attaching a daily note. Identify the habit by cell_id or habit_text.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        cell_id: { type: 'integer', description: 'Exact cell_id of the action habit.' },
        habit_text: { type: 'string', description: 'Substring match of the habit text if cell_id is omitted.' },
        completed: { type: 'boolean', description: 'true to stamp completed, false to uncheck (default true).' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD (defaults to today).' },
        notes: { type: 'string', description: 'Optional daily reflection note for this habit.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Log Habit Check-In', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'save_journal',
    description: 'Save or update the 3-line daily Micro-Journal (win, bottleneck, tomorrow_priority, mood) for today or any date.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD (defaults to today).' },
        win: { type: 'string', description: 'One win today.' },
        bottleneck: { type: 'string', description: 'One bottleneck or friction point.' },
        tomorrow_priority: { type: 'string', description: 'Tomorrow’s #1 priority.' },
        mood: { type: 'string', description: 'Mood tag (e.g. focused, steady, stretched, grateful).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Save Micro-Journal', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'create_reminder',
    description: 'Schedule a native desktop reminder / notification in YOU.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        title: { type: 'string', description: 'Reminder title.' },
        body: { type: 'string', description: 'Notification message body.' },
        time_hhmm: { type: 'string', description: '24-hour time in HH:MM (e.g. "07:30", "21:00").' },
        days: {
          type: 'array',
          items: { type: 'string', enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] },
          description: 'Days of week (defaults to all 7 days).',
        },
        cell_id: { type: 'integer', description: 'Optional linked habit cell_id.' },
        kind: { type: 'string', enum: ['habit', 'morning_sheet', 'evening_journal', 'custom'] },
        sound: { type: 'boolean', description: 'Play notification sound (default true).' },
        enabled: { type: 'boolean', description: 'Start enabled (default true).' },
      },
      required: ['title', 'time_hhmm'],
      additionalProperties: false,
    },
    annotations: { title: 'Create Reminder', readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'update_reminder',
    description: 'Update, reschedule, or pause/enable an existing reminder by its id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Reminder ID from list_reminders.' },
        title: { type: 'string' },
        body: { type: 'string' },
        time_hhmm: { type: 'string', description: '24-hour HH:MM.' },
        days: { type: 'array', items: { type: 'string', enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] } },
        enabled: { type: 'boolean' },
        sound: { type: 'boolean' },
        kind: { type: 'string', enum: ['habit', 'morning_sheet', 'evening_journal', 'custom'] },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Update Reminder', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'delete_reminder',
    description: 'Delete a scheduled reminder by its exact id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Reminder ID to delete.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Delete Reminder', readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'create_snapshot',
    description: 'Create an immutable Time Travel snapshot of the current 9×9 sheet inside the .mmb database.',
    inputSchema: {
      type: 'object',
      properties: {
        chart_id: { type: 'integer', description: 'Optional sheet ID (defaults to active sheet).' },
        label: { type: 'string', description: 'Snapshot label (e.g. "Q1 Baseline", "Before Exam Reset").' },
        note: { type: 'string', description: 'Optional reflection note.' },
      },
      required: ['label'],
      additionalProperties: false,
    },
    annotations: { title: 'Create Snapshot', readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'restore_snapshot',
    description:
      'Restore a saved Time Travel snapshot by snapshot_id. Automatically saves a safety backup snapshot of the current state before restoring.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshot_id: { type: 'integer', description: 'Snapshot ID from list_snapshots.' },
      },
      required: ['snapshot_id'],
      additionalProperties: false,
    },
    annotations: { title: 'Restore Snapshot', readOnlyHint: false, destructiveHint: true },
  },
  {
    name: 'update_settings',
    description:
      'Update YOU workspace preferences stored inside .mmb (paper theme, paper grain 0..100, Blind Spot Radar decay days, desktop notifications toggle).',
    inputSchema: {
      type: 'object',
      properties: {
        theme: {
          type: 'string',
          enum: ['washi-cream', 'muji-grid', 'archival-kraft', 'sage-ledger', 'kyoto-indigo', 'pastel-mandala'],
        },
        paperGrain: { type: 'integer', minimum: 0, maximum: 100 },
        decayDays: { type: 'integer', minimum: 1, maximum: 30 },
        notificationsEnabled: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Update Settings', readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];

const MCP_RESOURCES = [
  {
    uri: 'you://workspace/overview',
    name: 'YOU Workspace Overview',
    description: 'Live summary of the active .mmb database, all sheets, 8 pillars, today’s focus habits, blind spots, journal, and reminders.',
    mimeType: 'application/json',
  },
  {
    uri: 'you://sheets/active',
    name: 'Active 9×9 Harada Sheet',
    description: 'Complete 81-cell structure of the active 9×9 Mandala sheet with streaks, focus pins, notes, and custom colors.',
    mimeType: 'application/json',
  },
  {
    uri: 'you://today',
    name: 'Today’s Routine Check Sheet & Micro-Journal',
    description: 'Today’s daily focused habits checklist, completion state, and 3-line daily reflection.',
    mimeType: 'application/json',
  },
  {
    uri: 'you://reminders',
    name: 'Active Reminders',
    description: 'Scheduled desktop notifications and daily nudges in the active sheet.',
    mimeType: 'application/json',
  },
];

const MCP_PROMPTS = [
  {
    name: 'harada-weekly-review',
    description: 'Run a Harada Method weekly review inspecting streaks, Blind Spot Radar alerts, 8-pillar balance, and recent micro-journals.',
    arguments: [],
  },
  {
    name: 'harada-build-sheet',
    description: 'Collaborate with the user to architect a complete 9×9 Harada Method sheet (1 core goal, 8 pillars, 64 daily-controllable habits).',
    arguments: [
      {
        name: 'goal',
        description: 'The main life or yearly goal to build around.',
        required: true,
      },
    ],
  },
  {
    name: 'harada-daily-checkin',
    description: 'Walk through today’s Routine Check Sheet, stamp completed habits, and save the 3-line daily Micro-Journal.',
    arguments: [],
  },
];

function executeTool(
  db: YouDatabase,
  toolName: string,
  rawArgs: unknown,
  onMutated?: () => void
): { result: unknown; mutated: boolean } {
  const args: JsonObject = isRecord(rawArgs) ? rawArgs : {};

  switch (toolName) {
    // -------------------- READS --------------------
    case 'get_workspace_overview': {
      return { result: buildOverviewPayload(db, asString(args.date)), mutated: false };
    }

    case 'list_sheets': {
      const settings = db.getSettings();
      const charts = db.listCharts();
      return {
        result: {
          active_chart_id: settings.activeChartId ?? charts[0]?.id ?? null,
          sheets: charts,
        },
        mutated: false,
      };
    }

    case 'get_sheet': {
      const chartId = resolveChartId(db, args.chart_id);
      return {
        result: buildStructuredSheetPayload(db, chartId, asString(args.date)),
        mutated: false,
      };
    }

    case 'get_today_checklist': {
      const chartId = resolveChartId(db, args.chart_id);
      const date = asDateISO(args.date);
      const includeAll = asBoolean(args.include_all_filled) ?? false;
      const bundle = db.getChartBundle(chartId, date);
      const actions = bundle.cells.filter((c) => c.type === 'action' && c.text.trim().length > 0);
      const items = includeAll ? actions : actions.filter((c) => c.is_active_focus === 1);
      const completedCount = items.filter((c) => c.completed_today).length;
      return {
        result: {
          chart_id: chartId,
          chart_title: bundle.chart.title,
          date,
          completed: completedCount,
          total: items.length,
          percent: items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0,
          habits: items.map((c) => ({
            cell_id: c.id,
            text: c.text,
            pillar_name: c.pillar_name,
            pillar_index: c.pillar_index,
            is_active_focus: c.is_active_focus === 1,
            completed: c.completed_today,
            today_notes: c.today_notes,
            current_streak: c.current_streak,
            is_decaying: c.is_decaying,
          })),
        },
        mutated: false,
      };
    }

    case 'get_journal': {
      const chartId = resolveChartId(db, args.chart_id);
      const explicitDate = asNonEmptyString(args.date);
      if (explicitDate && DATE_ISO_RE.test(explicitDate)) {
        return {
          result: {
            chart_id: chartId,
            date: explicitDate,
            entry: db.getJournalEntry(chartId, explicitDate),
          },
          mutated: false,
        };
      }
      const limit = asInt(args.limit, 1, 90) ?? 14;
      return {
        result: {
          chart_id: chartId,
          entries: db.listJournalEntries(chartId, limit),
        },
        mutated: false,
      };
    }

    case 'list_reminders': {
      const chartId = resolveChartId(db, args.chart_id);
      return {
        result: {
          chart_id: chartId,
          reminders: db.listReminders(chartId),
        },
        mutated: false,
      };
    }

    case 'get_insights_heatmap': {
      const chartId = resolveChartId(db, args.chart_id);
      const days = asInt(args.days, 7, 365) ?? 365;
      const cellId = asInt(args.cell_id, 1);
      const bundle = db.getChartBundle(chartId, formatDateISO());
      const heatmap = cellId ? db.getCellHeatmap(cellId, days) : db.getChartHeatmap(chartId, days);
      const actionCells = bundle.cells.filter((c) => c.type === 'action' && c.text.trim().length > 0);
      const topStreaks = [...actionCells]
        .sort((a, b) => b.current_streak - a.current_streak || b.best_streak - a.best_streak)
        .slice(0, 10)
        .map((c) => ({
          cell_id: c.id,
          text: c.text,
          pillar_name: c.pillar_name,
          current_streak: c.current_streak,
          best_streak: c.best_streak,
          total_completions: c.total_completions,
        }));
      const blindSpots = actionCells
        .filter((c) => c.is_decaying)
        .map((c) => ({
          cell_id: c.id,
          text: c.text,
          pillar_name: c.pillar_name,
          days_since_last: c.days_since_last,
        }));

      return {
        result: {
          chart_id: chartId,
          cell_id: cellId ?? null,
          days,
          active_days_logged: heatmap.length,
          total_stamps: heatmap.reduce((acc, d) => acc + d.count, 0),
          heatmap,
          pillar_telemetry: bundle.pillarTelemetry,
          top_streaks: topStreaks,
          blind_spots: blindSpots,
        },
        mutated: false,
      };
    }

    case 'list_snapshots': {
      const chartId = resolveChartId(db, args.chart_id);
      const snaps = db.listSnapshots(chartId).map((s) => ({
        id: s.id,
        chart_id: s.chart_id,
        label: s.label,
        note: s.note,
        created_at: s.created_at,
      }));
      return { result: { chart_id: chartId, snapshots: snaps }, mutated: false };
    }

    // -------------------- WRITES --------------------
    case 'create_sheet': {
      const title = asNonEmptyString(args.title);
      if (!title) throw new Error('title is required and must be a non-empty string.');
      const subtitle = asString(args.subtitle)?.trim() ?? '9×9 Life Architecture';
      const year = asInt(args.year, 1900, 2200) ?? new Date().getFullYear();
      const switchTo = asBoolean(args.switch_to) ?? true;
      const created = db.createChart({ title, subtitle, year });
      if (switchTo) {
        db.updateSettings({ activeChartId: created.id });
      }
      onMutated?.();
      return { result: { ok: true, sheet: created, switched_to: switchTo }, mutated: true };
    }

    case 'build_full_sheet': {
      const title = asNonEmptyString(args.title);
      const coreGoal = asNonEmptyString(args.core_goal);
      if (!title) throw new Error('title is required.');
      if (!coreGoal) throw new Error('core_goal is required.');
      if (!Array.isArray(args.pillars) || args.pillars.length === 0) {
        throw new Error('pillars must be a non-empty array of up to 8 pillar objects.');
      }

      const createNew = asBoolean(args.create_new) ?? false;
      const subtitle = asString(args.subtitle)?.trim() || '9×9 Life Architecture';
      const year = asInt(args.year, 1900, 2200) ?? new Date().getFullYear();
      const coreColor = asHexOrEmpty(args.core_color);

      let targetChartId: number;
      let autoSnapshotLabel: string | null = null;
      if (createNew) {
        const created = db.createChart({ title, subtitle, year });
        targetChartId = created.id;
        db.updateSettings({ activeChartId: created.id });
      } else {
        targetChartId = resolveChartId(db, args.chart_id);
        const before = db.getChartBundle(targetChartId, formatDateISO());
        const existingFilled = before.cells.filter((c) => c.text.trim().length > 0).length;
        if (existingFilled >= 3) {
          const snap = db.createSnapshot(
            targetChartId,
            `Auto-Backup before MCP build (${formatDateISO()})`,
            'Created automatically before build_full_sheet overwrote an existing sheet.'
          );
          autoSnapshotLabel = snap.label;
        }
        db.updateChart(targetChartId, { title, subtitle, year });
      }

      const bundle = db.getChartBundle(targetChartId, formatDateISO());
      const core = bundle.cells.find((c) => c.type === 'core');
      if (core) {
        db.updateCell(core.id, {
          text: coreGoal,
          ...(coreColor !== undefined ? { color_tag: coreColor } : {}),
        });
      }

      let totalHabits = 0;
      let totalFocused = 0;

      for (let idx = 0; idx < Math.min(8, args.pillars.length); idx++) {
        const rawPillar = args.pillars[idx];
        const pb = PILLAR_BLOCKS[idx];
        if (!isRecord(rawPillar) || !pb) continue;
        const pName = asString(rawPillar.name)?.trim() ?? '';
        const pColor = asHexOrEmpty(rawPillar.color);
        const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
        if (inner && (pName || pColor !== undefined)) {
          db.updateCell(inner.id, {
            ...(pName ? { text: pName } : {}),
            ...(pColor !== undefined ? { color_tag: pColor } : {}),
          });
        }
        const actions = Array.isArray(rawPillar.actions)
          ? rawPillar.actions
              .filter((a): a is string => typeof a === 'string')
              .map((a) => a.trim())
              .slice(0, 8)
          : [];
        if (actions.length > 0) {
          db.bulkFillPillarActions(targetChartId, pb.blockX, pb.blockY, actions);
          totalHabits += actions.filter(Boolean).length;
        }
        const focusIndices = Array.isArray(rawPillar.focus_indices)
          ? rawPillar.focus_indices.filter((n): n is number => typeof n === 'number' && n >= 0 && n <= 7)
          : [];
        if (focusIndices.length > 0) {
          const fresh = db.getChartBundle(targetChartId, formatDateISO());
          let slot = 0;
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1) continue;
              if (focusIndices.includes(slot)) {
                const cell = fresh.cells.find(
                  (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
                );
                if (cell) {
                  db.updateCell(cell.id, { is_active_focus: 1 });
                  totalFocused++;
                }
              }
              slot++;
            }
          }
        }
      }

      let remindersCreated = 0;
      if (Array.isArray(args.reminders)) {
        for (const r of args.reminders.slice(0, 12)) {
          if (!isRecord(r)) continue;
          const rTitle = asNonEmptyString(r.title);
          const rTime = asNonEmptyString(r.time_hhmm);
          if (!rTitle || !rTime || !TIME_HHMM_RE.test(rTime)) continue;
          const rKindRaw = asString(r.kind) as Reminder['kind'] | undefined;
          const kind: Reminder['kind'] =
            rKindRaw && VALID_REMINDER_KINDS.has(rKindRaw) ? rKindRaw : 'custom';
          db.createReminder({
            chart_id: targetChartId,
            title: rTitle,
            body: asString(r.body)?.trim() || rTitle,
            time_hhmm: rTime,
            days: asDays(r.days) ?? [...ALL_DAYS],
            kind,
            enabled: true,
            sound: true,
          });
          remindersCreated++;
        }
      }

      onMutated?.();
      return {
        result: {
          ok: true,
          chart_id: targetChartId,
          title,
          pillars_written: Math.min(8, args.pillars.length),
          habits_written: totalHabits,
          focused_pinned: totalFocused,
          reminders_created: remindersCreated,
          ...(autoSnapshotLabel ? { safety_snapshot_created: autoSnapshotLabel } : {}),
        },
        mutated: true,
      };
    }

    case 'update_sheet': {
      const chartId = resolveChartId(db, args.chart_id);
      const patch: { title?: string; subtitle?: string; year?: number } = {};
      const title = asNonEmptyString(args.title);
      if (title !== undefined) patch.title = title;
      const subtitle = asString(args.subtitle);
      if (subtitle !== undefined) patch.subtitle = subtitle.trim();
      const year = asInt(args.year, 1900, 2200);
      if (year !== undefined) patch.year = year;

      const updated = Object.keys(patch).length > 0 ? db.updateChart(chartId, patch) : db.listCharts().find((c) => c.id === chartId);
      const setActive = asBoolean(args.set_active);
      if (setActive) {
        db.updateSettings({ activeChartId: chartId });
      }
      onMutated?.();
      return { result: { ok: true, sheet: updated, set_active: Boolean(setActive) }, mutated: true };
    }

    case 'delete_sheet': {
      const charts = db.listCharts();
      if (charts.length <= 1) {
        throw new Error('Cannot delete the only remaining sheet in the .mmb database.');
      }
      const chartId = resolveChartId(db, args.chart_id);
      if (asInt(args.chart_id, 1) === undefined) {
        throw new Error('Explicit chart_id is required for delete_sheet.');
      }
      const target = charts.find((c) => c.id === chartId)!;
      db.deleteChart(chartId);
      const remaining = db.listCharts();
      const settings = db.getSettings();
      if (settings.activeChartId === chartId && remaining[0]) {
        db.updateSettings({ activeChartId: remaining[0].id });
      }
      onMutated?.();
      return {
        result: {
          ok: true,
          deleted_chart_id: chartId,
          deleted_title: target.title,
          remaining_sheets: remaining.length,
        },
        mutated: true,
      };
    }

    case 'set_core_goal': {
      const chartId = resolveChartId(db, args.chart_id);
      const bundle = db.getChartBundle(chartId, formatDateISO());
      const core = bundle.cells.find((c) => c.type === 'core');
      if (!core) throw new Error('Core cell (4,4) not found.');
      const text = asString(args.text);
      const colorTag = asHexOrEmpty(args.color_tag);
      if (args.color_tag !== undefined && colorTag === undefined) {
        throw new Error('color_tag must be a #RRGGBB hex string or "" to reset.');
      }
      if (text === undefined && colorTag === undefined) {
        throw new Error('Provide text and/or color_tag.');
      }
      db.updateCell(core.id, {
        ...(text !== undefined ? { text: text.trim() } : {}),
        ...(colorTag !== undefined ? { color_tag: colorTag } : {}),
      });
      onMutated?.();
      return { result: { ok: true, chart_id: chartId, cell_id: core.id, text: text ?? core.text, color_tag: colorTag ?? core.color_tag }, mutated: true };
    }

    case 'set_pillar': {
      const chartId = resolveChartId(db, args.chart_id);
      const pIdx = resolvePillarIndex(db, chartId, args.pillar_index, args.pillar_name);
      const pb = PILLAR_BLOCKS[pIdx];
      const bundle = db.getChartBundle(chartId, formatDateISO());
      const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
      if (!inner) throw new Error(`Pillar ${pIdx} header cell not found.`);
      const name = asString(args.name);
      const colorTag = asHexOrEmpty(args.color_tag);
      if (args.color_tag !== undefined && colorTag === undefined) {
        throw new Error('color_tag must be a #RRGGBB hex string or "" to reset.');
      }
      if (name === undefined && colorTag === undefined) {
        throw new Error('Provide name and/or color_tag.');
      }
      db.updateCell(inner.id, {
        ...(name !== undefined ? { text: name.trim() } : {}),
        ...(colorTag !== undefined ? { color_tag: colorTag } : {}),
      });
      onMutated?.();
      return { result: { ok: true, chart_id: chartId, pillar_index: pIdx, name: name ?? inner.text, color_tag: colorTag ?? inner.color_tag }, mutated: true };
    }

    case 'fill_pillar_actions': {
      const chartId = resolveChartId(db, args.chart_id);
      const pIdx = resolvePillarIndex(db, chartId, args.pillar_index, args.pillar_name);
      const pb = PILLAR_BLOCKS[pIdx];
      if (!Array.isArray(args.actions) || args.actions.length === 0) {
        throw new Error('actions must be a non-empty array of up to 8 habit strings.');
      }
      const actions = args.actions
        .filter((a): a is string => typeof a === 'string')
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 8);
      if (actions.length === 0) throw new Error('No non-empty action strings provided.');

      const onlyEmpty = asBoolean(args.only_empty) ?? false;
      const colorTag = asHexOrEmpty(args.color_tag);
      if (args.color_tag !== undefined && colorTag === undefined) {
        throw new Error('color_tag must be a #RRGGBB hex string or "" to reset.');
      }

      let written = 0;
      if (onlyEmpty) {
        const bundle = db.getChartBundle(chartId, formatDateISO());
        const emptyCells = [];
        for (let ly = 0; ly < 3; ly++) {
          for (let lx = 0; lx < 3; lx++) {
            if (lx === 1 && ly === 1) continue;
            const c = bundle.cells.find(
              (cell) => cell.grid_x === pb.blockX * 3 + lx && cell.grid_y === pb.blockY * 3 + ly
            );
            if (c && !c.text.trim()) emptyCells.push(c);
          }
        }
        const count = Math.min(emptyCells.length, actions.length);
        for (let i = 0; i < count; i++) {
          db.updateCell(emptyCells[i].id, { text: actions[i] });
          written++;
        }
      } else {
        db.bulkFillPillarActions(chartId, pb.blockX, pb.blockY, actions);
        written = actions.length;
      }

      if (colorTag !== undefined) {
        db.bulkColorBlock(chartId, pb.blockX, pb.blockY, colorTag);
      }

      if (Array.isArray(args.focus_indices)) {
        const focusIndices = args.focus_indices.filter(
          (n): n is number => typeof n === 'number' && n >= 0 && n <= 7
        );
        for (const slot of focusIndices) {
          const cid = resolveActionCellByPillarSlot(db, chartId, pIdx, slot);
          db.updateCell(cid, { is_active_focus: 1 });
        }
      }

      onMutated?.();
      return {
        result: {
          ok: true,
          chart_id: chartId,
          pillar_index: pIdx,
          written,
          only_empty: onlyEmpty,
        },
        mutated: true,
      };
    }

    case 'update_cell': {
      const chartId = resolveChartId(db, args.chart_id);
      let cellId = asInt(args.cell_id, 1);

      if (cellId === undefined) {
        const gx = asInt(args.grid_x, 0, 8);
        const gy = asInt(args.grid_y, 0, 8);
        if (gx !== undefined && gy !== undefined) {
          const bundle = db.getChartBundle(chartId, formatDateISO());
          const found = bundle.cells.find((c) => c.grid_x === gx && c.grid_y === gy);
          if (!found) throw new Error(`No cell found at (${gx}, ${gy}).`);
          cellId = found.id;
        }
      }

      if (cellId === undefined) {
        const pIdx = asInt(args.pillar_index, 0, 7);
        const slot = asInt(args.slot, 0, 7);
        if (pIdx !== undefined && slot !== undefined) {
          cellId = resolveActionCellByPillarSlot(db, chartId, pIdx, slot);
        }
      }

      if (cellId === undefined) {
        throw new Error('Identify the cell using cell_id, (grid_x, grid_y), or (pillar_index, slot).');
      }

      const patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string } = {};
      if (args.text !== undefined) {
        const t = asString(args.text);
        if (t === undefined) throw new Error('text must be a string.');
        patch.text = t;
      }
      if (args.notes !== undefined) {
        const n = asString(args.notes);
        if (n === undefined) throw new Error('notes must be a string.');
        patch.notes = n;
      }
      if (args.is_active_focus !== undefined) {
        const f = asBoolean(args.is_active_focus);
        if (f === undefined) throw new Error('is_active_focus must be a boolean.');
        patch.is_active_focus = f ? 1 : 0;
      }
      if (args.color_tag !== undefined) {
        const c = asHexOrEmpty(args.color_tag);
        if (c === undefined) throw new Error('color_tag must be #RRGGBB or "".');
        patch.color_tag = c;
      }
      if (Object.keys(patch).length === 0) {
        throw new Error('Provide at least one field to update: text, notes, is_active_focus, or color_tag.');
      }

      const updatedCells = db.updateCell(cellId, patch);
      onMutated?.();
      return { result: { ok: true, updated_cells: updatedCells }, mutated: true };
    }

    case 'color_block': {
      const chartId = resolveChartId(db, args.chart_id);
      const colorTag = asHexOrEmpty(args.color_tag);
      if (colorTag === undefined) {
        throw new Error('color_tag must be a #RRGGBB hex color or "" to reset.');
      }
      let bx = asInt(args.block_x, 0, 2);
      let by = asInt(args.block_y, 0, 2);
      if (bx === undefined || by === undefined) {
        const pIdx = resolvePillarIndex(db, chartId, args.pillar_index, args.pillar_name);
        bx = PILLAR_BLOCKS[pIdx].blockX;
        by = PILLAR_BLOCKS[pIdx].blockY;
      }
      const updated = db.bulkColorBlock(chartId, bx, by, colorTag);
      onMutated?.();
      return { result: { ok: true, block_x: bx, block_y: by, color_tag: colorTag, updated_count: updated.length }, mutated: true };
    }

    case 'log_habit': {
      const chartId = resolveChartId(db, args.chart_id);
      const date = asDateISO(args.date);
      const completed = asBoolean(args.completed) ?? true;
      const notes = asString(args.notes);
      let cellId = asInt(args.cell_id, 1);

      if (cellId === undefined) {
        const query = asNonEmptyString(args.habit_text)?.toLowerCase();
        if (!query) throw new Error('Provide either cell_id or habit_text.');
        const bundle = db.getChartBundle(chartId, date);
        const actionCells = bundle.cells.filter((c) => c.type === 'action' && c.text.trim().length > 0);
        const exact = actionCells.find((c) => c.text.trim().toLowerCase() === query);
        const partial = actionCells.find((c) => c.text.trim().toLowerCase().includes(query));
        const match = exact ?? partial;
        if (!match) throw new Error(`No habit matched "${args.habit_text}".`);
        cellId = match.id;
      }

      const log = db.toggleHabitLog(cellId, date, completed, notes);
      onMutated?.();
      return { result: { ok: true, log }, mutated: true };
    }

    case 'save_journal': {
      const chartId = resolveChartId(db, args.chart_id);
      const date = asDateISO(args.date);
      const existing = db.getJournalEntry(chartId, date);
      const entry = db.saveJournalEntry(chartId, date, {
        win: asString(args.win) ?? existing?.win ?? '',
        bottleneck: asString(args.bottleneck) ?? existing?.bottleneck ?? '',
        tomorrow_priority: asString(args.tomorrow_priority) ?? existing?.tomorrow_priority ?? '',
        mood: asString(args.mood) ?? existing?.mood ?? 'steady',
      });
      onMutated?.();
      return { result: { ok: true, entry }, mutated: true };
    }

    case 'create_reminder': {
      const chartId = resolveChartId(db, args.chart_id);
      const title = asNonEmptyString(args.title);
      const timeHHMM = asNonEmptyString(args.time_hhmm);
      if (!title) throw new Error('title is required.');
      if (!timeHHMM || !TIME_HHMM_RE.test(timeHHMM)) {
        throw new Error('time_hhmm is required in 24-hour HH:MM format (e.g. "07:30").');
      }
      const kindRaw = asString(args.kind) as Reminder['kind'] | undefined;
      const kind: Reminder['kind'] =
        kindRaw && VALID_REMINDER_KINDS.has(kindRaw) ? kindRaw : 'custom';
      const reminder = db.createReminder({
        chart_id: chartId,
        cell_id: asInt(args.cell_id, 1) ?? null,
        title,
        body: asString(args.body)?.trim() || title,
        time_hhmm: timeHHMM,
        days: asDays(args.days) ?? [...ALL_DAYS],
        enabled: asBoolean(args.enabled) ?? true,
        sound: asBoolean(args.sound) ?? true,
        kind,
      });
      onMutated?.();
      return { result: { ok: true, reminder }, mutated: true };
    }

    case 'update_reminder': {
      const id = asInt(args.id, 1);
      if (id === undefined) throw new Error('id is required.');
      const patch: Partial<{
        title: string;
        body: string;
        time_hhmm: string;
        days: DayKey[];
        enabled: boolean;
        sound: boolean;
        kind: Reminder['kind'];
      }> = {};
      const title = asNonEmptyString(args.title);
      if (title !== undefined) patch.title = title;
      const body = asString(args.body);
      if (body !== undefined) patch.body = body;
      if (args.time_hhmm !== undefined) {
        const t = asNonEmptyString(args.time_hhmm);
        if (!t || !TIME_HHMM_RE.test(t)) throw new Error('time_hhmm must be HH:MM.');
        patch.time_hhmm = t;
      }
      if (args.days !== undefined) {
        const days = asDays(args.days);
        if (!days) throw new Error('days must be a non-empty array of mon..sun.');
        patch.days = days;
      }
      if (args.enabled !== undefined) {
        const en = asBoolean(args.enabled);
        if (en === undefined) throw new Error('enabled must be boolean.');
        patch.enabled = en;
      }
      if (args.sound !== undefined) {
        const snd = asBoolean(args.sound);
        if (snd === undefined) throw new Error('sound must be boolean.');
        patch.sound = snd;
      }
      if (args.kind !== undefined) {
        const k = asString(args.kind) as Reminder['kind'] | undefined;
        if (!k || !VALID_REMINDER_KINDS.has(k)) throw new Error('Invalid kind.');
        patch.kind = k;
      }
      const reminder = db.updateReminder(id, patch);
      onMutated?.();
      return { result: { ok: true, reminder }, mutated: true };
    }

    case 'delete_reminder': {
      const id = asInt(args.id, 1);
      if (id === undefined) throw new Error('id is required.');
      db.deleteReminder(id);
      onMutated?.();
      return { result: { ok: true, deleted_reminder_id: id }, mutated: true };
    }

    case 'create_snapshot': {
      const chartId = resolveChartId(db, args.chart_id);
      const label = asNonEmptyString(args.label);
      if (!label) throw new Error('label is required.');
      const snap = db.createSnapshot(chartId, label, asString(args.note)?.trim() ?? '');
      onMutated?.();
      return {
        result: {
          ok: true,
          snapshot: {
            id: snap.id,
            chart_id: snap.chart_id,
            label: snap.label,
            note: snap.note,
            created_at: snap.created_at,
          },
        },
        mutated: true,
      };
    }

    case 'restore_snapshot': {
      const snapId = asInt(args.snapshot_id, 1);
      if (snapId === undefined) throw new Error('snapshot_id is required.');
      const activeChartId = resolveChartId(db, undefined);
      const safetySnap = db.createSnapshot(
        activeChartId,
        `Auto-Backup before restore (${formatDateISO()})`,
        'Automatic safety snapshot created before MCP restore_snapshot.'
      );
      db.restoreSnapshot(snapId);
      onMutated?.();
      return {
        result: {
          ok: true,
          restored_snapshot_id: snapId,
          safety_backup_snapshot_id: safetySnap.id,
        },
        mutated: true,
      };
    }

    case 'update_settings': {
      const patch: Partial<AppSettings> = {};
      if (args.theme !== undefined) {
        const theme = asString(args.theme) as PaperThemeId | undefined;
        if (!theme || !VALID_THEMES.has(theme)) {
          throw new Error(`Invalid theme. Valid themes: ${Array.from(VALID_THEMES).join(', ')}`);
        }
        patch.theme = theme;
      }
      if (args.paperGrain !== undefined) {
        const grain = asInt(args.paperGrain, 0, 100);
        if (grain === undefined) throw new Error('paperGrain must be an integer 0..100.');
        patch.paperGrain = grain;
      }
      if (args.decayDays !== undefined) {
        const decay = asInt(args.decayDays, 1, 30);
        if (decay === undefined) throw new Error('decayDays must be an integer 1..30.');
        patch.decayDays = decay;
      }
      if (args.notificationsEnabled !== undefined) {
        const notif = asBoolean(args.notificationsEnabled);
        if (notif === undefined) throw new Error('notificationsEnabled must be boolean.');
        patch.notificationsEnabled = notif;
      }
      if (Object.keys(patch).length === 0) {
        throw new Error('Provide at least one setting: theme, paperGrain, decayDays, or notificationsEnabled.');
      }
      const next = db.updateSettings(patch);
      onMutated?.();
      return { result: { ok: true, settings: sanitizeSettingsForMcp(next) }, mutated: true };
    }

    default:
      throw new Error(`Unknown tool "${toolName}". Call tools/list to see available YOU tools.`);
  }
}

function readResource(db: YouDatabase, uri: string): { uri: string; mimeType: string; text: string } {
  switch (uri) {
    case 'you://workspace/overview':
      return { uri, mimeType: 'application/json', text: JSON.stringify(buildOverviewPayload(db), null, 2) };
    case 'you://sheets/active': {
      const chartId = resolveChartId(db, undefined);
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify(buildStructuredSheetPayload(db, chartId), null, 2),
      };
    }
    case 'you://today': {
      const chartId = resolveChartId(db, undefined);
      const today = formatDateISO();
      const checklist = executeTool(db, 'get_today_checklist', { chart_id: chartId, date: today }).result;
      const journal = db.getJournalEntry(chartId, today);
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify({ date: today, checklist, journal }, null, 2),
      };
    }
    case 'you://reminders': {
      const chartId = resolveChartId(db, undefined);
      return {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify({ chart_id: chartId, reminders: db.listReminders(chartId) }, null, 2),
      };
    }
    default:
      throw new Error(`Resource not found: ${uri}`);
  }
}

function getPrompt(name: string, args: JsonObject): Record<string, unknown> {
  switch (name) {
    case 'harada-weekly-review':
      return {
        description: 'Weekly Harada Method coaching review using live .mmb telemetry.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Please read my YOU workspace overview (get_workspace_overview), 365-day insights (get_insights_heatmap), and recent micro-journals (get_journal). Then give me a concise, warm weekly Harada Method review: (1) wins & streaks, (2) blind spots and neglected pillars, and (3) 3 concrete adjustments for next week — ask before overwriting any boxes.',
            },
          },
        ],
      };
    case 'harada-build-sheet': {
      const goal = asNonEmptyString(args.goal) || 'my main goal this year';
      return {
        description: 'Design a complete 9×9 Harada Method sheet.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `First inspect my YOU workspace with get_workspace_overview. Then design a balanced 9×9 Harada Method sheet for "${goal}" with 8 pillars and 8 concise, daily-controllable habits (3–7 words each) per pillar, plus 4–5 Daily Focus habits. If my active sheet already has data, use create_new: true in build_full_sheet so my existing sheet stays safe.`,
            },
          },
        ],
      };
    }
    case 'harada-daily-checkin':
      return {
        description: 'Fast evening check-in for focused habits and 3-line Micro-Journal.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: 'Fetch today’s checklist using get_today_checklist and today’s journal using get_journal. Walk me through checking off completed habits (log_habit) and recording my 3-line Micro-Journal (save_journal: one win, one bottleneck, tomorrow’s #1 priority).',
            },
          },
        ],
      };
    default:
      throw new Error(`Unknown prompt: ${name}`);
  }
}

export function handleMcpJsonRpc(
  getDb: () => YouDatabase,
  rawMessage: unknown,
  onMutated?: () => void
): JsonRpcResponse | null {
  if (!isRecord(rawMessage)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC request object.' },
    };
  }

  const req = rawMessage as JsonRpcRequest;
  const hasId = req.id !== undefined && req.id !== null;
  const id = hasId ? (req.id as string | number) : null;
  const method = typeof req.method === 'string' ? req.method : '';

  // Notifications have no id and expect no response
  if (!hasId && method.startsWith('notifications/')) {
    return null;
  }

  if (!method) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Missing JSON-RPC "method".' },
    };
  }

  const params: JsonObject = isRecord(req.params) ? req.params : {};

  try {
    switch (method) {
      case 'initialize': {
        const clientVersion = asString(params.protocolVersion);
        const negotiated =
          clientVersion && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(clientVersion)
            ? clientVersion
            : SUPPORTED_PROTOCOL_VERSIONS[0];
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: negotiated,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: {
              name: MCP_SERVER_NAME,
              version: MCP_SERVER_VERSION,
            },
            instructions:
              'YOU is a local-first 9×9 Harada Method (Mandala Chart) & habit execution studio backed by a single-file .mmb SQLite database. Start with get_workspace_overview or get_sheet to inspect the user’s live goals, 8 pillars (pillar_index 0..7), 64 daily action boxes (slot 0..7), focused daily habits, streaks, blind spots, reminders, micro-journals, and snapshots. Always respect existing user data: prefer create_new: true when creating a fresh plan if the active sheet has content, or only_empty: true when brainstorming/filling blank boxes.',
          },
        };
      }

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

      case 'tools/call': {
        const toolName = asNonEmptyString(params.name);
        if (!toolName) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'tools/call requires a string "name".' },
          };
        }
        try {
          const { result } = executeTool(getDb(), toolName, params.arguments, onMutated);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(result, null, 2),
                },
              ],
              isError: false,
            },
          };
        } catch (toolErr: unknown) {
          const msg = toolErr instanceof Error ? toolErr.message : String(toolErr);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: `Error: ${msg}` }],
              isError: true,
            },
          };
        }
      }

      case 'resources/list':
        return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };

      case 'resources/read': {
        const uri = asNonEmptyString(params.uri);
        if (!uri) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'resources/read requires a string "uri".' },
          };
        }
        const content = readResource(getDb(), uri);
        return { jsonrpc: '2.0', id, result: { contents: [content] } };
      }

      case 'prompts/list':
        return { jsonrpc: '2.0', id, result: { prompts: MCP_PROMPTS } };

      case 'prompts/get': {
        const name = asNonEmptyString(params.name);
        if (!name) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'prompts/get requires a string "name".' },
          };
        }
        const promptArgs = isRecord(params.arguments) ? params.arguments : {};
        return { jsonrpc: '2.0', id, result: getPrompt(name, promptArgs) };
      }

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: msg },
    };
  }
}
