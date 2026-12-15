import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { ALL_DAYS, PILLAR_BLOCKS, formatDateISO } from '../shared/grid';
import type {
  AgentActionResult,
  AgentPendingActionItem,
  AgentPendingApproval,
  AgentRunResponse,
  AppSettings,
  CellWithStats,
  DayKey,
  PaperThemeId,
  Reminder,
} from '../shared/types';
import type { YouDatabase } from './database';

const execFileAsync = promisify(execFile);

const VALID_THEMES: readonly PaperThemeId[] = [
  'washi-cream',
  'muji-grid',
  'archival-kraft',
  'sage-ledger',
  'kyoto-indigo',
  'pastel-mandala',
] as const;

const VALID_TABS = ['grid', 'today', 'reminders', 'insights', 'snapshots', 'settings'] as const;
type ValidTab = (typeof VALID_TABS)[number];

const VALID_REMINDER_KINDS: readonly Reminder['kind'][] = [
  'habit',
  'morning_sheet',
  'evening_journal',
  'custom',
] as const;

const VALID_MOODS = ['focused', 'steady', 'stretched', 'grateful'] as const;

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// ==================== STRICT TYPE & ERROR HELPERS (ZERO `any`) ====================

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(err: unknown, fallback = 'Unexpected error'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asOptionalInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined;
  return value;
}

function asIntInRange(value: unknown, min: number, max: number): number | undefined {
  const n = asOptionalInt(value);
  if (n === undefined || n < min || n > max) return undefined;
  return n;
}

function asOptionalHexOrEmpty(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return undefined;
}

