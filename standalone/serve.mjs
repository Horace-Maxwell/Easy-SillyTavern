#!/usr/bin/env node
// Cardsmith on its own: serves the page on this computer and passes model requests through,
// so any OpenAI-compatible API works without browser (CORS) trouble. No dependencies.
// Usage: node standalone/serve.mjs [--port 8765] [--no-open]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apiBase } from './net.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const want = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 8765;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

function body(req) {
    return new Promise((res, rej) => { let s = ''; req.on('data', d => { s += d; if (s.length > 5e6) req.destroy(); }); req.on('end', () => res(s)); req.on('error', rej); });
}

async function relay(req, res, kind) {
    // Only this page may use it: a custom header can't be sent cross-site without a CORS preflight, which is never answered.
    if (req.headers['x-cardsmith'] !== '1') { res.writeHead(403).end('Forbidden'); return; }
    const { url: raw, key, body: payload } = JSON.parse(await body(req) || '{}');
    const url = apiBase(raw);
    if (!/^https?:\/\//i.test(url)) { res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'The API address must start with http:// or https://' })); return; }
    const ctl = new AbortController(); res.on('close', () => ctl.abort());
    const headers = { 'Content-Type': 'application/json' }; if (key) headers.Authorization = `Bearer ${key}`;
    try {
        const r = await fetch(`${url}/${kind === 'models' ? 'models' : 'chat/completions'}`,
            kind === 'models' ? { headers, signal: ctl.signal } : { method: 'POST', headers, body: JSON.stringify(payload), signal: ctl.signal });
        res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' }).end(await r.text());
    } catch (e) {
        if (!res.writableEnded) res.writeHead(502, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: `Could not reach ${url}: ${e.cause?.code || e.message}` }));
    }
}

// The page is only ever opened as 127.0.0.1 or localhost. Any other Host means another site's name was
// pointed at this computer (DNS rebinding) to use the relay from that site, so it gets nothing.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

const server = http.createServer(async (req, res) => {
    if (!LOCAL_HOST.test(req.headers.host ?? '')) { res.writeHead(403).end('Forbidden'); return; }
    const u = new URL(req.url, 'http://localhost');
    try {
        if (u.pathname === '/api/ping') { res.writeHead(200).end('ok'); return; }
        if (req.method === 'POST' && (u.pathname === '/api/chat' || u.pathname === '/api/models')) { await relay(req, res, u.pathname.slice(5)); return; }
        if (u.pathname === '/' || u.pathname === '/standalone') { res.writeHead(302, { Location: '/standalone/' }).end(); return; }
        const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '').replace(/\/$/, '/index.html');
        const file = path.resolve(ROOT, rel);
        if (!file.startsWith(ROOT + path.sep) || /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(rel)) { res.writeHead(404).end(); return; }
        fs.readFile(file, (err, data) => {
            if (err) { res.writeHead(404).end('Not found'); return; }
            res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
        });
    } catch (e) { if (!res.writableEnded) res.writeHead(500).end(String(e.message)); }
});

function listen(port, tries = 10) {
    server.once('error', (e) => { if (e.code === 'EADDRINUSE' && tries > 0) listen(port + 1, tries - 1); else { console.error(e.message); process.exit(1); } });
    server.listen(port, '127.0.0.1', () => {
        const addr = `http://127.0.0.1:${port}/standalone/`;
        console.log(`Cardsmith is running at ${addr}\nLeave this window open while you use it. Close it (or press Ctrl+C) to stop.`);
        if (!args.includes('--no-open')) {
            const cmd = process.platform === 'darwin' ? ['open', [addr]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', addr]] : ['xdg-open', [addr]];
            try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* open it by hand */ }
        }
    });
}
listen(want);
