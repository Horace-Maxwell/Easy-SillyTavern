#!/usr/bin/env node
// Copies the page Cardsmith runs on its own into one folder: the desktop app (Tauri) ships it, and the
// hosted web version (GitHub Pages) serves it. The extension's own files come from files.txt, so a new
// module added there is picked up here too. No dependencies.
// Usage: node scripts/copy-web.mjs [out-dir] [--web]     (default: dist; --web adds the web page's CSP)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The Node relay is for the "Start Cardsmith" files only; the app and the web page call the model themselves.
const SKIP = new Set(['standalone/serve.mjs']);

/**
 * The hosted page's Content-Security-Policy: only its own scripts and styles (inline style attributes are
 * used for progress bars), but model calls may go to any http(s) address, since any service can be connected.
 * The desktop app sets its own, stricter one in src-tauri/tauri.conf.json.
 */
export const WEB_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' https: http:; object-src 'none'; base-uri 'none'; form-action 'none'";

/** Every file the page needs, as paths relative to the repo root: files.txt plus the standalone/ folder. */
export function webFiles(root = ROOT) {
    const listed = fs.readFileSync(path.join(root, 'files.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    const own = fs.readdirSync(path.join(root, 'standalone')).map(f => `standalone/${f}`);
    return [...new Set([...listed, ...own])].filter(f => !SKIP.has(f) && fs.statSync(path.join(root, f)).isFile());
}

/** The page sits at /standalone/; the root only sends visitors there. */
export const ROOT_PAGE = '<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Cardsmith</title>\n<meta http-equiv="refresh" content="0; url=standalone/">\n<a href="standalone/">Open Cardsmith</a>\n';

/**
 * Adds ?v=<version> to every relative module import (static, dynamic and re-exports) and to the page's own
 * scripts and stylesheets, so a browser holding the old version's files in its cache fetches the new ones
 * instead of mixing the two. Every reference gets the same query, so each module still loads once.
 */
export function stamp(text, kind, version) {
    const q = `?v=${encodeURIComponent(version)}`;
    const add = (spec) => spec.replace(/\?[^'"]*$/, '') + q;
    if (kind === 'html') return text.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")(\.{0,2}\/?[\w./-]+\.(?:js|mjs|css))(")/g, (_, a, spec, b) => /^[a-z]+:|^\/\//i.test(spec) ? _ : a + add(spec) + b);
    return text.replace(/(\b(?:from|import)\s*\(?\s*)(['"])(\.{1,2}\/[^'"\s]+?\.m?js)(?:\?[^'"]*)?\2/g, (_, a, qt, spec) => a + qt + add(spec) + qt);
}

export function copyWeb(out, root = ROOT, { web = false } = {}) {
    fs.rmSync(out, { recursive: true, force: true });
    const files = webFiles(root);
    const version = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;
    for (const f of files) {
        const to = path.join(out, f);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        const ext = path.extname(f);
        if (ext === '.js' || ext === '.mjs' || ext === '.html') {
            let text = stamp(fs.readFileSync(path.join(root, f), 'utf8'), ext === '.html' ? 'html' : 'js', version);
            if (web && f === 'standalone/index.html') text = text.replace(/<head>/i, `<head>\n<meta http-equiv="Content-Security-Policy" content="${WEB_CSP}">`);
            fs.writeFileSync(to, text);
        } else fs.copyFileSync(path.join(root, f), to);
    }
    fs.writeFileSync(path.join(out, 'index.html'), ROOT_PAGE);
    return files;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const out = path.resolve(ROOT, args.find(a => !a.startsWith('--')) || 'dist');
    console.log(`Copied ${copyWeb(out, ROOT, { web: args.includes('--web') }).length} files to ${path.relative(ROOT, out) || '.'}/`);
}