function asOptionalDateISO(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

function asOptionalTimeHHMM(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return undefined;
  return trimmed;
}

function asDayKeys(value: unknown): DayKey[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parsed = value
    .filter((v): v is string => typeof v === 'string')
    .map((d) => d.trim().toLowerCase().slice(0, 3))
    .filter((d): d is DayKey => (ALL_DAYS as readonly string[]).includes(d));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : undefined;
}

function asReminderKind(value: unknown): Reminder['kind'] | undefined {
  if (typeof value !== 'string') return undefined;
  return (VALID_REMINDER_KINDS as readonly string[]).includes(value)
    ? (value as Reminder['kind'])
    : undefined;
}

function asThemeId(value: unknown): PaperThemeId | undefined {
  if (typeof value !== 'string') return undefined;
  return (VALID_THEMES as readonly string[]).includes(value) ? (value as PaperThemeId) : undefined;
}

function asValidTab(value: unknown): ValidTab | undefined {
  if (typeof value !== 'string') return undefined;
  return (VALID_TABS as readonly string[]).includes(value) ? (value as ValidTab) : undefined;
}

// ==================== STRICT DISCRIMINATED UNION FOR ALL 20 AGENT ACTIONS ====================

interface BuildFullSheetPillarArg {
  name: string;
  color?: string;
  actions: string[];
  focus_indices?: number[];
}

interface BuildFullSheetReminderArg {
  title: string;
  body: string;
  time_hhmm: string;
  days: DayKey[];
  kind: Reminder['kind'];
}

export type ValidatedAgentAction =
  | {
      tool: 'build_full_sheet';
      args: {
        create_new: boolean;
        title: string;
        subtitle: string;
        year?: number;
        core_goal?: string;
        core_color?: string;
        pillars: BuildFullSheetPillarArg[];
        reminders: BuildFullSheetReminderArg[];
      };
    }
  | { tool: 'create_chart'; args: { title: string; subtitle?: string; year?: number } }
  | { tool: 'rename_chart'; args: { chart_id?: number; title?: string; subtitle?: string; year?: number } }
  | { tool: 'switch_chart'; args: { chart_id?: number; title?: string } }
  | { tool: 'delete_chart'; args: { chart_id?: number; title?: string } }
  | { tool: 'set_core_goal'; args: { text?: string; color_tag?: string } }
  | { tool: 'set_pillar'; args: { pillar_index?: number; match_name?: string; name?: string; color_tag?: string } }
  | {
      tool: 'fill_pillar_actions';
      args: {
        pillar_index?: number;
        pillar_name?: string;
        actions: string[];
        focus_indices: number[];
        color_tag?: string;
      };
    }
  | {
      tool: 'set_cell';
      args: {
        cell_id?: number;
        grid_x?: number;
        grid_y?: number;
        pillar_index?: number;
        slot?: number;
        habit_text?: string;
        text?: string;
        notes?: string;
        is_active_focus?: boolean;
        color_tag?: string;
      };
    }
  | {
      tool: 'clear_cell';
      args: { cell_id?: number; grid_x?: number; grid_y?: number; pillar_index?: number; slot?: number; habit_text?: string };
    }
  | {
      tool: 'clear_pillar';
      args: { pillar_index?: number; pillar_name?: string; include_header: boolean };
    }
  | {
      tool: 'color_block';
      args: { block_x?: number; block_y?: number; pillar_index?: number; pillar_name?: string; color_tag: string };
    }
  | {
      tool: 'check_habit';
      args: { cell_id?: number; habit_text?: string; completed: boolean; date?: string; notes?: string };
    }
  | {
      tool: 'create_reminder';
      args: {
        title: string;
        body: string;
        time_hhmm: string;
        days: DayKey[];
        habit_text?: string;
        cell_id?: number;
        kind?: Reminder['kind'];
        sound: boolean;
      };
    }
  | {
      tool: 'update_reminder';
      args: { id?: number; match_title?: string; title?: string; time_hhmm?: string; enabled?: boolean; days?: DayKey[] };
    }
  | { tool: 'delete_reminder'; args: { id?: number; match_title?: string } }
  | {
      tool: 'save_journal';
      args: { date?: string; win?: string; bottleneck?: string; tomorrow_priority?: string; mood?: string };
    }
  | { tool: 'create_snapshot'; args: { label: string; note: string } }
  | {
      tool: 'update_settings';
      args: { theme?: PaperThemeId; paperGrain?: number; decayDays?: number; notificationsEnabled?: boolean };
    }
  | { tool: 'navigate'; args: { tab?: ValidTab; fullScreen?: boolean } };

type ValidationOutcome =
  | { ok: true; action: ValidatedAgentAction }
  | { ok: false; tool: string; error: string };

function validateRawAction(raw: unknown): ValidationOutcome {
  if (!isRecord(raw) || typeof raw.tool !== 'string') {
    return { ok: false, tool: 'unknown', error: 'Action entry must be an object with a string "tool" field.' };
  }
  const tool = raw.tool.trim();
  const args: JsonObject = isRecord(raw.args) ? raw.args : {};

  switch (tool) {
    case 'build_full_sheet': {
      const title = asNonEmptyString(args.title) ?? 'My Harada Sheet';
      const subtitle = asOptionalString(args.subtitle)?.trim() || '9×9 Life Architecture';
      const year = asIntInRange(args.year, 1900, 2200);
      const core_goal = asNonEmptyString(args.core_goal);
      const core_color = asOptionalHexOrEmpty(args.core_color);

      if (!Array.isArray(args.pillars) || args.pillars.length === 0) {
        return { ok: false, tool, error: 'build_full_sheet requires a non-empty "pillars" array.' };
      }

      const pillars: BuildFullSheetPillarArg[] = [];
      for (const rawPillar of args.pillars.slice(0, 8)) {
        if (!isRecord(rawPillar)) continue;
        const name = asOptionalString(rawPillar.name)?.trim() ?? '';
        const color = asOptionalHexOrEmpty(rawPillar.color);
        const actions = Array.isArray(rawPillar.actions)
          ? rawPillar.actions
              .filter((a): a is string => typeof a === 'string')
              .map((a) => a.trim())
              .slice(0, 8)
          : [];
        const focus_indices = Array.isArray(rawPillar.focus_indices)
          ? rawPillar.focus_indices
              .map((n) => asIntInRange(n, 0, 7))
              .filter((n): n is number => n !== undefined)
          : [];
        pillars.push({ name, color, actions, focus_indices });
      }

      const reminders: BuildFullSheetReminderArg[] = [];
      if (Array.isArray(args.reminders)) {
        for (const rawRem of args.reminders.slice(0, 5)) {
          if (!isRecord(rawRem)) continue;
          const rTitle = asNonEmptyString(rawRem.title);
          if (!rTitle) continue;
          reminders.push({
            title: rTitle,
            body: asOptionalString(rawRem.body)?.trim() ?? '',
            time_hhmm: asOptionalTimeHHMM(rawRem.time_hhmm) ?? '08:00',
            days: asDayKeys(rawRem.days) ?? [...ALL_DAYS],
            kind: asReminderKind(rawRem.kind) ?? 'custom',
          });
        }
      }

      return {
        ok: true,
        action: {
          tool: 'build_full_sheet',
          args: {
            create_new: asOptionalBoolean(args.create_new) ?? false,
            title,
            subtitle,
            year,
            core_goal,
            core_color,
            pillars,
            reminders,
          },
        },
      };
    }

    case 'create_chart': {
      const title = asNonEmptyString(args.title);
      if (!title) return { ok: false, tool, error: 'create_chart requires a non-empty string "title".' };
      return {
        ok: true,
        action: {
          tool: 'create_chart',
          args: {
            title,
            subtitle: asOptionalString(args.subtitle),
            year: asIntInRange(args.year, 1900, 2200),
          },
        },
      };
    }

    case 'rename_chart': {
      return {
        ok: true,
        action: {
          tool: 'rename_chart',
          args: {
            chart_id: asOptionalInt(args.chart_id),
            title: asNonEmptyString(args.title),
            subtitle: asOptionalString(args.subtitle),
            year: asIntInRange(args.year, 1900, 2200),
          },
        },
      };
    }

    case 'switch_chart': {
      const chart_id = asOptionalInt(args.chart_id);
      const title = asNonEmptyString(args.title);
      if (chart_id === undefined && !title) {
        return { ok: false, tool, error: 'switch_chart requires "chart_id" or "title".' };
      }
      return { ok: true, action: { tool: 'switch_chart', args: { chart_id, title } } };
    }

    case 'delete_chart': {
      const chart_id = asOptionalInt(args.chart_id);
      const title = asNonEmptyString(args.title);
      if (chart_id === undefined && !title) {
        return { ok: false, tool, error: 'delete_chart requires an explicit "chart_id" or exact "title".' };
      }
      return { ok: true, action: { tool: 'delete_chart', args: { chart_id, title } } };
    }

    case 'set_core_goal': {
      const text = asOptionalString(args.text);
      const color_tag = asOptionalHexOrEmpty(args.color_tag);
      if (text === undefined && color_tag === undefined) {
        return { ok: false, tool, error: 'set_core_goal requires "text" or valid hex "color_tag".' };
      }
      return { ok: true, action: { tool: 'set_core_goal', args: { text, color_tag } } };
    }

    case 'set_pillar': {
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const match_name = asNonEmptyString(args.match_name);
      const name = asOptionalString(args.name);
      const color_tag = asOptionalHexOrEmpty(args.color_tag);
      if (name === undefined && color_tag === undefined) {
        return { ok: false, tool, error: 'set_pillar requires "name" or valid hex "color_tag".' };
      }
      return {
        ok: true,
        action: { tool: 'set_pillar', args: { pillar_index, match_name, name, color_tag } },
      };
    }

    case 'fill_pillar_actions': {
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const pillar_name = asNonEmptyString(args.pillar_name);
      if (pillar_index === undefined && !pillar_name) {
        return { ok: false, tool, error: 'fill_pillar_actions requires "pillar_index" (0..7) or "pillar_name".' };
      }
      if (!Array.isArray(args.actions)) {
        return { ok: false, tool, error: 'fill_pillar_actions requires an "actions" string array.' };
      }
      const actions = args.actions
        .filter((a): a is string => typeof a === 'string')
        .map((a) => a.trim())
        .slice(0, 8);
      const focus_indices = Array.isArray(args.focus_indices)
        ? args.focus_indices
            .map((n) => asIntInRange(n, 0, 7))
            .filter((n): n is number => n !== undefined)
        : [];
      const color_tag = asOptionalHexOrEmpty(args.color_tag);
      return {
        ok: true,
        action: {
          tool: 'fill_pillar_actions',
          args: { pillar_index, pillar_name, actions, focus_indices, color_tag },
        },
      };
    }

    case 'set_cell': {
      const cell_id = asOptionalInt(args.cell_id);
      const grid_x = asIntInRange(args.grid_x, 0, 8);
      const grid_y = asIntInRange(args.grid_y, 0, 8);
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const slot = asIntInRange(args.slot, 0, 7);
      const habit_text = asNonEmptyString(args.habit_text);
      const hasTarget =
        cell_id !== undefined ||
        (grid_x !== undefined && grid_y !== undefined) ||
        (pillar_index !== undefined && slot !== undefined) ||
        habit_text !== undefined;
      if (!hasTarget) {
        return { ok: false, tool, error: 'set_cell requires valid cell_id, (grid_x, grid_y), (pillar_index, slot), or habit_text.' };
      }
      if (args.color_tag !== undefined && asOptionalHexOrEmpty(args.color_tag) === undefined) {
        return { ok: false, tool, error: 'set_cell color_tag must be a #RRGGBB hex string or empty string "".' };
      }
      return {
        ok: true,
        action: {
          tool: 'set_cell',
          args: {
            cell_id,
            grid_x,
            grid_y,
            pillar_index,
            slot,
            habit_text,
            text: asOptionalString(args.text),
            notes: asOptionalString(args.notes),
            is_active_focus: asOptionalBoolean(args.is_active_focus),
            color_tag: asOptionalHexOrEmpty(args.color_tag),
          },
        },
      };
    }

    case 'clear_cell': {
      const cell_id = asOptionalInt(args.cell_id);
      const grid_x = asIntInRange(args.grid_x, 0, 8);
      const grid_y = asIntInRange(args.grid_y, 0, 8);
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const slot = asIntInRange(args.slot, 0, 7);
      const habit_text = asNonEmptyString(args.habit_text);
      const hasTarget =
        cell_id !== undefined ||
        (grid_x !== undefined && grid_y !== undefined) ||
        (pillar_index !== undefined && slot !== undefined) ||
        habit_text !== undefined;
      if (!hasTarget) {
        return { ok: false, tool, error: 'clear_cell requires a valid target identifier.' };
      }
      return {
        ok: true,
        action: { tool: 'clear_cell', args: { cell_id, grid_x, grid_y, pillar_index, slot, habit_text } },
      };
    }

    case 'clear_pillar': {
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const pillar_name = asNonEmptyString(args.pillar_name);
      if (pillar_index === undefined && !pillar_name) {
        return { ok: false, tool, error: 'clear_pillar requires "pillar_index" (0..7) or "pillar_name".' };
      }
      return {
        ok: true,
        action: {
          tool: 'clear_pillar',
          args: { pillar_index, pillar_name, include_header: asOptionalBoolean(args.include_header) ?? false },
        },
      };
    }

    case 'color_block': {
      const block_x = asIntInRange(args.block_x, 0, 2);
      const block_y = asIntInRange(args.block_y, 0, 2);
      const pillar_index = asIntInRange(args.pillar_index, 0, 7);
      const pillar_name = asNonEmptyString(args.pillar_name);
      const color_tag = asOptionalHexOrEmpty(args.color_tag);
      if (color_tag === undefined) {
        return { ok: false, tool, error: 'color_block requires a valid #RRGGBB hex color or "" to reset.' };
      }
      if ((block_x === undefined || block_y === undefined) && pillar_index === undefined && !pillar_name) {
        return { ok: false, tool, error: 'color_block requires block coordinates or a pillar.' };
      }
      return {
        ok: true,
        action: { tool: 'color_block', args: { block_x, block_y, pillar_index, pillar_name, color_tag } },
      };
    }

    case 'check_habit': {
      const cell_id = asOptionalInt(args.cell_id);
      const habit_text = asNonEmptyString(args.habit_text);
      if (cell_id === undefined && !habit_text) {
        return { ok: false, tool, error: 'check_habit requires "cell_id" or "habit_text".' };
      }
      return {
        ok: true,
        action: {
          tool: 'check_habit',
          args: {
            cell_id,
            habit_text,
            completed: asOptionalBoolean(args.completed) ?? true,
            date: asOptionalDateISO(args.date),
            notes: asOptionalString(args.notes),
          },
        },
      };
    }

    case 'create_reminder': {
      const title = asNonEmptyString(args.title) ?? asNonEmptyString(args.habit_text);
      if (!title) return { ok: false, tool, error: 'create_reminder requires a "title".' };
      const time_hhmm = asOptionalTimeHHMM(args.time_hhmm);
      if (!time_hhmm) return { ok: false, tool, error: 'create_reminder requires valid 24-hour "time_hhmm" (HH:MM).' };
      return {
        ok: true,
        action: {
          tool: 'create_reminder',
          args: {
            title,
            body: asOptionalString(args.body)?.trim() ?? '',
            time_hhmm,
            days: asDayKeys(args.days) ?? [...ALL_DAYS],
            habit_text: asNonEmptyString(args.habit_text),
            cell_id: asOptionalInt(args.cell_id),
            kind: asReminderKind(args.kind),
            sound: asOptionalBoolean(args.sound) ?? true,
          },
        },
      };
    }

    case 'update_reminder': {
      const id = asOptionalInt(args.id);
      const match_title = asNonEmptyString(args.match_title);
      if (id === undefined && !match_title) {
        return { ok: false, tool, error: 'update_reminder requires "id" or "match_title".' };
      }
      return {
        ok: true,
        action: {
          tool: 'update_reminder',
          args: {
            id,
            match_title,
            title: asNonEmptyString(args.title),
            time_hhmm: asOptionalTimeHHMM(args.time_hhmm),
            enabled: asOptionalBoolean(args.enabled),
            days: asDayKeys(args.days),
          },
        },
      };
    }

    case 'delete_reminder': {
      const id = asOptionalInt(args.id);
      const match_title = asNonEmptyString(args.match_title);
      if (id === undefined && !match_title) {
        return { ok: false, tool, error: 'delete_reminder requires "id" or "match_title".' };
      }
      return { ok: true, action: { tool: 'delete_reminder', args: { id, match_title } } };
    }

    case 'save_journal': {
      const moodRaw = asNonEmptyString(args.mood);
      const mood = moodRaw && (VALID_MOODS as readonly string[]).includes(moodRaw) ? moodRaw : undefined;
      return {
        ok: true,
        action: {
          tool: 'save_journal',
          args: {
            date: asOptionalDateISO(args.date),
            win: asOptionalString(args.win),
            bottleneck: asOptionalString(args.bottleneck),
            tomorrow_priority: asOptionalString(args.tomorrow_priority),
            mood,
          },
        },
      };
    }

    case 'create_snapshot': {
      const label = asNonEmptyString(args.label) ?? `Snapshot ${formatDateISO()}`;
      return {
        ok: true,
        action: { tool: 'create_snapshot', args: { label, note: asOptionalString(args.note) ?? '' } },
      };
    }

    case 'update_settings': {
      return {
        ok: true,
        action: {
          tool: 'update_settings',
          args: {
            theme: asThemeId(args.theme),
            paperGrain: asIntInRange(args.paperGrain, 0, 100),
            decayDays: asIntInRange(args.decayDays, 1, 30),
            notificationsEnabled: asOptionalBoolean(args.notificationsEnabled),
          },
        },
      };
    }

    case 'navigate': {
      return {
        ok: true,
        action: {
          tool: 'navigate',
          args: {
            tab: asValidTab(args.tab),
            fullScreen: asOptionalBoolean(args.fullScreen),
          },
        },
      };
    }

    default:
      return { ok: false, tool, error: `Unsupported tool "${tool}".` };
  }
}

// ==================== PENDING APPROVAL QUEUE (SAFETY GATE) ====================

interface StoredProposal {
  id: string;
  createdAt: number;
  activeChartId: number;
  actions: ValidatedAgentAction[];
  willAutoSnapshot: boolean;
}

const pendingProposals = new Map<string, StoredProposal>();
const PROPOSAL_TTL_MS = 30 * 60 * 1000;

function pruneExpiredProposals(): void {
  const cutoff = Date.now() - PROPOSAL_TTL_MS;
  for (const [id, prop] of pendingProposals.entries()) {
    if (prop.createdAt < cutoff) pendingProposals.delete(id);
  }
  while (pendingProposals.size > 20) {
    const oldestKey = pendingProposals.keys().next().value;
    if (oldestKey) pendingProposals.delete(oldestKey);
    else break;
  }
}

// ==================== LLM HTTP CLIENT (TYPED RESPONSES, ZERO `any`) ====================

interface AnthropicResponse {
  content?: Array<{ text?: string }>;
}

interface OllamaChatResponse {
  message?: { content?: string };
}

interface OpenAiChatResponse {
  choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
}

interface ModelsListResponse {
  data?: Array<{ id?: string }>;
  models?: Array<{ name?: string; id?: string }>;
}

interface WhisperResponse {
  text?: string;
}

function parseCleanApiError(providerLabel: string, status: number, rawBody: string, statusText: string): string {
  const trimmed = (rawBody || '').trim();
  let detail = '';
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isRecord(parsed)) {
      if (typeof parsed.detail === 'string') detail = parsed.detail;
      else if (isRecord(parsed.error) && typeof parsed.error.message === 'string') detail = parsed.error.message;
      else if (typeof parsed.error === 'string') detail = parsed.error;
      else if (typeof parsed.message === 'string') detail = parsed.message;
    }
  } catch {
    detail = trimmed.slice(0, 220);
  }
  const msg = detail || statusText || 'Request failed';
  if (status === 410 || status === 404) {
    return `${providerLabel} (${status}): ${msg} Click "Fetch Live Models" in Settings to pick an active model.`;
  }
  if (status === 401 || status === 403) {
    return `${providerLabel} authentication failed (${status}): Check that your API key is valid and active.`;
  }
  return `${providerLabel} error (${status}): ${msg}`;
}

