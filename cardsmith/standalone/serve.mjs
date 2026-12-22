#!/usr/bin/env node
// Cardsmith on its own: serves the page on this computer and passes model requests through,
// so any OpenAI-compatible API works without browser (CORS) trouble. No dependencies.
// Usage: node standalone/serve.mjs [--port 8765] [--no-open]
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { apiBase } from './net.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const want = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 8765;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

// The page's own files only, and never inside another site's frame. Model calls go through the relay below.
const PAGE = {
    'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const MAX_BODY = 20e6;
function body(req) {
    // Joined as bytes: a Chinese character can be split across two chunks.
    return new Promise((res, rej) => {
        const parts = []; let n = 0;
        req.on('data', d => { n += d.length; if (n <= MAX_BODY) parts.push(d); });
        req.on('end', () => (n > MAX_BODY ? rej(Object.assign(new Error('The request is too large.'), { status: 413 })) : res(Buffer.concat(parts).toString('utf8'))));
        req.on('error', rej);
    });
}

async function relay(req, res, kind) {
    // Only this page may use it: a custom header can't be sent cross-site without a CORS preflight, which is never answered.
    if (req.headers['x-cardsmith'] !== '1') { res.writeHead(403).end('Forbidden'); return; }
    const { url: raw, key: given, body: payload } = JSON.parse(await body(req) || '{}');
    const url = apiBase(raw); const key = String(given ?? '').trim();
    const refuse = (error) => res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));
    if (!/^https?:\/\//i.test(url)) { refuse('The API address must start with http:// or https://'); return; }
    // Copied together with its label ("密钥：sk-…"), a key cannot even be sent, and the reason would sound like a network problem.
    if (!/^[\x21-\x7e]*$/.test(key)) { refuse('The API key has characters in it that no key has. Copy only the key itself, without spaces or other words.'); return; }
    const post = kind !== 'models'; const data = post ? JSON.stringify(payload ?? {}) : '';
    const fail = (e) => { if (res.headersSent) { res.destroy(); return; } res.writeHead(502, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: `Could not reach ${url}: ${e.code || e.message}` })); };
    // node:http, not fetch: fetch gives up after 5 minutes without an answer, and a model on this computer can take longer.
    // What fetch did besides: give up on an address that does not even connect, and follow a move (http:// to https://).
    let up; res.on('close', () => up?.destroy());
    const ask = (to, auth, moves) => {
        const secure = to.protocol === 'https:';
        up = (secure ? https : http).request(to, {
            method: post ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json', ...(post ? { 'Content-Length': Buffer.byteLength(data) } : {}), ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        }, (r) => {
            try {
                const next = [301, 302, 307, 308].includes(r.statusCode) && r.headers.location && moves ? new URL(r.headers.location, to) : null;
                if (/^https?:$/.test(next?.protocol)) {
                    r.resume(); // the key goes to no other host, and never from https to http
                    ask(next, next.hostname === to.hostname && !(secure && next.protocol === 'http:') ? auth : '', moves - 1); return;
                }
                const packed = r.headers['content-encoding'];
                res.writeHead(r.statusCode, { 'Content-Type': r.headers['content-type'] || 'application/json', ...(packed ? { 'Content-Encoding': packed } : {}) });
                r.on('error', fail); r.pipe(res);
            } catch (e) { fail(e); }
        });
        up.on('error', fail);
        up.on('socket', (socket) => {
            if (!socket.connecting) return;
            const late = setTimeout(() => socket.destroy(Object.assign(new Error('no answer'), { code: 'ETIMEDOUT' })), 15000);
            socket.once(secure ? 'secureConnect' : 'connect', () => clearTimeout(late)).once('close', () => clearTimeout(late));
        });
        up.end(data);
    };
    try { ask(new URL(`${url}/${post ? 'chat/completions' : 'models'}`), key, 5); } catch (e) { fail(e); }
}

// Which copy this is: a newly unzipped one must not send the user to the old one that is still open.
const COPY = createHash('sha256').update(`${ROOT}\n${JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version}`).digest('hex').slice(0, 16);

// The page is only ever opened as 127.0.0.1 or localhost. Any other Host means another site's name was
// pointed at this computer (DNS rebinding) to use the relay from that site, so it gets nothing.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

const server = http.createServer(async (req, res) => {
    if (!LOCAL_HOST.test(req.headers.host ?? '')) { res.writeHead(403).end('Forbidden'); return; }
    try {
        // Not new URL(req.url, base): "//" is not a valid URL there, and the throw ended the whole server.
        const pathname = req.url.split(/[?#]/)[0];
        if (pathname === '/api/ping') { res.writeHead(200, { 'X-Cardsmith-Copy': COPY }).end('ok'); return; }
        if (req.method === 'POST' && (pathname === '/api/chat' || pathname === '/api/models')) { await relay(req, res, pathname.slice(5)); return; }
        if (pathname === '/' || pathname === '/standalone') { res.writeHead(302, { Location: '/standalone/' }).end(); return; }
        const rel = decodeURIComponent(pathname).replace(/^\/+/, '').replace(/\/$/, '/index.html');
        const file = path.resolve(ROOT, rel);
        if (!file.startsWith(ROOT + path.sep) || /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(rel)) { res.writeHead(404).end(); return; }
        fs.readFile(file, (err, data) => {
            if (err) { res.writeHead(404).end('Not found'); return; }
            res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', ...PAGE }).end(data);
        });
    } catch (e) { if (!res.writableEnded) res.writeHead(e.status ?? 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(e.message) })); }
});

function open(addr) {
    if (args.includes('--no-open')) return;
    const cmd = process.platform === 'darwin' ? ['open', [addr]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', addr]] : ['xdg-open', [addr]];
    try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* open it by hand */ }
}
/** What has this port: 'this' copy of Cardsmith, 'another' one, or '' for some other program. */
const running = async (port) => {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1000) }); return (await r.text()).trim() !== 'ok' ? '' : r.headers.get('x-cardsmith-copy') === COPY ? 'this' : 'another'; } catch { return ''; }
};
let port = want; let tries = 10;
server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') { console.error(e.message); process.exit(1); }
    const addr = `http://127.0.0.1:${port}/standalone/`; const who = await running(port);
    if (who === 'this') { console.log(`Cardsmith is already running at ${addr}`); open(addr); process.exit(0); }
    // Not on the next port instead: the browser keeps the user's characters by address, and there they would seem gone.
    if (who) { console.log(`Another copy of Cardsmith is still open at ${addr}\nClose its window first, then start this one again.\n另一份 Cardsmith 还开着。先关掉它的窗口，再重新启动这一份。`); process.exit(1); }
    if (tries-- <= 0) { console.error(e.message); process.exit(1); }
    server.listen(++port, '127.0.0.1');
});
server.on('listening', () => {
    const addr = `http://127.0.0.1:${port}/standalone/`;
    console.log(`Cardsmith is running at ${addr}\nLeave this window open while you use it. Close it (or press Ctrl+C) to stop.`);
    open(addr);
});
server.listen(port, '127.0.0.1');
