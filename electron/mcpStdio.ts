import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { YouDatabase } from './database';
import { syncNativeMacWidgets } from './macWidgetSync';
import { handleMcpJsonRpc } from './mcpCore';
import { DEFAULT_MCP_PORT } from './mcpHttpServer';

function getUserDataDir(): string {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'YOU');
  }
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'YOU');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'YOU');
}

function getDefaultDbPath(): string {
  return path.join(os.homedir(), 'Documents', 'YOU', 'you-life.mmb');
}

function resolveDbPath(argv: string[]): string {
  const dbFlagIdx = argv.indexOf('--db');
  if (dbFlagIdx >= 0 && argv[dbFlagIdx + 1]) {
    return path.resolve(argv[dbFlagIdx + 1]);
  }
  if (process.env.YOU_DB_PATH && process.env.YOU_DB_PATH.trim()) {
    return path.resolve(process.env.YOU_DB_PATH.trim());
  }

  // Match the exact active .mmb file opened in YOU desktop app
  const pointerPath = path.join(getUserDataDir(), 'last-db.json');
  try {
    const raw = fs.readFileSync(pointerPath, 'utf8');
    const parsed = JSON.parse(raw) as { filePath?: string };
    if (typeof parsed.filePath === 'string' && parsed.filePath.trim() && fs.existsSync(parsed.filePath)) {
      return parsed.filePath;
    }
  } catch {
    // fallback to default Documents/YOU/you-life.mmb
  }

  return getDefaultDbPath();
}

function pingLiveYouApp(port: number): void {
  try {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/internal/refresh',
        method: 'POST',
        timeout: 400,
      },
      (res) => {
        res.resume();
      }
    );
    req.on('error', () => {
      // YOU desktop app is not open right now — totally fine
    });
    req.end();
  } catch {
    // ignore
  }
}

function findWidgetReloaderPath(): string | undefined {
  if (process.platform !== 'darwin') return undefined;
  const candidates = [
    path.resolve(__dirname, '../../../you-widget-reload'),
    path.resolve(__dirname, '../../build/you-widget-reload'),
    '/Applications/YOU.app/Contents/Resources/you-widget-reload',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function main(): void {
  const defaultPath = getDefaultDbPath();
  let currentPath = resolveDbPath(process.argv.slice(2));
  let db = new YouDatabase(currentPath, defaultPath);

  const getActiveDb = (): YouDatabase => {
    const latestPath = resolveDbPath(process.argv.slice(2));
    if (path.resolve(latestPath) !== path.resolve(currentPath)) {
      try {
        db.close();
      } catch {
        // ignore
      }
      currentPath = latestPath;
      db = new YouDatabase(currentPath, defaultPath);
    }
    return db;
  };

  const onMutated = (): void => {
    try {
      const settings = db.getSettings();
      const port = settings.mcpPort || DEFAULT_MCP_PORT;
      pingLiveYouApp(port);
      if (process.platform === 'darwin') {
        const reloader = findWidgetReloaderPath();
        if (reloader) {
          syncNativeMacWidgets(db, reloader);
        }
      }
    } catch {
      // non-fatal
    }
  };

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on('line', (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const errResp = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON.' },
      };
      process.stdout.write(`${JSON.stringify(errResp)}\n`);
      return;
    }

    const response = handleMcpJsonRpc(getActiveDb, parsed, onMutated);
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  });

  const cleanup = () => {
    try {
      db.close();
    } catch {
      // ignore
    }
    // Let stdout flush any buffered large JSON-RPC responses before exiting
    if (process.stdout.writableFinished) {
      process.exit(0);
    } else {
      process.stdout.end(() => {
        process.exit(0);
      });
    }
  };

  rl.on('close', cleanup);
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main();
