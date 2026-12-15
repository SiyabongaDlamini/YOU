import crypto from 'crypto';
import http from 'http';
import type { YouDatabase } from './database';
import { MCP_SERVER_NAME, MCP_SERVER_VERSION, MCP_TOOLS, handleMcpJsonRpc } from './mcpCore';

export const DEFAULT_MCP_PORT = 47821;

export class YouMcpHttpServer {
  private server: http.Server | null = null;
  private port: number = DEFAULT_MCP_PORT;
  private running = false;
  private lastError: string | null = null;
  private getDb: () => YouDatabase;
  private onMutated: () => void;

  constructor(getDb: () => YouDatabase, onMutated: () => void) {
    this.getDb = getDb;
    this.onMutated = onMutated;
  }

  public getStatus(): {
    running: boolean;
    port: number;
    url: string;
    toolCount: number;
    error: string | null;
  } {
    return {
      running: this.running,
      port: this.port,
      url: `http://127.0.0.1:${this.port}/mcp`,
      toolCount: MCP_TOOLS.length,
      error: this.lastError,
    };
  }

  public async start(port: number = DEFAULT_MCP_PORT): Promise<void> {
    if (this.running && this.port === port) return;
    await this.stop();

    const safePort = Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_MCP_PORT;
    this.port = safePort;
    this.lastError = null;

    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => {
        this.handleRequest(req, res);
      });

      srv.on('error', (err: NodeJS.ErrnoException) => {
        this.running = false;
        this.server = null;
        this.lastError =
          err.code === 'EADDRINUSE'
            ? `Port ${safePort} is already in use by another process.`
            : err.message;
        console.error('[YOU MCP HTTP]', this.lastError);
        resolve();
      });

      srv.listen(safePort, '127.0.0.1', () => {
        this.server = srv;
        this.running = true;
        this.lastError = null;
        resolve();
      });
    });
  }

  public async stop(): Promise<void> {
    if (!this.server) {
      this.running = false;
      return;
    }
    const srv = this.server;
    this.server = null;
    this.running = false;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  private isAllowedOrigin(origin: string | undefined): boolean {
    if (!origin) return true; // Non-browser MCP clients (Claude Desktop/Code, curl, Cursor) omit Origin
    try {
      const parsed = new URL(origin);
      return (
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '[::1]'
      );
    } catch {
      return false;
    }
  }

  private setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse): void {
    const origin = req.headers.origin;
    if (origin && this.isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version');
    res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  }

  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    this.setCorsHeaders(req, res);

    if (!this.isAllowedOrigin(req.headers.origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden origin. YOU MCP accepts localhost clients only.' }));
      return;
    }

    const urlObj = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
    const pathname = urlObj.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          server: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
          endpoint: `http://127.0.0.1:${this.port}/mcp`,
          tools: MCP_TOOLS.length,
        })
      );
      return;
    }

    // Internal loopback hook called by standalone `you-mcp` stdio launcher after writing to SQLite
    if (pathname === '/internal/refresh' && req.method === 'POST') {
      try {
        this.onMutated();
      } catch {
        // best-effort UI refresh
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname !== '/mcp' && pathname !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found. Use POST /mcp for MCP JSON-RPC requests.' }));
      return;
    }

    if (req.method === 'DELETE') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'GET') {
      const accept = String(req.headers.accept || '');
      if (accept.includes('text/event-stream')) {
        // Minimal compliant SSE stream for MCP Streamable HTTP clients that open GET /mcp
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(': YOU MCP Streamable HTTP ready\n\n');
        const keepAlive = setInterval(() => {
          if (!res.writableEnded) {
            res.write(': ping\n\n');
          }
        }, 25000);
        req.on('close', () => clearInterval(keepAlive));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
          protocol: 'Model Context Protocol (Streamable HTTP)',
          endpoint: `http://127.0.0.1:${this.port}/mcp`,
          tools: MCP_TOOLS.length,
        })
      );
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BODY_BYTES = 4 * 1024 * 1024;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= MAX_BODY_BYTES) {
        chunks.push(chunk);
      }
    });

    req.on('end', () => {
      if (totalBytes > MAX_BODY_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Request payload too large.' }));
        return;
      }

      const bodyText = Buffer.concat(chunks).toString('utf8').trim();
      let payload: unknown;
      try {
        payload = JSON.parse(bodyText);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error: invalid JSON.' },
          })
        );
        return;
      }

      const incomingSession = req.headers['mcp-session-id'];
      const sessionId =
        typeof incomingSession === 'string' && incomingSession.trim()
          ? incomingSession.trim()
          : crypto.randomUUID();

      if (Array.isArray(payload)) {
        const responses = payload
          .map((item) => handleMcpJsonRpc(this.getDb, item, this.onMutated))
          .filter((r): r is NonNullable<typeof r> => r !== null);
        if (responses.length === 0) {
          res.writeHead(202, { 'Mcp-Session-Id': sessionId });
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Mcp-Session-Id': sessionId,
        });
        res.end(JSON.stringify(responses));
        return;
      }

      const response = handleMcpJsonRpc(this.getDb, payload, this.onMutated);
      if (response === null) {
        res.writeHead(202, { 'Mcp-Session-Id': sessionId });
        res.end();
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': sessionId,
      });
      res.end(JSON.stringify(response));
    });
  }
}
