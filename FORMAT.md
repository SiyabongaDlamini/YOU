# The `.mmb` Open File Format Specification (v1.0)

**YOU** stores your entire Harada Method workspace—charts, 9×9 cells, daily habit check-ins, 3-line micro-journal entries, immutable Time Travel snapshots, reminders, and paper preferences—inside a standard **SQLite 3** single-file database with the `.mmb` extension.

You own your life plan forever. Any SQLite client (`sqlite3`, DB Browser for SQLite, Python `sqlite3`, etc.) can inspect, query, or migrate your `.mmb` file with zero vendor lock-in.

---

## Flash-Drive Safety & WAL Mode

During live desktop use, YOU enables `PRAGMA journal_mode = WAL` for fast atomic writes. Because WAL creates `-wal` and `-shm` sidecar files while the app is open, always use **Export Flash-Drive Backup (`.mmb`)** inside YOU before copying to a USB drive.

Export executes SQLite `VACUUM INTO` followed by `PRAGMA journal_mode = DELETE`, producing a single, compacted, self-contained `.mmb` file with zero sidecars.

### Encrypted Backups (`.mmb.enc`)

Optional passphrase-protected backups use a simple open binary envelope:

| Offset | Length | Field |
| --- | --- | --- |
| `0` | 10 bytes | ASCII magic header `YOUMMBENC1` |
| `10` | 16 bytes | Random scrypt salt |
| `26` | 12 bytes | AES-256-GCM IV / nonce |
| `38` | 16 bytes | AES-256-GCM authentication tag |
| `54` | remainder | Ciphertext of the compacted `.mmb` SQLite file |

Key derivation: Node `crypto.scryptSync(passphrase, salt, 32)`.

---

## Core SQLite Tables

### `meta`
Key-value format metadata (`format_version`, `app_name`, `created_at`).

### `charts`
| Column | Type | Description |
| --- | --- | --- |
| `id` | `INTEGER PRIMARY KEY` | Unique chart identifier |
| `title` | `TEXT` | Chart title (e.g., `2027 — Best Year Yet`) |
| `subtitle` | `TEXT` | Folio subtitle |
| `year` | `INTEGER` | Target year |
| `created_at` | `TEXT` | ISO-8601 timestamp |
| `updated_at` | `TEXT` | ISO-8601 timestamp |

### `cells`
Every chart contains exactly 81 cells (`grid_x` 0..8, `grid_y` 0..8).
- `(4, 4)` has `type = 'core'` (central goal).
- The 8 cells surrounding `(4, 4)` have `type = 'pillar_center'` and stay synchronized with the center cells of the 8 outer 3×3 blocks (`type = 'pillar_outer'`).
- The remaining 64 cells have `type = 'action'` and support `is_active_focus` (`0` or `1`) to pin 3–5 daily priorities.

### `habit_logs`
Daily completion records keyed uniquely by `(cell_id, date)` where `date` is `YYYY-MM-DD`, `completed` is `0` or `1`, plus optional per-day `notes` and `completed_at`.

### `journal_entries`
3-line daily micro-journal keyed uniquely by `(chart_id, date)` with columns `win`, `bottleneck`, `tomorrow_priority`, `mood`, and `updated_at`.

### `snapshots`
Immutable Time Travel editions storing `label`, `note`, `payload_json` (complete 81-cell JSON snapshot), and `created_at`.

### `reminders`
Local notification schedule (`chart_id`, optional `cell_id`, `title`, `body`, `time_hhmm`, `days_csv`, `enabled`, `sound`, `kind`, `last_fired_date`).

### `settings`
JSON-encoded preferences (`theme`, `paperGrain`, `decayDays`, `notificationsEnabled`, `keepInTray`, `aiEndpoint`, `aiModel`).