export async function callUniversalLlm(
  settings: AppSettings,
  messages: LlmMessage[],
  opts?: { temperature?: number; maxTokens?: number }
): Promise<string> {
  const provider = settings.aiProvider || 'openai';
  const base = (settings.aiEndpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = (settings.aiApiKey || '').trim();
  const model = (settings.aiModel || 'gpt-4o-mini').trim();
  const temperature = opts?.temperature ?? 0.4;
  const maxTokens = opts?.maxTokens ?? 8192;

  const isAnthropic = provider === 'anthropic' || base.includes('api.anthropic.com');
  const isNativeOllama = provider === 'ollama' && !base.endsWith('/v1');

  if (!apiKey && provider !== 'ollama' && provider !== 'custom') {
    throw new Error(
      `Missing API key for ${provider.toUpperCase()}. Open "Themes & .mmb" → AI Agent Provider to add your key (or switch to local Ollama).`
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);

  try {
    if (isAnthropic) {
      const systemMsg = messages.find((m) => m.role === 'system')?.content || '';
      const chatMsgs = messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));
      const url = base.endsWith('/messages') ? base : `${base}/messages`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: systemMsg,
          messages: chatMsgs,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(parseCleanApiError('Anthropic', resp.status, errBody, resp.statusText));
      }
      const data = (await resp.json()) as AnthropicResponse;
      return Array.isArray(data.content) ? data.content.map((b) => b.text ?? '').join('') : '';
    }

    if (isNativeOllama) {
      const resp = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: { temperature, num_predict: maxTokens },
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(parseCleanApiError('Ollama', resp.status, errBody, resp.statusText));
      }
      const data = (await resp.json()) as OllamaChatResponse;
      return data.message?.content ?? '';
    }

    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    if (base.includes('openrouter.ai')) {
      headers['HTTP-Referer'] = 'https://youapp.local';
      headers['X-Title'] = 'YOU — Arrange Your Life';
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(parseCleanApiError(provider.toUpperCase(), resp.status, errBody, resp.statusText));
    }

    const data = (await resp.json()) as OpenAiChatResponse;
    const messageObj = data.choices?.[0]?.message;
    const content = typeof messageObj?.content === 'string' ? messageObj.content.trim() : '';
    if (content) return content;
    // If a reasoning model exhausted max_tokens inside reasoning_content without producing final content,
    // never treat raw chain-of-thought text as a final answer!
    if (typeof messageObj?.reasoning_content === 'string' && messageObj.reasoning_content.trim()) {
      throw new Error(
        'The reasoning model ran out of thinking tokens before finishing its final answer. Try again or switch to a direct instruct model like meta/llama-3.3-70b-instruct.'
      );
    }
    return '';
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('AI request timed out after 90 seconds.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function listProviderModels(
  settings: AppSettings
): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  const provider = settings.aiProvider || 'openai';
  const base = (settings.aiEndpoint || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const apiKey = (settings.aiApiKey || '').trim();

  if (provider === 'anthropic' || base.includes('api.anthropic.com')) {
    return {
      ok: true,
      models: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const isNativeOllama = provider === 'ollama' && !base.endsWith('/v1');
    const url = isNativeOllama ? `${base}/api/tags` : `${base}/models`;
    const headers: Record<string, string> = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const resp = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return { ok: false, error: parseCleanApiError(provider.toUpperCase(), resp.status, errBody, resp.statusText) };
    }
    const data = (await resp.json()) as ModelsListResponse;
    let models: string[] = [];
    if (Array.isArray(data.data)) {
      models = data.data.map((m) => m.id ?? '').filter(Boolean);
    } else if (Array.isArray(data.models)) {
      models = data.models.map((m) => m.name ?? m.id ?? '').filter(Boolean);
    }
    models = Array.from(new Set(models)).sort((a, b) => a.localeCompare(b));
    if (models.length === 0) {
      return { ok: false, error: 'Provider returned an empty model list.' };
    }
    return { ok: true, models };
  } catch (err: unknown) {
    return { ok: false, error: getErrorMessage(err, 'Failed to fetch live models.') };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testAiProviderConnection(
  settings: AppSettings
): Promise<{ ok: boolean; latencyMs?: number; model?: string; error?: string }> {
  const start = Date.now();
  try {
    const reply = await callUniversalLlm(
      settings,
      [
        { role: 'system', content: 'Reply with only the word OK.' },
        { role: 'user', content: 'Ping' },
      ],
      { temperature: 0, maxTokens: 64 }
    );
    return {
      ok: Boolean(reply.trim()),
      latencyMs: Date.now() - start,
      model: settings.aiModel,
    };
  } catch (err: unknown) {
    return { ok: false, error: getErrorMessage(err, 'Connection test failed.') };
  }
}

export async function brainstormActionsWithProvider(
  settings: AppSettings,
  params: { goal: string; pillar: string; existingActions: string[] }
): Promise<{ ok: boolean; actions?: string[]; error?: string }> {
  try {
    const prompt = [
      `Brainstorm exactly 8 concrete, daily-controllable, concise action habits (each 3 to 7 words max) for the Harada pillar "${params.pillar}" supporting the main goal "${params.goal}".`,
      params.existingActions.filter(Boolean).length > 0
        ? `Avoid duplicating these existing habits: ${params.existingActions.filter(Boolean).join('; ')}.`
        : '',
      'Respond with ONLY a valid JSON array of 8 short habit strings, e.g. ["Walk 8,000 steps daily", "Read 20 pages before bed"]. No markdown, no explanations, no numbering.',
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await callUniversalLlm(
      settings,
      [
        {
          role: 'system',
          content:
            'You are a concise Harada Method coach. Output ONLY a raw JSON array of 8 short habit strings. Never output constraints, reasoning, or prose.',
        },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.65, maxTokens: 4096 }
    );

    const cleanedRaw = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .replace(/```(?:json)?/gi, '')
      .replace(/```/g, '')
      .trim();

    // Strict JSON array extraction ONLY — never split chain-of-thought prose into habit boxes!
    const match = cleanedRaw.match(/\[[\s\S]*\]/);
    if (!match) {
      return {
        ok: false,
        error: 'The model did not return a clean habit list. Try clicking Brainstorm again (or use an instruct model like meta/llama-3.3-70b-instruct).',
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return {
        ok: false,
        error: 'Could not parse the brainstormed habits cleanly. Please try again.',
      };
    }

    if (!Array.isArray(parsed)) {
      return { ok: false, error: 'Model returned an unexpected format instead of a habit list.' };
    }

    const actions = parsed
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.replace(/^[\d.)\-*\s]+/, '').trim())
      .filter((s) => s.length >= 3 && s.length <= 90 && !/^(constraints|the user wants|avoid duplicating)/i.test(s))
      .slice(0, 8);

    if (actions.length === 0) {
      return { ok: false, error: 'Model returned no usable action habits. Please try again.' };
    }
    return { ok: true, actions };
  } catch (err: unknown) {
    return { ok: false, error: getErrorMessage(err, 'Failed to brainstorm actions.') };
  }
}

// ==================== WORKSPACE SNAPSHOT & SYSTEM PROMPT ====================

function buildWorkspaceSnapshot(db: YouDatabase, activeChartId: number): string {
  const today = formatDateISO();
  const charts = db.listCharts();
  const settings = db.getSettings();
  const targetChartId = charts.some((c) => c.id === activeChartId) ? activeChartId : charts[0]?.id;
  if (!targetChartId) return 'No charts exist yet.';

  const bundle = db.getChartBundle(targetChartId, today);
  const reminders = db.listReminders(targetChartId);
  const journal = db.getJournalEntry(targetChartId, today);
  const snapshots = db.listSnapshots(targetChartId);

  const coreCell = bundle.cells.find((c) => c.type === 'core');
  const filledActionsCount = bundle.cells.filter((c) => c.type === 'action' && c.text.trim().length > 0).length;

  const pillarsSummary = PILLAR_BLOCKS.map((pb) => {
    const center = bundle.cells.find(
      (c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY
    );
    const actions: Array<{
      slot: number;
      cell_id: number;
      x: number;
      y: number;
      text: string;
      focus?: boolean;
      done?: boolean;
      streak?: number;
      decaying?: boolean;
    }> = [];
    let slot = 0;
    for (let ly = 0; ly < 3; ly++) {
      for (let lx = 0; lx < 3; lx++) {
        if (lx === 1 && ly === 1) continue;
        const gx = pb.blockX * 3 + lx;
        const gy = pb.blockY * 3 + ly;
        const cell = bundle.cells.find((c) => c.grid_x === gx && c.grid_y === gy);
        if (cell && cell.text.trim()) {
          actions.push({
            slot,
            cell_id: cell.id,
            x: gx,
            y: gy,
            text: cell.text,
            ...(cell.is_active_focus === 1 ? { focus: true } : {}),
            ...(cell.completed_today ? { done: true } : {}),
            ...(cell.current_streak > 0 ? { streak: cell.current_streak } : {}),
            ...(cell.is_decaying ? { decaying: true } : {}),
          });
        }
        slot++;
      }
    }
    return {
      pillar_index: pb.pillarIndex,
      name: center?.text || '',
      filled: actions.length,
      actions,
    };
  });

  return JSON.stringify({
    today,
    active_chart: {
      id: bundle.chart.id,
      title: bundle.chart.title,
      year: bundle.chart.year,
      is_mostly_empty: filledActionsCount < 8,
      filled_actions: filledActionsCount,
    },
    all_charts: charts.map((c) => ({ id: c.id, title: c.title, year: c.year })),
    core_goal: coreCell?.text || '',
    pillars: pillarsSummary,
    reminders: reminders.map((r) => ({
      id: r.id,
      title: r.title,
      time_hhmm: r.time_hhmm,
      days: r.days,
      enabled: r.enabled,
    })),
    today_journal: journal
      ? {
          win: journal.win,
          bottleneck: journal.bottleneck,
          tomorrow_priority: journal.tomorrow_priority,
          mood: journal.mood,
        }
      : null,
    snapshots_count: snapshots.length,
    theme: settings.theme,
  });
}

const AGENT_SYSTEM_PROMPT = `You are YOU — a warm, sharp, deeply capable personal life-architecture coach built directly into the YOU desktop Harada Method (9x9 Mandala) app.

YOUR PERSONALITY & HUMAN VOICE:
- Speak like a trusted, thoughtful, concise human coach and chief-of-staff — warm, clear, encouraging, grounded, and natural.
- NEVER mention JSON, tool names, cell IDs, coordinates, or technical internals in your "reply".
- Respect the user's existing work! For destructive changes (deleting a sheet, clearing a pillar/cell, deleting a reminder, or overwriting an existing filled sheet/pillar), the app will show the user a clear Approve / Don't Approve / Other confirmation card before applying — so explain clearly in your "reply" what you're proposing to remove or overwrite and ask for their approval.
- When the user asks to "brainstorm", "suggest", or "give ideas" for a pillar or goal without explicitly asking to overwrite their boxes, present the ideas cleanly as a numbered list in "reply" with "actions": [] and ask which ones they'd like placed — NEVER overwrite existing cells unprompted.
- For delete_chart, ALWAYS specify the exact chart_id (preferred) or exact full chart title from all_charts.

YOUR SPECIALIZED HARADA SKILLS:
1. Master Life Architect Skill (use "build_full_sheet"):
   - Craft 8 balanced pillars and 64 concrete, daily-controllable, concise habits (3 to 7 words each).
   - Pin 4 to 5 highest-leverage daily habits via focus_indices.
   - If the active sheet is blank (is_mostly_empty: true), set create_new: false; if the active sheet already has substantial work and the user asks for a new plan, prefer create_new: true so you don't overwrite their work unless they explicitly asked to replace it.
2. Blind Spot & Progress Coach Skill:
   - Analyze streaks, decaying habits, empty pillars, and journals in warm human prose.
3. Precision Control Skill:
   - Execute granular edits, coloring, check-offs, reminders, journals, snapshots, theme switches, or deletions accurately.

STRICT OUTPUT PROTOCOL:
Output ONLY a single raw JSON object (no markdown fences, no commentary outside JSON):
{
  "reply": "Warm, clear human-language response explaining what you did or what you're proposing for approval.",
  "actions": [
    { "tool": "<tool_name>", "args": { ... } }
  ]
}

AVAILABLE TOOLS:
1. build_full_sheet: { "create_new"?: boolean, "title": string, "subtitle"?: string, "year"?: number, "core_goal": string, "core_color"?: "#RRGGBB", "pillars": [{ "name": string, "color"?: "#RRGGBB", "actions": string[], "focus_indices"?: number[] }], "reminders"?: [{ "title": string, "body": string, "time_hhmm": "HH:MM", "days"?: string[], "kind"?: "morning_sheet"|"evening_journal"|"habit"|"custom" }] }
2. create_chart: { "title": string, "subtitle"?: string, "year"?: number }
3. rename_chart: { "chart_id"?: number, "title"?: string, "subtitle"?: string, "year"?: number }
4. switch_chart: { "chart_id"?: number, "title"?: string }
5. delete_chart: { "chart_id"?: number, "title"?: string } (MUST be exact chart_id or exact full title)
6. set_core_goal: { "text": string, "color_tag"?: "#RRGGBB" }
7. set_pillar: { "pillar_index"?: 0..7, "match_name"?: string, "name": string, "color_tag"?: "#RRGGBB" }
8. fill_pillar_actions: { "pillar_index"?: 0..7, "pillar_name"?: string, "actions": string[], "focus_indices"?: number[], "color_tag"?: "#RRGGBB" }
9. set_cell: { "cell_id"?: number, "grid_x"?: 0..8, "grid_y"?: 0..8, "pillar_index"?: 0..7, "slot"?: 0..7, "text"?: string, "notes"?: string, "is_active_focus"?: boolean, "color_tag"?: "#RRGGBB"|"" }
10. clear_cell: { "cell_id"?: number, "grid_x"?: 0..8, "grid_y"?: 0..8, "habit_text"?: string }
11. clear_pillar: { "pillar_index"?: 0..7, "pillar_name"?: string, "include_header"?: boolean }
12. color_block: { "block_x"?: 0..2, "block_y"?: 0..2, "pillar_index"?: 0..7, "pillar_name"?: string, "color_tag": "#RRGGBB"|"" }
13. check_habit: { "cell_id"?: number, "habit_text"?: string, "completed"?: boolean, "date"?: "YYYY-MM-DD", "notes"?: string }
14. create_reminder: { "title": string, "body"?: string, "time_hhmm": "HH:MM", "days"?: string[], "habit_text"?: string, "cell_id"?: number, "kind"?: "habit"|"morning_sheet"|"evening_journal"|"custom", "sound"?: boolean }
15. update_reminder: { "id"?: number, "match_title"?: string, "title"?: string, "time_hhmm"?: "HH:MM", "enabled"?: boolean, "days"?: string[] }
16. delete_reminder: { "id"?: number, "match_title"?: string }
17. save_journal: { "date"?: "YYYY-MM-DD", "win"?: string, "bottleneck"?: string, "tomorrow_priority"?: string, "mood"?: "focused"|"steady"|"stretched"|"grateful" }
18. create_snapshot: { "label": string, "note"?: string }
19. update_settings: { "theme"?: "washi-cream"|"muji-grid"|"archival-kraft"|"sage-ledger"|"kyoto-indigo"|"pastel-mandala", "paperGrain"?: number, "decayDays"?: number, "notificationsEnabled"?: boolean }
20. navigate: { "tab"?: "grid"|"today"|"reminders"|"insights"|"snapshots"|"settings", "fullScreen"?: boolean }`;

// ==================== BULLETPROOF JSON & TRUNCATED ACTION PARSER ====================

interface ExtractedAgentPayload {
  reply?: string;
  actions?: unknown[];
}

function extractJsonObject(raw: string): ExtractedAgentPayload {
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();

  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  if (fenced && fenced[1].trim().startsWith('{')) {
    cleaned = fenced[1].trim();
  }

  const tryParseObject = (text: string): ExtractedAgentPayload | null => {
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed)) {
        return {
          reply: typeof parsed.reply === 'string' ? parsed.reply : undefined,
          actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        };
      }
    } catch {
      return null;
    }
    return null;
  };

  const direct = tryParseObject(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const outer = tryParseObject(cleaned.slice(firstBrace, lastBrace + 1));
    if (outer) return outer;
  }

  // Truncated JSON recovery
  if (firstBrace !== -1) {
    const slice = cleaned.slice(firstBrace);
    let recoveredReply = '';
    const replyMatch = slice.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (replyMatch) {
      try {
        const parsedReply: unknown = JSON.parse(`"${replyMatch[1]}"`);
        recoveredReply = typeof parsedReply === 'string' ? parsedReply : replyMatch[1];
      } catch {
        recoveredReply = replyMatch[1];
      }
    }

    const recoveredActions: unknown[] = [];
    const actionsKeyIdx = slice.indexOf('"actions"');
    if (actionsKeyIdx !== -1) {
      const arrayStart = slice.indexOf('[', actionsKeyIdx);
      if (arrayStart !== -1) {
        let i = arrayStart + 1;
        while (i < slice.length) {
          while (i < slice.length && slice[i] !== '{') i++;
          if (i >= slice.length) break;

          const objStart = i;
          let depth = 0;
          let inStr = false;
          let escaped = false;
          let endIdx = -1;

          for (let j = objStart; j < slice.length; j++) {
            const ch = slice[j];
            if (inStr) {
              if (escaped) escaped = false;
              else if (ch === '\\') escaped = true;
              else if (ch === '"') inStr = false;
            } else {
              if (ch === '"') inStr = true;
              else if (ch === '{') depth++;
              else if (ch === '}') {
                depth--;
                if (depth === 0) {
                  endIdx = j;
                  break;
                }
              }
            }
          }

          if (endIdx !== -1) {
            try {
              const parsedAct: unknown = JSON.parse(slice.slice(objStart, endIdx + 1));
              if (isRecord(parsedAct) && typeof parsedAct.tool === 'string') {
                recoveredActions.push(parsedAct);
              }
            } catch {
              // skip malformed trailing entry
            }
            i = endIdx + 1;
          } else {
            break;
          }
        }
      }
    }

    if (recoveredActions.length > 0 || recoveredReply) {
      return { reply: recoveredReply || undefined, actions: recoveredActions };
    }
  }

  if (cleaned.startsWith('{') || cleaned.includes('"actions":')) {
    return {
      reply:
        'I ran into a formatting hiccup with that model’s response. Try sending your request again (or try a model like meta/llama-3.3-70b-instruct).',
      actions: [],
    };
  }

  return { reply: cleaned || 'Done.', actions: [] };
}

