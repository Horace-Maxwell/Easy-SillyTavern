// End to end in a real SillyTavern with a fake model: install the extension the way a user would
// (a copy in data/default-user/extensions), fill the Story Bible, write, save, run the health check,
// and check that nothing is left behind.
//
//   ST_DIR=/path/to/SillyTavern node test/e2e.mjs
//
// ST_DIR must be an installed SillyTavern (npm ci done). Its data goes into a fresh temp folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { cardFromPng } from '../export.js';

const ST_DIR = process.env.ST_DIR;
if (!ST_DIR) { console.error('Set ST_DIR to an installed SillyTavern.'); process.exit(2); }
const ST_PORT = Number(process.env.ST_PORT || 8140);
const MOCK_PORT = Number(process.env.MOCK_PORT || 8141);
const SLOW = Number(process.env.SLOW || 1); // on a busy computer: every wait this many times as long
const NAME = '.cs-root .cs-name textarea'; // on the card beside the page
const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-e2e-'));
const dataRoot = path.join(work, 'data');
const procs = [];
let failed = 0;
const ok = (what, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'}  ${what}${extra && !cond ? `: ${extra}` : ''}`); if (!cond) failed++; };

function start(cmd, args, opts, ready) {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(p);
    return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error(`${cmd} did not start`)), Number(process.env.START_MS || 90000 * SLOW));
        const look = (d) => { if (String(d).includes(ready)) { clearTimeout(t); res(p); } };
        p.stdout.on('data', look); p.stderr.on('data', look);
        p.on('exit', (code) => rej(new Error(`${cmd} exited with ${code}`)));
    });
}

