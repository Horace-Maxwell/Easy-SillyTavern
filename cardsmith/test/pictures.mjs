// The pictures in the README and the guide: the page itself, with the example data in test/pictures/.
//
//   node test/pictures.mjs [en|zh] [write|check|playtest|world|book ...]
//
// Writes docs/en/*.webp and docs/zh/*.webp. No SillyTavern and no model is needed: the ideas come from the example
// data, and the health check's report is made by playtest.js from the example conversations.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { buildReport, codeFindings, judgeFindings } from '../playtest.js';

const here = path.dirname(new URL(import.meta.url).pathname); const repo = path.resolve(here, '..');
const args = process.argv.slice(2); const langs = ['en', 'zh'].filter(l => args.includes(l)); const only = args.filter(a => !['en', 'zh'].includes(a));
const PORT = Number(process.env.PAGE_PORT || 18790); const SIZE = { width: 1280, height: 800 };
const server = spawn(process.execPath, ['standalone/serve.mjs', '--port', String(PORT), '--no-open'], { cwd: repo, stdio: 'ignore' });
const conn = { preset: 'custom', url: `http://127.0.0.1:${PORT + 1}/v1`, key: '', model: 'demo-model', typed: true, ok: true };

/** What the health check says about these conversations, by the rules it always uses. */
function health({ scenes, settings, user, entry }) {
    const { answers, name, card } = settings.draft; const { fields } = card;
    const said = codeFindings(scenes, answers, { name: user, charName: name, cardText: `${fields.description}\n${fields.note}` });
    const passed = { everyday: ['voice'], conflict: ['respects_action', 'no_softening'], lore: ['lore_fact', 'outside_knowledge'], passive: ['proactive'] };
    const judged = scenes.flatMap(s => judgeFindings(s, { answers: passed[s.id].map(id => ({ id, ok: true, turn: 1, quote: '', reason: '' })) }));
    const lore = scenes.find(s => s.id === 'lore'); const missed = !lore.turns[0].fired.includes(entry);
    return { at: Date.now(), transcripts: scenes, report: buildReport([...said, ...judged]), missed };
}

const goto = (p, n) => p.click(`.cs-root [data-cact="goto"][data-n="${n}"]`);
const PICTURES = {
    // a chapter, with ideas under one of its questions, and the character beside it
    write: { kind: 'card', go: async p => { await p.locator('.cs-q[data-key="character.want_fear"] [data-act="inspire"]').click(); await p.waitForSelector('.cs-ideas [data-act="use"], .cs-ideas button.menu_button'); } },
    check: { kind: 'card', at: 10, go: p => goto(p, 2) },
    playtest: { kind: 'card', at: 10, health: true, go: async (p) => { await goto(p, 4); await p.waitForSelector('.cs-report'); } },
    world: { kind: 'world', go: async (p, x) => { await p.fill('#cs-try-text', x.tryText); await p.locator('.cs-try-out').first().waitFor(); } },
    book: { kind: 'book', go: async (p, x) => { await goto(p, 2); await p.locator('.cs-beside button', { hasText: x.person }).first().click(); } },
};

async function shoot(browser, lang, name) {
    const x = JSON.parse(fs.readFileSync(path.join(here, 'pictures', `${lang}.json`), 'utf8')); const c = PICTURES[name];
    const set = { ...x.settings, kind: c.kind, showCn: lang === 'zh' }; if (c.at) set.draft.chapter = c.at;
    if (c.health) set.draft.card.health = health(x);
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2, locale: lang === 'zh' ? 'zh-CN' : 'en-US', colorScheme: 'dark', reducedMotion: 'reduce' });
    page.on('pageerror', e => { console.error(lang, name, e.message); process.exitCode = 1; });
    await page.route('**/api/chat', r => r.fulfill({ json: { choices: [{ message: { role: 'assistant', content: JSON.stringify({ items: x.ideas }) }, finish_reason: 'stop' }] } }));
    const url = `http://127.0.0.1:${PORT}/`;
    for (let i = 0; ; i++) { try { await page.goto(url); break; } catch (e) { if (i > 40) throw e; await page.waitForTimeout(200); } }
    await page.evaluate(([s, cn, kv]) => new Promise((ok) => {
        window.onbeforeunload = null; localStorage.setItem('cardsmith.settings', JSON.stringify(s)); localStorage.setItem('cardsmith.connection', JSON.stringify(cn));
        const o = indexedDB.open('cardsmith-books', 1); o.onupgradeneeded = () => o.result.createObjectStore('kv');
        o.onsuccess = () => { const tx = o.result.transaction('kv', 'readwrite'); for (const [k, v] of Object.entries(kv)) tx.objectStore('kv').put(v, k); tx.oncomplete = () => { o.result.close(); ok(); }; };
    }), [set, conn, x.book]);
    await page.reload(); await page.waitForSelector('.cs-root .cs-page'); await page.waitForTimeout(300);
    await c.go(page, x); await page.waitForTimeout(500); await page.mouse.move(2, 2); await page.evaluate(() => document.activeElement?.blur()); await page.waitForTimeout(400);
    // The browser itself writes the .webp: small, and as sharp as the page.
    const png = (await page.screenshot()).toString('base64');
    const webp = await page.evaluate(async (b) => {
        const im = new Image(); im.src = `data:image/png;base64,${b}`; await im.decode();
        const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0);
        return cv.toDataURL('image/webp', 0.92).split(',')[1];
    }, png);
    const file = path.join(repo, 'docs', lang, `${name}.webp`); fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(webp, 'base64')); console.log(`${lang}/${name}.webp ${Math.round(fs.statSync(file).size / 1024)} KB`);
    if (process.env.PNG) fs.writeFileSync(path.join(process.env.PNG, `${lang}-${name}.png`), Buffer.from(png, 'base64'));
    await page.close();
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try { for (const l of langs.length ? langs : ['en', 'zh']) for (const n of only.length ? only : Object.keys(PICTURES)) await shoot(browser, l, n); }
finally { await browser.close(); server.kill(); }
