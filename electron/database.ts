import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  ALL_DAYS,
  PILLAR_BLOCKS,
  classifyCell,
  daysBetweenISO,
  formatDateISO,
  getPairedPillarCoords,
  shiftDateISO,
} from '../shared/grid';
import type {
  AppSettings,
  Cell,
  CellWithStats,
  Chart,
  ChartBundle,
  DatabaseInfo,
  DayKey,
  HabitLog,
  HeatmapDay,
  JournalEntry,
  PillarTelemetry,
  Reminder,
  Snapshot,
  SnapshotPayload,
} from '../shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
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
};

const ENCRYPTED_MAGIC = Buffer.from('YOUMMBENC1'); // 10 bytes

export class YouDatabase {
  private db: Database.Database;
  private filePath: string;
  private defaultPath: string;

  constructor(filePath: string, defaultPath: string) {
    this.filePath = filePath;
    this.defaultPath = defaultPath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new Database(filePath);
    this.initialize();
  }

  public getFilePath(): string {
    return this.filePath;
  }

  public close(): void {
    try {
      this.db.pragma('optimize');
    } catch {
      // ignore if closing read-only or already closed
    }
    this.db.close();
  }

  private initialize(): void {
    // Use DELETE journal mode + FULL synchronous so every commit is atomic
    // directly inside the single .mmb file with zero persistent -wal/-shm sidecars.
    // This guarantees copying or syncing the .mmb file from any folder always captures 100% of data.
    this.db.pragma('journal_mode = DELETE');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('synchronous = FULL');
    this.db.pragma('busy_timeout = 5000');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS charts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        year INTEGER NOT NULL DEFAULT 2027,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS cells (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chart_id INTEGER NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
        grid_x INTEGER NOT NULL CHECK(grid_x BETWEEN 0 AND 8),
        grid_y INTEGER NOT NULL CHECK(grid_y BETWEEN 0 AND 8),
        block_x INTEGER NOT NULL CHECK(block_x BETWEEN 0 AND 2),
        block_y INTEGER NOT NULL CHECK(block_y BETWEEN 0 AND 2),
        type TEXT NOT NULL CHECK(type IN ('core', 'pillar_center', 'pillar_outer', 'action')),
        text TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        is_active_focus INTEGER NOT NULL DEFAULT 0 CHECK(is_active_focus IN (0, 1)),
        color_tag TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(chart_id, grid_x, grid_y)
      );

      CREATE INDEX IF NOT EXISTS idx_cells_chart ON cells(chart_id);
      CREATE INDEX IF NOT EXISTS idx_cells_focus ON cells(chart_id, is_active_focus);

      CREATE TABLE IF NOT EXISTS habit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cell_id INTEGER NOT NULL REFERENCES cells(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 1 CHECK(completed IN (0, 1)),
        notes TEXT NOT NULL DEFAULT '',
        completed_at TEXT,
        UNIQUE(cell_id, date)
      );

      CREATE INDEX IF NOT EXISTS idx_habit_logs_cell_date ON habit_logs(cell_id, date);
      CREATE INDEX IF NOT EXISTS idx_habit_logs_date ON habit_logs(date);

      CREATE TABLE IF NOT EXISTS journal_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chart_id INTEGER NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        win TEXT NOT NULL DEFAULT '',
        bottleneck TEXT NOT NULL DEFAULT '',
        tomorrow_priority TEXT NOT NULL DEFAULT '',
        mood TEXT NOT NULL DEFAULT 'steady',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(chart_id, date)
      );

      CREATE INDEX IF NOT EXISTS idx_journal_chart_date ON journal_entries(chart_id, date);

      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chart_id INTEGER NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_snapshots_chart ON snapshots(chart_id);

