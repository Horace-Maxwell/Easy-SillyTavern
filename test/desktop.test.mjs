import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webFiles, copyWeb } from '../scripts/copy-web.mjs';
import { serviceOf, blockedMessage, unreachableMessage } from '../standalone/net.js';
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

test('every relative import in the copy resolves inside the copy', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-web-'));
    try {
        copyWeb(out);
        assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /url=standalone\//);
        const html = fs.readFileSync(path.join(out, 'standalone/index.html'), 'utf8');
        for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(out, 'standalone', m[1])), `index.html needs ${m[1]}`);
        for (const f of webFiles().filter(f => f.endsWith('.js'))) {
            const src = fs.readFileSync(path.join(out, f), 'utf8');
            for (const m of src.matchAll(/(?:from\s+|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
                assert.ok(fs.existsSync(path.join(out, path.dirname(f), m[1])), `${f} imports ${m[1]}, missing from the copy`);
            }
        }
    } finally { fs.rmSync(out, { recursive: true, force: true }); }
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
    assert.deepEqual(http.allow.map(a => a.url).sort(), ['http://127.0.0.1:*', 'http://localhost:*', 'https://**']);
    assert.ok(cap.permissions.includes('dialog:allow-save') && cap.permissions.includes('fs:allow-write-file'));
});

test('the service is recognised from the API address', () => {
    assert.equal(serviceOf('https://open.bigmodel.cn/api/paas/v4'), 'zhipu');
    assert.equal(serviceOf('http://127.0.0.1:11434/v1'), 'ollama');
    assert.equal(serviceOf('http://localhost:1234/v1'), 'lmstudio');
    assert.equal(serviceOf('http://192.168.1.20:8080/v1'), 'local');
    assert.equal(serviceOf('https://api.deepseek.com'), 'other');
    assert.equal(serviceOf('not a url'), 'other');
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