// The extension as a user gets it: the files listed in files.txt, copied (not linked).
const ext = path.join(dataRoot, 'default-user', 'extensions', 'SillyTavern-Cardsmith'); // the folder name both install routes use
fs.mkdirSync(ext, { recursive: true });
for (const f of fs.readFileSync(path.join(repo, 'files.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean)) {
    fs.copyFileSync(path.join(repo, f), path.join(ext, f));
}

let browser;
try {
    await start('node', [path.join(here, 'mock-llm.mjs'), String(MOCK_PORT), path.join(work, 'requests.jsonl')], { env: { ...process.env, MOCK_DELAY: '50' } }, 'mock LLM on');
    await start('node', ['server.js', '--port', String(ST_PORT), '--dataRoot', dataRoot, '--listen', 'false', '--browserLaunchEnabled', 'false'], { cwd: ST_DIR }, 'SillyTavern is listening');

    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const errors = []; page.setDefaultTimeout(30000 * SLOW);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && /cardsmith/i.test(m.text())) errors.push(m.text()); });
    // A fresh SillyTavern starts on the Horde and, when that cannot be reached, says "not connected" up to half a minute later: let it fail at once.
    await page.route('**/api/horde/**', r => r.fulfill({ status: 500, contentType: 'application/json', body: '[]' }));
    await page.goto(`http://127.0.0.1:${ST_PORT}/`);
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters !== undefined && document.querySelector('#cardsmith_open'), null, { timeout: 60000 * SLOW });
    ok('the extension loads in a fresh SillyTavern', true);

    // First run: SillyTavern may ask for a persona name once the app is ready; it blocks settings saves until answered.
    await page.waitForFunction(() => !document.getElementById('preloader'), null, { timeout: 60000 * SLOW });
    const welcome = page.locator('dialog.popup[open] .popup-button-ok');
    await welcome.first().waitFor({ timeout: 5000 * SLOW }).catch(() => {});
    if (await welcome.count()) { await welcome.first().click(); await page.waitForTimeout(500); }

    // Connect to the fake model the way a user would in API Connections.
    await page.evaluate(({ port }) => {
        $('#main_api').val('openai').trigger('change');
        $('#chat_completion_source').val('custom').trigger('change');
        $('#custom_api_url_text').val(`http://127.0.0.1:${port}/v1`).trigger('input');
        $('#custom_model_id').val('mock-model').trigger('input');
        $('#stream_toggle').prop('checked', true).trigger('input');
    }, { port: MOCK_PORT });
    await page.evaluate(() => $('#api_button_openai').trigger('click')); // the API panel is closed, so click it from code
    await page.waitForFunction(() => window.SillyTavern.getContext().onlineStatus && window.SillyTavern.getContext().onlineStatus !== 'no_connection', null, { timeout: 30000 * SLOW });
    ok('connected to the model', true);

    // Story Bible: a name and one idea, then "Fill every blank".
    await page.click('#extensionsMenuButton'); // the magic wand next to the message box
    await page.click('#cardsmith_open');
    await page.fill(NAME, 'Elias Vane');
    await page.fill('.cs-root textarea[data-act="answer"]', 'A lighthouse keeper on a fog island lights a lamp for the drowned. The player brings a letter from his dead brother.');
    await page.click('.cs-root [data-act="fill-all"]');
    await page.waitForSelector('.cs-root [data-act="begin"]', { timeout: 45000 * SLOW });
    const filled = await page.evaluate(() => Object.values(SillyTavern.getContext().extensionSettings.cardsmith.draft.answers).filter(Boolean).length);
    ok('"Fill every blank" fills the Bible', filled >= 30, `${filled} answers`);

    // Card step: brief, write, save.
    // Narrow layout (a phone): step through the chapters with ›, then back to a wide window.
    await page.setViewportSize({ width: 420, height: 800 });
    await page.waitForSelector('.cs-root [data-act="next"][aria-label="Next"]', { timeout: 10000 * SLOW });
    let steps = 0;
    while (await page.locator('.cs-root [data-act="next"][aria-label="Next"]:not([disabled])').count() && steps++ < 12) await page.locator('.cs-root [data-act="next"][aria-label="Next"]').click();
    ok('the narrow layout steps through to the card page', /Brief/.test(await page.locator('.cs-root .cs-chapter').innerText()));
    await page.setViewportSize({ width: 1280, height: 900 });
    const step = (sel) => page.locator(`.cs-root ${sel}`);
    const go = (n) => step(`.cs-progress [data-cact="goto"][data-n="${n}"]`).click(); // a step after the questions
    const idle = () => page.waitForFunction(() => !document.querySelector('.cs-root .cs-loading'), null, { timeout: 45000 * SLOW });
    await step('[data-cact="brief"]').click(); await idle();
    if (await step('[data-cact="limits-ok"]').count()) await step('[data-cact="limits-ok"]').click();
    await step('[data-cact="write"]').click(); await idle();
    ok('writes the card', await step('[data-cfield="first_mes"]').count() > 0);
    // The fake opening acts for the player: the checker must catch it and the writer must rewrite it.
    ok('the checker catches the opening that acts for the player, and it is rewritten', /Fixed automatically after the checks: first message/.test(await page.locator('.cs-root').innerText()));
    await step('[data-cact="save"]').first().click(); await idle();
    const saved = await page.evaluate(() => SillyTavern.getContext().extensionSettings.cardsmith.draft.card.saved);
    ok('saves the character and its lorebook', !!saved?.avatar && !!saved?.book, JSON.stringify(saved));
    const [dl] = await Promise.all([page.waitForEvent('download'), step('[data-cact="png"]').click()]);
    const png = cardFromPng(fs.readFileSync(await dl.path()));
    ok('"Download as PNG" gives a V2 card with its lorebook', png?.spec === 'chara_card_v2' && png.data.character_book?.entries?.length > 0);
    await idle();
    const charCount = await page.evaluate(() => SillyTavern.getContext().characters.length);

    // Health check, then everything must be as it was.
    const before = await page.evaluate(() => ({ persona: SillyTavern.getContext().name1, chatId: SillyTavern.getContext().getCurrentChatId?.() ?? null }));
    // SillyTavern's list of characters is empty while it is read again. When that falls into the clean-up, nothing may be left behind.
    await page.evaluate(() => {
        const o = new MutationObserver(() => {
            if (!/Putting everything back/.test(document.querySelector('#cardsmith_lock span')?.textContent)) return;
            o.disconnect(); const all = SillyTavern.getContext().characters; const were = all.splice(0); window.__emptied = were.length; setTimeout(() => { if (!all.length) all.push(...were); }, 1500);
        });
        o.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await go(4); await step('[data-cact="health"]').click();
    const live = await page.waitForFunction(() => { const n = document.querySelectorAll('.cs-root .cs-scenes .cs-done').length; const m = document.querySelectorAll('.cs-root .cs-beside .cs-msg.cs-mine').length; return n && m && document.querySelector('.cs-root .cs-scenes .cs-now') ? { n, m } : null; }, null, { timeout: 120000 * SLOW }).then(h => h.jsonValue(), () => null);
    ok('the scenes can be watched while they are played', Boolean(live));
    await page.waitForFunction(() => !document.getElementById('cardsmith_lock') && document.querySelector('.cs-root .cs-report'), null, { timeout: 240000 * SLOW });
    const report = await page.locator('.cs-root #cs-p-health').innerText();
    ok('the health check runs and reports the quiet-player failure', /Waits for you instead of acting/.test(report), report.slice(0, 300));
    const after = await page.evaluate(async ({ avatar }) => {
        const c = SillyTavern.getContext();
        const chats = await (await fetch('/api/characters/chats', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) })).json();
        return { persona: c.name1, recovery: !!c.extensionSettings.cardsmith.recovery, chats: Object.keys(chats).length, characters: c.characters.length };
    }, { avatar: saved?.avatar });
    ok('the persona is put back', after.persona === before.persona, `${after.persona} vs ${before.persona}`);
    ok('the recovery log is cleared', !after.recovery);
    ok('no playtest chats are left behind, though the list of characters was being read again', after.chats <= 1 && await page.evaluate(() => window.__emptied > 0), `${after.chats} chats`);
    ok('no extra characters are left behind', after.characters === charCount);

    // The fake judge says the character is passive: "Apply a fix" must rewrite the saved card's description.
    const apply = step('[data-cact="apply"][data-id="proactive"]');
    ok('the passive-character problem has a fix button', await apply.count() === 1);
    if (await apply.count()) {
        await apply.click(); await idle();
        const desc = await page.evaluate(async ({ avatar }) => { const c = SillyTavern.getContext(); await c.getCharacters(); return c.characters.find(x => x.avatar === avatar)?.description ?? ''; }, { avatar: saved?.avatar });
        ok('"Apply a fix" rewrites the saved character', /fixed by mock/.test(desc), desc.slice(0, 120));
    }

    // Closing the page in the middle of a playtest: the next load must put everything back.
    await step('[data-cact="health"]').click();
    await page.waitForSelector('#cardsmith_lock', { timeout: 30000 * SLOW });
    await page.waitForFunction(() => /turn 2 of/.test(document.getElementById('cardsmith_lock')?.innerText || ''), null, { timeout: 60000 * SLOW });
    await page.reload();
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters !== undefined && !document.getElementById('preloader'), null, { timeout: 60000 * SLOW });
    await page.waitForFunction(() => !SillyTavern.getContext().extensionSettings.cardsmith?.recovery, null, { timeout: 60000 * SLOW }).catch(() => {});
    const back = await page.evaluate(async ({ avatar }) => {
        const c = SillyTavern.getContext();
        const chats = await (await fetch('/api/characters/chats', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) })).json();
        return { persona: c.name1, recovery: !!c.extensionSettings.cardsmith.recovery, chats: Object.keys(chats).length };
    }, { avatar: saved?.avatar });
    ok('after a reload mid-playtest, the recovery log is used and cleared', !back.recovery);
    ok('after a reload mid-playtest, the persona is put back', back.persona === before.persona, `${back.persona} vs ${before.persona}`);
    ok('after a reload mid-playtest, no playtest chats are left', back.chats <= 1, `${back.chats} chats`);
    // "New card" clears the Bible; the saved character stays.
    await page.click('#extensionsMenuButton'); await page.click('#cardsmith_open'); // the reload closed the panel
    page.once('dialog', d => d.accept());
    await page.locator('.cs-root [data-act="new"]').click();
    const fresh = await page.evaluate(({ avatar }) => { const c = SillyTavern.getContext(); return { answers: Object.keys(c.extensionSettings.cardsmith.draft.answers).length, kept: c.characters.some(x => x.avatar === avatar) }; }, { avatar: saved?.avatar });
    ok('"New card" starts an empty Story Bible and keeps the saved character', fresh.answers === 0 && fresh.kept, JSON.stringify(fresh));
    // A world: World Bible -> lorebook -> saved as a SillyTavern lorebook, then turned on for every chat.
    await page.locator('.cs-root [data-act="kind"][data-k="world"]').click();
    // A name with a comma, a space and Chinese: /world would split it; the picker must not.
    await page.fill(NAME, 'Greymoor, 灰沼 Station');
    await page.fill('.cs-root textarea[data-act="answer"] >> nth=0', 'A fog-bound railway border town where memories are smuggled in glass vials.');
    await page.click('.cs-root [data-act="fill-all"]');
    await page.waitForSelector('.cs-root [data-act="begin"]', { timeout: 45000 * SLOW });
    await step('[data-act="begin"]').click(); // "Write the lorebook", from the list of answered chapters
    await page.waitForSelector('.cs-root .cs-lore', { timeout: 45000 * SLOW }); await idle();
    ok('writes the world lorebook', await page.locator('.cs-root .cs-lore').count() >= 10);
    await step('[data-cact="save"]').click(); await idle();
    const wsaved = await page.evaluate(() => SillyTavern.getContext().extensionSettings.cardsmith.world.world.saved);
    const wbook = await page.evaluate(async (name) => { const c = SillyTavern.getContext(); return { listed: c.getWorldInfoNames().includes(name), data: await c.loadWorldInfo(name) }; }, wsaved?.book);
    ok('saves the world as a SillyTavern lorebook', wbook.listed && Object.keys(wbook.data?.entries ?? {}).length >= 10, JSON.stringify(wsaved));
    ok('the overview and rules are always on', Object.values(wbook.data?.entries ?? {}).filter(e => e.constant).length === 2);
    await step('[data-cact="activate"]').click(); await idle();
    const active = await page.evaluate(async (name) => (await import('/scripts/world-info.js')).selected_world_info.includes(name), wsaved?.book);
    ok('"Turn it on for every chat" makes it an active world', active);
    const [wdl] = await Promise.all([page.waitForEvent('download'), step('[data-cact="json"]').click()]);
    const wfile = JSON.parse(fs.readFileSync(await wdl.path(), 'utf8'));
    ok('"Download as .json" gives a World Info file', Object.keys(wfile.entries ?? {}).length === Object.keys(wbook.data?.entries ?? {}).length, wdl.suggestedFilename());
    // The downloaded file imports back through SillyTavern's own World Info import.
    const imported = await page.evaluate(async (text) => {
        const c = SillyTavern.getContext(); const fd = new FormData();
        fd.append('avatar', new File([text], 'Greymoor imported.json', { type: 'application/json' }));
        const h = c.getRequestHeaders(); delete h['Content-Type'];
        const r = await fetch('/api/worldinfo/import', { method: 'POST', headers: h, body: fd });
        return r.ok ? Object.keys((await c.loadWorldInfo('Greymoor imported'))?.entries ?? {}).length : `status ${r.status}: ${await r.text()}`;
    }, fs.readFileSync(await wdl.path(), 'utf8'));
    ok('the .json imports through SillyTavern\'s World Info import', imported === Object.keys(wfile.entries).length, String(imported));
    // From a book, inside SillyTavern: read through SillyTavern's connection, open in the World step, save.
    {
        const file = path.join(work, '雾镇旧事.txt');
        fs.writeFileSync(file, ['第一章 雾镇', '沈砚是雾镇的守夜人，每天晚上上钟楼点灯。', '林晚说她要去北边的盐场找哥哥。', '第二章 盐场', '盐场在雾镇北边三十里，归盐帮管。', '沈砚说盐帮的人不讲道理。', '第三章 夜雾', '雾里不能点火，这是雾镇的老规矩。'].join('\n').repeat(3));
        await page.locator('.cs-root [data-act="kind"][data-k="book"]').click();
        await page.setInputFiles('.cs-root input[data-cfield="file"]', file);
        await step('[data-cact="run"]').click();
        await page.waitForSelector('.cs-root [data-cact="open"]', { timeout: 45000 * SLOW });
        page.once('dialog', d => d.accept());
        await step('[data-cact="open"]').click();
        await page.waitForSelector('.cs-root .cs-lore');
        ok('a book becomes a lorebook through SillyTavern\'s connection', await page.locator('.cs-root .cs-lore').count() >= 3);
        // The keyword trial reads SillyTavern's own scan settings: a new SillyTavern ships with recursive scan on.
        await page.locator('.cs-root #cs-try-text').fill('沈砚在哪里');
        await page.waitForFunction(() => /It is (on|off) in your SillyTavern/.test(document.querySelector('.cs-root .cs-try-out')?.textContent), null, { timeout: 5000 * SLOW }).catch(() => {});
        await page.locator('.cs-root .cs-try-out details summary').click();
        const tried = await page.locator('.cs-root .cs-try-out').innerText();
        ok('the keyword trial reads SillyTavern\'s scan settings and finds the entry', /It is on in your SillyTavern/.test(tried) && /brings in [1-9]/.test(tried) && /budget is about \d+/.test(tried), tried.slice(0, 200));
        await step('[data-cact="save"]').click(); await idle();
        const bsaved = await page.evaluate(() => SillyTavern.getContext().extensionSettings.cardsmith.world.world.saved);
        const bdata = await page.evaluate(async (name) => SillyTavern.getContext().loadWorldInfo(name), bsaved?.book);
        ok('the book\'s lorebook is saved in SillyTavern', Object.values(bdata?.entries ?? {}).some(e => e.key?.includes('沈砚')), JSON.stringify(bsaved));
        // And a person of it becomes a character card, saved with the book's entries.
        await page.locator('.cs-root [data-act="kind"][data-k="book"]').click();
        await go(2); await page.waitForSelector('.cs-root #cs-cast');
        page.once('dialog', d => d.accept());
        await step('[data-cact="cast-run"]').click();
        await page.waitForSelector('.cs-root .cs-q', { timeout: 60000 * SLOW });
        const cast = await page.evaluate(() => SillyTavern.getContext().extensionSettings.cardsmith.draft);
        ok('a person of the book becomes a character draft with its sources', cast.name && Object.keys(cast.answers).length > 20 && Object.keys(cast.src).length > 10 && cast.book.title === '雾镇旧事', JSON.stringify(cast).slice(0, 300));
        await page.locator('.cs-root .cs-step[data-n="1"]').click().catch(() => {});
        await page.evaluate(() => { const v = window.__cardsmith; v.d.chapter = 10; v.renderChapter(); });
        await step('[data-cact="brief"]').click(); await idle();
        await step('[data-cact="write"]').click(); await idle();
        await step('[data-cact="save"]').click(); await idle();
        const made = await page.evaluate(() => SillyTavern.getContext().extensionSettings.cardsmith.draft.card.saved);
        ok('that card is saved as a character in SillyTavern', made?.avatar && made.name === cast.name, JSON.stringify(made));
    }
    await page.locator('.cs-root [data-act="kind"][data-k="card"]').click();
    ok('no errors in the page', errors.length === 0, errors.join(' | '));
} catch (e) {
    ok('the run finished', false, e.stack || e.message);
} finally {
    await browser?.close();
    for (const p of procs) p.kill();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // SillyTavern may still be writing its last files
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