      CREATE TABLE IF NOT EXISTS reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chart_id INTEGER NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
        cell_id INTEGER REFERENCES cells(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        time_hhmm TEXT NOT NULL,
        days_csv TEXT NOT NULL DEFAULT 'mon,tue,wed,thu,fri,sat,sun',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
        sound INTEGER NOT NULL DEFAULT 1 CHECK(sound IN (0, 1)),
        kind TEXT NOT NULL DEFAULT 'custom' CHECK(kind IN ('habit', 'morning_sheet', 'evening_journal', 'custom')),
        last_fired_date TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_reminders_chart ON reminders(chart_id);
      CREATE INDEX IF NOT EXISTS idx_reminders_enabled ON reminders(enabled);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    const upsertMeta = this.db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)`);
    upsertMeta.run('format_version', '1.0');
    upsertMeta.run('app_name', 'YOU');
    upsertMeta.run('created_at', new Date().toISOString());

    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM charts').get() as { cnt: number };
    if (countRow.cnt === 0) {
      // Ship clean with zero mock data: start with a fresh, blank 9x9 paper sheet
      this.createChart({
        title: 'My Harada Sheet',
        subtitle: '9×9 Life Architecture',
        year: new Date().getFullYear(),
      });
    }
  }

  public getDatabaseInfo(): DatabaseInfo {
    let size = 0;
    try {
      size = fs.statSync(this.filePath).size;
    } catch {
      size = 0;
    }
    const chartCount = (this.db.prepare('SELECT COUNT(*) as c FROM charts').get() as { c: number }).c;
    const habitLogCount = (this.db.prepare('SELECT COUNT(*) as c FROM habit_logs WHERE completed = 1').get() as { c: number }).c;
    const snapshotCount = (this.db.prepare('SELECT COUNT(*) as c FROM snapshots').get() as { c: number }).c;
    const reminderCount = (this.db.prepare('SELECT COUNT(*) as c FROM reminders').get() as { c: number }).c;

    return {
      filePath: this.filePath,
      fileName: path.basename(this.filePath),
      fileSizeBytes: size,
      chartCount,
      habitLogCount,
      snapshotCount,
      reminderCount,
      isDefaultLocation: path.resolve(this.filePath) === path.resolve(this.defaultPath),
    };
  }

  // Flash-drive safe single-file backup (compacted, no -wal/-shm sidecars)
  public async exportBackup(targetPath: string): Promise<void> {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    // Use SQLite VACUUM INTO which guarantees a clean, compacted, non-WAL single file snapshot
    const escaped = targetPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
    // Ensure exported file is in DELETE journal mode so flash drives never see sidecars
    const exported = new Database(targetPath);
    try {
      exported.pragma('journal_mode = DELETE');
    } finally {
      exported.close();
    }
  }

  public async exportEncryptedBackup(targetPath: string, passphrase: string): Promise<void> {
    if (!passphrase || passphrase.length < 4) {
      throw new Error('Passphrase must be at least 4 characters long.');
    }
    const tmpPath = path.join(os.tmpdir(), `you-export-${Date.now()}-${Math.random().toString(36).slice(2)}.mmb`);
    try {
      await this.exportBackup(tmpPath);
      const plaintext = fs.readFileSync(tmpPath);
      const salt = crypto.randomBytes(16);
      const iv = crypto.randomBytes(12);
      const key = crypto.scryptSync(passphrase, salt, 32);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const authTag = cipher.getAuthTag();
      const output = Buffer.concat([ENCRYPTED_MAGIC, salt, iv, authTag, encrypted]);
      fs.writeFileSync(targetPath, output);
    } finally {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    }
  }

  public static decryptBackupToFile(encryptedPath: string, passphrase: string, targetMmbPath: string): void {
    const raw = fs.readFileSync(encryptedPath);
    if (raw.length < ENCRYPTED_MAGIC.length + 16 + 12 + 16 + 16) {
      throw new Error('File is not a valid encrypted .mmb.enc backup.');
    }
    const magic = raw.subarray(0, ENCRYPTED_MAGIC.length);
    if (!magic.equals(ENCRYPTED_MAGIC)) {
      throw new Error('Unrecognized encrypted backup header.');
    }
    let offset = ENCRYPTED_MAGIC.length;
    const salt = raw.subarray(offset, offset + 16);
    offset += 16;
    const iv = raw.subarray(offset, offset + 12);
    offset += 12;
    const authTag = raw.subarray(offset, offset + 16);
    offset += 16;
    const ciphertext = raw.subarray(offset);

    const key = crypto.scryptSync(passphrase, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);

    let plaintext: Buffer;
    try {
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new Error('Incorrect passphrase or corrupted backup file.');
    }

    const sqliteHeader = plaintext.subarray(0, 16).toString('utf8');
    if (!sqliteHeader.startsWith('SQLite format 3')) {
      throw new Error('Decrypted file is not a valid SQLite .mmb database.');
    }

    fs.mkdirSync(path.dirname(targetMmbPath), { recursive: true });
    fs.writeFileSync(targetMmbPath, plaintext);
  }

  // ==================== CHARTS ====================

  public listCharts(): Chart[] {
    return this.db.prepare('SELECT * FROM charts ORDER BY updated_at DESC, id DESC').all() as Chart[];
  }

  public createChart(params: {
    title: string;
    subtitle?: string;
    year?: number;
  }): Chart {
    const now = new Date().toISOString();
    const year = params.year ?? new Date().getFullYear();
    const subtitle = params.subtitle ?? 'Harada 9×9 Life Sheet';

    const tx = this.db.transaction(() => {
      const info = this.db
        .prepare('INSERT INTO charts (title, subtitle, year, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(params.title.trim() || 'Untitled Sheet', subtitle, year, now, now);
      const chartId = Number(info.lastInsertRowid);

      const insertCell = this.db.prepare(`
        INSERT INTO cells (chart_id, grid_x, grid_y, block_x, block_y, type, text, notes, is_active_focus, color_tag, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, '', '', 0, '', ?)
      `);

      for (let gy = 0; gy < 9; gy++) {
        for (let gx = 0; gx < 9; gx++) {
          const { type, blockX, blockY } = classifyCell(gx, gy);
          insertCell.run(chartId, gx, gy, blockX, blockY, type, now);
        }
      }

      return this.db.prepare('SELECT * FROM charts WHERE id = ?').get(chartId) as Chart;
    });

    return tx();
  }

  public updateChart(chartId: number, params: { title?: string; subtitle?: string; year?: number }): Chart {
    const existing = this.db.prepare('SELECT * FROM charts WHERE id = ?').get(chartId) as Chart | undefined;
    if (!existing) throw new Error(`Chart ${chartId} not found`);
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE charts SET title = ?, subtitle = ?, year = ?, updated_at = ? WHERE id = ?')
      .run(
        params.title !== undefined ? params.title : existing.title,
        params.subtitle !== undefined ? params.subtitle : existing.subtitle,
        params.year !== undefined ? params.year : existing.year,
        now,
        chartId
      );
    return this.db.prepare('SELECT * FROM charts WHERE id = ?').get(chartId) as Chart;
  }

  public deleteChart(chartId: number): void {
    const count = (this.db.prepare('SELECT COUNT(*) as c FROM charts').get() as { c: number }).c;
    if (count <= 1) {
      throw new Error('Cannot delete your last remaining sheet. Create another sheet first.');
    }
    this.db.prepare('DELETE FROM charts WHERE id = ?').run(chartId);
  }

  // ==================== CELLS & TELEMETRY ====================

  public getChartBundle(chartId: number, referenceDate?: string): ChartBundle {
    const chart = this.db.prepare('SELECT * FROM charts WHERE id = ?').get(chartId) as Chart | undefined;
    if (!chart) throw new Error(`Chart ${chartId} not found`);

    const today = referenceDate || formatDateISO();
    const settings = this.getSettings();
    const decayThreshold = Math.max(1, settings.decayDays || 5);

    const rawCells = this.db
      .prepare('SELECT * FROM cells WHERE chart_id = ? ORDER BY grid_y ASC, grid_x ASC')
      .all(chartId) as Cell[];

    // Map pillar names from outer centers (or inner centers)
    const pillarNames = new Map<number, string>();
    for (const c of rawCells) {
      if (c.type === 'pillar_center') {
        const idx = classifyCell(c.grid_x, c.grid_y).pillarIndex;
        pillarNames.set(idx, c.text || `Pillar ${idx + 1}`);
      }
    }

    // Fetch all completed habit logs for cells in this chart
    const allLogs = this.db
      .prepare(
        `
        SELECT hl.cell_id, hl.date, hl.completed, hl.notes
        FROM habit_logs hl
        INNER JOIN cells c ON c.id = hl.cell_id
        WHERE c.chart_id = ?
        ORDER BY hl.date ASC
      `
      )
      .all(chartId) as Array<{ cell_id: number; date: string; completed: number; notes: string }>;

    const logsByCell = new Map<number, Array<{ date: string; completed: number; notes: string }>>();
    for (const log of allLogs) {
      const list = logsByCell.get(log.cell_id) ?? [];
      list.push(log);
      logsByCell.set(log.cell_id, list);
    }

    const thirtyDaysAgo = shiftDateISO(today, -29);
    const completions30ByPillar = new Map<number, number>();

    const cellsWithStats: CellWithStats[] = rawCells.map((cell) => {
      const { pillarIndex } = classifyCell(cell.grid_x, cell.grid_y);
      const cellLogs = logsByCell.get(cell.id) ?? [];
      const completedDates = cellLogs.filter((l) => l.completed === 1).map((l) => l.date);
      const completedSet = new Set(completedDates);
      const todayRow = cellLogs.find((l) => l.date === today);

      const completed_today = todayRow ? todayRow.completed === 1 : false;
      const today_notes = todayRow ? todayRow.notes : '';

      // Compute current streak ending today or yesterday
      let current_streak = 0;
      let cursor = completedSet.has(today) ? today : shiftDateISO(today, -1);
      while (completedSet.has(cursor)) {
        current_streak++;
        cursor = shiftDateISO(cursor, -1);
      }

      // Compute best streak across all time
      let best_streak = 0;
      let run = 0;
      let prevDate: string | null = null;
      for (const d of completedDates) {
        if (prevDate && daysBetweenISO(prevDate, d) === 1) {
          run++;
        } else {
          run = 1;
        }
        if (run > best_streak) best_streak = run;
        prevDate = d;
      }

      const last_completed_date = completedDates.length > 0 ? completedDates[completedDates.length - 1] : null;
      const days_since_last = last_completed_date ? Math.max(0, daysBetweenISO(last_completed_date, today)) : null;

      // Visual decay: active focus action cell not completed within decayThreshold days
      let is_decaying = false;
      if (cell.type === 'action' && cell.is_active_focus === 1 && cell.text.trim().length > 0) {
        if (days_since_last !== null && days_since_last >= decayThreshold) {
          is_decaying = true;
        } else if (days_since_last === null) {
          // If it's been created/updated at least decayThreshold days ago and never completed
          const updatedDate = cell.updated_at.slice(0, 10);
          if (daysBetweenISO(updatedDate, today) >= decayThreshold) {
            is_decaying = true;
          }
        }
      }

      // Count completions in last 30 days for pillar telemetry
      if (cell.type === 'action' && pillarIndex >= 0) {
        let count30 = 0;
        for (const d of completedDates) {
          if (d >= thirtyDaysAgo && d <= today) count30++;
        }
        completions30ByPillar.set(pillarIndex, (completions30ByPillar.get(pillarIndex) ?? 0) + count30);
      }

      return {
        ...cell,
        completed_today,
        today_notes,
        current_streak,
        best_streak,
        total_completions: completedDates.length,
        last_completed_date,
        days_since_last,
        is_decaying,
        pillar_name: pillarIndex >= 0 ? pillarNames.get(pillarIndex) || `Pillar ${pillarIndex + 1}` : 'Core Goal',
        pillar_index: pillarIndex,
      };
    });

    const pillarTelemetry: PillarTelemetry[] = PILLAR_BLOCKS.map((pb) => {
      const actions = cellsWithStats.filter(
        (c) => c.type === 'action' && c.block_x === pb.blockX && c.block_y === pb.blockY
      );
      return {
        pillarIndex: pb.pillarIndex,
        blockX: pb.blockX,
        blockY: pb.blockY,
        name: pillarNames.get(pb.pillarIndex) || `Pillar ${pb.pillarIndex + 1}`,
        totalActions: actions.length,
        filledActions: actions.filter((a) => a.text.trim().length > 0).length,
        focusedActions: actions.filter((a) => a.is_active_focus === 1).length,
        completionsLast30Days: completions30ByPillar.get(pb.pillarIndex) ?? 0,
        decayingCount: actions.filter((a) => a.is_decaying).length,
      };
    });

    return { chart, cells: cellsWithStats, pillarTelemetry };
  }

  public updateCell(
    cellId: number,
    patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string }
  ): Cell[] {
    const existing = this.db.prepare('SELECT * FROM cells WHERE id = ?').get(cellId) as Cell | undefined;
    if (!existing) throw new Error(`Cell ${cellId} not found`);

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const nextText = patch.text !== undefined ? patch.text : existing.text;
      const nextNotes = patch.notes !== undefined ? patch.notes : existing.notes;
      const nextFocus = patch.is_active_focus !== undefined ? (patch.is_active_focus ? 1 : 0) : existing.is_active_focus;
      const nextColor = patch.color_tag !== undefined ? patch.color_tag : existing.color_tag;

      this.db
        .prepare('UPDATE cells SET text = ?, notes = ?, is_active_focus = ?, color_tag = ?, updated_at = ? WHERE id = ?')
        .run(nextText, nextNotes, nextFocus, nextColor, now, cellId);

      const updated: Cell[] = [this.db.prepare('SELECT * FROM cells WHERE id = ?').get(cellId) as Cell];

      // Real-time pillar mirror sync between inner 3x3 ring and outer 3x3 block center!
      const paired = getPairedPillarCoords(existing.grid_x, existing.grid_y);
      if (paired && (patch.text !== undefined || patch.color_tag !== undefined)) {
        const pairCell = this.db
          .prepare('SELECT * FROM cells WHERE chart_id = ? AND grid_x = ? AND grid_y = ?')
          .get(existing.chart_id, paired.x, paired.y) as Cell | undefined;
        if (pairCell) {
          this.db
            .prepare('UPDATE cells SET text = ?, color_tag = ?, updated_at = ? WHERE id = ?')
            .run(
              patch.text !== undefined ? nextText : pairCell.text,
              patch.color_tag !== undefined ? nextColor : pairCell.color_tag,
              now,
              pairCell.id
            );
          updated.push(this.db.prepare('SELECT * FROM cells WHERE id = ?').get(pairCell.id) as Cell);
        }
      }

      this.db.prepare('UPDATE charts SET updated_at = ? WHERE id = ?').run(now, existing.chart_id);
      return updated;
    });

    return tx();
  }

  public bulkColorBlock(chartId: number, blockX: number, blockY: number, colorHex: string): Cell[] {
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const updated: Cell[] = [];
      for (let ly = 0; ly < 3; ly++) {
        for (let lx = 0; lx < 3; lx++) {
          const gx = blockX * 3 + lx;
          const gy = blockY * 3 + ly;
          this.db
            .prepare('UPDATE cells SET color_tag = ?, updated_at = ? WHERE chart_id = ? AND grid_x = ? AND grid_y = ?')
            .run(colorHex, now, chartId, gx, gy);
          const row = this.db
            .prepare('SELECT * FROM cells WHERE chart_id = ? AND grid_x = ? AND grid_y = ?')
            .get(chartId, gx, gy) as Cell;
          if (row) updated.push(row);
        }
      }
      this.db.prepare('UPDATE charts SET updated_at = ? WHERE id = ?').run(now, chartId);
      return updated;
    });
    return tx();
  }

  public bulkFillPillarActions(chartId: number, blockX: number, blockY: number, actions: string[]): Cell[] {
    if (blockX === 1 && blockY === 1) {
      throw new Error('Cannot bulk-fill action cells on the center goal block.');
    }
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const updated: Cell[] = [];
      let idx = 0;
      for (let ly = 0; ly < 3; ly++) {
        for (let lx = 0; lx < 3; lx++) {
          if (lx === 1 && ly === 1) continue;
          const gx = blockX * 3 + lx;
          const gy = blockY * 3 + ly;
          const text = (actions[idx] ?? '').trim();
          if (text) {
            this.db
              .prepare('UPDATE cells SET text = ?, updated_at = ? WHERE chart_id = ? AND grid_x = ? AND grid_y = ?')
              .run(text, now, chartId, gx, gy);
            const row = this.db
              .prepare('SELECT * FROM cells WHERE chart_id = ? AND grid_x = ? AND grid_y = ?')
              .get(chartId, gx, gy) as Cell;
            if (row) updated.push(row);
          }
          idx++;
        }
      }
      this.db.prepare('UPDATE charts SET updated_at = ? WHERE id = ?').run(now, chartId);
      return updated;
    });

    return tx();
  }

  // ==================== HABIT LOGS ====================

  public toggleHabitLog(cellId: number, date: string, completed?: boolean, notes?: string): HabitLog {
    const existing = this.db
      .prepare('SELECT * FROM habit_logs WHERE cell_id = ? AND date = ?')
      .get(cellId, date) as HabitLog | undefined;

    const nextCompleted = completed !== undefined ? (completed ? 1 : 0) : existing ? (existing.completed === 1 ? 0 : 1) : 1;
    const nextNotes = notes !== undefined ? notes : existing?.notes ?? '';
    const completedAt = nextCompleted === 1 ? new Date().toISOString() : null;

    this.db
      .prepare(
        `
        INSERT INTO habit_logs (cell_id, date, completed, notes, completed_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cell_id, date) DO UPDATE SET
          completed = excluded.completed,
          notes = excluded.notes,
          completed_at = excluded.completed_at
      `
      )
      .run(cellId, date, nextCompleted, nextNotes, completedAt);

    return this.db
      .prepare('SELECT * FROM habit_logs WHERE cell_id = ? AND date = ?')
      .get(cellId, date) as HabitLog;
  }

  public updateHabitLogNotes(cellId: number, date: string, notes: string): HabitLog {
    const existing = this.db
      .prepare('SELECT * FROM habit_logs WHERE cell_id = ? AND date = ?')
      .get(cellId, date) as HabitLog | undefined;
    const completed = existing ? existing.completed : 0;
    const completedAt = existing ? existing.completed_at : null;

    this.db
      .prepare(
        `
        INSERT INTO habit_logs (cell_id, date, completed, notes, completed_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cell_id, date) DO UPDATE SET notes = excluded.notes
      `
      )
      .run(cellId, date, completed, notes, completedAt);

    return this.db
      .prepare('SELECT * FROM habit_logs WHERE cell_id = ? AND date = ?')
      .get(cellId, date) as HabitLog;
  }

  public getCellHeatmap(cellId: number, days: number = 365): HeatmapDay[] {
    const today = formatDateISO();
    const start = shiftDateISO(today, -(days - 1));
    const rows = this.db
      .prepare(
        `
        SELECT date, completed as count
        FROM habit_logs
        WHERE cell_id = ? AND completed = 1 AND date >= ? AND date <= ?
        ORDER BY date ASC
      `
      )
      .all(cellId, start, today) as HeatmapDay[];
    return rows;
  }

  public getChartHeatmap(chartId: number, days: number = 365): HeatmapDay[] {
    const today = formatDateISO();
    const start = shiftDateISO(today, -(days - 1));
    const rows = this.db
      .prepare(
        `
        SELECT hl.date as date, COUNT(*) as count
        FROM habit_logs hl
        INNER JOIN cells c ON c.id = hl.cell_id
        WHERE c.chart_id = ? AND hl.completed = 1 AND hl.date >= ? AND hl.date <= ?
        GROUP BY hl.date
        ORDER BY hl.date ASC
      `
      )
      .all(chartId, start, today) as HeatmapDay[];
    return rows;
  }

  public getTodayCompletionSummary(): { completed: number; total: number } {
    const today = formatDateISO();
    const row = this.db
      .prepare(
        `
        SELECT
          COUNT(c.id) as total,
          SUM(CASE WHEN hl.completed = 1 THEN 1 ELSE 0 END) as completed
        FROM cells c
        LEFT JOIN habit_logs hl ON hl.cell_id = c.id AND hl.date = ?
        WHERE c.type = 'action' AND c.is_active_focus = 1 AND TRIM(c.text) != ''
      `
      )
      .get(today) as { total: number; completed: number | null };
    return { total: row.total || 0, completed: row.completed || 0 };
  }

  // ==================== MICRO-JOURNAL ====================

  public getJournalEntry(chartId: number, date: string): JournalEntry | null {
    const row = this.db
      .prepare('SELECT * FROM journal_entries WHERE chart_id = ? AND date = ?')
      .get(chartId, date) as JournalEntry | undefined;
    return row ?? null;
  }

  public saveJournalEntry(
    chartId: number,
    date: string,
    data: { win: string; bottleneck: string; tomorrow_priority: string; mood: string }
  ): JournalEntry {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `
        INSERT INTO journal_entries (chart_id, date, win, bottleneck, tomorrow_priority, mood, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(chart_id, date) DO UPDATE SET
          win = excluded.win,
          bottleneck = excluded.bottleneck,
          tomorrow_priority = excluded.tomorrow_priority,
          mood = excluded.mood,
          updated_at = excluded.updated_at
      `
      )
      .run(chartId, date, data.win, data.bottleneck, data.tomorrow_priority, data.mood || 'steady', now);

    return this.db
      .prepare('SELECT * FROM journal_entries WHERE chart_id = ? AND date = ?')
      .get(chartId, date) as JournalEntry;
  }

  public listJournalEntries(chartId: number, limit: number = 30): JournalEntry[] {
    return this.db
      .prepare('SELECT * FROM journal_entries WHERE chart_id = ? ORDER BY date DESC LIMIT ?')
      .all(chartId, limit) as JournalEntry[];
  }

  // ==================== SNAPSHOTS (TIME TRAVEL) ====================

  public listSnapshots(chartId: number): Snapshot[] {
    return this.db
      .prepare('SELECT * FROM snapshots WHERE chart_id = ? ORDER BY created_at DESC, id DESC')
      .all(chartId) as Snapshot[];
  }

  public createSnapshot(chartId: number, label: string, note: string = ''): Snapshot {
    const chart = this.db.prepare('SELECT * FROM charts WHERE id = ?').get(chartId) as Chart | undefined;
    if (!chart) throw new Error(`Chart ${chartId} not found`);

    const cells = this.db
      .prepare('SELECT grid_x, grid_y, type, text, notes, is_active_focus, color_tag FROM cells WHERE chart_id = ? ORDER BY grid_y, grid_x')
      .all(chartId) as SnapshotPayload['cells'];

    const payload: SnapshotPayload = {
      chart_title: chart.title,
      chart_subtitle: chart.subtitle,
      chart_year: chart.year,
      cells,
    };

    const now = new Date().toISOString();
    const info = this.db
      .prepare('INSERT INTO snapshots (chart_id, label, note, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(chartId, label.trim() || `Snapshot ${formatDateISO()}`, note, JSON.stringify(payload), now);

    return this.db.prepare('SELECT * FROM snapshots WHERE id = ?').get(info.lastInsertRowid) as Snapshot;
  }

  public deleteSnapshot(snapshotId: number): void {
    this.db.prepare('DELETE FROM snapshots WHERE id = ?').run(snapshotId);
  }

  public restoreSnapshot(snapshotId: number): void {
    const snap = this.db.prepare('SELECT * FROM snapshots WHERE id = ?').get(snapshotId) as Snapshot | undefined;
    if (!snap) throw new Error('Snapshot not found');

    const payload = JSON.parse(snap.payload_json) as SnapshotPayload;
    const now = new Date().toISOString();

    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE charts SET title = ?, subtitle = ?, year = ?, updated_at = ? WHERE id = ?')
        .run(payload.chart_title, payload.chart_subtitle, payload.chart_year, now, snap.chart_id);

      const upd = this.db.prepare(
        'UPDATE cells SET text = ?, notes = ?, is_active_focus = ?, color_tag = ?, updated_at = ? WHERE chart_id = ? AND grid_x = ? AND grid_y = ?'
      );
      for (const c of payload.cells) {
        upd.run(c.text, c.notes, c.is_active_focus, c.color_tag, now, snap.chart_id, c.grid_x, c.grid_y);
      }
    });

    tx();
  }

  // ==================== REMINDERS ====================

  private mapReminderRow(row: any): Reminder {
    return {
      id: row.id,
      chart_id: row.chart_id,
      cell_id: row.cell_id ?? null,
      title: row.title,
      body: row.body,
      time_hhmm: row.time_hhmm,
      days: String(row.days_csv || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as DayKey[],
      enabled: Boolean(row.enabled),
      sound: Boolean(row.sound),
      kind: row.kind,
      last_fired_date: row.last_fired_date ?? null,
      created_at: row.created_at,
      cell_text: row.cell_text ?? undefined,
    };
  }

  public listReminders(chartId: number): Reminder[] {
    const rows = this.db
      .prepare(
        `
        SELECT r.*, c.text as cell_text
        FROM reminders r
        LEFT JOIN cells c ON c.id = r.cell_id
        WHERE r.chart_id = ?
        ORDER BY r.time_hhmm ASC, r.id ASC
      `
      )
      .all(chartId);
    return rows.map((r) => this.mapReminderRow(r));
  }

  public listAllEnabledReminders(): Reminder[] {
    const rows = this.db
      .prepare(
        `
        SELECT r.*, c.text as cell_text
        FROM reminders r
        LEFT JOIN cells c ON c.id = r.cell_id
        WHERE r.enabled = 1
      `
      )
      .all();
    return rows.map((r) => this.mapReminderRow(r));
  }

  public createReminder(input: {
    chart_id: number;
    cell_id?: number | null;
    title: string;
    body: string;
    time_hhmm: string;
    days: DayKey[];
    enabled?: boolean;
    sound?: boolean;
    kind?: Reminder['kind'];
  }): Reminder {
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const daysCsv = (input.days && input.days.length > 0 ? input.days : ALL_DAYS).join(',');

    // If user schedules a reminder whose time already passed earlier today (>1 min ago),
    // mark today as accounted for so it starts cleanly tomorrow instead of firing immediately as "missed".
    let initialLastFired: string | null = null;
    const tm = input.time_hhmm.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    if (tm) {
      const targetMins = Number.parseInt(tm[1], 10) * 60 + Number.parseInt(tm[2], 10);
      const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
      if (nowMins - targetMins > 1) {
        initialLastFired = formatDateISO(nowDate);
      }
    }

    const info = this.db
      .prepare(
        `
        INSERT INTO reminders (chart_id, cell_id, title, body, time_hhmm, days_csv, enabled, sound, kind, last_fired_date, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        input.chart_id,
        input.cell_id ?? null,
        input.title.trim() || 'YOU Reminder',
        input.body.trim(),
        input.time_hhmm,
        daysCsv,
        input.enabled === false ? 0 : 1,
        input.sound === false ? 0 : 1,
        input.kind ?? (input.cell_id ? 'habit' : 'custom'),
        initialLastFired,
        now
      );

    const row = this.db
      .prepare(
        `
        SELECT r.*, c.text as cell_text
        FROM reminders r
        LEFT JOIN cells c ON c.id = r.cell_id
        WHERE r.id = ?
      `
      )
      .get(info.lastInsertRowid);
    return this.mapReminderRow(row);
  }

