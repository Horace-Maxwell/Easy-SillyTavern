import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The toolbox installs exactly the files in files.txt: every module the extension loads must be listed.
test('files.txt lists every file the extension loads', () => {
    const root = new URL('..', import.meta.url);
    const listed = fs.readFileSync(new URL('files.txt', root), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
    for (const f of listed) assert.ok(fs.existsSync(new URL(f, root)), `${f} is listed but missing`);
    const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
    for (const f of ['manifest.json', manifest.js, manifest.css]) assert.ok(listed.includes(f), `${f} is not in files.txt`);
    for (const f of listed.filter(f => f.endsWith('.js'))) {
        const src = fs.readFileSync(new URL(f, root), 'utf8');
        for (const m of src.matchAll(/(?:from\s+|import\()\s*['"]\.\/([^'"]+)['"]/g)) assert.ok(listed.includes(m[1]), `${f} imports ./${m[1]}, which is not in files.txt`);
    }
});