// ==================== TARGET RESOLUTION HELPERS ====================

function resolvePillarIndex(
  cells: CellWithStats[],
  pillarIndex?: number,
  pillarName?: string
): number | null {
  if (pillarIndex !== undefined && pillarIndex >= 0 && pillarIndex <= 7) {
    return pillarIndex;
  }
  if (pillarName && pillarName.trim()) {
    const q = pillarName.trim().toLowerCase();
    for (const pb of PILLAR_BLOCKS) {
      const center = cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      if (center && center.text.trim().toLowerCase() === q) return pb.pillarIndex;
    }
    const partialMatches = PILLAR_BLOCKS.filter((pb) => {
      const center = cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      return Boolean(center && center.text.trim().toLowerCase().includes(q));
    });
    if (partialMatches.length === 1) return partialMatches[0].pillarIndex;
  }
  return null;
}

function resolveCellByTarget(
  cells: CellWithStats[],
  target: {
    cell_id?: number;
    grid_x?: number;
    grid_y?: number;
    pillar_index?: number;
    slot?: number;
    habit_text?: string;
  }
): CellWithStats | null {
  if (target.cell_id !== undefined) {
    const byId = cells.find((c) => c.id === target.cell_id);
    if (byId) return byId;
  }
  if (target.grid_x !== undefined && target.grid_y !== undefined) {
    const byCoord = cells.find((c) => c.grid_x === target.grid_x && c.grid_y === target.grid_y);
    if (byCoord) return byCoord;
  }
  if (target.pillar_index !== undefined && target.slot !== undefined) {
    const pb = PILLAR_BLOCKS[target.pillar_index];
    if (pb) {
      let s = 0;
      for (let ly = 0; ly < 3; ly++) {
        for (let lx = 0; lx < 3; lx++) {
          if (lx === 1 && ly === 1) continue;
          if (s === target.slot) {
            return cells.find((c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly) ?? null;
          }
          s++;
        }
      }
    }
  }
  if (target.habit_text && target.habit_text.trim()) {
    const q = target.habit_text.trim().toLowerCase();
    const exact = cells.find((c) => c.text.trim().toLowerCase() === q);
    if (exact) return exact;
    const partials = cells.filter((c) => c.text.trim().toLowerCase().includes(q));
    if (partials.length === 1) return partials[0];
  }
  return null;
}

// Strict exact-match chart resolver for destructive delete_chart (NEVER vague title.includes!)
function resolveChartForDeletion(
  db: YouDatabase,
  args: { chart_id?: number; title?: string }
): { chart: ReturnType<YouDatabase['listCharts']>[0] } | { error: string } {
  const charts = db.listCharts();
  if (charts.length <= 1) {
    return { error: 'Cannot delete your last remaining sheet.' };
  }
  if (args.chart_id !== undefined) {
    const byId = charts.find((c) => c.id === args.chart_id);
    if (!byId) return { error: `No sheet found with ID #${args.chart_id}.` };
    return { chart: byId };
  }
  if (args.title) {
    const exactQuery = args.title.trim().toLowerCase();
    const exactMatches = charts.filter((c) => c.title.trim().toLowerCase() === exactQuery);
    if (exactMatches.length === 1) {
      return { chart: exactMatches[0] };
    }
    if (exactMatches.length > 1) {
      return { error: `Multiple sheets share the title "${args.title}". Specify the sheet ID to delete safely.` };
    }
    return {
      error: `Refused to delete: no sheet has the exact title "${args.title}". Available sheets: ${charts
        .map((c) => `"${c.title}"`)
        .join(', ')}.`,
    };
  }
  return { error: 'Specify an exact sheet ID or exact full sheet title to delete.' };
}

function resolveReminderExactFirst(
  reminders: Reminder[],
  args: { id?: number; match_title?: string }
): Reminder | null {
  if (args.id !== undefined) {
    return reminders.find((r) => r.id === args.id) ?? null;
  }
  if (args.match_title) {
    const q = args.match_title.trim().toLowerCase();
    const exact = reminders.find((r) => r.title.trim().toLowerCase() === q);
    if (exact) return exact;
    const partials = reminders.filter((r) => r.title.trim().toLowerCase().includes(q));
    if (partials.length === 1) return partials[0];
  }
  return null;
}

// ==================== DESTRUCTIVE CLASSIFICATION & HUMAN PREVIEW ====================

function classifyActionForApproval(
  db: YouDatabase,
  activeChartId: number,
  action: ValidatedAgentAction
): { requiresApproval: boolean; item: AgentPendingActionItem; validationError?: string } {
  const today = formatDateISO();
  const bundle = db.getChartBundle(activeChartId, today);

  switch (action.tool) {
    case 'delete_chart': {
      const resolved = resolveChartForDeletion(db, action.args);
      if ('error' in resolved) {
        return {
          requiresApproval: false,
          item: { tool: action.tool, severity: 'destructive', description: resolved.error },
          validationError: resolved.error,
        };
      }
      return {
        requiresApproval: true,
        item: {
          tool: action.tool,
          severity: 'destructive',
          description: `Delete entire sheet "${resolved.chart.title}" (#${resolved.chart.id}) and all its cells & history`,
        },
      };
    }

    case 'clear_pillar': {
      const pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.pillar_name);
      if (pIdx === null) {
        return {
          requiresApproval: false,
          item: { tool: action.tool, severity: 'destructive', description: 'Pillar not found' },
          validationError: `Could not unambiguously identify pillar "${action.args.pillar_name ?? action.args.pillar_index}".`,
        };
      }
      const pb = PILLAR_BLOCKS[pIdx];
      const header = bundle.cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      const filledCount = bundle.cells.filter(
        (c) => c.type === 'action' && c.block_x === pb.blockX && c.block_y === pb.blockY && c.text.trim().length > 0
      ).length;
      const label = header?.text.trim() || `Pillar ${pIdx + 1}`;
      return {
        requiresApproval: true,
        item: {
          tool: action.tool,
          severity: 'destructive',
          description: `Clear pillar "${label}" (${filledCount} filled ${filledCount === 1 ? 'habit' : 'habits'}${
            action.args.include_header ? ' + pillar title' : ''
          })`,
        },
      };
    }

    case 'clear_cell': {
      const cell = resolveCellByTarget(bundle.cells, action.args);
      if (!cell) {
        return {
          requiresApproval: false,
          item: { tool: action.tool, severity: 'destructive', description: 'Box not found' },
          validationError: `Could not unambiguously find box to clear.`,
        };
      }
      const preview = cell.text.trim() ? `"${cell.text.trim()}"` : `box (${cell.grid_x + 1}, ${cell.grid_y + 1})`;
      return {
        requiresApproval: true,
        item: {
          tool: action.tool,
          severity: 'destructive',
          description: `Clear ${preview} at (${cell.grid_x + 1}, ${cell.grid_y + 1})`,
        },
      };
    }

    case 'delete_reminder': {
      const reminders = db.listReminders(activeChartId);
      const found = resolveReminderExactFirst(reminders, action.args);
      if (!found) {
        return {
          requiresApproval: false,
          item: { tool: action.tool, severity: 'destructive', description: 'Reminder not found' },
          validationError: `Could not unambiguously find reminder "${action.args.match_title ?? action.args.id}".`,
        };
      }
      return {
        requiresApproval: true,
        item: {
          tool: action.tool,
          severity: 'destructive',
          description: `Delete reminder "${found.title}" (${found.time_hhmm})`,
        },
      };
    }

    case 'fill_pillar_actions': {
      const pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.pillar_name);
      if (pIdx === null) {
        return {
          requiresApproval: false,
          item: { tool: action.tool, severity: 'normal', description: 'Pillar not found' },
          validationError: `Could not find pillar "${action.args.pillar_name ?? action.args.pillar_index}".`,
        };
      }
      const pb = PILLAR_BLOCKS[pIdx];
      const existingFilled = bundle.cells.filter(
        (c) => c.type === 'action' && c.block_x === pb.blockX && c.block_y === pb.blockY && c.text.trim().length > 0
      ).length;
      const header = bundle.cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      const label = header?.text.trim() || `Pillar ${pIdx + 1}`;
      if (existingFilled > 0) {
        return {
          requiresApproval: true,
          item: {
            tool: action.tool,
            severity: 'overwrite',
            description: `Overwrite ${existingFilled} existing ${existingFilled === 1 ? 'habit' : 'habits'} in pillar "${label}" with ${action.args.actions.length} new habits`,
          },
        };
      }
      return {
        requiresApproval: false,
        item: {
          tool: action.tool,
          severity: 'normal',
          description: `Fill ${action.args.actions.length} habits in empty pillar "${label}"`,
        },
      };
    }

    case 'build_full_sheet': {
      const existingFilled = bundle.cells.filter((c) => c.text.trim().length > 0).length;
      if (!action.args.create_new && existingFilled >= 3) {
        return {
          requiresApproval: true,
          item: {
            tool: action.tool,
            severity: 'overwrite',
            description: `Overwrite existing sheet "${bundle.chart.title}" (${existingFilled} filled boxes) with "${action.args.title}"`,
          },
        };
      }
      return {
        requiresApproval: false,
        item: {
          tool: action.tool,
          severity: 'normal',
          description: `Build 9×9 sheet "${action.args.title}"`,
        },
      };
    }

    default: {
      return {
        requiresApproval: false,
        item: {
          tool: action.tool,
          severity: 'normal',
          description: describeNormalAction(action),
        },
      };
    }
  }
}

