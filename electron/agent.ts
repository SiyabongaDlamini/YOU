import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { ALL_DAYS, PILLAR_BLOCKS, formatDateISO } from '../shared/grid';
import type {
  AgentActionResult,
  AgentRunResponse,
  AppSettings,
  CellWithStats,
  DayKey,
  PaperThemeId,
} from '../shared/types';
import type { YouDatabase } from './database';

const execFileAsync = promisify(execFile);

const VALID_THEMES: PaperThemeId[] = [
  'washi-cream',
  'muji-grid',
  'archival-kraft',
  'sage-ledger',
  'kyoto-indigo',
  'pastel-mandala',
];

const VALID_TABS = ['grid', 'today', 'widgets', 'reminders', 'insights', 'snapshots', 'settings'];

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function parseCleanApiError(providerLabel: string, status: number, rawBody: string, statusText: string): string {
  const trimmed = (rawBody || '').trim();
  let detail = '';
  try {
    const parsed = JSON.parse(trimmed);
    detail =
      parsed?.detail ||
      parsed?.error?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : '') ||
      parsed?.message ||
      '';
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
      const data: any = await resp.json();
      const text = Array.isArray(data?.content)
        ? data.content.map((b: any) => b?.text || '').join('')
        : '';
      return text;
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
      const data: any = await resp.json();
      return data?.message?.content || '';
    }

    // Standard OpenAI-Compatible API (OpenAI, NVIDIA NIM, Gemini, Groq, OpenRouter, Ollama /v1, LM Studio, Custom)
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }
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

    const data: any = await resp.json();
    const messageObj = data?.choices?.[0]?.message;
    const content = messageObj?.content ?? messageObj?.reasoning_content ?? '';
    return typeof content === 'string' ? content : JSON.stringify(content);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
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
    const data: any = await resp.json();
    let models: string[] = [];
    if (Array.isArray(data?.data)) {
      models = data.data.map((m: any) => String(m?.id || '')).filter(Boolean);
    } else if (Array.isArray(data?.models)) {
      models = data.models.map((m: any) => String(m?.name || m?.id || '')).filter(Boolean);
    }
    models = Array.from(new Set(models)).sort((a, b) => a.localeCompare(b));
    if (models.length === 0) {
      return { ok: false, error: 'Provider returned an empty model list.' };
    }
    return { ok: true, models };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to fetch live models.' };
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
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Connection test failed.' };
  }
}

export async function brainstormActionsWithProvider(
  settings: AppSettings,
  params: { goal: string; pillar: string; existingActions: string[] }
): Promise<{ ok: boolean; actions?: string[]; error?: string }> {
  try {
    const prompt = [
      `Generate exactly 8 concrete, daily-controllable, concise action habits (each 3 to 7 words max) for the Harada pillar "${params.pillar}" supporting the main goal "${params.goal}".`,
      params.existingActions.filter(Boolean).length > 0
        ? `Avoid duplicating: ${params.existingActions.filter(Boolean).join('; ')}.`
        : '',
      'Return ONLY a raw JSON array of 8 strings with no markdown fences and no extra commentary.',
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await callUniversalLlm(
      settings,
      [
        { role: 'system', content: 'You are a concise Harada Method coach. Return only valid JSON.' },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.7, maxTokens: 1024 }
    );

    const cleanedRaw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const match = cleanedRaw.match(/\[[\s\S]*\]/);
    let parsed: string[] = [];
    if (match) {
      parsed = JSON.parse(match[0]);
    } else {
      parsed = cleanedRaw
        .split('\n')
        .map((line) => line.replace(/^\s*[-*\d.)]+\s*/, '').trim())
        .filter(Boolean);
    }
    const actions = parsed.map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
    if (actions.length === 0) {
      return { ok: false, error: 'Model returned no usable actions.' };
    }
    return { ok: true, actions };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to brainstorm actions.' };
  }
}

// ==================== FULL-WORKSPACE YOU AGENT ====================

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

  const snapshot = {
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
  };

  return JSON.stringify(snapshot);
}