  public updateReminder(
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
  ): Reminder {
    const existing = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as any;
    if (!existing) throw new Error(`Reminder ${id} not found`);

    const nextTitle = patch.title !== undefined ? patch.title : existing.title;
    const nextBody = patch.body !== undefined ? patch.body : existing.body;
    const nextTime = patch.time_hhmm !== undefined ? patch.time_hhmm : existing.time_hhmm;
    const nextDays = patch.days !== undefined ? patch.days.join(',') : existing.days_csv;
    const nextEnabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled;
    const nextSound = patch.sound !== undefined ? (patch.sound ? 1 : 0) : existing.sound;
    const nextCellId = patch.cell_id !== undefined ? patch.cell_id : existing.cell_id;
    const nextKind = patch.kind !== undefined ? patch.kind : existing.kind;
    // If time changed: allow future time today to fire, or skip already-passed time until tomorrow
    let nextLastFired: string | null = existing.last_fired_date ?? null;
    if (patch.time_hhmm && patch.time_hhmm !== existing.time_hhmm) {
      const nowDate = new Date();
      const tm = nextTime.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
      if (tm) {
        const targetMins = Number.parseInt(tm[1], 10) * 60 + Number.parseInt(tm[2], 10);
        const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
        nextLastFired = nowMins - targetMins > 1 ? formatDateISO(nowDate) : null;
      } else {
        nextLastFired = null;
      }
    }

    this.db
      .prepare(
        `
        UPDATE reminders
        SET title = ?, body = ?, time_hhmm = ?, days_csv = ?, enabled = ?, sound = ?, cell_id = ?, kind = ?, last_fired_date = ?
        WHERE id = ?
      `
      )
      .run(nextTitle, nextBody, nextTime, nextDays, nextEnabled, nextSound, nextCellId, nextKind, nextLastFired, id);

    const row = this.db
      .prepare(
        `
        SELECT r.*, c.text as cell_text
        FROM reminders r
        LEFT JOIN cells c ON c.id = r.cell_id
        WHERE r.id = ?
      `
      )
      .get(id);
    return this.mapReminderRow(row);
  }

  public markReminderFired(id: number, dateISO: string): void {
    this.db.prepare('UPDATE reminders SET last_fired_date = ? WHERE id = ?').run(dateISO, id);
  }

  public deleteReminder(id: number): void {
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
  }

  // ==================== SETTINGS ====================

  public getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    const merged: Record<string, any> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      try {
        merged[row.key] = JSON.parse(row.value);
      } catch {
        merged[row.key] = row.value;
      }
    }
    return merged as AppSettings;
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    const tx = this.db.transaction(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) {
          upsert.run(k, JSON.stringify(v));
        }
      }
    });
    tx();
    return this.getSettings();
  }
}