function describeNormalAction(action: ValidatedAgentAction): string {
  switch (action.tool) {
    case 'create_chart':
      return `Create new sheet "${action.args.title}"`;
    case 'rename_chart':
      return `Rename sheet${action.args.title ? ` to "${action.args.title}"` : ''}`;
    case 'switch_chart':
      return `Switch to sheet ${action.args.title ? `"${action.args.title}"` : `#${action.args.chart_id}`}`;
    case 'set_core_goal':
      return `Set central goal${action.args.text ? `: "${action.args.text}"` : ''}`;
    case 'set_pillar':
      return `Update pillar${action.args.name ? `: "${action.args.name}"` : ''}`;
    case 'fill_pillar_actions':
      return `Fill ${action.args.actions.length} habits in ${action.args.pillar_name ?? `Pillar ${(action.args.pillar_index ?? 0) + 1}`}`;
    case 'set_cell':
      return `Update box${action.args.text ? `: "${action.args.text}"` : ''}`;
    case 'color_block':
      return action.args.color_tag ? `Color 3×3 block (${action.args.color_tag})` : 'Reset 3×3 block color';
    case 'check_habit':
      return `${action.args.completed ? 'Check off' : 'Uncheck'} "${action.args.habit_text ?? `#${action.args.cell_id}`}"`;
    case 'create_reminder':
      return `Schedule reminder "${action.args.title}" at ${action.args.time_hhmm}`;
    case 'update_reminder':
      return `Update reminder "${action.args.match_title ?? `#${action.args.id}`}"`;
    case 'save_journal':
      return 'Save 3-line micro-journal';
    case 'create_snapshot':
      return `Save Time Travel snapshot "${action.args.label}"`;
    case 'update_settings':
      return action.args.theme ? `Switch theme to ${action.args.theme}` : 'Update settings';
    case 'navigate':
      return action.args.tab ? `Open ${action.args.tab}` : 'Change view mode';
    default:
      return action.tool;
  }
}

