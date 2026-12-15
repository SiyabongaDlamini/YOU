<p align="center">
  <img src="./public/you-icon.png" alt="YOU Logo" width="96" height="96" />
</p>

<h1 align="center">YOU  Arrange Your Life</h1>

<p align="center">
  <strong>A calm, paper-crafted, open-source desktop studio for the 9×9 Harada Method (Mandala Chart), daily habit execution, and voice-controlled life planning — backed by portable single-file <code>.mmb</code> SQLite databases.</strong>
</p>

<p align="center">
  <a href="https://github.com/SiyabongaDlamini/YOU/releases/latest">
    <img src="https://img.shields.io/github/v/release/SiyabongaDlamini/YOU?style=flat-square&color=7C3AED&label=Download" alt="Latest Release" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/badge/License-GPLv3-2A6347?style=flat-square" alt="GPLv3 License" />
  </a>
  <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-1E242B?style=flat-square" alt="Platforms" />
  <a href="./FORMAT.md">
    <img src="https://img.shields.io/badge/Storage-Local%20SQLite%20(.mmb)-B5382A?style=flat-square" alt="Local SQLite .mmb" />
  </a>
  <a href="https://github.com/sponsors/SiyabongaDlamini">
    <img src="https://img.shields.io/badge/Sponsor-Support%20YOU-EA4AAA?style=flat-square&logo=githubsponsors&logoColor=white" alt="Sponsor YOU" />
  </a>
</p>

---

## Downloads (macOS · Windows · Linux)

