// End-to-end test of Cardsmith on its own (no SillyTavern): connect, fill, write, download the PNG, playtest.
// Starts its own demo model and page server. Usage: node test/standalone-e2e.mjs [--headed]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { cardFromPng } from '../export.js';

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
    check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} finally {
    await browser.close(); done();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