// ==================== ACTION EXECUTOR ====================

function executeValidatedActions(
  db: YouDatabase,
  startingChartId: number,
  actions: ValidatedAgentAction[],
  createSafetySnapshot: boolean,
  onWorkspaceMutated?: () => void
): {
  results: AgentActionResult[];
  activeChartId: number;
  navigateTab?: string;
  setFullScreen?: boolean;
} {
  let currentChartId = startingChartId;
  const results: AgentActionResult[] = [];
  let navigateTab: string | undefined;
  let setFullScreen: boolean | undefined;

  if (createSafetySnapshot) {
    try {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const snap = db.createSnapshot(
        currentChartId,
        `Auto-Backup (${formatDateISO(now)} ${hhmm})`,
        'Automatic safety snapshot before approved agent changes'
      );
      results.push({
        tool: 'auto_snapshot',
        ok: true,
        summary: `Saved safety snapshot "${snap.label}"`,
      });
    } catch {
      // Proceed even if chart is missing
    }
  }

  for (const action of actions) {
    try {
      const today = formatDateISO();
      switch (action.tool) {
        case 'build_full_sheet': {
          const { create_new, title, subtitle, year, core_goal, core_color, pillars, reminders } = action.args;
          if (create_new) {
            const created = db.createChart({ title, subtitle, year });
            currentChartId = created.id;
            db.updateSettings({ activeChartId: created.id });
          } else {
            db.updateChart(currentChartId, { title, subtitle, year });
          }

          const bundle = db.getChartBundle(currentChartId, today);
          const core = bundle.cells.find((c) => c.type === 'core');
          if (core && (core_goal || core_color !== undefined)) {
            db.updateCell(core.id, {
              ...(core_goal ? { text: core_goal } : {}),
              ...(core_color !== undefined ? { color_tag: core_color } : {}),
            });
          }

          let totalHabits = 0;
          let totalFocused = 0;

          pillars.forEach((p, idx) => {
            const pb = PILLAR_BLOCKS[idx];
            if (!pb) return;
            const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
            if (inner && (p.name || p.color !== undefined)) {
              db.updateCell(inner.id, {
                ...(p.name ? { text: p.name } : {}),
                ...(p.color !== undefined ? { color_tag: p.color } : {}),
              });
            }
            const focusSet = new Set(p.focus_indices ?? []);
            let slot = 0;
            for (let ly = 0; ly < 3; ly++) {
              for (let lx = 0; lx < 3; lx++) {
                if (lx === 1 && ly === 1) continue;
                const cell = bundle.cells.find(
                  (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
                );
                const habitText = p.actions[slot] ?? '';
                if (cell && habitText) {
                  const isFocus = focusSet.has(slot) ? 1 : 0;
                  db.updateCell(cell.id, { text: habitText, is_active_focus: isFocus });
                  totalHabits++;
                  if (isFocus) totalFocused++;
                }
                slot++;
              }
            }
          });

          for (const r of reminders) {
            db.createReminder({
              chart_id: currentChartId,
              cell_id: null,
              title: r.title,
              body: r.body,
              time_hhmm: r.time_hhmm,
              days: r.days,
              enabled: true,
              sound: true,
              kind: r.kind,
            });
          }

          results.push({
            tool: action.tool,
            ok: true,
            summary: `Built "${title}" (${pillars.length} pillars, ${totalHabits} habits${
              totalFocused > 0 ? `, ${totalFocused} daily focus` : ''
            }${reminders.length > 0 ? `, ${reminders.length} reminders` : ''})`,
          });
          break;
        }

        case 'create_chart': {
          const created = db.createChart(action.args);
          currentChartId = created.id;
          db.updateSettings({ activeChartId: created.id });
          results.push({ tool: action.tool, ok: true, summary: `Created sheet "${created.title}"` });
          break;
        }

        case 'rename_chart': {
          const cid = action.args.chart_id ?? currentChartId;
          const updated = db.updateChart(cid, {
            title: action.args.title,
            subtitle: action.args.subtitle,
            year: action.args.year,
          });
          results.push({ tool: action.tool, ok: true, summary: `Renamed sheet to "${updated.title}"` });
          break;
        }

        case 'switch_chart': {
          const charts = db.listCharts();
          const target =
            action.args.chart_id !== undefined
              ? charts.find((c) => c.id === action.args.chart_id)
              : action.args.title
              ? charts.find((c) => c.title.trim().toLowerCase() === action.args.title!.trim().toLowerCase()) ??
                charts.find((c) => c.title.toLowerCase().includes(action.args.title!.toLowerCase()))
              : undefined;
          if (!target) throw new Error('Matching sheet not found.');
          currentChartId = target.id;
          db.updateSettings({ activeChartId: target.id });
          results.push({ tool: action.tool, ok: true, summary: `Switched to "${target.title}"` });
          break;
        }

        case 'delete_chart': {
          const resolved = resolveChartForDeletion(db, action.args);
          if ('error' in resolved) throw new Error(resolved.error);
          db.deleteChart(resolved.chart.id);
          const remaining = db.listCharts();
          if (resolved.chart.id === currentChartId && remaining[0]) {
            currentChartId = remaining[0].id;
            db.updateSettings({ activeChartId: currentChartId });
          }
          results.push({ tool: action.tool, ok: true, summary: `Deleted sheet "${resolved.chart.title}"` });
          break;
        }

        case 'set_core_goal': {
          const bundle = db.getChartBundle(currentChartId, today);
          const core = bundle.cells.find((c) => c.type === 'core');
          if (!core) throw new Error('Core goal cell not found.');
          db.updateCell(core.id, {
            ...(action.args.text !== undefined ? { text: action.args.text } : {}),
            ...(action.args.color_tag !== undefined ? { color_tag: action.args.color_tag } : {}),
          });
          results.push({
            tool: action.tool,
            ok: true,
            summary: action.args.text ? `Set central goal: "${action.args.text}"` : 'Updated central goal color',
          });
          break;
        }

        case 'set_pillar': {
          const bundle = db.getChartBundle(currentChartId, today);
          let pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.match_name);
          if (pIdx === null) {
            const empty = PILLAR_BLOCKS.find((pb) => {
              const c = bundle.cells.find((x) => x.grid_x === pb.outerCenterX && x.grid_y === pb.outerCenterY);
              return !c?.text.trim();
            });
            pIdx = empty ? empty.pillarIndex : 0;
          }
          const pb = PILLAR_BLOCKS[pIdx];
          const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
          if (!inner) throw new Error('Pillar cell not found.');
          db.updateCell(inner.id, {
            ...(action.args.name !== undefined ? { text: action.args.name } : {}),
            ...(action.args.color_tag !== undefined ? { color_tag: action.args.color_tag } : {}),
          });
          results.push({
            tool: action.tool,
            ok: true,
            summary: action.args.name ? `Set pillar: "${action.args.name}"` : `Updated pillar ${pIdx + 1} color`,
          });
          break;
        }

        case 'fill_pillar_actions': {
          const bundle = db.getChartBundle(currentChartId, today);
          const pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.pillar_name);
          if (pIdx === null) {
            throw new Error(`Could not find pillar "${action.args.pillar_name ?? action.args.pillar_index}".`);
          }
          const pb = PILLAR_BLOCKS[pIdx];
          const focusSet = new Set(action.args.focus_indices);
          let slot = 0;
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1) continue;
              const cell = bundle.cells.find(
                (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
              );
              if (cell && action.args.actions[slot] !== undefined) {
                db.updateCell(cell.id, {
                  text: action.args.actions[slot],
                  ...(focusSet.has(slot) ? { is_active_focus: 1 } : {}),
                  ...(action.args.color_tag !== undefined ? { color_tag: action.args.color_tag } : {}),
                });
              }
              slot++;
            }
          }
          results.push({
            tool: action.tool,
            ok: true,
            summary: `Filled ${Math.min(8, action.args.actions.length)} habits in ${
              action.args.pillar_name ?? `Pillar ${pIdx + 1}`
            }`,
          });
          break;
        }

        case 'set_cell': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByTarget(bundle.cells, action.args);
          if (!cell) throw new Error('Target box not found.');
          db.updateCell(cell.id, {
            ...(action.args.text !== undefined ? { text: action.args.text } : {}),
            ...(action.args.notes !== undefined ? { notes: action.args.notes } : {}),
            ...(action.args.is_active_focus !== undefined ? { is_active_focus: action.args.is_active_focus ? 1 : 0 } : {}),
            ...(action.args.color_tag !== undefined ? { color_tag: action.args.color_tag } : {}),
          });
          results.push({
            tool: action.tool,
            ok: true,
            summary: action.args.text
              ? `Updated "${action.args.text}"`
              : `Updated box (${cell.grid_x + 1}, ${cell.grid_y + 1})`,
          });
          break;
        }

        case 'clear_cell': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByTarget(bundle.cells, action.args);
          if (!cell) throw new Error('Box to clear not found.');
          const oldText = cell.text.trim() || `(${cell.grid_x + 1}, ${cell.grid_y + 1})`;
          db.updateCell(cell.id, { text: '', notes: '', is_active_focus: 0, color_tag: '' });
          results.push({ tool: action.tool, ok: true, summary: `Cleared "${oldText}"` });
          break;
        }

        case 'clear_pillar': {
          const bundle = db.getChartBundle(currentChartId, today);
          const pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.pillar_name);
          if (pIdx === null) throw new Error('Pillar not found.');
          const pb = PILLAR_BLOCKS[pIdx];
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1 && !action.args.include_header) continue;
              const cell = bundle.cells.find(
                (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
              );
              if (cell) db.updateCell(cell.id, { text: '', notes: '', is_active_focus: 0, color_tag: '' });
            }
          }
          results.push({
            tool: action.tool,
            ok: true,
            summary: `Cleared ${action.args.pillar_name ?? `Pillar ${pIdx + 1}`}`,
          });
          break;
        }

        case 'color_block': {
          const bundle = db.getChartBundle(currentChartId, today);
          let bx = action.args.block_x ?? -1;
          let by = action.args.block_y ?? -1;
          if (bx < 0 || by < 0) {
            const pIdx = resolvePillarIndex(bundle.cells, action.args.pillar_index, action.args.pillar_name);
            if (pIdx !== null) {
              bx = PILLAR_BLOCKS[pIdx].blockX;
              by = PILLAR_BLOCKS[pIdx].blockY;
            }
          }
          if (bx < 0 || by < 0) throw new Error('Block coordinates or pillar not found.');
          db.bulkColorBlock(currentChartId, bx, by, action.args.color_tag);
          results.push({
            tool: action.tool,
            ok: true,
            summary: action.args.color_tag
              ? `Colored ${action.args.pillar_name ?? '3×3 block'}`
              : 'Reset 3×3 block color',
          });
          break;
        }

        case 'check_habit': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByTarget(bundle.cells, action.args);
          if (!cell) throw new Error(`Could not find habit "${action.args.habit_text ?? action.args.cell_id}".`);
          const targetDate = action.args.date ?? today;
          db.toggleHabitLog(cell.id, targetDate, action.args.completed, action.args.notes);
          results.push({
            tool: action.tool,
            ok: true,
            summary: `${action.args.completed ? 'Checked off' : 'Unchecked'} "${cell.text || 'habit'}"`,
          });
          break;
        }

        case 'create_reminder': {
          const bundle = db.getChartBundle(currentChartId, today);
          const linkedCell =
            action.args.cell_id !== undefined || action.args.habit_text
              ? resolveCellByTarget(bundle.cells, {
                  cell_id: action.args.cell_id,
                  habit_text: action.args.habit_text,
                })
              : null;
          const rem = db.createReminder({
            chart_id: currentChartId,
            cell_id: linkedCell ? linkedCell.id : null,
            title: action.args.title,
            body: action.args.body,
            time_hhmm: action.args.time_hhmm,
            days: action.args.days,
            enabled: true,
            sound: action.args.sound,
            kind: action.args.kind ?? (linkedCell ? 'habit' : 'custom'),
          });
          results.push({ tool: action.tool, ok: true, summary: `Scheduled "${rem.title}" at ${rem.time_hhmm}` });
          break;
        }

        case 'update_reminder': {
          const list = db.listReminders(currentChartId);
          const found = resolveReminderExactFirst(list, action.args);
          if (!found) throw new Error('Reminder not found.');
          db.updateReminder(found.id, {
            title: action.args.title,
            time_hhmm: action.args.time_hhmm,
            enabled: action.args.enabled,
            days: action.args.days,
          });
          results.push({ tool: action.tool, ok: true, summary: `Updated reminder "${found.title}"` });
          break;
        }

        case 'delete_reminder': {
          const list = db.listReminders(currentChartId);
          const found = resolveReminderExactFirst(list, action.args);
          if (!found) throw new Error('Reminder not found.');
          db.deleteReminder(found.id);
          results.push({ tool: action.tool, ok: true, summary: `Deleted reminder "${found.title}"` });
          break;
        }

        case 'save_journal': {
          const targetDate = action.args.date ?? today;
          const existing = db.getJournalEntry(currentChartId, targetDate);
          db.saveJournalEntry(currentChartId, targetDate, {
            win: action.args.win ?? existing?.win ?? '',
            bottleneck: action.args.bottleneck ?? existing?.bottleneck ?? '',
            tomorrow_priority: action.args.tomorrow_priority ?? existing?.tomorrow_priority ?? '',
            mood: action.args.mood ?? existing?.mood ?? 'steady',
          });
          results.push({ tool: action.tool, ok: true, summary: `Saved micro-journal for ${targetDate}` });
          break;
        }

        case 'create_snapshot': {
          const snap = db.createSnapshot(currentChartId, action.args.label, action.args.note);
          results.push({ tool: action.tool, ok: true, summary: `Saved snapshot "${snap.label}"` });
          break;
        }

        case 'update_settings': {
          const patch: Partial<AppSettings> = {};
          if (action.args.theme) patch.theme = action.args.theme;
          if (action.args.paperGrain !== undefined) patch.paperGrain = action.args.paperGrain;
          if (action.args.decayDays !== undefined) patch.decayDays = action.args.decayDays;
          if (action.args.notificationsEnabled !== undefined) {
            patch.notificationsEnabled = action.args.notificationsEnabled;
          }
          db.updateSettings(patch);
          results.push({
            tool: action.tool,
            ok: true,
            summary: patch.theme ? `Switched theme to ${patch.theme}` : 'Updated settings',
          });
          break;
        }

        case 'navigate': {
          if (action.args.tab) navigateTab = action.args.tab;
          if (action.args.fullScreen !== undefined) setFullScreen = action.args.fullScreen;
          results.push({
            tool: action.tool,
            ok: true,
            summary: navigateTab
              ? `Opened ${navigateTab}`
              : setFullScreen
              ? 'Entered Full Screen'
              : 'Exited Full Screen',
          });
          break;
        }
      }
    } catch (err: unknown) {
      results.push({
        tool: action.tool,
        ok: false,
        summary: `${action.tool} failed`,
        error: getErrorMessage(err, 'Execution error'),
      });
    }
  }

  if (results.some((r) => r.ok) && onWorkspaceMutated) {
    onWorkspaceMutated();
  }

  return { results, activeChartId: currentChartId, navigateTab, setFullScreen };
}

