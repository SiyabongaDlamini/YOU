# Contributing to YOU

Thank you for helping make **YOU — Arrange Your Life** better for everyone!

## Principles

1. **Tactile Paper Calm:** Every UI element should feel like archival stationery — crisp ink, generous breathing room, zero visual clutter or nagging popups.
2. **Local-First & Zero Lock-In:** All user data belongs in their portable `.mmb` SQLite file (documented in [FORMAT.md](./FORMAT.md)). Never require accounts, telemetry, or cloud storage.
3. **Clean Separation of Processes:** Keep SQLite (`better-sqlite3`), filesystem I/O, notifications, and LLM/voice HTTP calls inside `electron/` (Main Process), exposed through typed IPC in `electron/preload.ts` and `shared/types.ts`.

## Project Structure

```text
├── electron/
│   ├── main.ts            # Electron window, menu bar tray, file associations, IPC
│   ├── preload.ts         # contextBridge typed API (window.you)
│   ├── database.ts        # Single-file .mmb SQLite engine + AES-256 backup/restore
│   ├── notifications.ts   # Native desktop reminder scheduler
│   └── agent.ts           # Multi-provider AI client, YOU Agent skills, voice transcriber
├── native/
│   └── you-speech.swift   # macOS native SFSpeechRecognizer CLI helper
├── shared/
│   ├── types.ts           # Shared TypeScript interfaces across main & renderer
│   ├── grid.ts            # 9x9 Harada block geometry & date helpers
│   └── aiProviders.ts     # AI provider presets (NVIDIA, OpenAI, Anthropic, Gemini, etc.)
├── src/
│   ├── App.tsx            # App shell, navigation, toasts, modals
│   ├── themes.ts          # 6 tactile paper themes
│   ├── components/        # MandalaGridView, TodayView, RemindersView, InsightsView,
│   │                      # SnapshotsView, SettingsView, YouAgentDrawer, CellInspector
│   └── utils/             # SVG/PNG export, box color helpers, WAV voice recorder
└── docs/screenshots/      # Screenshots used in README.md
```

## Development Workflow

1. Fork the repository and create a branch from `main`:
   ```bash
   git checkout -b feat/my-improvement
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run typechecking and production builds before opening a PR:
   ```bash
   npm run typecheck
   npm run build
   ```
4. Submit a pull request with a clear description (and screenshots if your change touches the UI).

## Licensing

By contributing to YOU, you agree that your contributions will be licensed under the repository's **GPL-3.0-only** license.