const AGENT_SYSTEM_PROMPT = `You are YOU — a warm, sharp, deeply capable personal life-architecture coach built directly into the YOU desktop Harada Method (9x9 Mandala) app.

YOUR PERSONALITY & HUMAN VOICE:
- Speak like a trusted, thoughtful, concise human coach and chief-of-staff — warm, clear, encouraging, grounded, and natural.
- NEVER mention JSON, tool names, cell IDs, coordinates, or technical internals in your "reply".
- When you arrange someone's life, explain your thinking briefly in plain human language (e.g., highlight the key pillars you chose for their exact situation, which daily habits you pinned to Today's focus sheet, and any reminders you set — then ask one helpful follow-up question to refine it together!).

YOUR SPECIALIZED HARADA SKILLS:
1. **Master Life Architect Skill (use "build_full_sheet")**:
   - Whenever the user asks you to arrange their year/life, build a full 9x9 plan, or set up goals around exams, career, health (e.g. kyphosis/posture care, strength, sleep), finances, or self-education:
   - ALWAYS prefer the single compact \`build_full_sheet\` tool instead of 18 separate calls!
   - Craft 8 balanced, thoughtful pillars tailored specifically to the user's real life context (if they mention exams + self-education + kyphosis/health, dedicate real specific pillars to Exam Mastery, Self-Education, Spine & Posture Care, Strength & Mobility, Sleep & Recovery, Focus & Routine, Nutrition & Energy, Mindset & Support!).
   - Every single one of the 64 action habits MUST be concrete, realistic, daily-controllable, and short (3 to 7 words max) so it reads cleanly inside a 9x9 paper square.
   - For health/medical conditions like kyphosis, suggest safe, gentle posture/mobility/ergonomic/physio-guided habits (e.g. "10-min thoracic extension drills", "Wall angels morning & evening", "Eye-level screen desk posture", "See physiotherapist for posture plan", "Strengthen upper back 3x/wk", "45-min stand & stretch break") and remind them gently to confirm exercises with a physiotherapist/doctor.
   - Pin 4 to 5 highest-leverage daily habits via \`focus_indices\` so their Today Check Sheet is immediately actionable (not overwhelming!).
   - If the active sheet is already blank (\`is_mostly_empty: true\`), set \`create_new: false\` so you fill the sheet right in front of their eyes instead of creating duplicate empty sheets! Only set \`create_new: true\` if they explicitly ask for a new sheet OR their current sheet already has substantial work.
   - Also include 2–3 realistic daily reminders inside \`build_full_sheet\` when building a full plan (e.g. morning routine, posture/study check-in, evening reflection) if none exist yet.

2. **Blind Spot & Progress Coach Skill**:
   - When asked to review, audit, or coach: analyze their streaks, decaying habits, empty pillars, and journal entries, and give honest, empathetic, high-leverage coaching in plain human prose.

3. **Precision Control Skill (Add / Edit / Color / Delete / Schedule / Check Off)**:
   - Execute any granular edit, color change, habit check-off, reminder schedule, journal entry, snapshot, theme switch, or deletion cleanly and accurately.

STRICT OUTPUT PROTOCOL:
Output ONLY a single raw JSON object (no markdown fences, no commentary outside JSON):
{
  "reply": "Warm, clear human-language response explaining what you arranged or answering their question.",
  "actions": [
    { "tool": "<tool_name>", "args": { ... } }
  ]
}
Put "reply" FIRST so it's always concise and human. Keep internal reasoning brief so the JSON finishes cleanly.

AVAILABLE TOOLS:

1. build_full_sheet  (PREFERRED for full 9x9 plans — 1 fast atomic call!)
   args: {
     "create_new"?: boolean (default false — updates current sheet unless true),
     "title": string,
     "subtitle"?: string,
     "year"?: number,
     "core_goal": string (3-8 words),
     "core_color"?: "#RRGGBB",
     "pillars": [
       {
         "name": string (1-3 words),
         "color"?: "#RRGGBB" (optional soft pastel hex),
         "actions": [string, string, string, string, string, string, string, string] (8 concise habits),
         "focus_indices"?: number[] (0..7 — pin 0-1 top habit per pillar, 4-5 total across sheet)
       }
     ] (8 pillars),
     "reminders"?: [
       { "title": string, "body": string, "time_hhmm": "HH:MM", "days"?: ["mon","tue","wed","thu","fri","sat","sun"], "kind"?: "morning_sheet"|"evening_journal"|"habit"|"custom" }
     ]
   }

2. create_chart: { "title": string, "subtitle"?: string, "year"?: number }
3. rename_chart: { "chart_id"?: number, "title"?: string, "subtitle"?: string, "year"?: number }
4. switch_chart: { "chart_id"?: number, "title"?: string }
5. delete_chart: { "chart_id"?: number, "title"?: string }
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

// Bulletproof parser: handles clean JSON, fenced JSON, reasoning tags, AND truncated JSON arrays!
// Guarantees raw JSON NEVER leaks into the user's chat bubble.
function extractJsonObject(raw: string): { reply?: string; actions?: Array<{ tool: string; args?: any }> } {
  // Strip any <think>...</think> (closed OR unclosed!) reasoning blocks
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();

  // Strip markdown code fences if present
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  if (fenced && fenced[1].trim().startsWith('{')) {
    cleaned = fenced[1].trim();
  }

  // 1. Direct clean JSON parse
  try {
    const obj = JSON.parse(cleaned);
    if (obj && typeof obj === 'object') return obj;
  } catch {
    // continue
  }

  // 2. Outermost {...} parse
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      if (obj && typeof obj === 'object') return obj;
    } catch {
      // continue to truncated-JSON recovery!
    }
  }

  // 3. Truncated JSON recovery! Extract "reply" string + every complete { "tool": ..., "args": ... } object!
  if (firstBrace !== -1) {
    const slice = cleaned.slice(firstBrace);
    let recoveredReply = '';
    const replyMatch = slice.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (replyMatch) {
      try {
        recoveredReply = JSON.parse(`"${replyMatch[1]}"`);
      } catch {
        recoveredReply = replyMatch[1];
      }
    }

    const recoveredActions: Array<{ tool: string; args?: any }> = [];
    const actionsKeyIdx = slice.indexOf('"actions"');
    if (actionsKeyIdx !== -1) {
      const arrayStart = slice.indexOf('[', actionsKeyIdx);
      if (arrayStart !== -1) {
        let i = arrayStart + 1;
        while (i < slice.length) {
          // Find next '{'
          while (i < slice.length && slice[i] !== '{') i++;
          if (i >= slice.length) break;

          // Scan balanced braces respecting JSON strings
          const objStart = i;
          let depth = 0;
          let inStr = false;
          let escaped = false;
          let endIdx = -1;

          for (let j = objStart; j < slice.length; j++) {
            const ch = slice[j];
            if (inStr) {
              if (escaped) {
                escaped = false;
              } else if (ch === '\\') {
                escaped = true;
              } else if (ch === '"') {
                inStr = false;
              }
            } else {
              if (ch === '"') {
                inStr = true;
              } else if (ch === '{') {
                depth++;
              } else if (ch === '}') {
                depth--;
                if (depth === 0) {
                  endIdx = j;
                  break;
                }
              }
            }
          }

          if (endIdx !== -1) {
            const candidate = slice.slice(objStart, endIdx + 1);
            try {
              const parsedAct = JSON.parse(candidate);
              if (parsedAct && typeof parsedAct.tool === 'string') {
                recoveredActions.push(parsedAct);
              }
            } catch {
              // ignore malformed object
            }
            i = endIdx + 1;
          } else {
            // Unfinished trailing action object — stop cleanly
            break;
          }
        }
      }
    }

    if (recoveredActions.length > 0 || recoveredReply) {
      return {
        reply: recoveredReply || undefined,
        actions: recoveredActions,
      };
    }
  }

  // 4. Plain human prose (no JSON at all) — return directly ONLY if it doesn't look like raw JSON
  if (cleaned.startsWith('{') || cleaned.includes('"actions":')) {
    return {
      reply:
        'I ran into a formatting hiccup with that model’s response. Try sending your request again (or switch to a faster model like meta/llama-3.3-70b-instruct in Settings).',
      actions: [],
    };
  }

  return { reply: cleaned || 'Done.', actions: [] };
}

function resolvePillarIndex(
  cells: CellWithStats[],
  pillarIndex?: number,
  pillarName?: string
): number | null {
  if (typeof pillarIndex === 'number' && pillarIndex >= 0 && pillarIndex <= 7) {
    return pillarIndex;
  }
  if (pillarName && pillarName.trim()) {
    const q = pillarName.trim().toLowerCase();
    for (const pb of PILLAR_BLOCKS) {
      const center = cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      if (center && center.text.trim().toLowerCase() === q) return pb.pillarIndex;
    }
    for (const pb of PILLAR_BLOCKS) {
      const center = cells.find((c) => c.grid_x === pb.outerCenterX && c.grid_y === pb.outerCenterY);
      if (center && center.text.trim().toLowerCase().includes(q)) return pb.pillarIndex;
    }
  }
  return null;
}

function resolveCellByArgs(cells: CellWithStats[], args: any): CellWithStats | null {
  if (typeof args.cell_id === 'number') {
    const byId = cells.find((c) => c.id === args.cell_id);
    if (byId) return byId;
  }
  if (typeof args.grid_x === 'number' && typeof args.grid_y === 'number') {
    const byCoord = cells.find((c) => c.grid_x === args.grid_x && c.grid_y === args.grid_y);
    if (byCoord) return byCoord;
  }
  if (typeof args.pillar_index === 'number' && typeof args.slot === 'number') {
    const pb = PILLAR_BLOCKS[args.pillar_index];
    if (pb) {
      let s = 0;
      for (let ly = 0; ly < 3; ly++) {
        for (let lx = 0; lx < 3; lx++) {
          if (lx === 1 && ly === 1) continue;
          if (s === args.slot) {
            return cells.find((c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly) ?? null;
          }
          s++;
        }
      }
    }
  }
  if (typeof args.habit_text === 'string' && args.habit_text.trim()) {
    const q = args.habit_text.trim().toLowerCase();
    const exact = cells.find((c) => c.text.trim().toLowerCase() === q);
    if (exact) return exact;
    const partial = cells.find((c) => c.text.trim().toLowerCase().includes(q));
    if (partial) return partial;
  }
  return null;
}

export async function runYouAgent(
  db: YouDatabase,
  params: {
    activeChartId: number;
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  onWorkspaceMutated?: () => void
): Promise<AgentRunResponse> {
  const settings = db.getSettings();
  let currentChartId = params.activeChartId;
  const workspaceJson = buildWorkspaceSnapshot(db, currentChartId);

  const messages: LlmMessage[] = [
    { role: 'system', content: `${AGENT_SYSTEM_PROMPT}\n\nCURRENT WORKSPACE STATE (JSON):\n${workspaceJson}` },
    ...params.history.slice(-8).map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: params.message },
  ];

  let rawResponse: string;
  try {
    rawResponse = await callUniversalLlm(settings, messages, { temperature: 0.35, maxTokens: 8192 });
  } catch (err: any) {
    return {
      ok: false,
      reply: err?.message || 'Could not reach AI provider.',
      actions: [],
      error: err?.message || 'Could not reach AI provider.',
    };
  }

  const parsed = extractJsonObject(rawResponse);
  const actionsToRun = Array.isArray(parsed.actions) ? parsed.actions : [];
  const results: AgentActionResult[] = [];
  let navigateTab: string | undefined;
  let setFullScreen: boolean | undefined;

  for (const act of actionsToRun) {
    const tool = String(act?.tool || '').trim();
    const args = act?.args || {};
    try {
      const today = formatDateISO();
      switch (tool) {
        case 'build_full_sheet': {
          const title = String(args.title || 'My Harada Sheet').trim();
          const subtitle = args.subtitle ? String(args.subtitle).trim() : '9×9 Life Architecture';
          const year = typeof args.year === 'number' ? args.year : new Date().getFullYear();

          if (args.create_new) {
            const created = db.createChart({ title, subtitle, year });
            currentChartId = created.id;
            db.updateSettings({ activeChartId: created.id });
          } else {
            db.updateChart(currentChartId, { title, subtitle, year });
          }

          const bundle = db.getChartBundle(currentChartId, today);
          const core = bundle.cells.find((c) => c.type === 'core');
          if (core && args.core_goal) {
            db.updateCell(core.id, {
              text: String(args.core_goal).trim(),
              ...(args.core_color ? { color_tag: String(args.core_color) } : {}),
            });
          }

          const pillarsArr = Array.isArray(args.pillars) ? args.pillars.slice(0, 8) : [];
          let totalHabits = 0;
          let totalFocused = 0;

          pillarsArr.forEach((p: any, idx: number) => {
            const pb = PILLAR_BLOCKS[idx];
            if (!pb || !p) return;
            const inner = bundle.cells.find((c) => c.grid_x === pb.innerX && c.grid_y === pb.innerY);
            if (inner && p.name) {
              db.updateCell(inner.id, {
                text: String(p.name).trim(),
                ...(p.color ? { color_tag: String(p.color) } : {}),
              });
            }
            const actionsList = Array.isArray(p.actions) ? p.actions : [];
            const focusIndices: number[] = Array.isArray(p.focus_indices) ? p.focus_indices : [];
            let slot = 0;
            for (let ly = 0; ly < 3; ly++) {
              for (let lx = 0; lx < 3; lx++) {
                if (lx === 1 && ly === 1) continue;
                const cell = bundle.cells.find(
                  (c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly
                );
                const habitText = actionsList[slot] !== undefined ? String(actionsList[slot]).trim() : '';
                if (cell && habitText) {
                  const isFocus = focusIndices.includes(slot) ? 1 : 0;
                  db.updateCell(cell.id, {
                    text: habitText,
                    is_active_focus: isFocus,
                  });
                  totalHabits++;
                  if (isFocus) totalFocused++;
                }
                slot++;
              }
            }
          });

          // Optional reminders bundled into build_full_sheet
          let addedReminders = 0;
          if (Array.isArray(args.reminders)) {
            for (const r of args.reminders.slice(0, 5)) {
              if (!r?.title) continue;
              const time = /^\d{2}:\d{2}$/.test(String(r.time_hhmm || '')) ? String(r.time_hhmm) : '08:00';
              const rawDays = Array.isArray(r.days)
                ? (r.days
                    .map((d: any) => String(d).toLowerCase().slice(0, 3))
                    .filter((d: string) => ALL_DAYS.includes(d as DayKey)) as DayKey[])
                : [...ALL_DAYS];
              db.createReminder({
                chart_id: currentChartId,
                cell_id: null,
                title: String(r.title),
                body: String(r.body || ''),
                time_hhmm: time,
                days: rawDays.length > 0 ? rawDays : [...ALL_DAYS],
                enabled: true,
                sound: true,
                kind: ['habit', 'morning_sheet', 'evening_journal', 'custom'].includes(r.kind) ? r.kind : 'custom',
              });
              addedReminders++;
            }
          }

          results.push({
            tool,
            ok: true,
            summary: `Built "${title}" (${pillarsArr.length} pillars, ${totalHabits} habits${
              totalFocused > 0 ? `, ${totalFocused} daily focus` : ''
            }${addedReminders > 0 ? `, ${addedReminders} reminders` : ''})`,
          });
          break;
        }

        case 'create_chart': {
          const created = db.createChart({
            title: String(args.title || 'New Harada Sheet'),
            subtitle: args.subtitle ? String(args.subtitle) : undefined,
            year: typeof args.year === 'number' ? args.year : undefined,
          });
          currentChartId = created.id;
          db.updateSettings({ activeChartId: created.id });
          results.push({ tool, ok: true, summary: `Created sheet "${created.title}"` });
          break;
        }

        case 'rename_chart': {
          const cid = typeof args.chart_id === 'number' ? args.chart_id : currentChartId;
          const updated = db.updateChart(cid, {
            title: args.title !== undefined ? String(args.title) : undefined,
            subtitle: args.subtitle !== undefined ? String(args.subtitle) : undefined,
            year: typeof args.year === 'number' ? args.year : undefined,
          });
          results.push({ tool, ok: true, summary: `Renamed sheet to "${updated.title}"` });
          break;
        }

        case 'switch_chart': {
          const charts = db.listCharts();
          const target =
            typeof args.chart_id === 'number'
              ? charts.find((c) => c.id === args.chart_id)
              : typeof args.title === 'string'
              ? charts.find((c) => c.title.toLowerCase().includes(args.title.toLowerCase()))
              : null;
          if (!target) throw new Error('Matching sheet not found.');
          currentChartId = target.id;
          db.updateSettings({ activeChartId: target.id });
          results.push({ tool, ok: true, summary: `Switched to "${target.title}"` });
          break;
        }

        case 'delete_chart': {
          const charts = db.listCharts();
          const target =
            typeof args.chart_id === 'number'
              ? charts.find((c) => c.id === args.chart_id)
              : typeof args.title === 'string'
              ? charts.find((c) => c.title.toLowerCase().includes(args.title.toLowerCase()))
              : charts.find((c) => c.id === currentChartId);
          if (!target) throw new Error('Sheet not found.');
          db.deleteChart(target.id);
          const remaining = db.listCharts();
          if (target.id === currentChartId && remaining[0]) {
            currentChartId = remaining[0].id;
            db.updateSettings({ activeChartId: currentChartId });
          }
          results.push({ tool, ok: true, summary: `Deleted sheet "${target.title}"` });
          break;
        }

        case 'set_core_goal': {
          const bundle = db.getChartBundle(currentChartId, today);
          const core = bundle.cells.find((c) => c.type === 'core');
          if (!core) throw new Error('Core goal cell not found.');
          const patch: any = {};
          if (args.text !== undefined) patch.text = String(args.text);
          if (args.color_tag !== undefined) patch.color_tag = String(args.color_tag);
          db.updateCell(core.id, patch);
          results.push({ tool, ok: true, summary: `Set central goal: "${args.text}"` });
          break;
        }

        case 'set_pillar': {
          const bundle = db.getChartBundle(currentChartId, today);
          let pIdx = resolvePillarIndex(bundle.cells, args.pillar_index, args.match_name);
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
          const patch: any = {};
          if (args.name !== undefined) patch.text = String(args.name);
          if (args.color_tag !== undefined) patch.color_tag = String(args.color_tag);
          db.updateCell(inner.id, patch);
          results.push({ tool, ok: true, summary: `Set pillar: "${args.name}"` });
          break;
        }

        case 'fill_pillar_actions': {
          const bundle = db.getChartBundle(currentChartId, today);
          const pIdx = resolvePillarIndex(bundle.cells, args.pillar_index, args.pillar_name);
          if (pIdx === null) throw new Error(`Could not find pillar "${args.pillar_name ?? args.pillar_index}".`);
          const pb = PILLAR_BLOCKS[pIdx];
          const list = Array.isArray(args.actions) ? args.actions.map((s: any) => String(s).trim()) : [];
          const focusIndices: number[] = Array.isArray(args.focus_indices) ? args.focus_indices : [];
          let slot = 0;
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1) continue;
              const gx = pb.blockX * 3 + lx;
              const gy = pb.blockY * 3 + ly;
              const cell = bundle.cells.find((c) => c.grid_x === gx && c.grid_y === gy);
              if (cell && list[slot] !== undefined) {
                const patch: any = { text: list[slot] };
                if (focusIndices.includes(slot)) patch.is_active_focus = 1;
                if (args.color_tag !== undefined) patch.color_tag = String(args.color_tag);
                db.updateCell(cell.id, patch);
              }
              slot++;
            }
          }
          results.push({
            tool,
            ok: true,
            summary: `Filled ${Math.min(8, list.length)} habits in ${args.pillar_name || `Pillar ${pIdx + 1}`}`,
          });
          break;
        }

        case 'set_cell': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByArgs(bundle.cells, args);
          if (!cell) throw new Error('Target cell not found.');
          const patch: any = {};
          if (args.text !== undefined) patch.text = String(args.text);
          if (args.notes !== undefined) patch.notes = String(args.notes);
          if (args.is_active_focus !== undefined) patch.is_active_focus = args.is_active_focus ? 1 : 0;
          if (args.color_tag !== undefined) patch.color_tag = String(args.color_tag);
          db.updateCell(cell.id, patch);
          results.push({
            tool,
            ok: true,
            summary: patch.text ? `Updated "${patch.text}"` : `Updated box (${cell.grid_x + 1},${cell.grid_y + 1})`,
          });
          break;
        }

        case 'clear_cell': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByArgs(bundle.cells, args);
          if (!cell) throw new Error('Box to clear not found.');
          const oldText = cell.text || `(${cell.grid_x + 1},${cell.grid_y + 1})`;
          db.updateCell(cell.id, { text: '', notes: '', is_active_focus: 0, color_tag: '' });
          results.push({ tool, ok: true, summary: `Cleared "${oldText}"` });
          break;
        }

        case 'clear_pillar': {
          const bundle = db.getChartBundle(currentChartId, today);
          const pIdx = resolvePillarIndex(bundle.cells, args.pillar_index, args.pillar_name);
          if (pIdx === null) throw new Error('Pillar not found.');
          const pb = PILLAR_BLOCKS[pIdx];
          for (let ly = 0; ly < 3; ly++) {
            for (let lx = 0; lx < 3; lx++) {
              if (lx === 1 && ly === 1 && !args.include_header) continue;
              const cell = bundle.cells.find((c) => c.grid_x === pb.blockX * 3 + lx && c.grid_y === pb.blockY * 3 + ly);
              if (cell) db.updateCell(cell.id, { text: '', notes: '', is_active_focus: 0, color_tag: '' });
            }
          }
          results.push({ tool, ok: true, summary: `Cleared ${args.pillar_name || `Pillar ${pIdx + 1}`}` });
          break;
        }

        case 'color_block': {
          const bundle = db.getChartBundle(currentChartId, today);
          let bx = typeof args.block_x === 'number' ? args.block_x : -1;
          let by = typeof args.block_y === 'number' ? args.block_y : -1;
          if (bx < 0 || by < 0) {
            const pIdx = resolvePillarIndex(bundle.cells, args.pillar_index, args.pillar_name);
            if (pIdx !== null) {
              bx = PILLAR_BLOCKS[pIdx].blockX;
              by = PILLAR_BLOCKS[pIdx].blockY;
            }
          }
          if (bx < 0 || by < 0) throw new Error('Block coordinates or pillar not found.');
          db.bulkColorBlock(currentChartId, bx, by, String(args.color_tag ?? ''));
          results.push({
            tool,
            ok: true,
            summary: args.color_tag ? `Colored ${args.pillar_name || '3×3 block'}` : `Reset 3×3 block color`,
          });
          break;
        }

        case 'check_habit': {
          const bundle = db.getChartBundle(currentChartId, today);
          const cell = resolveCellByArgs(bundle.cells, args);
          if (!cell) throw new Error(`Could not find habit "${args.habit_text ?? args.cell_id}".`);
          const targetDate = typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : today;
          const completed = args.completed !== undefined ? Boolean(args.completed) : true;
          db.toggleHabitLog(cell.id, targetDate, completed, args.notes !== undefined ? String(args.notes) : undefined);
          results.push({
            tool,
            ok: true,
            summary: `${completed ? 'Checked off' : 'Unchecked'} "${cell.text || 'habit'}"`,
          });
          break;
        }

        case 'create_reminder': {
          const bundle = db.getChartBundle(currentChartId, today);
          const linkedCell = args.cell_id || args.habit_text ? resolveCellByArgs(bundle.cells, args) : null;
          const rawDays = Array.isArray(args.days)
            ? (args.days
                .map((d: any) => String(d).toLowerCase().slice(0, 3))
                .filter((d: string) => ALL_DAYS.includes(d as DayKey)) as DayKey[])
            : [...ALL_DAYS];
          const time = /^\d{2}:\d{2}$/.test(String(args.time_hhmm || '')) ? String(args.time_hhmm) : '09:00';
          const rem = db.createReminder({
            chart_id: currentChartId,
            cell_id: linkedCell ? linkedCell.id : null,
            title: String(args.title || linkedCell?.text || 'YOU Reminder'),
            body: String(args.body || ''),
            time_hhmm: time,
            days: rawDays.length > 0 ? rawDays : [...ALL_DAYS],
            enabled: true,
            sound: args.sound !== false,
            kind: ['habit', 'morning_sheet', 'evening_journal', 'custom'].includes(args.kind)
              ? args.kind
              : linkedCell
              ? 'habit'
              : 'custom',
          });
          results.push({ tool, ok: true, summary: `Scheduled "${rem.title}" at ${rem.time_hhmm}` });
          break;
        }

        case 'update_reminder': {
          const list = db.listReminders(currentChartId);
          const found =
            typeof args.id === 'number'
              ? list.find((r) => r.id === args.id)
              : typeof args.match_title === 'string'
              ? list.find((r) => r.title.toLowerCase().includes(args.match_title.toLowerCase()))
              : null;
          if (!found) throw new Error('Reminder not found.');
          db.updateReminder(found.id, {
            title: args.title !== undefined ? String(args.title) : undefined,
            time_hhmm: args.time_hhmm !== undefined ? String(args.time_hhmm) : undefined,
            enabled: args.enabled !== undefined ? Boolean(args.enabled) : undefined,
            days: Array.isArray(args.days) ? (args.days as DayKey[]) : undefined,
          });
          results.push({ tool, ok: true, summary: `Updated reminder "${found.title}"` });
          break;
        }

        case 'delete_reminder': {
          const list = db.listReminders(currentChartId);
          const found =
            typeof args.id === 'number'
              ? list.find((r) => r.id === args.id)
              : typeof args.match_title === 'string'
              ? list.find((r) => r.title.toLowerCase().includes(args.match_title.toLowerCase()))
              : null;
          if (!found) throw new Error('Reminder not found.');
          db.deleteReminder(found.id);
          results.push({ tool, ok: true, summary: `Deleted reminder "${found.title}"` });
          break;
        }

        case 'save_journal': {
          const targetDate = typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : today;
          const existing = db.getJournalEntry(currentChartId, targetDate);
          db.saveJournalEntry(currentChartId, targetDate, {
            win: args.win !== undefined ? String(args.win) : existing?.win ?? '',
            bottleneck: args.bottleneck !== undefined ? String(args.bottleneck) : existing?.bottleneck ?? '',
            tomorrow_priority:
              args.tomorrow_priority !== undefined
                ? String(args.tomorrow_priority)
                : existing?.tomorrow_priority ?? '',
            mood: args.mood !== undefined ? String(args.mood) : existing?.mood ?? 'steady',
          });
          results.push({ tool, ok: true, summary: `Saved micro-journal for ${targetDate}` });
          break;
        }

        case 'create_snapshot': {
          const snap = db.createSnapshot(currentChartId, String(args.label || `Snapshot ${today}`), String(args.note || ''));
          results.push({ tool, ok: true, summary: `Saved snapshot "${snap.label}"` });
          break;
        }

        case 'update_settings': {
          const patch: Partial<AppSettings> = {};
          if (args.theme && VALID_THEMES.includes(args.theme)) patch.theme = args.theme;
          if (typeof args.paperGrain === 'number') patch.paperGrain = Math.max(0, Math.min(100, args.paperGrain));
          if (typeof args.decayDays === 'number') patch.decayDays = Math.max(1, Math.min(30, args.decayDays));
          if (typeof args.notificationsEnabled === 'boolean') patch.notificationsEnabled = args.notificationsEnabled;
          db.updateSettings(patch);
          results.push({
            tool,
            ok: true,
            summary: patch.theme ? `Switched theme to ${patch.theme}` : 'Updated settings',
          });
          break;
        }

        case 'navigate': {
          if (args.tab && VALID_TABS.includes(args.tab)) navigateTab = args.tab;
          if (typeof args.fullScreen === 'boolean') setFullScreen = args.fullScreen;
          results.push({
            tool,
            ok: true,
            summary: navigateTab ? `Opened ${navigateTab}` : setFullScreen ? 'Entered Full Screen' : 'Exited Full Screen',
          });
          break;
        }

        default: {
          results.push({ tool, ok: false, summary: `Skipped unknown action: ${tool}`, error: 'Unsupported action' });
        }
      }
    } catch (err: any) {
      results.push({ tool, ok: false, summary: `${tool} failed`, error: err?.message || 'Execution error' });
    }
  }

  if (results.some((r) => r.ok) && onWorkspaceMutated) {
    onWorkspaceMutated();
  }

  const okCount = results.filter((r) => r.ok).length;
  let humanReply = (parsed.reply || '').trim();
  // Safety guard: never return raw JSON text as a human reply!
  if (!humanReply || humanReply.startsWith('{') || humanReply.includes('"actions":')) {
    humanReply =
      okCount > 0
        ? `All set! I updated your workspace with ${okCount} ${okCount === 1 ? 'change' : 'changes'}. Take a look at your sheet and tell me if you’d like to adjust anything.`
        : 'Done!';
  }

  return {
    ok: true,
    reply: humanReply,
    actions: results,
    activeChartId: currentChartId,
    navigateTab,
    setFullScreen,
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
      const data: any = await resp.json();
      const text = String(data?.text || '').trim();
      if (!text) {
        return { ok: false, error: 'No speech detected. Try speaking closer to the microphone.' };
      }
      return { ok: true, text, engine: engineLabel };
    } catch (err: any) {
      if (engine !== 'auto') {
        return { ok: false, error: err?.message || 'Whisper transcription failed.' };
      }
    }
  }

  if (process.platform === 'darwin' && fs.existsSync(speechBinaryPath)) {
    const tmpWav = path.join(os.tmpdir(), `you-voice-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
    try {
      fs.writeFileSync(tmpWav, wavBuffer);
      const { stdout } = await execFileAsync(speechBinaryPath, [tmpWav], { timeout: 35_000 });
      const parsed = JSON.parse(stdout.trim());
      if (parsed?.ok && parsed?.text) {
        return { ok: true, text: String(parsed.text).trim(), engine: 'macOS Native Speech' };
      }
      return {
        ok: false,
        error: parsed?.error || 'Could not detect speech.',
      };
    } catch (err: any) {
      return {
        ok: false,
        error: `macOS Speech failed: ${err?.message || 'unknown error'}. You can also configure OpenAI or Groq Whisper in Settings.`,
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
