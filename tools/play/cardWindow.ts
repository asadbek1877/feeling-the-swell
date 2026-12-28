import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Where Chrome and Edge live on Windows. */
const BROWSERS = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
  .filter((d): d is string => !!d)
  .flatMap((d) => [join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')]);
const SWITCH = { strong: '--force_high_performance_gpu', saving: '--force_low_power_gpu' } as const;
type Card = keyof typeof SWITCH;
/** Without these a page never draws more often than the screen shows. */
const FREE = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

/** Only the game itself, opened on this computer, may ask. */
function mine(req: IncomingMessage): boolean {
  const from = req.socket.remoteAddress ?? '', host = req.headers.host ?? '', origin = req.headers.origin;
  return /^(::1|(::ffff:)?127\.0\.0\.1)$/.test(from) && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) && (origin === undefined ? req.method === 'GET' : origin === `http://${host}`);
}
const answer = (res: ServerResponse, status: number, body: object) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

/**
 * Chrome on Windows gives every page the graphics card it likes, usually the
 * weak one of a laptop, and a page cannot change that. A start option can: this
 * opens the game in a browser window of its own on the wanted card, with or
 * without vertical sync. FeelingTheSwell.exe does the same (tools/app/FeelingTheSwell.cs).
 * GET tells whether that is possible here; POST { card, vsync, save } does it.
 */
export function cardWindow(): Plugin {
  let last = 0;
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const browser = process.platform === 'win32' ? BROWSERS.find((f) => existsSync(f)) : undefined;
    if (!mine(req)) return answer(res, 403, { ok: false });
    if (req.method === 'GET') return answer(res, 200, { ok: !!browser });
    if (req.method !== 'POST' || !browser || Date.now() - last < 2000) return answer(res, 409, { ok: false });
    let text = '';
    req.on('data', (d: Buffer) => {
      text += d.toString();
      if (text.length > 24_000) req.destroy();
    });
    req.on('end', () => {
      let card: string | undefined, vsync: unknown, save: unknown;
      try {
        ({ card, vsync, save } = JSON.parse(text) as { card?: string; vsync?: unknown; save?: unknown });
      } catch {
        return answer(res, 400, { ok: false });
      }
      if (!card || !Object.hasOwn(SWITCH, card) || typeof save !== 'string' || !/^[\w-]*$/.test(save)) return answer(res, 400, { ok: false });
      last = Date.now();
      // A profile of its own: the option only counts when the browser is started afresh.
      const free = vsync === false, address = `http://${req.headers.host}/?card=${card}${free ? '&vsync=0' : ''}#save=${save}`;
      const child = spawn(browser, [`--user-data-dir=${resolve('.play', card + (free ? '-free' : ''))}`, SWITCH[card as Card], ...(free ? FREE : []), '--no-first-run', '--no-default-browser-check', '--start-maximized', `--app=${address}`], { detached: true, stdio: 'ignore' });
      child.once('error', () => answer(res, 500, { ok: false }));
      child.once('spawn', () => {
        child.unref();
        answer(res, 200, { ok: true });
      });
    });
  };
  return {
    name: 'card-window',
    configureServer: (server) => void server.middlewares.use('/__card', handle),
    configurePreviewServer: (server) => void server.middlewares.use('/__card', handle),
  };
}
