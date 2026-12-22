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

const LLM = Number(process.env.LLM_PORT) || 8181; const PAGE = Number(process.env.PAGE_PORT) || 8780;
const SLOW = Number(process.env.SLOW) || 1; // on a busy computer: every wait this many times as long
const NAME = '.cs-root .cs-name textarea'; // on the card beside the page
const kids = [
    spawn(process.execPath, ['test/demo-llm.mjs', String(LLM)], { env: { ...process.env, MOCK_DELAY: '50' }, stdio: 'ignore' }),
    spawn(process.execPath, ['standalone/serve.mjs', '--port', String(PAGE), '--no-open'], { stdio: 'ignore' }),
];
const done = () => kids.forEach(k => k.kill());
process.on('exit', done);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

// Words on screen in the wrong language. Text the user or the model wrote (boxes, transcripts, quotes, the
// reviewer's reasons, the model's name) is content, not UI: its words are allowed in either language.
const ALLOWED = ['SillyTavern', 'DeepSeek', 'Ollama', 'LM', 'Studio', 'PNG', 'JSON', 'API', 'Cardsmith', 'CORS', 'TXT', 'EN', 'AI' /* SillyTavern's own Chinese: AI 响应配置 */];
const strays = (page, lang) => page.evaluate(([lang, allowed]) => {
    const content = [...document.querySelectorAll('textarea, input:not([type=checkbox])')].map(e => e.value)
        .concat([...document.querySelectorAll('.cs-chat, .cs-fact span, .cs-idea, .cs-line, .cs-index, .cs-changed, q, blockquote, .cs-report li > .cs-dim, #sa-conn-label, #sa-msg')].map(e => `${e.innerText} ${e.textContent}`)).join(' ');
    const text = document.body.innerText.replace(/\{\{\w+\}\}|<START>|https?:\/\/\S+|\/v1\/chat\/completions/g, ' ');
    if (lang === 'en') return [...new Set(text.match(/[\u3400-\u9fff]+/g) ?? [])].filter(w => w !== '中文' && !content.includes(w));
    const ok = new Set([...allowed, ...(content.match(/[A-Za-z][A-Za-z'’-]*/g) ?? [])].map(w => w.toLowerCase()));
    return [...new Set((text.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).filter(w => !ok.has(w.toLowerCase())))];
}, [lang, ALLOWED]);
const setCn = (page, on) => page.locator('.cs-root [data-act="cn"]').setChecked(on);

const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
try {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 860 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(30000 * SLOW);
    for (let i = 0; i < 40 * SLOW; i++) { try { await fetch(`http://127.0.0.1:${LLM}/v1/models`); break; } catch { await page.waitForTimeout(250); } }
    for (let i = 0; i < 40 * SLOW; i++) { try { await page.goto(`http://127.0.0.1:${PAGE}/`); break; } catch { await page.waitForTimeout(250); } }
    const R = (s) => page.locator(`.cs-root ${s}`);
    const go = (n) => R(`.cs-progress [data-cact="goto"][data-n="${n}"]`).click(); // a step after the questions, in the strip on top
    const idle = () => page.waitForFunction(() => !document.querySelector('.cs-root .cs-loading'), null, { timeout: 120000 * SLOW });

    await page.waitForSelector('.cs-root');
    // Nothing is asked of a first visitor but the first sentence; the connection comes up when something needs a model.
    const conn = page.locator('#sa-conn'); const start = R('[data-act="fill-all"]');
    check(!(await conn.isVisible()) && await R('.cs-start textarea').isVisible() && await start.count() === 1, 'the first visit opens on one question, with nothing over it');
    check(/Connect a model/.test(await page.locator('#sa-conn-btn').innerText()), 'the top bar says that no model is connected');
    check(await page.waitForFunction(() => document.activeElement?.matches('.cs-start textarea'), null, { timeout: 5000 * SLOW }).then(() => true, () => false), 'the first question is ready to type in');
    await R('[data-act="example"]').first().click();
    check((await R('.cs-start textarea').inputValue()).length > 20, 'an example fills in the first sentence');
    await R('.cs-start textarea').fill('A night clerk at a lost-luggage office who reads people by what they leave behind.');
    await page.fill(NAME, 'Maren Holt');
    await start.click();
    check(await conn.isVisible() && /Connect a model/.test(await conn.innerText()) && await page.locator('#sa-why').isVisible(), 'pressing something that needs a model asks for one, and says why');
    check(await page.evaluate(() => document.querySelector('#sa-conn').matches(':modal') && document.querySelector('#sa-conn').contains(document.activeElement)), 'the dialog is modal and holds the focus');
    await page.keyboard.press('Escape');
    check(!(await conn.isVisible()) && !/Filled/.test(await R('.cs-status').innerText()) && /lost-luggage/.test(await R('.cs-start textarea').inputValue()), 'Escape leaves it: nothing runs, and the sentence is kept');
    await start.click();
    await page.selectOption('#sa-preset', 'custom');
    await page.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`);
    await page.click('#sa-list');
    await page.waitForFunction(() => /One model found/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 * SLOW });
    check(await page.inputValue('#sa-model') === 'demo-model', 'switching to another service drops the old default model and picks a listed one');
    check(await page.inputValue('#sa-model') !== '', 'List models fills in a model');
    await page.fill('#sa-model', 'demo-model'); await page.locator('#sa-model').dispatchEvent('change');
    await page.click('#sa-test');
    await page.waitForFunction(() => /Connected/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 * SLOW });
    check(true, 'Connect and test works through the local server');
    await page.waitForSelector('#sa-conn', { state: 'hidden' });
    check(await page.locator('#sa-conn-btn.sa-ok').count() === 1 && /demo-model/.test(await page.locator('#sa-conn-btn').innerText()), 'the top bar names the connected model');
    // What was pressed carries on by itself; each chapter shows as it is written.
    await page.waitForSelector('.cs-root .cs-build .cs-done', { timeout: 20000 * SLOW });
    check(await R('.cs-build li').count() === 10, 'what was pressed carries on, and the ten chapters are shown as they are written');
    await page.waitForSelector('.cs-root [data-act="begin"]', { timeout: 60000 * SLOW });
    check(await R('.cs-steps .cs-done [data-act="chapter"]').count() === 10 && /26 of 26/.test(await R('.cs-meter').textContent()), 'all ten chapters are filled, and the strip of steps shows it');
    check(/Write the card/.test(await R('[data-act="begin"]').innerText()) && await R('.cs-build [data-act="chapter"]').count() === 10, 'once every chapter has answers, the card can be written, or any chapter opened');
    await R('.cs-build [data-act="chapter"][data-i="2"]').click();
    check(await R('.cs-chapter .cs-q textarea').count() > 1 && await R('.cs-ai-note').isVisible(), 'a chapter opens from the list, and says that the model wrote it');
    check(/grey wool coat/.test(await R('.cs-beside').innerText()), 'the card beside the page has filled up with the answers');

    await page.reload(); await page.waitForSelector('.cs-root');
    check(await page.inputValue(NAME) === 'Maren Holt', 'the Story Bible is kept after a reload');

    await go(1);
    await R('[data-cact="brief"]').click(); await idle();
    if (await R('[data-cact="limits-ok"]').count()) await R('[data-cact="limits-ok"]').click();
    await R('[data-cact="write"]').click(); await idle();
    check(await R('#cs-p-card textarea').count() > 3, 'the card is written');
    check(/fine \(\d+ tokens/.test(await R('#cs-p-card').innerText()), 'the card page says how large the card is');
    check(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && getComputedStyle(document.body).overflow === 'hidden'), 'one window: the page itself never scrolls, even on the long card page');
    check((await R('.cs-steps [data-cact="goto"] .cs-step-name').allInnerTexts()).join() === 'Brief,Card,Health check,Download' && await R('.cs-steps .cs-done [data-n="1"]').count() === 1, 'the strip lists the card\'s pages, the health check before the download, and no Save to SillyTavern');

    const [dl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
    const file = await dl.path(); if (process.env.CARD_OUT) fs.copyFileSync(file, process.env.CARD_OUT);
    const card = cardFromPng(fs.readFileSync(file));
    check(dl.suggestedFilename() === 'Maren Holt.png', `downloads ${dl.suggestedFilename()}`);
    check(card?.spec === 'chara_card_v2' && card.data.name === 'Maren Holt' && card.data.first_mes.length > 20, 'the PNG holds a V2 card');
    check(card?.data.character_book?.entries?.length > 0, `the lorebook is inside (${card?.data.character_book?.entries?.length} entries)`);
    check(Boolean(card?.data.extensions.depth_prompt.prompt), 'the character\'s note is kept');
    await idle();

    check(/Import it into SillyTavern/.test(await R('#cs-p-save').innerText()), 'the Download page says how to import it');
    // A picture of the user's own: on the card beside the page, in the preview, and in the file.
    check(fs.readFileSync(file).length > 4000, 'without a picture the card carries one with the initial');
    const pic = path.join(os.tmpdir(), 'cardsmith-pic.png'); fs.writeFileSync(pic, await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 420 } }));
    await page.setInputFiles('.cs-root [data-act="picture"]', pic);
    await page.waitForFunction(() => /^url\(.*data:image/.test(getComputedStyle(document.querySelector('.cs-root .cs-portrait')).backgroundImage) || document.querySelector('.cs-root .cs-portrait img'), null, { timeout: 10000 * SLOW });
    const [pdl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
    const withPic = fs.readFileSync(await pdl.path());
    check(!withPic.equals(fs.readFileSync(file)) && cardFromPng(withPic)?.data.name === 'Maren Holt', 'the card\'s own picture goes into the file, with the card still inside'); await idle();
    await go(4);
    await R('[data-cact="health"]').click();
    await page.waitForSelector('.cs-root .cs-sum', { timeout: 180000 * SLOW });
    const report = await R('#cs-p-health').innerText();
    check(/passed/.test(report), 'the playtest runs and reports');
    check(await R('.cs-transcript').count() === 4, 'four transcripts');
    check((await R('.cs-fired').allInnerTexts()).some(x => /Lorebook: \S/.test(x)), 'the lorebook fires in the playtest');
    const apply = R('[data-cact="apply"]');
    if (await apply.count()) {
        await apply.first().click(); await page.waitForSelector('.cs-root .cs-loading');
        check(await page.evaluate(() => Boolean(document.querySelector('.cs-report li .cs-loading')) && !document.querySelector('.cs-root .cs-scenes')), 'the report stays while a fix is being written');
        await idle(); check(/Download the card again/.test(await R('#cs-p-health').innerText()), 'Apply a fix works and says to download again');
    }

    // ---- 中文: the whole page switches language at once, report included ----
    check(await R('.cs-beside [data-fold="tx"] .cs-transcript').first().isVisible(), 'the playtest is open beside the report');
    await setCn(page, true);
    check(/项通过/.test(await R('#cs-p-health').innerText()) && /试玩体检/.test(await R('.cs-chapter h3').innerText()), '中文 switches the card page and the report to Chinese');
    let stray = await strays(page, 'zh');
    check(!stray.length, `no English words left on the Chinese card page${stray.length ? `: ${stray.join(', ')}` : ''}`);
    await setCn(page, false);
    stray = await strays(page, 'en');
    check(!stray.length && /passed/.test(await R('#cs-p-health').innerText()), `and back to English, with no Chinese left${stray.length ? `: ${stray.join(', ')}` : ''}`);

    // ---- a world ----
    await R('[data-act="kind"][data-k="world"]').click();
    check(/World name/.test(await R('.cs-name').innerText()) && await page.inputValue(NAME) === '', 'World switches to an empty World Bible');
    await page.fill(NAME, 'Greymoor');
    await R('textarea[data-act="answer"]').first().fill('A fog-bound railway border town where memories are smuggled in glass vials.');
    await R('[data-act="fill-all"]').click();
    await page.waitForSelector('.cs-root [data-act="begin"]', { timeout: 60000 * SLOW });
    await go(1);
    check(/Write the lorebook/.test(await R('.cs-chapter').innerText()), 'the last step is Write the lorebook');
    await R('[data-cact="write"]').click(); await idle();
    const entries = await R('.cs-lore').count();
    check(entries >= 12, `the lorebook is written (${entries} entries)`);
    check(/Overview[\s\S]*Rules[\s\S]*Places[\s\S]*Powers[\s\S]*People/.test(await R('#cs-p-lore').innerText()), 'entries are grouped by kind');
    const [wdl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
    const world = JSON.parse(fs.readFileSync(await wdl.path(), 'utf8'));
    if (process.env.WORLD_OUT) fs.copyFileSync(await wdl.path(), process.env.WORLD_OUT);
    const list = Object.values(world.entries ?? {});
    check(wdl.suggestedFilename() === 'Greymoor.json', `downloads ${wdl.suggestedFilename()}`);
    check(list.length === entries && list.filter(e => e.constant).length === 2, 'the file is a SillyTavern World Info file with 2 always-on entries');
    check(list.some(e => e.position === 4 && e.depth === 3) && list.some(e => e.delay === 8), 'rules sit at depth 3, the secret is delayed');
    await idle();
    await R('[data-act="kind"][data-k="card"]').click();
    check(await page.inputValue(NAME) === 'Maren Holt', 'switching back keeps the character card');

    // ---- from a book: a GBK text file -> read -> the World step with the entries ----
    {
        const lines = ['雾镇旧事', '第一章 雾镇', '沈砚是雾镇的守夜人，每天晚上上钟楼点灯。', '林晚说她要去北边的盐场找哥哥。', '钟楼在镇子中央，雾大的时候看不见顶。',
            '第二章 盐场', '盐场在雾镇北边三十里，归盐帮管。', '沈砚说盐帮的人不讲道理。', '林晚在盐场门口等了一夜。', '“雾大，别往北走。”沈砚道，“等天亮。”', '第三章 夜雾', '雾里不能点火，这是雾镇的老规矩。', '沈砚是唯一敢在雾里走路的人。'];
        const text = Array.from({ length: 3 }, () => lines.join('\n')).join('\n').replace(/第(.)章/g, (m, n, i) => m);
        const file = path.join(os.tmpdir(), 'cardsmith-book.txt');
        fs.writeFileSync(file, Buffer.from(new TextDecoder().decode(new TextEncoder().encode(lines.join('\n') + '\n' + text)), 'utf8'));
        await R('[data-act="kind"][data-k="book"]').click();
        await page.setInputFiles('.cs-root input[data-cfield="file"]', file);
        await page.waitForSelector('.cs-root [data-cact="run"]');
        check(/chapters, \d+ parts to read/.test(await R('.cs-chapter').innerText()), 'the book is split into chapters and parts');
        check(/Read by: demo-model/.test(await R('.cs-chapter').innerText()), 'the book page says which model will read it');
        check(await page.inputValue(NAME) === 'cardsmith-book', 'the lorebook is named after the file');
        check(await R('.cs-progress .cs-step[disabled]').count() === 3, 'the pages about the finished book wait until it is read');
        await R('[data-cact="run"]').click();
        await page.waitForSelector('.cs-root [data-cact="open"]', { timeout: 60000 * SLOW });
        const said = await R('.cs-chapter').innerText();
        check(/[1-9]\d* dropped because the text did not back them/.test(said), 'notes whose quote is not in the book are dropped');
        await go(3); await page.waitForSelector('.cs-root #cs-cover .cs-cover i');
        const nChapters = Number(said.match(/(\d+) chapters,/)?.[1]);
        check(await R('#cs-cover .cs-cover i').count() === nChapters && /\d+ of \d+ chapters read/.test(await R('#cs-cover').innerText()), `the coverage report has a square per chapter (${nChapters})`);
        page.once('dialog', d => d.accept()); // the world draft from above is replaced
        await R('[data-cact="open"]').click();
        await page.waitForSelector('.cs-root .cs-lore');
        const step = await R('.cs-chapter').innerText();
        check(/Read out of "cardsmith-book"/.test(step) && /Back to the book/.test(step), 'the World step opens on the book\'s lorebook');
        check(!(await R('[data-act="fill-all"]').isVisible()) && await R('.cs-progress [data-act="chapter"]').count() === 0, 'a book\'s lorebook hides the empty question list and "Fill every blank"');
        check(/沈砚/.test(await page.locator('.cs-root .cs-lore input[data-part="comment"]').evaluateAll(els => els.map(e => e.value).join(' '))), 'people from the book have entries');
        const [bdl] = await Promise.all([page.waitForEvent('download'), R('[data-cact="save"]').click()]);
        const bl = Object.values(JSON.parse(fs.readFileSync(await bdl.path(), 'utf8')).entries ?? {});
        check(bl.some(e => e.constant && /雾气笼罩/.test(e.content)) && bl.some(e => !e.constant && e.matchWholeWords === false && e.key.includes('沈砚')), 'the downloaded lorebook has the overview and keyword entries for Chinese names');
        await idle(); await go(1);
        // Try a message: which entries it brings in, and why.
        await R('#cs-try-text').fill('我去钟楼找沈砚');
        const tried = await R('.cs-try-out').innerText();
        check(/brings in [1-9]/.test(tried) && await R('.cs-try-out [data-cact="try-go"]').filter({ hasText: '沈砚' }).count() === 1 && (await R('.cs-try-msg mark').allInnerTexts()).includes('沈砚'), 'a message shows the entries it brings in, with the keyword marked');
        await R('.cs-try-out details summary').click();
        check(/A new SillyTavern has it on/.test(await R('.cs-try-out').innerText()) && await R('#cs-try-rec').isChecked(), 'without SillyTavern, the trial uses the settings a new SillyTavern ships with');
        await R('#cs-try-rec').uncheck();
        check(!(await R('#cs-try-rec').isChecked()) && /tokens/.test(await R('.cs-try-out').innerText()), 'recursive scan can be switched off to try');
        await R('.cs-try-out [data-cact="try-go"]').filter({ hasText: '沈砚' }).click();
        check(/^cs-l-\d+-content$/.test(await page.evaluate(() => document.activeElement.id)), 'a name in the trial takes you to its entry');
        await R('#cs-try-text').fill('今天天气不错');
        check(/No keyword matches/.test(await R('.cs-try-out').innerText()), 'a message with no keyword says so');
        // The entry beside its source: the passage the quote came from, as the book has it.
        const entry = (name) => page.locator('.cs-root .cs-lore').filter({ has: page.locator(`input[data-part="comment"][value="${name}"]`) });
        await entry('沈砚').locator('[data-cact="ev"]').click();
        await page.waitForSelector('.cs-root .cs-beside .cs-ev li mark');
        const marks = await page.locator('.cs-root .cs-ev mark').allInnerTexts();
        check(marks.length > 0 && marks.every(m => text.includes(m)) && marks.some(m => m.startsWith('沈砚')), `an entry opens beside the passages it rests on (${marks.length})`);
        await entry('沈砚').locator('textarea').fill('沈砚是守夜人。林晚的事是另一件。');
        await page.waitForTimeout(1200); // the checks run again and draw the list anew
        check(await R('.cs-ev li mark').count() === marks.length, 'the source stays open while the entry is edited');
        // Who is who: the model joined two people by mistake; splitting writes both again and leaves other edits alone.
        const other = await page.locator('.cs-root .cs-lore input[data-part="comment"]').evaluateAll(els => els.map(e => e.value).find(v => !['沈砚', '林晚', 'cardsmith-book', '雾'].includes(v)));
        await entry(other).locator('textarea').fill(`${other}：我自己改的。`);
        await R('[data-cact="book"]').click(); await go(4);
        await page.waitForSelector('.cs-root #cs-who [data-cact="who-split"]');
        check(/沈砚 is also 林晚|林晚 is also 沈砚/.test(await R('#cs-who').innerText()) && await R('#cs-who mark').count() > 0, 'a doubtful join is listed with what the book says');
        await R('[data-cact="who-split"]').click();
        await page.waitForSelector('.cs-root [data-cact="run"]');
        check(/Entries waiting to be written: 2/.test(await R('.cs-chapter').innerText()) && await R('[data-cact="who-merge"]').count() === 0, 'after a split only those two are to be written again, and it is not asked again');
        await R('#cs-who [data-cact="who-undo"]').click(); await page.waitForSelector('.cs-root [data-cact="open"]');
        await R('[data-cact="who-split"]').click(); await page.waitForSelector('.cs-root [data-cact="run"]');
        await page.reload(); await page.waitForSelector('.cs-root [data-cact="run"]');
        await R('[data-cact="run"]').click(); await page.waitForSelector('.cs-root [data-cact="open"]', { timeout: 60000 * SLOW });
        await R('[data-cact="open"]').click(); await page.waitForSelector('.cs-root #cs-diff');
        const asked = await R('#cs-diff').innerText();
        check(/1 new, 1 rewritten, 0 gone/.test(asked) && /would undo your own edits/.test(asked) && await R('#cs-diff ins').count() > 0, `the changes are listed before anything is replaced (${asked.match(/\d+ new.*?gone/)?.[0]})`);
        check(!(await R('#cs-diff-0').isChecked()) && await R('#cs-diff-1').isChecked(), 'a change that would undo an edit is not ticked; a new entry is');
        await R('#cs-diff-0').check();
        await R('[data-cact="diff-apply"]').click(); await page.waitForSelector('.cs-root [data-cact="diff-undo"]');
        const after = await page.locator('.cs-root .cs-lore input[data-part="comment"]').evaluateAll(els => els.map(e => e.value));
        check(after.includes('沈砚') && after.includes('林晚') && !/林晚的事是另一件/.test(await entry('沈砚').locator('textarea').inputValue()), 'the ticked changes are applied');
        check(/我自己改的/.test(await entry(other).locator('textarea').inputValue()), 'an edit to another entry is kept');
        await R('[data-cact="diff-undo"]').click(); await page.waitForSelector('.cs-root #cs-diff');
        check(!(await page.locator('.cs-root .cs-lore input[data-part="comment"]').evaluateAll(els => els.map(e => e.value))).includes('林晚'), 'undo puts the lorebook back and lists the changes again');
        check(!(await R('#cs-diff-0').isChecked()), 'the edit that undo brought back is still the user\'s: not ticked again');
        await R('[data-cact="save"]').click();
        check(/First choose what to do with the changes/.test(await R('.cs-chapter').innerText()), 'saving waits until the changes are decided');
        await R('[data-cact="diff-drop"]').click(); await page.waitForSelector('.cs-root [data-cact="diff-undo"]');
        check(/kept as it is/.test(await R('.cs-chapter').innerText()), 'keeping the lorebook as it is can be undone too');
        await R('[data-cact="diff-undo"]').click(); await page.waitForSelector('.cs-root #cs-diff');
        await R('[data-cact="diff-apply"]').click(); await page.waitForSelector('.cs-root [data-cact="diff-undo"]');
        await idle();
        await R('[data-cact="book"]').click();
        check(/Open the lorebook/.test(await R('.cs-chapter').innerText()), 'Back to the book returns to the finished book');
        await go(2);
        // A person of the book becomes a character card: answers with what they rest on, and lines word for word.
        const casting = await R('.cs-chapter').innerText();
        check(/Make a card of 沈砚/.test(casting) && /3 model calls/.test(casting) && !(await R('#cs-cast-secret').count()), 'the finished book offers a card of its main person');
        await R('#cs-cast-until').selectOption('0');
        const early = await R('#cs-cast').innerText();
        check(/nothing the book tells after/i.test(early) && await page.evaluate(() => document.activeElement.id) === 'cs-cast-until', 'an earlier chapter can be chosen');
        await R('#cs-cast-until').selectOption(await R('#cs-cast-until option').last().getAttribute('value'));
        await R('#cs-cast-who').selectOption({ label: await R('#cs-cast-who option', { hasText: '沈砚' }).filter({ hasText: '沈砚' }).first().innerText() });
        await R('#cs-cast-you').selectOption({ index: 1 });
        page.once('dialog', d => d.dismiss());
        await R('[data-cact="cast-run"]').click();
        check(await R('#cs-cast .cs-loading').count() === 0, 'a card draft already begun is not replaced without asking');
        // The service fails in the middle: said on the page, the choices stay, and the draft is not touched.
        await page.route('**/api/chat', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"Something broke over here"}}' }));
        page.once('dialog', d => d.accept());
        await R('[data-cact="cast-run"]').click(); await page.waitForSelector('.cs-root #cs-cast .cs-notice');
        check(/Something broke/.test(await R('#cs-cast .cs-notice').innerText()) && await page.inputValue('#cs-cast-you') !== '' && await R('[data-cact="cast-run"]').isEnabled(), 'a failed call says why, and the choices stay');
        await page.unroute('**/api/chat');
        page.once('dialog', d => d.accept());
        await R('[data-cact="cast-run"]').click();
        await page.waitForSelector('.cs-root .cs-q', { timeout: 60000 * SLOW });
        check(await page.inputValue(NAME) === '沈砚' && /rest on the book/.test(await R('.cs-status').innerText()), 'the card opens with the answers filled in, and says how many rest on the book');
        check(await R('.cs-q .cs-src').count() > 0 && await R('.cs-q .cs-from').count() > 0, 'an answer shows what the book says');
        await R('[data-act="chapter"][data-i="6"]').click();
        const line = await R('.cs-q[data-key="voice.sample_lines"] textarea').inputValue();
        check(/雾大，别往北走。/.test(line) && text.concat(lines.join('')).includes('雾大，别往北走。'), `the sample lines are the book's (${line.split('\n')[0]})`);
        await R('[data-act="chapter"][data-i="8"]').click();
        check(await R('.cs-q .cs-tag:not(.cs-from)').count() > 0, 'what the book does not say is marked as the model\'s');
        // The tag goes with the text it stands for: gone once another answer is used or typed, back with Undo.
        await R('[data-act="chapter"][data-i="5"]').click();
        const q = '.cs-q:has(.cs-from)'; const k5 = await R(q).first().getAttribute('data-key'); const one = `.cs-q[data-key="${k5}"]`;
        await R(`${one} textarea`).click(); await R(`${one} [data-act="inspire"]`).click(); await R('[data-act="use"]').first().click();
        const used = [await R(`${one} .cs-from`).count(), await R(`${one} .cs-src`).count()];
        await R(`${one} [data-act="undo"]`).click(); const back = [await R(`${one} .cs-from`).count(), await R(`${one} .cs-src`).count()];
        await R(`${one} textarea`).press('End'); await R(`${one} textarea`).pressSequentially('x'); const typed = [await R(`${one} .cs-from`).count(), await R(`${one} .cs-src`).count()];
        check(JSON.stringify([used, back, typed]) === '[[0,0],[1,1],[0,1]]', `"From the book" stays only on what came from it (${JSON.stringify([used, back, typed])})`);
        await R('[data-act="kind"][data-k="world"]').click();
        check(await R('[data-act="kind"][data-k="world"]').getAttribute('aria-checked') === 'true', 'after an idea came in, the other kinds open again');
        await R('[data-act="kind"][data-k="world"]').press('ArrowLeft');
        check(await page.evaluate(() => document.activeElement.dataset.k) === 'card' && await R(`${one} textarea, .cs-q textarea`).count() > 0, 'arrow keys move through the kinds');
        await go(1);
        await R('[data-cact="brief"]').click(); await idle();
        await R('[data-cact="limits-ok"]').click({ timeout: 1000 * SLOW }).catch(() => {});
        await R('[data-cact="write"]').click(); await idle();
        await R('[data-fold="lore"] summary').click();
        const own = await page.locator('.cs-root #cs-p-card .cs-lore input[data-part="comment"]').evaluateAll(els => els.map(e => e.value));
        check(own.includes('雾') && !own.includes('沈砚'), `the card takes the book's own entries along (${own.join(', ')})`);
        await R('[data-act="kind"][data-k="book"]').click();
        if (process.env.SHOTS) await R('#cs-cast').screenshot({ path: path.join(process.env.SHOTS, 'cast.png') });
        // Found, but without an entry: adding one writes only it, and it can be undone. This small book gives every
        // record an entry, so one more record is put among those found.
        await page.evaluate(() => new Promise((ok, no) => {
            const o = indexedDB.open('cardsmith-books', 1); o.onerror = no;
            o.onsuccess = () => {
                const tx = o.result.transaction('kv', 'readwrite'); const st = tx.objectStore('kv'); const g = st.get('all');
                g.onsuccess = () => { const all = g.result; all.push({ ...all[0], id: 999, name: '旧船坞', kind: 'place', aliases: [], facts: [{ ...all[0].facts[0], text: '旧船坞在盐场南边。' }], chunks: 1 }); st.put(all, 'all'); };
                tx.oncomplete = () => { o.result.close(); ok(); };
            };
        }));
        await page.reload(); await go(3); await page.waitForSelector('.cs-root #cs-cover');
        const adds = await R('[data-cact="cover-add"]').count();
        check(adds > 0, `the coverage report lists what was found without an entry (${adds})`);
        if (adds) {
            const added = await R('[data-cact="cover-add"]').first().getAttribute('data-id');
            await R('[data-cact="cover-add"]').first().click(); await page.waitForSelector('.cs-root [data-cact="run"]');
            check(/Entries waiting to be written: 1/.test(await R('.cs-chapter').innerText()), 'adding an entry writes only that one');
            const cover = { undo: await R('#cs-cover [data-cact="who-undo"]').count(), still: await R(`#cs-cover [data-cact="cover-add"][data-id="${added}"]`).count() };
            check(cover.undo === 1 && cover.still === 0, `the coverage report stays, with an undo, and the one added has left the list (${JSON.stringify(cover)})`);
            await R('#cs-cover [data-cact="who-undo"]').click(); await page.waitForSelector('.cs-root [data-cact="open"]');
        }
        // Progress saved by 1.4.1 was one value; a long lorebook is folded by kind and can be searched.
        const saved = (old) => page.evaluate((old) => new Promise((ok, no) => {
            const o = indexedDB.open('cardsmith-books', 1); o.onerror = no;
            o.onsuccess = () => {
                const tx = o.result.transaction('kv', 'readwrite'); const st = tx.objectStore('kv'); const keys = st.getAllKeys(); const all = st.getAll();
                all.onsuccess = () => {
                    const at = (k) => all.result[keys.result.indexOf(k)]; const parts = keys.result.filter(k => k.startsWith('part:'));
                    if (!old) return;
                    const extra = Array.from({ length: 30 }, (_, i) => ({ type: 'item', comment: `古物${i + 1}号`, keys: [`古物${i + 1}号`], content: `古物${i + 1}号是盐场的旧东西。`, constant: false }));
                    const state = at('state'); const results = old === 'read' ? { [state.todo[0]]: { chunk: state.todo[0], entries: [], kept: 5, dropped: 1, cut: true } } : Object.fromEntries(parts.map(k => [at(k).chunk, at(k)]));
                    const { counts, ...reading } = state;
                    st.put(old === 'read' ? { ...reading, stage: 'read', results } : { ...state, id: 'other', stage: 'done', results, counts: { done: state.todo.length, facts: 5, dropped: 1 }, lore: [...state.lore, ...extra] }, 'state');
                    parts.forEach(k => st.delete(k));
                };
                tx.oncomplete = () => { o.result.close(); ok({ parts: keys.result.filter(k => k.startsWith('part:')).length, whole: 'results' in all.result[keys.result.indexOf('state')] }); };
            };
        }), old);
        const finished = await saved('read');
        await page.reload(); await page.waitForSelector('.cs-root [data-cact="run"]');
        check(/cut off: 1\./.test(await R('.cs-reading').innerText()), 'a part whose reply was cut off is named');
        const reading = await saved('done');
        await page.reload(); await page.waitForSelector('.cs-root [data-cact="open"]');
        const done = await saved('');
        check(finished.parts === 0 && reading.parts === 1 && !reading.whole && done.parts === 0 && !done.whole, `the parts are dropped once used, and the older one-value progress is moved over (${JSON.stringify({ finished, reading, done })})`);
        await R('[data-cact="open"]').click(); await page.waitForSelector('.cs-root #cs-diff');
        check(/30 new/.test(await R('#cs-diff').innerText()), 'another reading of the same book is matched by title, not replaced');
        await R('[data-cact="diff-apply"]').click(); await page.waitForSelector('.cs-root #cs-lore-find');
        const folded = await R('.cs-lore').count();
        await R('[data-cact="fold"][data-type="item"]').click();
        check(await R('.cs-lore').count() >= folded + 30, 'a long lorebook is folded by kind, and a kind opens');
        await R('#cs-lore-find').fill('古物17');
        check(await R('.cs-lore').count() === 1 && await page.evaluate(() => document.activeElement.id) === 'cs-lore-find', 'an entry can be found by name');
        await R('[data-cact="book"]').click();
        // A wrong key: every part would fail the same way, so it stops after the first answers and says why.
        page.once('dialog', d => d.accept());
        await R('[data-cact="forget"]').click();
        await page.waitForSelector('.cs-root input[data-cfield="file"]', { state: 'attached' });
        check(await page.inputValue(NAME) === '', 'removing the book clears its name');
        let calls = 0;
        await page.route('**/api/chat', r => { calls++; r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"Invalid API key"}}' }); });
        await page.setInputFiles('.cs-root input[data-cfield="file"]', file);
        await page.waitForSelector('.cs-root [data-cact="run"]');
        await R('[data-cact="run"]').click();
        await page.waitForSelector('.cs-root .cs-notice .cs-error', { timeout: 20000 * SLOW });
        await idle();
        check(calls <= 3 && /Invalid API key/.test(await R('.cs-chapter').innerText()), `a wrong key stops reading at once and says why (${calls} calls)`);
        await page.unroute('**/api/chat');
        page.once('dialog', d => d.accept());
        await R('[data-cact="forget"]').click();
        fs.rmSync(file, { force: true });
    }
    check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);

    // ---- a Chinese browser: Chinese from the first visit, connection panel included ----
    {
        const zp = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1200, height: 850 } });
        await zp.goto(`http://127.0.0.1:${PAGE}/`); await zp.waitForSelector('.cs-root');
        check(/连接模型|连接一个模型/.test(await zp.locator('#sa-conn-btn').innerText()) && /你想见到谁|遇见谁|见谁/.test(await zp.locator('.cs-root .cs-chapter h3').innerText()), 'a Chinese browser gets Chinese by default');
        let s = await strays(zp, 'zh');
        check(!s.length, `no English words on the first Chinese page${s.length ? `: ${s.join(', ')}` : ''}`);
        await zp.click('#sa-conn-btn');
        s = await strays(zp, 'zh');
        check(!s.length, `no English words in the Chinese connection dialog${s.length ? `: ${s.join(', ')}` : ''}`);
        check(!(await zp.locator('#sa-preset').innerText()).match(/OpenAI|OpenRouter/), 'the Chinese service list does not offer OpenAI');
        if (process.env.SHOTS) await zp.screenshot({ path: path.join(process.env.SHOTS, 'zh-1-start.png') });
        await zp.selectOption('#sa-preset', 'custom');
        await zp.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`); await zp.fill('#sa-model', 'demo-model'); await zp.locator('#sa-model').dispatchEvent('change');
        await zp.click('#sa-test');
        await zp.waitForFunction(() => /已连接/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 * SLOW });
        check(true, 'connecting says so in Chinese');
        await zp.waitForSelector('#sa-conn', { state: 'hidden' });
        for (const [sel, name] of [['.cs-step[data-i="3"]', 'a chapter'], ['.cs-step[data-n="1"]', 'the card step'], ['[data-act="kind"][data-k="book"]', 'the book page'], ['[data-act="kind"][data-k="world"]', 'a world'], ['.cs-step[data-n="1"]', 'the lorebook step']]) {
            await zp.locator(`.cs-root ${sel}`).click();
            s = await strays(zp, 'zh');
            check(!s.length, `no English words on ${name} in Chinese${s.length ? `: ${s.join(', ')}` : ''}`);
            if (process.env.SHOTS) await zp.screenshot({ path: path.join(process.env.SHOTS, `zh-${name.replace(/\W+/g, '-')}.png`) });
        }
        await setCn(zp, false);
        s = await strays(zp, 'en');
        check(!s.length && /Write the lorebook/.test(await zp.locator('.cs-root .cs-chapter h3').innerText()), `unticking 中文 switches everything to English${s.length ? `: ${s.join(', ')}` : ''}`);
        if (process.env.SHOTS) await zp.screenshot({ path: path.join(process.env.SHOTS, 'en-the-lorebook-step.png') });
        await zp.reload(); await zp.waitForSelector('.cs-root');
        check(/Write the lorebook/.test(await zp.locator('.cs-root').innerText()) && /Model|demo-model/.test(await zp.locator('#sa-conn-btn').innerText()), 'the choice of English is kept after a reload');
        await zp.close();
    }

    // ---- the hosted web version: plain static files, no relay, so the browser calls the model itself ----
    const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-site-')); copyWeb(site, undefined, { web: true }); // with the web CSP, as on GitHub Pages
    const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
    const web = http.createServer((req, res) => {
        const f = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
        fs.readFile(f, (err, d) => err ? res.writeHead(404).end() : res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'text/plain' }).end(d));
    }).listen(PAGE + 1, '127.0.0.1');
    try {
        const wp = await browser.newPage();
        const blocked = []; wp.on('console', m => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
        await wp.addInitScript(() => document.addEventListener('securitypolicyviolation', e => console.error(`Content Security Policy: ${e.violatedDirective} ${e.blockedURI}`)));
        await wp.goto(`http://127.0.0.1:${PAGE + 1}/`); await wp.waitForSelector('.cs-root');
        check(Boolean(await wp.$('meta[http-equiv="Content-Security-Policy"]')), 'the web copy carries its CSP');
        check(wp.url().endsWith('/standalone/'), 'the site root sends you to /standalone/');
        await wp.click('#sa-conn-btn');
        await wp.selectOption('#sa-preset', 'custom');
        await wp.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`); await wp.fill('#sa-model', 'demo-model'); await wp.locator('#sa-model').dispatchEvent('change');
        await wp.click('#sa-test');
        // The demo model sends no CORS headers, like Zhipu: the page must say why it failed.
        await wp.waitForFunction(() => /CORS/.test(document.getElementById('sa-msg').textContent), null, { timeout: 10000 * SLOW });
        check(/desktop app/.test(await wp.textContent('#sa-msg')), 'a call blocked by CORS says why and points to the desktop app');
        check(!blocked.length, `the page runs under its CSP with nothing blocked${blocked.length ? `: ${blocked.join('; ')}` : ''}`);
    } finally { web.close(); fs.rmSync(site, { recursive: true, force: true }); }
} finally {
    await browser.close(); done();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
