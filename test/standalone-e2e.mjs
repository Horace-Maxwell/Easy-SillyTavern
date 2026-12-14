// End-to-end test of Cardsmith on its own (no SillyTavern): connect, fill, write, download the PNG, playtest.
// Starts its own demo model and page server. Usage: node test/standalone-e2e.mjs [--headed]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { cardFromPng } from '../export.js';
import { copyWeb } from '../scripts/copy-web.mjs';

const LLM = 8181; const PAGE = 8780;
const kids = [
    spawn(process.execPath, ['test/demo-llm.mjs', String(LLM)], { env: { ...process.env, MOCK_DELAY: '50' }, stdio: 'ignore' }),
    spawn(process.execPath, ['standalone/serve.mjs', '--port', String(PAGE), '--no-open'], { stdio: 'ignore' }),
];
const done = () => kids.forEach(k => k.kill());
process.on('exit', done);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
try {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 860 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    for (let i = 0; i < 40; i++) { try { await page.goto(`http://127.0.0.1:${PAGE}/`); break; } catch { await page.waitForTimeout(250); } }
    const R = (s) => page.locator(`.cs-root ${s}`);
    const idle = () => page.waitForFunction(() => !document.querySelector('.cs-root .cs-loading'), null, { timeout: 120000 });

    await page.waitForSelector('.cs-root');
    check(await page.locator('#sa-conn').isVisible(), 'connection panel opens on first visit');
    check(/No model is connected/.test(await page.locator('.cs-root').innerText()), 'Story Bible says no model is connected');
    await page.selectOption('#sa-preset', 'custom');
    await page.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`);
    await page.click('#sa-list');
    await page.waitForFunction(() => /models\./.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 });
    check(await page.inputValue('#sa-model') !== '', 'List models fills in a model');
    await page.fill('#sa-model', 'demo-model'); await page.locator('#sa-model').dispatchEvent('change');
    await page.click('#sa-test');
    await page.waitForFunction(() => /Connected/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 });
    check(true, 'Connect and test works through the local server');
    check(!/No model is connected/.test(await page.locator('.cs-root').innerText()), 'the warning goes away once connected');

    await page.fill('.cs-root input[data-act="name"]', 'Maren Holt');
    await R('textarea[data-act="answer"]').first().fill('A night clerk at a lost-luggage office who reads people by what they leave behind.');
    await R('[data-act="fill-all"]').click();
    await page.waitForFunction(() => /Filled \d+ answers/.test(document.querySelector('.cs-root .cs-status')?.innerText || ''), null, { timeout: 60000 });
    check(true, 'Fill every blank');

    await page.reload(); await page.waitForSelector('.cs-root');
    check(await page.inputValue('.cs-root input[data-act="name"]') === 'Maren Holt', 'the Story Bible is kept after a reload');

    await R('.cs-card-tab').click();
    await R('[data-cact="brief"]').click(); await idle();
    await R('[data-cact="limits-ok"]').click().catch(() => {});
    await R('[data-cact="write"]').click(); await idle();
    check(await R('#cs-step-2 textarea').count() > 3, 'the card is written');
    check(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && getComputedStyle(document.body).overflow === 'hidden'), 'one window: the page itself never scrolls, even on the long card page');
    check(/4\. Download/.test(await R('#cs-step-4').innerText()), 'step 4 is Download, not Save to SillyTavern');

    const [dl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
    const file = await dl.path(); if (process.env.CARD_OUT) fs.copyFileSync(file, process.env.CARD_OUT);
    const card = cardFromPng(fs.readFileSync(file));
    check(dl.suggestedFilename() === 'Maren Holt.png', `downloads ${dl.suggestedFilename()}`);
    check(card?.spec === 'chara_card_v2' && card.data.name === 'Maren Holt' && card.data.first_mes.length > 20, 'the PNG holds a V2 card');
    check(card?.data.character_book?.entries?.length > 0, `the lorebook is inside (${card?.data.character_book?.entries?.length} entries)`);
    check(Boolean(card?.data.extensions.depth_prompt.prompt), 'the character\'s note is kept');
    await idle();

    await R('[data-cact="health"]').click();
    await page.waitForSelector('.cs-root .cs-sum', { timeout: 180000 });
    const report = await R('#cs-step-5').innerText();
    check(/passed/.test(report), 'the playtest runs and reports');
    check(await R('.cs-transcript').count() === 4, 'four transcripts');
    check(/Teodor|Locker 14|lorebook:/.test(await page.evaluate(() => document.querySelector('.cs-root [data-fold="tx"]').textContent)), 'the lorebook fires in the playtest');
    const apply = R('[data-cact="apply"]');
    if (await apply.count()) { await apply.first().click(); await idle(); check(/Download the card again/.test(await R('#cs-step-5').innerText()), 'Apply a fix works and says to download again'); }

    // ---- a world ----
    await R('[data-act="kind"][data-k="world"]').click();
    check(/World name/.test(await R('.cs-name').innerText()) && await page.inputValue('.cs-root input[data-act="name"]') === '', 'World switches to an empty World Bible');
    await page.fill('.cs-root input[data-act="name"]', 'Greymoor');
    await R('textarea[data-act="answer"]').first().fill('A fog-bound railway border town where memories are smuggled in glass vials.');
    await R('[data-act="fill-all"]').click();
    await page.waitForFunction(() => /Filled \d+ answers/.test(document.querySelector('.cs-root .cs-status')?.innerText || ''), null, { timeout: 60000 });
    await R('.cs-card-tab').click();
    check(/Write the lorebook/.test(await R('.cs-chapter').innerText()), 'the last step is Write the lorebook');
    await R('[data-cact="write"]').click(); await idle();
    const entries = await R('.cs-lore').count();
    check(entries >= 12, `the lorebook is written (${entries} entries)`);
    check(/Overview[\s\S]*Rules[\s\S]*Places[\s\S]*Powers[\s\S]*People/.test(await R('#cs-step-1').innerText()), 'entries are grouped by kind');
    check(/3\. Download/.test(await R('#cs-step-3').innerText()), 'step 3 is Download');
    const [wdl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
    const world = JSON.parse(fs.readFileSync(await wdl.path(), 'utf8'));
    if (process.env.WORLD_OUT) fs.copyFileSync(await wdl.path(), process.env.WORLD_OUT);
    const list = Object.values(world.entries ?? {});
    check(wdl.suggestedFilename() === 'Greymoor.json', `downloads ${wdl.suggestedFilename()}`);
    check(list.length === entries && list.filter(e => e.constant).length === 2, 'the file is a SillyTavern World Info file with 2 always-on entries');
    check(list.some(e => e.position === 4 && e.depth === 3) && list.some(e => e.delay === 5), 'rules sit at depth 3, the secret is delayed');
    await idle();
    await R('[data-act="kind"][data-k="card"]').click();
    check(await page.inputValue('.cs-root input[data-act="name"]') === 'Maren Holt', 'switching back keeps the character card');
    check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

    // ---- the hosted web version: plain static files, no relay, so the browser calls the model itself ----
    const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-site-')); copyWeb(site);
    const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
    const web = http.createServer((req, res) => {
        const f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
        fs.readFile(f, (err, d) => err ? res.writeHead(404).end() : res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'text/plain' }).end(d));
    }).listen(PAGE + 1, '127.0.0.1');
    try {
        const wp = await browser.newPage();
        await wp.goto(`http://127.0.0.1:${PAGE + 1}/`); await wp.waitForSelector('.cs-root');
        check(wp.url().endsWith('/standalone/'), 'the site root sends you to /standalone/');
        await wp.selectOption('#sa-preset', 'custom');
        await wp.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`); await wp.fill('#sa-model', 'demo-model'); await wp.locator('#sa-model').dispatchEvent('change');
        await wp.click('#sa-test');
        // The demo model sends no CORS headers, like Zhipu: the page must say why it failed.
        await wp.waitForFunction(() => /CORS/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 });
        check(/desktop app/.test(await wp.textContent('#sa-msg')), 'a call blocked by CORS says why and points to the desktop app');
    } finally { web.close(); fs.rmSync(site, { recursive: true, force: true }); }
} finally {
    await browser.close(); done();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