// ==================== PUBLIC AGENT ENTRYPOINTS ====================

export async function runYouAgent(
  db: YouDatabase,
  params: {
    activeChartId: number;
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  onWorkspaceMutated?: () => void
): Promise<AgentRunResponse> {
  pruneExpiredProposals();

  const settings = db.getSettings();
  const currentChartId = params.activeChartId;
  const workspaceJson = buildWorkspaceSnapshot(db, currentChartId);

  const messages: LlmMessage[] = [
    { role: 'system', content: `${AGENT_SYSTEM_PROMPT}\n\nCURRENT WORKSPACE STATE (JSON):\n${workspaceJson}` },
    ...params.history.slice(-8).map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: params.message },
  ];

  let rawResponse: string;
  try {
    rawResponse = await callUniversalLlm(settings, messages, { temperature: 0.35, maxTokens: 8192 });
  } catch (err: unknown) {
    const msg = getErrorMessage(err, 'Could not reach AI provider.');
    return { ok: false, reply: msg, actions: [], error: msg };
  }

  const parsed = extractJsonObject(rawResponse);
  const rawActions = Array.isArray(parsed.actions) ? parsed.actions : [];

  const validatedActions: ValidatedAgentAction[] = [];
  const validationErrors: AgentActionResult[] = [];

  for (const rawAct of rawActions) {
    const outcome = validateRawAction(rawAct);
    if (outcome.ok) {
      validatedActions.push(outcome.action);
    } else {
      validationErrors.push({
        tool: outcome.tool,
        ok: false,
        summary: `Blocked invalid ${outcome.tool} arguments`,
        error: outcome.error,
      });
    }
  }

  // Classify every validated action to check if ANY action is destructive or overwrites existing work
  const previewItems: AgentPendingActionItem[] = [];
  let needsApproval = false;
  const targetValidationErrors: AgentActionResult[] = [];
  const executableActions: ValidatedAgentAction[] = [];

  for (const act of validatedActions) {
    const check = classifyActionForApproval(db, currentChartId, act);
    if (check.validationError) {
      targetValidationErrors.push({
        tool: act.tool,
        ok: false,
        summary: `Safety check blocked ${act.tool}`,
        error: check.validationError,
      });
      continue;
    }
    executableActions.push(act);
    previewItems.push(check.item);
    if (check.requiresApproval) {
      needsApproval = true;
    }
  }

  const allBlockedErrors = [...validationErrors, ...targetValidationErrors];

  // SAFETY GATE: Pause and ask explicit user approval in chat before running ANY destructive/overwrite action!
  if (needsApproval && executableActions.length > 0) {
    const proposalId = crypto.randomUUID();
    pendingProposals.set(proposalId, {
      id: proposalId,
      createdAt: Date.now(),
      activeChartId: currentChartId,
      actions: executableActions,
      willAutoSnapshot: true,
    });

    const pendingApproval: AgentPendingApproval = {
      proposalId,
      items: previewItems,
      willAutoSnapshot: true,
      status: 'pending',
    };

    let replyText = (parsed.reply || '').trim();
    if (!replyText || replyText.startsWith('{') || replyText.includes('"actions":')) {
      replyText =
        'Before I make changes that delete or overwrite your existing work, please review and approve below.';
    }

    return {
      ok: true,
      reply: replyText,
      actions: allBlockedErrors,
      pendingApproval,
      activeChartId: currentChartId,
    };
  }

  // Safe non-destructive actions execute immediately
  const exec = executeValidatedActions(db, currentChartId, executableActions, false, onWorkspaceMutated);
  const combinedResults = [...allBlockedErrors, ...exec.results];

  const okCount = combinedResults.filter((r) => r.ok).length;
  let humanReply = (parsed.reply || '').trim();
  if (!humanReply || humanReply.startsWith('{') || humanReply.includes('"actions":')) {
    humanReply =
      okCount > 0
        ? `All set! I updated your workspace with ${okCount} ${okCount === 1 ? 'change' : 'changes'}.`
        : allBlockedErrors.length > 0
        ? allBlockedErrors[0].error || 'I blocked an unsafe or invalid change to protect your sheet.'
        : 'Done!';
  }

  return {
    ok: true,
    reply: humanReply,
    actions: combinedResults,
    activeChartId: exec.activeChartId,
    navigateTab: exec.navigateTab,
    setFullScreen: exec.setFullScreen,
  };
}