Grab the latest standalone desktop installer from **[GitHub Releases](https://github.com/SiyabongaDlamini/YOU/releases/latest)**:

| Platform | Installer | Architecture |
| --- | --- | --- |
| **macOS** | `.dmg` | Apple Silicon (`arm64`) & Intel (`x64`) |
| **Windows** | `.exe` (NSIS Installer) | 64-bit (`x64`) |
| **Linux** | `.AppImage` & `.deb` | 64-bit (`x64`) |

> **First-Launch Note (Unsigned Open-Source Builds):** Until community donations fund Apple Developer and Windows code-signing certificates, macOS Gatekeeper and Windows SmartScreen may show a warning on first launch.
> - **macOS:** Drag **YOU.app** into **Applications**, right-click **YOU.app** → **Open** → **Open** (or run `xattr -cr /Applications/YOU.app` in Terminal).
> - **Windows:** Click **More info** → **Run anyway**.

---

## Screenshots

### 1. Full-Screen 9×9 Harada Mandala Sheet
Click directly inside any of the 81 squares to type, press `Tab` to flow to the next box, give any box your own custom color, switch between **6 tactile paper themes**, and toggle edge-to-edge **Full Screen** (`F`).

![YOU Full-Screen 9x9 Harada Mandala Sheet](./docs/screenshots/mandala-fullscreen.jpg)

### 2. Today’s Routine Check Sheet & 3-Line Micro-Journal
Pin 3–5 highest-leverage habits to your daily Check Sheet (`J`/`K` to navigate, `Space` to ink-stamp complete) paired with a ruled-paper **3-Line Micro-Journal** (*One Win*, *One Bottleneck*, *Tomorrow’s #1 Priority*).

![YOU Today Routine Check Sheet and Micro-Journal](./docs/screenshots/today-journal.jpg)

### 3. 365-Day Execution Heatmaps & 8-Pillar Telemetry
Track your annual consistency, longest habit streaks, 30-day pillar balance, and **Blind Spot Radar** alerts computed straight from your local `.mmb` SQLite database.

![YOU 365-Day Heatmaps and Pillar Telemetry](./docs/screenshots/insights-heatmap.jpg)

---

## Why YOU?

Most goal planners lock your personal life behind subscriptions, cloud servers, and noisy dashboards. **YOU** gives you the tactile calm of archival Japanese paper paired with a real local-first execution engine:

- **Tactile Paper Experience & 6 Themes** — *Washi Cream*, *Muji Grid*, *Archival Kraft*, *Sage Ledger*, *Pastel Mandala*, and *Kyoto Indigo* (dark cotton paper) with adjustable paper fiber grain.
- **Direct In-Box Editing & Custom Colors** — Single-click any square to edit right inside the box, auto-syncing your 8 inner pillars with their outer 3×3 block centers. Pick from 14 curated swatches or any custom hex color for any box or 3×3 block.
- **Zoom-to-Pillar, Focus Mode & Blind Spot Radar** — Zoom into any 3×3 block, dim everything except your 3–5 active daily priorities, and surface neglected habits automatically.
- **YOU Agent + Voice Control (`⌘K`)** — Connect **any AI API** (**NVIDIA NIM**, **OpenAI**, **Anthropic Claude**, **Google Gemini**, **Groq**, **OpenRouter**, **Ollama local offline**, or **any custom OpenAI-compatible server**) with live model discovery (`Fetch Live Models`). Click the **Mic** button and speak naturally to build full 9×9 plans, add/edit/color/delete boxes, schedule reminders, check off habits, or log journals. Includes a dual voice engine (**Whisper API** + built-in zero-key **macOS Native Speech**).
- **5 Native macOS Desktop & Notification Center Widgets** — Available directly in macOS’s official **Edit Widgets** gallery (*Goal Compass 3×3*, *Today’s Focus Habits*, *Mini 9×9 Harada Sheet*, *Streak Pulse & Heatmap*, and *Reminders & Micro-Journal*), theme-matched and live-synced with your `.mmb` vault.
- **Reminders & Native Desktop Notifications** — Schedule habit nudges, morning check-ins, and evening reflections that fire natively from the macOS menu bar / desktop tray.
- **Portable Single-File `.mmb` SQLite Vault** — All charts, habits, streaks, journals, snapshots, reminders, and theme settings live inside one clean `.mmb` SQLite file (zero `-wal`/`-shm` sidecars) stored in any folder you choose (`~/Documents/YOU/` by default). Drop it onto a flash drive, reload it anytime, double-click `.mmb` files to open directly in YOU, or export AES-256-GCM encrypted `.mmb.enc` backups. Read the full open spec in **[FORMAT.md](./FORMAT.md)**.
- **Time Travel Snapshots & High-Res Picture Capture** — Freeze immutable quarterly snapshots to scrub through how your goals evolved, or hit **Take Pic** to save standalone high-resolution `.png` pictures directly to `~/Pictures/YOU/` (outside `.mmb`), plus crisp `.svg` and printable A4 `.pdf` exports.
- **Built-In MCP Server (One-Line Connect for Claude, Cursor & Any AI)** — Give external AI apps full read & write access to your `.mmb` Harada sheets, habits, streaks, micro-journals, reminders, and snapshots locally with instant live UI sync.

---

## Connect Claude, Cursor & Any AI via MCP (One Line)

YOU ships with a built-in, zero-dependency **Model Context Protocol (MCP)** server with **25 read & write tools**, **4 live resources**, and **3 Harada coaching prompts** — 100% local on your machine (`127.0.0.1`), never exposing your API keys.

### Option 1 — One-Line Live HTTP MCP (Instant Real-Time UI Sync)

While YOU is open, it listens locally at `http://127.0.0.1:47821/mcp` (Streamable HTTP):

```bash
claude mcp add --transport http you http://127.0.0.1:47821/mcp
```

### Option 2 — One-Line Stdio MCP (Works Even When YOU Is Closed)

Uses YOU’s bundled standalone launcher (zero Node setup required, zero native ABI mismatches):

```bash
# macOS
claude mcp add you -- /Applications/YOU.app/Contents/Resources/you-mcp
```

### Claude Desktop, Cursor, Windsurf & Other MCP Apps

Inside YOU, open **Themes & `.mmb` → YOU MCP Server** and click **One-Click Connect Claude Desktop**, or paste this into your MCP config:

```json
{
  "mcpServers": {
    "you": {
      "command": "/Applications/YOU.app/Contents/Resources/you-mcp"
    }
  }
}
```

### Full Read & Write Powers Included (25 Tools)
- **Read:** `get_workspace_overview`, `list_sheets`, `get_sheet`, `get_today_checklist`, `get_journal`, `list_reminders`, `get_insights_heatmap`, `list_snapshots`
- **Write:** `create_sheet`, `build_full_sheet`, `update_sheet`, `delete_sheet`, `set_core_goal`, `set_pillar`, `fill_pillar_actions` (supports `only_empty: true`), `update_cell`, `color_block`, `log_habit`, `save_journal`, `create_reminder`, `update_reminder`, `delete_reminder`, `create_snapshot`, `restore_snapshot`, `update_settings`
- **Safety:** Automatic Time Travel safety snapshots are saved before destructive/overwrite operations (`build_full_sheet` overwrite, `restore_snapshot`), and `delete_sheet` refuses to delete the last remaining sheet.

---

## Running From Source

### Prerequisites
- **Node.js 22+** and **npm**
- On macOS (optional, for native zero-key voice input): Xcode Command Line Tools (`swiftc`)

### Local Development

```bash
git clone https://github.com/SiyabongaDlamini/YOU.git
cd YOU
npm install

# (macOS only) Compile the native on-device speech helper
swiftc -O -framework Speech -framework Foundation native/you-speech.swift -o build/you-speech

# Start Electron + Vite in dev mode
npm run dev
```

### Build Desktop Installers Locally

```bash
# macOS (.dmg)
npm run dist:mac

# Windows (.exe)
npm run dist:win

# Linux (.AppImage & .deb)
npm run dist:linux
```

---

## Contributing

Contributions are warmly welcome! Whether you're fixing a bug, adding a paper theme, improving accessibility, refining Windows/Linux tray support, or translating docs, we'd love your help.

Please read **[CONTRIBUTING.md](./CONTRIBUTING.md)** for development guidelines, architecture overview, and how to submit a pull request.

### Quick Ways to Contribute
- **Report bugs & UX rough edges** via [GitHub Issues](https://github.com/SiyabongaDlamini/YOU/issues)
- **Add new tactile paper themes** in [`src/themes.ts`](./src/themes.ts)
- **Extend YOU Agent skills** in [`electron/agent.ts`](./electron/agent.ts)
- **Improve Windows & Linux desktop integration** in [`electron/main.ts`](./electron/main.ts)

---

## Sponsors & Support

**YOU is 100% free and open source (GPLv3) — forever.** There are no subscriptions, no paywalls, no telemetry, and no cloud lock-in.

If YOU helps you arrange your life, stay consistent, and protect your focus, consider supporting ongoing development (and helping fund Apple Developer & Windows code-signing certificates so future releases install without Gatekeeper/SmartScreen warnings!):

- **GitHub Sponsors (0% platform fee):** [Sponsor @SiyabongaDlamini on GitHub](https://github.com/sponsors/SiyabongaDlamini)
- **Star the repo** and share YOU with a friend who loves paper stationery and the Harada Method!

---

## License

Licensed under the **GNU General Public License v3.0 (`GPL-3.0-only`)**. See [LICENSE](./LICENSE) for details.
