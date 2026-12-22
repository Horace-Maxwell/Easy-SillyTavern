// Nothing the user wrote, or paid for, may be lost: undo, going on after a failed call, a full browser storage, a page left
// while the model works. In the standalone page, with the demo model. Usage: node test/kept-e2e.mjs [--headed]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const LLM = Number(process.env.LLM_PORT) || 8183; const PAGE = Number(process.env.PAGE_PORT) || 8783;
const SLOW = Number(process.env.SLOW) || 1; // on a busy computer: every wait this many times as long
const kids = [
    spawn(process.execPath, ['test/demo-llm.mjs', String(LLM)], { env: { ...process.env, MOCK_DELAY: '20' }, stdio: 'ignore' }),
    spawn(process.execPath, ['standalone/serve.mjs', '--port', String(PAGE), '--no-open'], { stdio: 'ignore' }),
];
const done = () => kids.forEach(k => k.kill());
process.on('exit', done);
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

const LORE = [
    { comment: 'Greymoor Station', keys: ['Greymoor', 'station'], content: 'Greymoor Station is the last stop before the border.' },
    { comment: 'Locker 14', keys: ['Locker 14'], content: 'Locker 14 holds a forged stamp.' },
    { comment: 'Teodor', keys: ['Teodor'], content: 'Teodor walked into the fog a year ago.' },
];
const answers = {
    'spark.idea': 'A night clerk at a lost-luggage office who reads people by what they leave behind.',
    'contract.player': 'A passenger off the night train.', 'character.looks': 'Mid-forties, grey wool coat.', 'voice.sample_lines': '"Manifest first."',
};
const card = {
    brief: 'Premise: a clerk and a case.', limitsOk: true, fixed: [], saved: null, lore: LORE,
    fields: {
        description: 'Maren Holt, mid-forties, is the night clerk at Greymoor Station. My own words stay here.', personality: 'Formal, dry.', scenario: '2:14 a.m. at the counter.',
        first_mes: '*The lamp buzzed.* "Manifest first," she said.', mes_example: '<START>\n{{user}}: Hello.\n{{char}}: "Name?"', note: 'She taps her pencil when she lies.',
    },
    from: { answers, brief: 'Premise: a clerk and a case.' },
};
const draft = (over = {}) => ({ kind: 'card', showCn: false, draft: { name: 'Maren Holt', answers: { ...answers }, ai: {}, chapter: 10, active: 'spark.idea', card: structuredClone(card), ...over } });

const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
const errors = [];
/** A fresh visitor with this draft and a connected model. */
async function visit(settings) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true }); const page = await context.newPage();
    page.setDefaultTimeout(20000 * SLOW); page.on('pageerror', e => errors.push(e.message));
    const conn = { preset: 'custom', url: `http://127.0.0.1:${LLM}/v1`, key: '', model: 'demo-model', ok: true };
    await context.addInitScript(([s, c]) => {
        if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
        if (s) localStorage.setItem('cardsmith.settings', s); localStorage.setItem('cardsmith.connection', c);
    }, [settings ? JSON.stringify(settings) : null, JSON.stringify(conn)]);
    for (let i = 0; i < 60 * SLOW; i++) { try { await page.goto(`http://127.0.0.1:${PAGE}/`); break; } catch { await page.waitForTimeout(250); } }
    await page.waitForSelector('.cs-root');
    const R = (s) => page.locator(`.cs-root ${s}`);
    return {
        page, R, close: () => context.close(),
        go: (n) => R(`.cs-progress [data-cact="goto"][data-n="${n}"]`).click(),
        idle: () => page.waitForFunction(() => !document.querySelector('.cs-root .cs-loading') && !document.querySelector('.cs-status .cs-spin'), null, { timeout: 60000 * SLOW }),
        saved: () => page.evaluate(() => JSON.parse(localStorage.getItem('cardsmith.settings'))),
    };
}
/** Every model call the page makes, by task; `fail` names the task that is answered with an error. */
async function calls(page) {
    const seen = []; const o = { seen, fail: '', wait: 0, busy: 0 };
    await page.route('**/api/chat', async r => {
        const task = r.request().postData()?.match(/TASK: (\w+)/)?.[1] ?? '?'; seen.push(task);
        if (o.wait) await new Promise(ok => setTimeout(ok, o.wait));
        if (o.busy) { o.busy--; return r.fulfill({ status: 429, contentType: 'application/json', body: '{"error":{"message":"Rate limit reached"}}' }); }
        if (task === o.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"message":"Something broke over here"}}' });
        return r.continue();
    });
    return o;
}