export function resolveYouAgentApproval(
  db: YouDatabase,
  params: { proposalId: string; decision: 'approve' | 'reject' },
  onWorkspaceMutated?: () => void
): AgentRunResponse {
  pruneExpiredProposals();
  const proposal = pendingProposals.get(params.proposalId);
  if (!proposal) {
    return {
      ok: false,
      reply: 'That approval request has already been handled or expired.',
      actions: [],
      error: 'Approval request not found or expired.',
    };
  }

  pendingProposals.delete(params.proposalId);

  if (params.decision === 'reject') {
    return {
      ok: true,
      reply: 'Understood — I cancelled those changes and left your work completely untouched.',
      actions: [],
      activeChartId: proposal.activeChartId,
    };
  }

  const exec = executeValidatedActions(
    db,
    proposal.activeChartId,
    proposal.actions,
    proposal.willAutoSnapshot,
    onWorkspaceMutated
  );

  const okCount = exec.results.filter((r) => r.ok).length;
  return {
    ok: true,
    reply: `Approved & applied (${okCount} ${okCount === 1 ? 'step' : 'steps'} completed, including an automatic safety backup in Time Travel).`,
    actions: exec.results,
    activeChartId: exec.activeChartId,
    navigateTab: exec.navigateTab,
    setFullScreen: exec.setFullScreen,
  };
}

// ==================== DUAL-ENGINE VOICE TRANSCRIPTION ====================

export async function transcribeWavAudio(
  settings: AppSettings,
  wavBase64: string,
  speechBinaryPath: string
): Promise<{ ok: boolean; text?: string; engine?: string; error?: string }> {
  const wavBuffer = Buffer.from(wavBase64, 'base64');
  if (wavBuffer.length < 100) {
    return { ok: false, error: 'Recording was too short. Tap the mic, speak clearly, then tap stop.' };
  }

  const engine = settings.voiceEngine || 'auto';
  const aiProvider = settings.aiProvider || 'openai';
  const aiKey = (settings.aiApiKey || '').trim();
  const voiceKey = (settings.voiceApiKey || '').trim();
  const voiceEndpoint = (settings.voiceEndpoint || '').trim();

  let useWhisperUrl: string | null = null;
  let useWhisperKey = '';
  let useWhisperModel = settings.voiceModel || 'whisper-1';
  let engineLabel = 'macOS Native Speech';

  if (engine === 'openai-whisper' || (engine === 'auto' && aiProvider === 'openai' && (voiceKey || aiKey))) {
    useWhisperUrl = 'https://api.openai.com/v1/audio/transcriptions';
    useWhisperKey = voiceKey || aiKey;
    useWhisperModel = settings.voiceModel || 'whisper-1';
    engineLabel = 'OpenAI Whisper';
  } else if (engine === 'groq-whisper' || (engine === 'auto' && aiProvider === 'groq' && (voiceKey || aiKey))) {
    useWhisperUrl = 'https://api.groq.com/openai/v1/audio/transcriptions';
    useWhisperKey = voiceKey || aiKey;
    useWhisperModel =
      settings.voiceModel && settings.voiceModel !== 'whisper-1' ? settings.voiceModel : 'whisper-large-v3-turbo';
    engineLabel = 'Groq Whisper';
  } else if (engine === 'custom-whisper' || (engine === 'auto' && voiceEndpoint)) {
    const cleanBase = voiceEndpoint.replace(/\/+$/, '');
    useWhisperUrl = cleanBase.endsWith('/audio/transcriptions') ? cleanBase : `${cleanBase}/audio/transcriptions`;
    useWhisperKey = voiceKey || aiKey;
    useWhisperModel = settings.voiceModel || 'whisper-1';
    engineLabel = 'Custom Whisper';
  }

  if (useWhisperUrl) {
    try {
      const form = new FormData();
      const blob = new Blob([wavBuffer], { type: 'audio/wav' });
      form.append('file', blob, 'voice-command.wav');
      form.append('model', useWhisperModel);
      form.append('response_format', 'json');

      const headers: Record<string, string> = {};
      if (useWhisperKey) headers['Authorization'] = `Bearer ${useWhisperKey}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      const resp = await fetch(useWhisperUrl, {
        method: 'POST',
        headers,
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`${engineLabel} error (${resp.status}): ${errBody.slice(0, 200)}`);
      }
      const data = (await resp.json()) as WhisperResponse;
      const text = (data.text ?? '').trim();
      if (!text) {
        return { ok: false, error: 'No speech detected. Try speaking closer to the microphone.' };
      }
      return { ok: true, text, engine: engineLabel };
    } catch (err: unknown) {
      if (engine !== 'auto') {
        return { ok: false, error: getErrorMessage(err, 'Whisper transcription failed.') };
      }
    }
  }

  if (process.platform === 'darwin' && fs.existsSync(speechBinaryPath)) {
    const tmpWav = path.join(os.tmpdir(), `you-voice-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
    try {
      fs.writeFileSync(tmpWav, wavBuffer);
      const { stdout } = await execFileAsync(speechBinaryPath, [tmpWav], { timeout: 35_000 });
      const parsed: unknown = JSON.parse(stdout.trim());
      if (isRecord(parsed) && parsed.ok === true && typeof parsed.text === 'string' && parsed.text.trim()) {
        return { ok: true, text: parsed.text.trim(), engine: 'macOS Native Speech' };
      }
      return {
        ok: false,
        error: isRecord(parsed) && typeof parsed.error === 'string' ? parsed.error : 'Could not detect speech.',
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: `macOS Speech failed: ${getErrorMessage(err, 'unknown error')}. You can also configure OpenAI or Groq Whisper in Settings.`,
      };
    } finally {
      if (fs.existsSync(tmpWav)) {
        try {
          fs.unlinkSync(tmpWav);
        } catch {
          // ignore
        }
      }
    }
  }

  return {
    ok: false,
    error: 'No voice transcription engine available. Configure OpenAI, Groq, or a Custom Whisper endpoint in Settings.',
  };
}
