#!/usr/bin/env node
// Copies the page Cardsmith runs on its own into one folder: the desktop app (Tauri) ships it, and the
// hosted web version (GitHub Pages) serves it. The extension's own files come from files.txt, so a new
// module added there is picked up here too. No dependencies.
// Usage: node scripts/copy-web.mjs [out-dir]     (default: dist)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The Node relay is for the "Start Cardsmith" files only; the app and the web page call the model themselves.
const SKIP = new Set(['standalone/serve.mjs']);

/** Every file the page needs, as paths relative to the repo root: files.txt plus the standalone/ folder. */
export function webFiles(root = ROOT) {
    const listed = fs.readFileSync(path.join(root, 'files.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    const own = fs.readdirSync(path.join(root, 'standalone')).map(f => `standalone/${f}`);
    return [...new Set([...listed, ...own])].filter(f => !SKIP.has(f) && fs.statSync(path.join(root, f)).isFile());
}

/** The page sits at /standalone/; the root only sends visitors there. */
export const ROOT_PAGE = '<!DOCTYPE html>\n<meta charset="utf-8">\n<title>Cardsmith</title>\n<meta http-equiv="refresh" content="0; url=standalone/">\n<a href="standalone/">Open Cardsmith</a>\n';

export function copyWeb(out, root = ROOT) {
    fs.rmSync(out, { recursive: true, force: true });
    const files = webFiles(root);
    for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
        fs.copyFileSync(path.join(root, f), path.join(out, f));
    }
    fs.writeFileSync(path.join(out, 'index.html'), ROOT_PAGE);
    return files;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const out = path.resolve(ROOT, process.argv[2] || 'dist');
    console.log(`Copied ${copyWeb(out).length} files to ${path.relative(ROOT, out) || '.'}/`);
}