try {
    for (let i = 0; i < 60 * SLOW; i++) { try { await fetch(`http://127.0.0.1:${LLM}/v1/models`); break; } catch { await new Promise(ok => setTimeout(ok, 250)); } }

    { // ---- the first sentence ----
        const { page, R, close } = await visit();
        const mine = 'A beekeeper who has stopped speaking to people.'; const box = R('.cs-start textarea');
        await box.fill(mine); await R('[data-act="example"]').first().click();
        const swapped = await box.inputValue();
        await R('.cs-start [data-act="undo"]').click();
        check(swapped !== mine && await box.inputValue() === mine, 'an example takes the place of the user\'s sentence, and it can be brought back');
        await R('.cs-start [data-act="inspire"]').click(); await R('[data-act="use"]').first().click();
        const used = await box.inputValue(); await R('.cs-start [data-act="undo"]').click();
        check(used !== mine && await box.inputValue() === mine, 'an idea takes the place of the user\'s sentence, and it can be brought back');
        // The name follows the first sentence: suggested by the model with the answers, marked as such until the user types one.
        await page.click('.cs-start [data-act="fill-all"]'); await page.waitForSelector('.cs-root [data-act="begin"]');
        check((await R('.cs-name textarea').inputValue()).length > 2 && await R('.cs-name .cs-tag').count() === 1, 'the model gives an unnamed character a name, marked as its own');
        await R('.cs-name textarea').fill('Ines'); check(await R('.cs-name .cs-tag').count() === 0, 'a name typed by the user is theirs');
        await close();
    }

    { // ---- writing again, and undo ----
        const { page, R, go, idle, saved, close } = await visit(draft()); const c = await calls(page);
        await go(2);
        const field = (k) => R(`#cs-f-${k}`); const own = card.fields.description;
        c.fail = 'card_examples';
        await R('[data-cact="rewrite"]').click(); await page.waitForSelector('.cs-root .cs-notice'); await idle();
        check((await field('description').inputValue()) === own && /Something broke/.test(await R('.cs-notice').innerText()), 'a rewrite that fails halfway leaves the card as it was, and says why');
        const before = c.seen.length; c.fail = '';
        await R('.cs-callout [data-cact="write"]').click(); await idle();
        const again = c.seen.slice(before);
        check(again[0] === 'card_examples' && !again.includes('card_core') && !again.includes('card_opening'), `going on starts at the part that failed (${again.join(', ')})`);
        const now = await field('description').inputValue();
        check(now !== own && now.length > 50, 'then the new card is there');
        await R('.cs-undo [data-cact="undo"]').click();
        check(await field('description').inputValue() === own && await field('note').inputValue() === card.fields.note, 'undo brings the whole card before it back');
        await R('.cs-undo [data-cact="redo"]').click();
        check(await field('description').inputValue() === now, 'and undoing that brings the new one back');
        await R('.cs-undo [data-cact="undo"]').click();
        // One entry of the lorebook.
        if (!(await R('.cs-lore').count()) || !(await R('.cs-lore').first().isVisible())) await R('#cs-f-lore > summary').click();
        await R('.cs-lore').nth(1).hover(); await R('.cs-lore [data-cact="lore-del"]').nth(1).click();
        await R('#cs-l-0-content').fill('Typed after the entry was removed.');
        const gone = await R('.cs-lore-name').evaluateAll(els => els.map(e => e.value));
        await R('.cs-undo [data-cact="undo"]').click();
        const back = await R('.cs-lore-name').evaluateAll(els => els.map(e => e.value));
        check(gone.join() === 'Greymoor Station,Teodor' && back.join() === 'Greymoor Station,Locker 14,Teodor' && /Typed after/.test(await R('#cs-l-0-content').inputValue()), `a removed entry goes back to its place, and what was typed since stays (${back.join(', ')})`);
        await page.waitForTimeout(700);
        check((await saved()).draft.card.lore.length === 3, 'and that is what is saved');
        await close();
    }

    { // ---- the first writing fails: the parts are kept, also over a reload ----
        const { page, R, go, idle, close } = await visit(draft({ card: { brief: card.brief, limitsOk: true, fields: {}, lore: [], fixed: [], saved: null } })); const c = await calls(page);
        await go(1); c.fail = 'card_lore';
        await R('[data-cact="write"]').click(); await page.waitForSelector('.cs-root .cs-notice'); await idle();
        check(await R('.cs-build .cs-done').count() === 4 && /not finished/.test(await R('.cs-chapter h3').innerText()), 'a card that could not be finished shows the four parts that were');
        await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.cs-root .cs-build');
        const before = c.seen.length; c.fail = '';
        await R('.cs-foot [data-cact="write"]').click(); await page.waitForSelector('.cs-root #cs-f-description'); await idle();
        check(c.seen[before] === 'card_lore' && await R('#cs-f-mes_example').inputValue() !== '', `after a reload it goes on from there (${c.seen.slice(before).join(', ')})`);
        await close();
    }

    { // ---- another page while the model works ----
        const { page, R, go, idle, close } = await visit(draft()); const c = await calls(page); c.wait = 400;
        await go(2); await R('[data-cact="rewrite"]').click(); await page.waitForSelector('.cs-root .cs-build');
        await R('.cs-progress [data-act="chapter"][data-i="5"]').click();
        const box = R('.cs-q[data-key="character.looks"] textarea'); await box.fill('Tall, and never cold.'); await box.press('End');
        check(/Writing/.test(await R('.cs-status').innerText()), 'work goes on while a chapter is open, and the page says so');
        await page.waitForFunction(() => /Finished/.test(document.querySelector('.cs-root .cs-status').innerText), null, { timeout: 60000 * SLOW });
        await box.pressSequentially('!');
        check(await box.inputValue() === 'Tall, and never cold.!' && await page.evaluate(() => document.activeElement.id) === 'cs-character.looks', 'when it is done nothing is drawn over what is being typed');
        await R('.cs-status [data-cact="goto"]').click(); await idle();
        check(await R('#cs-p-card').count() === 1 && /Looks/.test(await R('#cs-stale').innerText()), 'the way to the card is offered, and there it says that an answer changed since');
        await R('#cs-stale [data-cact="stale-ok"]').click(); check(await R('#cs-stale').count() === 0, 'which can be left as it is');
        await close();
    }

    { // ---- no name ----
        const { page, R, go, close } = await visit(draft({ name: '' })); let downloads = 0; page.on('download', () => downloads++);
        await go(2); await R('[data-cact="save"]').click(); await page.waitForSelector('.cs-root #cs-name-now');
        check(downloads === 0 && /name first/.test(await R('.cs-notice').innerText()) && await page.evaluate(() => document.activeElement.id) === 'cs-name-now', 'a card without a name asks for one instead of being saved');
        await R('.cs-naming [data-act="names"]').click(); await R('.cs-naming [data-act="name-use"]').first().click();
        const name = await R('#cs-name-now').inputValue(); check(name.length > 2 && await R('.cs-name textarea').inputValue() === name, `names are suggested, and the one taken is on the card (${name})`);
        await R('#cs-name-now').fill('Ada'); await page.waitForTimeout(900);
        const [dl] = await Promise.all([page.waitForEvent('download'), R('.cs-foot [data-cact="save"]').click()]);
        check(dl.suggestedFilename() === 'Ada.png', `then it is saved under it (${dl.suggestedFilename()})`);
        await page.waitForFunction(() => /is downloaded/.test(document.querySelector('.cs-root .cs-chapter h3').innerText));
        // Changed since: the page says so instead of "is downloaded".
        await go(2); await R('#cs-f-note').fill('Changed.'); await go(4); await go(3);
        check(/changed/i.test(await R('.cs-chapter h3').innerText()) && /new version/.test(await R('.cs-foot [data-cact="save"]').innerText()), 'after an edit the file is no longer called up to date');
        await close();
    }

    { // ---- a full storage ----
        const { page, R, close } = await visit(draft({ chapter: 5 }));
        await page.evaluate(() => { const set = Storage.prototype.setItem; window.free = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function (k, v) { if (k === 'cardsmith.settings') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
        await R('.cs-q textarea').first().fill('Written while the storage is full.');
        await page.waitForFunction(() => /no room left/.test(document.querySelector('.cs-root .cs-status').innerText));
        check(await R('.cs-status.cs-error').count() === 1, 'when the browser has no room left, the user is told that the changes are not saved');
        await page.evaluate(() => window.free()); await R('.cs-q textarea').first().fill('Written after.'); await page.waitForTimeout(900);
        check(/Written after/.test(await page.evaluate(() => localStorage.getItem('cardsmith.settings'))), 'and with room again they are saved');
        await close();
    }

    { // ---- correcting the lorebook, a busy service, and a playtest nobody could judge ----
        const { page, R, go, idle, saved, close } = await visit(draft({ card: { ...structuredClone(card), lore: [{ ...LORE[0], keys: ['Greymoor', 'lamp'] }, ...LORE.slice(1)] } })); const c = await calls(page); await go(2);
        await page.waitForSelector('.cs-root [data-cact="fix"][data-f="lore"]'); c.busy = 1;
        await R('[data-cact="fix"][data-f="lore"]').focus(); await page.keyboard.press('Enter'); await page.waitForSelector('.cs-root .cs-loading');
        check(await page.evaluate(() => document.querySelectorAll('.cs-root .cs-loading').length === 1 && document.activeElement.matches('#cs-f-lore .cs-field-fix .cs-loading button')), 'a fix shows its progress where it was asked for, and the keyboard is on Stop');
        await idle(); await page.waitForTimeout(900);
        const lore = (await saved()).draft.card.lore;
        check(c.seen.filter(x => x === 'lore_fix').length === 2, 'a busy service is asked again without being told to');
        check(/by choice/.test(lore[0].content) && !lore[0].keys.includes('lamp') && JSON.stringify(lore.slice(1)) === JSON.stringify(LORE.slice(1)), 'only the lorebook entry with a problem is written again');
        await go(4); c.fail = 'judge'; await R('[data-cact="health"]').click(); await page.waitForSelector('.cs-root .cs-beside .cs-tx, .cs-root #cs-p-health .cs-callout', { timeout: 90000 * SLOW }); await idle();
        const said = await R('#cs-p-health').innerText();
        check(/gave no verdict on Everyday, Conflict/.test(said) && !/All clear/.test(said), 'scenes the model did not judge are named, and nothing is called clear');
        await close();
    }

    { // ---- the connection dialog ----
        const { page, R, close } = await visit();
        await page.click('#sa-conn-btn'); await page.waitForSelector('#sa-conn[open]');
        const b = await page.locator('#sa-conn').boundingBox();
        await page.mouse.click(b.x + 4, b.y + b.height / 2); check(await page.locator('#sa-conn').isVisible(), 'a press on the edge of the dialog leaves it open');
        await page.selectOption('#sa-preset', 'deepseek');
        let sent = 0; await page.route('**/api/chat', r => { sent++; return r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"Authentication Fails"}}' }); });
        await page.fill('#sa-key', ''); await page.click('#sa-test');
        check(sent === 0 && await page.evaluate(() => document.activeElement.id) === 'sa-key', 'without a key nothing is sent, and the box for it is ready');
        // A key goes to the service it was typed for and to no other, however the address changes.
        const key = () => page.inputValue('#sa-key'); const to = (v) => page.selectOption('#sa-preset', v);
        await page.fill('#sa-key', 'key-one'); await to('siliconflow'); const other = await key(); await page.fill('#sa-key', 'key-two');
        await to('deepseek'); const back = await key(); await to('siliconflow'); const again = await key(); await to('deepseek');
        await page.evaluate(() => { document.getElementById('sa-adv').open = true; });
        await page.fill('#sa-url', 'https://someone-else.example/v1'); await page.locator('#sa-url').blur(); const typed = await key();
        const kept = await page.evaluate(() => localStorage.getItem('cardsmith.connection')); await to('siliconflow'); await to('deepseek');
        check(other === '' && back === 'key-one' && again === 'key-two' && typed === '' && !/key-(one|two)/.test(kept), `another service does not get the key, and coming back finds it (${JSON.stringify([other, back, again, typed])})`);
        await page.fill('#sa-key', 'not-a-real-key'); await page.click('#sa-test');
        await page.waitForFunction(() => /did not accept this key/.test(document.getElementById('sa-msg').textContent));
        check(sent === 1, 'a refused key is said in plain words');
        // The key box goes when the address is on this computer; the button pressed next must not move away under the pointer.
        await page.unroute('**/api/chat'); await page.selectOption('#sa-preset', 'custom'); await page.fill('#sa-url', `http://127.0.0.1:${LLM}/v1`); await page.click('#sa-list');
        await page.waitForFunction(() => /model found|models/.test(document.getElementById('sa-msg').textContent)); check(!(await page.locator('#sa-key').isVisible()), 'a model on this computer needs no key, and the button beside the address works at the first press');
        await page.mouse.click(b.x - 40, b.y + 40); check(!(await page.locator('#sa-conn').isVisible()), 'a press beside the dialog closes it');
        await close();
    }
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
} catch (e) { check(false, `the run finished: ${e.stack || e.message}`); } finally { await browser.close(); done(); }
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
