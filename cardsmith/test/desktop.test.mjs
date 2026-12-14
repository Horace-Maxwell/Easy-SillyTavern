import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webFiles, copyWeb, WEB_CSP } from '../scripts/copy-web.mjs';
import { serviceOf, blockedMessage, unreachableMessage, apiBase, isScopeError, scopeMessage } from '../standalone/net.js';
import { downloadFile } from '../export.js';

const root = new URL('..', import.meta.url);
const json = (f) => JSON.parse(fs.readFileSync(new URL(f, root), 'utf8'));

test('the app and web copy holds files.txt and the standalone page, not the Node relay', () => {
    const files = webFiles();
    const listed = fs.readFileSync(new URL('files.txt', root), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    for (const f of listed) assert.ok(files.includes(f), `${f} missing`);
    for (const f of ['standalone/index.html', 'standalone/host.js', 'standalone/net.js', 'standalone/update.js']) assert.ok(files.includes(f), `${f} missing`);
    assert.ok(!files.includes('standalone/serve.mjs'));
});

test('every relative import in the copy resolves inside the copy, with the same ?v= everywhere', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-web-'));
    const v = `?v=${json('manifest.json').version}`;
    try {
        copyWeb(out);
        assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /url=standalone\//);
        const html = fs.readFileSync(path.join(out, 'standalone/index.html'), 'utf8');
        assert.doesNotMatch(html, /Content-Security-Policy/, 'the app copy leaves the CSP to Tauri');
        const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
        assert.ok(refs.length >= 4);
        for (const r of refs) {
            assert.ok(r.endsWith(v), `index.html: ${r} has no ${v}`);
            assert.ok(fs.existsSync(path.join(out, 'standalone', r.slice(0, -v.length))), `index.html needs ${r}`);
        }
        let imports = 0;
        for (const f of webFiles().filter(f => f.endsWith('.js'))) {
            const src = fs.readFileSync(path.join(out, f), 'utf8');
            for (const m of src.matchAll(/(?:from\s+|import\s*\(?)\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
                imports++;
                assert.ok(m[1].endsWith(v), `${f} imports ${m[1]} without ${v}: it could load twice, or stale`);
                assert.ok(fs.existsSync(path.join(out, path.dirname(f), m[1].slice(0, -v.length))), `${f} imports ${m[1]}, missing from the copy`);
            }
        }
        assert.ok(imports > 20, `only ${imports} imports found`);
        // stamp() only knows quoted specifiers; an import(`./${x}.js`) would load unstamped.
        for (const f of webFiles().filter(f => f.endsWith('.js'))) assert.doesNotMatch(fs.readFileSync(path.join(out, f), 'utf8'), /\bimport\s*\(\s*`/, `${f} has a template-string import`);
        assert.deepEqual(fs.readFileSync(path.join(out, 'standalone/base.css')), fs.readFileSync(new URL('standalone/base.css', root)), 'other files are copied as they are');

        copyWeb(out, undefined, { web: true });
        const web = fs.readFileSync(path.join(out, 'standalone/index.html'), 'utf8');
        assert.ok(web.includes(`<meta http-equiv="Content-Security-Policy" content="${WEB_CSP}">`), 'the web copy has its CSP');
    } finally { fs.rmSync(out, { recursive: true, force: true }); }
    // The web page may call any model address, and nothing else runs on it.
    assert.match(WEB_CSP, /connect-src 'self' https: http:/);
    assert.match(WEB_CSP, /script-src 'self';/);
});

test('the desktop app has the same version as the extension, and its settings are sane', () => {
    const version = json('manifest.json').version;
    const conf = json('src-tauri/tauri.conf.json');
    assert.equal(conf.version, version);
    assert.match(fs.readFileSync(new URL('src-tauri/Cargo.toml', root), 'utf8'), new RegExp(`^version = "${version}"`, 'm'));
    assert.equal(conf.productName, 'Cardsmith');
    assert.equal(conf.app.withGlobalTauri, true);
    assert.equal(conf.app.windows[0].url, 'standalone/index.html');
    assert.equal(conf.bundle.macOS.signingIdentity, '-', 'macOS builds are ad-hoc signed');
    for (const f of conf.bundle.icon) assert.ok(fs.existsSync(new URL(`src-tauri/${f}`, root)), `${f} missing`);
    const cap = json('src-tauri/capabilities/default.json');
    const http = cap.permissions.find(p => p.identifier === 'http:default');
    // Any http(s) address on any port: LAN servers, self-hosted relays, https on 8443. Safe because the CSP
    // below lets only the app's own scripts run.
    assert.deepEqual(http.allow.map(a => a.url).sort(), ['http://**', 'http://*:*', 'https://**', 'https://*:*']);
    assert.ok(cap.permissions.includes('dialog:allow-save') && cap.permissions.includes('fs:allow-write-file'));
    const csp = Object.fromEntries(conf.app.security.csp.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual(csp['script-src'], ["'self'"], 'only the app\'s own scripts');
    assert.deepEqual(csp['default-src'], ["'self'"]);
    assert.deepEqual(csp['connect-src'].sort(), ['http://ipc.localhost', 'ipc:'], 'the page talks only to the app (model calls go through Rust)');
    assert.deepEqual(csp['object-src'], ["'none'"]);
    const win = conf.app.windows[0];
    assert.ok(win.minWidth <= 480 && win.height <= 760, 'the window fits a small laptop screen and can be snapped side by side');
});

test('the service is recognised from the API address', () => {
    assert.equal(serviceOf('https://open.bigmodel.cn/api/paas/v4'), 'zhipu');
    assert.equal(serviceOf('http://127.0.0.1:11434/v1'), 'ollama');
    assert.equal(serviceOf('http://localhost:1234/v1'), 'lmstudio');
    assert.equal(serviceOf('http://192.168.1.20:8080/v1'), 'local');
    assert.equal(serviceOf('https://api.deepseek.com'), 'other');
    assert.equal(serviceOf('not a url'), 'other');
});

test('a pasted endpoint is cut back to the base address', () => {
    for (const u of ['https://api.x.com/v1', 'https://api.x.com/v1/', 'https://api.x.com/v1/chat/completions', 'https://api.x.com/v1/chat/completions/',
        ' https://api.x.com/v1/models ', 'https://api.x.com/v1/completions', 'https://api.x.com/v1/CHAT/Completions']) assert.equal(apiBase(u), 'https://api.x.com/v1', u);
    assert.equal(apiBase('https://api.deepseek.com'), 'https://api.deepseek.com');
    assert.equal(apiBase('https://open.bigmodel.cn/api/paas/v4/chat/completions'), 'https://open.bigmodel.cn/api/paas/v4');
    assert.equal(apiBase(undefined), '');
});

test('an https page calling a plain http address is told about the browser, not CORS', () => {
    const lan = blockedMessage('http://192.168.1.20:8080/v1', false, 'https:');
    assert.match(lan, /https:\/\/[\s\S]*plain http:\/\/[\s\S]*desktop app/);
    assert.doesNotMatch(lan, /CORS/);
    assert.match(blockedMessage('http://127.0.0.1:11434/v1', false, 'https:'), /OLLAMA_ORIGINS[\s\S]*Safari/);
    assert.doesNotMatch(blockedMessage('http://192.168.1.20:8080/v1', false, 'http:'), /plain http/, 'an http page has no such limit');
    assert.doesNotMatch(blockedMessage('https://api.x.com/v1', false, 'https:'), /plain http/);
    for (const msg of [blockedMessage('http://192.168.1.20/v1', true, 'https:'), blockedMessage('http://127.0.0.1:1234/v1', true, 'https:'), scopeMessage('ftp://x', true)]) {
        assert.doesNotMatch(msg, /代理|proxy|OpenAI|Claude|Gemini|Safari/i);
        const latin = msg.replace(/https?:\/\/\S+|ftp:\/\/\S+/g, ' ').match(/[A-Za-z][A-Za-z_]*/g) ?? [];
        assert.deepEqual(latin.filter(w => !['Cardsmith', 'CORS', 'LM', 'Studio', 'API'].includes(w)), [], msg);
    }
    assert.ok(isScopeError('url not allowed on the configured scope: http://x'));
    assert.ok(isScopeError('scheme file not supported'), 'what the app says for file:// and other non-web addresses');
    assert.ok(!isScopeError('error sending request for url (http://127.0.0.1:1/v1/models)'));
});

test('a blocked call names the likely cause and the fix', () => {
    assert.match(blockedMessage('https://open.bigmodel.cn/api/paas/v4'), /Zhipu[\s\S]*desktop app/);
    assert.match(blockedMessage('http://127.0.0.1:11434/v1'), /OLLAMA_ORIGINS[\s\S]*desktop app/);
    assert.match(blockedMessage('http://127.0.0.1:1234/v1'), /Enable CORS/);
    assert.match(blockedMessage('https://api.example.com/v1'), /CORS/);
    assert.match(blockedMessage('https://open.bigmodel.cn/api/paas/v4', true), /智谱[\s\S]*桌面版/);
    assert.match(blockedMessage('http://127.0.0.1:11434/v1', true), /OLLAMA_ORIGINS/);
    assert.match(unreachableMessage('http://127.0.0.1:11434/v1', 'refused'), /running[\s\S]*refused/);
    for (const url of ['https://open.bigmodel.cn/v4', 'http://127.0.0.1:11434/v1', 'http://127.0.0.1:1234/v1', 'http://10.0.0.2/v1', 'https://x.com/v1']) {
        for (const msg of [blockedMessage(url, true), unreachableMessage(url, 'x', true)]) assert.doesNotMatch(msg, /代理|proxy|OpenAI|Claude|Gemini/i);
    }
});

test('in the desktop app a download asks where to save and writes the file there', async () => {
    const writes = [];
    globalThis.__TAURI__ = {
        path: { downloadDir: async () => '/Users/me/Downloads', join: async (...p) => p.join('/') },
        dialog: { save: async (o) => (globalThis.__picked = o, '/Users/me/Downloads/Maren.png') },
        fs: { writeFile: async (p, b) => { writes.push([p, b]); } },
    };
    try {
        const p = await downloadFile(new Uint8Array([1, 2, 3]), 'Maren.png', 'image/png');
        assert.equal(p, '/Users/me/Downloads/Maren.png');
        assert.equal(globalThis.__picked.defaultPath, '/Users/me/Downloads/Maren.png');
        assert.deepEqual(globalThis.__picked.filters[0].extensions, ['png']);
        assert.deepEqual([...writes[0][1]], [1, 2, 3]);
        globalThis.__TAURI__.dialog.save = async () => null;
        assert.equal(await downloadFile(new Uint8Array([1]), 'Greymoor.json', 'application/json'), null);
        assert.equal(writes.length, 1, 'nothing is written when the save window is closed');
    } finally { delete globalThis.__TAURI__; delete globalThis.__picked; }
});

// ---------- standalone/host.js and standalone/update.js, with the browser and the app faked ----------

class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
let fresh = 0;
/** Imports a fresh copy of host.js in a faked page at `href`, with `tauri` as window.__TAURI__ (or none). */
async function loadHost({ href, tauri, fetch, stored }) {
    const u = new URL(href);
    const fake = { localStorage: new Store(), sessionStorage: new Store(), location: { href, protocol: u.protocol, hostname: u.hostname, origin: u.origin }, addEventListener: () => {}, fetch };
    if (stored) fake.localStorage.setItem('cardsmith.connection', JSON.stringify(stored));
    const saved = {};
    for (const [k, v] of Object.entries(fake)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
    if (tauri) globalThis.__TAURI__ = tauri;
    const restore = () => {
        for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
        delete globalThis.__TAURI__; delete globalThis.SillyTavern;
    };
    try {
        const host = await import(`../standalone/host.js?case=${++fresh}`);
        return { host, fake, restore, call: globalThis.SillyTavern.getContext().cardsmithCall };
    } catch (e) { restore(); throw e; }
}
const reply = (content, status = 200) => new Response(JSON.stringify(status === 200 ? { choices: [{ message: { content } }] } : { error: { message: content } }), { status, headers: { 'Content-Type': 'application/json' } });

test('in the desktop app, model calls go through the app (Tauri http), at the base address, and mark the connection live', async () => {
    const calls = [];
    const tauri = { http: { fetch: async (url, init) => { calls.push({ url, init }); return reply('OK'); } } };
    const pageFetch = async () => { throw new Error('the page itself must not call out'); };
    const { host, call, restore } = await loadHost({ href: 'tauri://localhost/standalone/index.html', tauri, fetch: pageFetch });
    try {
        Object.assign(host.conn, { url: 'http://192.168.1.5:8080/v1/chat/completions', key: 'sk-test', model: 'm', ok: false });
        let live = 0; host.connEvents.addEventListener('ok', () => live++);
        assert.equal(await host.testConnection(), 'OK');
        assert.equal(calls[0].url, 'http://192.168.1.5:8080/v1/chat/completions', 'the pasted endpoint is not doubled');
        const body = JSON.parse(calls[0].init.body);
        assert.equal(body.max_tokens, 120);
        assert.ok(!('temperature' in body), 'the test sends no temperature');
        assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
        assert.equal(host.conn.ok, true); assert.equal(live, 1);
        host.conn.ok = false;
        await call({ system: 's', user: 'u', maxTokens: 50, temperature: 0.7 });
        assert.equal(host.conn.ok, true, 'any call that works marks the connection live again'); assert.equal(live, 2);
        assert.equal(JSON.parse(calls[1].init.body).temperature, 0.7);
        assert.equal(host.keyInSession, false, 'the app keeps the key in its own storage');

        tauri.http.fetch = async (url) => { calls.push({ url }); return new Response(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }] })); };
        host.conn.url = 'http://192.168.1.5:8080/v1/models';
        assert.deepEqual(await host.listModels(), ['a', 'b']);
        assert.equal(calls.at(-1).url, 'http://192.168.1.5:8080/v1/models');

        tauri.http.fetch = async () => { throw 'url not allowed on the configured scope: ftp://x/models'; };
        host.conn.url = 'ftp://x';
        await assert.rejects(host.listModels(), (e) => /must start with http:\/\/ or https:\/\//.test(e.message) && !/running/.test(e.message));
        tauri.http.fetch = async () => { throw new Error('error sending request: Connection refused'); };
        host.conn.url = 'http://127.0.0.1:11434/v1';
        await assert.rejects(host.listModels(), /Could not reach http:\/\/127\.0\.0\.1:11434\/v1\. Check that the model server[\s\S]*Connection refused/);
        tauri.http.fetch = async () => reply('Invalid API key', 401);
        await assert.rejects(call({ system: 's', user: 'u' }), /status 401: Invalid API key/);
    } finally { restore(); }
});

test('in the desktop app, saving reports the file name the user picked', async () => {
    const tauri = {
        http: { fetch: async () => reply('OK') },
        path: { downloadDir: async () => '/Users/me/Downloads', join: async (...p) => p.join('/') },
        dialog: { save: async () => '/Users/me/Desktop/My world v2.json' },
        fs: { writeFile: async () => {} },
    };
    const { restore } = await loadHost({ href: 'tauri://localhost/standalone/index.html', tauri, fetch: async () => { throw new Error('no'); } });
    try {
        const { saveWorld } = globalThis.SillyTavern.getContext().standalone;
        assert.deepEqual(await saveWorld({ name: 'Greymoor', data: { entries: {} } }), { book: 'Greymoor', file: 'My world v2.json' });
        tauri.dialog.save = async () => 'C:\\Users\\me\\Documents\\Greymoor.json';
        assert.equal((await saveWorld({ name: 'Greymoor', data: { entries: {} } })).file, 'Greymoor.json');
        tauri.dialog.save = async () => null;
        await assert.rejects(saveWorld({ name: 'Greymoor', data: { entries: {} } }), /Not saved/);
    } finally { restore(); }
});

test('on github.io the key stays in the tab unless the user asks, and no relay is looked for', async () => {
    const seen = [];
    const fetch = async (url, init) => { seen.push(String(url)); return reply('OK'); };
    const stored = { preset: 'deepseek', url: 'https://api.deepseek.com', key: 'sk-old', model: 'deepseek-chat' };
    const { host, fake, call, restore } = await loadHost({ href: 'https://horace-maxwell.github.io/SillyTavern-Cardsmith/standalone/', fetch, stored });
    try {
        assert.equal(host.hosted, true); assert.equal(host.keyInSession, true);
        assert.equal(host.conn.key, 'sk-old', 'a key saved by an older version still works in this tab');
        assert.ok(!fake.localStorage.getItem('cardsmith.connection').includes('sk-old'), 'and is moved out of the site-wide storage');
        assert.equal(fake.sessionStorage.getItem('cardsmith.key'), 'sk-old');
        host.conn.key = 'sk-new'; host.saveConn();
        assert.ok(!fake.localStorage.getItem('cardsmith.connection').includes('sk-new'));
        host.conn.remember = true; host.saveConn();
        assert.equal(JSON.parse(fake.localStorage.getItem('cardsmith.connection')).key, 'sk-new', 'ticked, it is kept in this browser');
        assert.equal(fake.sessionStorage.getItem('cardsmith.key'), null);
        await call({ system: 's', user: 'u' });
        assert.deepEqual(seen, ['https://api.deepseek.com/chat/completions'], 'straight to the model: no /api/ping on github.io');
    } finally { restore(); }
});

test('Start Cardsmith: the relay is used only if /api/ping really answers "ok"', async () => {
    for (const [ping, relay] of [[new Response('ok'), true], [new Response('<!doctype html><title>Not here</title>'), false]]) {
        const seen = [];
        const fetch = async (url) => { seen.push(String(url)); return String(url) === '/api/ping' ? ping : reply('OK'); };
        const { host, call, restore } = await loadHost({ href: 'http://127.0.0.1:8765/standalone/', fetch });
        try {
            assert.equal(host.hosted, false); assert.equal(host.keyInSession, false);
            Object.assign(host.conn, { url: 'https://api.x.com/v1/', model: 'm' });
            await call({ system: 's', user: 'u' });
            assert.equal(seen[1], relay ? '/api/chat' : 'https://api.x.com/v1/chat/completions');
        } finally { restore(); }
    }
});

class El {
    constructor(tag) { this.tag = tag; this.dataset = {}; this.listeners = {}; this.siblings = []; }
    addEventListener(type, f) { (this.listeners[type] ??= []).push(f); }
    async fire(type) { for (const f of this.listeners[type] ?? []) await f({ preventDefault() {} }); }
    before(el) { this.siblings.push(['before', el]); }
    after(el) { this.siblings.push(['after', el]); }
}
const fakeDoc = () => { const connBtn = new El('button'); return { connBtn, createElement: (t) => new El(t), getElementById: (id) => (id === 'sa-conn-btn' ? connBtn : null) }; };

test('update.js: no update, nothing shown; an update, a button that installs and restarts', async () => {
    const { checkForUpdate } = await import('../standalone/update.js');
    let doc = fakeDoc();
    assert.equal(await checkForUpdate({ updater: { check: async () => null } }, doc), null);
    assert.equal(doc.connBtn.siblings.length, 0);

    doc = fakeDoc();
    const done = [];
    const app = { updater: { check: async () => ({ version: '1.4.0', downloadAndInstall: async () => done.push('install') }) }, process: { relaunch: async () => done.push('relaunch') } };
    const btn = await checkForUpdate(app, doc);
    assert.equal(doc.connBtn.siblings[0][1], btn);
    assert.equal(btn.textContent, 'Update to 1.4.0');
    await btn.fire('click');
    assert.deepEqual(done, ['install', 'relaunch']);
});

test('update.js: when installing fails, the button says so and the Releases page is offered', async () => {
    const { checkForUpdate, RELEASES } = await import('../standalone/update.js');
    const doc = fakeDoc();
    const app = { updater: { check: async () => ({ version: '1.4.0', downloadAndInstall: async () => { throw new Error('timed out'); } }) }, process: { relaunch: async () => assert.fail('no restart after a failure') } };
    const btn = await checkForUpdate(app, doc);
    await btn.fire('click');
    assert.equal(btn.textContent, 'Update failed, try again');
    assert.equal(btn.disabled, false);
    assert.equal(btn.title, 'timed out');
    const [where, link] = btn.siblings[0];
    assert.equal(where, 'after');
    assert.equal(String(link.tag ?? link.tagName).toUpperCase(), 'BUTTON', 'a button, so no click can navigate the app window');
    assert.ok(link.title.endsWith(RELEASES));
    assert.match(RELEASES, /^https:\/\/github\.com\/Horace-Maxwell\/SillyTavern-Cardsmith\/releases$/);
    assert.match(link.textContent, /Releases page/);
    const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let copied = null;
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => { copied = s; } } }, configurable: true });
    try { await link.fire('click'); } finally { Object.defineProperty(globalThis, 'navigator', had); }
    assert.equal(copied, RELEASES, 'a click copies the address, since the app cannot open the browser');
    assert.match(link.textContent, /copied/);
});
