// README screenshots and the demo recording, from a real SillyTavern and the demo model (test/demo-llm.mjs).
//
//   ST_DIR=/path/to/SillyTavern node test/shots.mjs
//
// Writes docs/1-story-bible.png ... docs/5-world.png and demo.webm; docs/demo.gif is made from it with
//   ffmpeg -ss 6 -i demo.webm -vf "setpts=PTS/2,fps=7,scale=860:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none" docs/demo.gif
// SillyTavern's data goes into a fresh temp folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ST_DIR = process.env.ST_DIR;
if (!ST_DIR) { console.error('Set ST_DIR to an installed SillyTavern.'); process.exit(2); }
const ST_PORT = 8160; const MOCK_PORT = 8161;
const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, '..');
const out = path.join(repo, 'docs');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cardsmith-shots-'));
const dataRoot = path.join(work, 'data');
const procs = [];
fs.mkdirSync(out, { recursive: true });

function start(cmd, args, opts, ready) {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(p);
    return new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error(`${cmd} did not start`)), 90000);
        const look = (d) => { if (String(d).includes(ready)) { clearTimeout(t); res(p); } };
        p.stdout.on('data', look); p.stderr.on('data', look);
        p.on('exit', (code) => rej(new Error(`${cmd} exited with ${code}`)));
    });
}

const ext = path.join(dataRoot, 'default-user', 'extensions', 'SillyTavern-Cardsmith');
fs.mkdirSync(ext, { recursive: true });
for (const f of fs.readFileSync(path.join(repo, 'files.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean)) fs.copyFileSync(path.join(repo, f), path.join(ext, f));

const W = 1280, H = 820;
let browser;
try {
    await start('node', [path.join(here, 'demo-llm.mjs'), String(MOCK_PORT)], { env: { ...process.env, MOCK_DELAY: process.env.MOCK_DELAY ?? '700' } }, 'demo model on');
    await start('node', ['server.js', '--port', String(ST_PORT), '--dataRoot', dataRoot, '--listen', 'false', '--browserLaunchEnabled', 'false'], { cwd: ST_DIR }, 'SillyTavern is listening');
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

    // Set up SillyTavern once, without recording: welcome dialog, model connection.
    const setup = await browser.newContext({ viewport: { width: W, height: H } });
    const sp = await setup.newPage();
    await openST(sp);
    await connect(sp);
    await sp.waitForTimeout(1500); // let the settings save
    await setup.close();

    // The recorded run.
    const ctxRec = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, recordVideo: { dir: work, size: { width: W, height: H } } });
    const page = await ctxRec.newPage();
    await openST(page);
    await connect(page);
    const R = (s) => page.locator(`.cs-root ${s}`);
    const idle = () => page.waitForFunction(() => !document.querySelector('.cs-root .cs-loading') && !document.getElementById('cardsmith_lock'), null, { timeout: 240000 });
    const shot = async (name, sel) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(out, name) }); console.log('saved', name, sel ?? ''); };
    const into = (sel, block = 'start') => page.evaluate(({ sel, block }) => document.querySelector(sel)?.scrollIntoView({ block }), { sel, block });

    await page.evaluate(() => window.toastr?.clear()); await page.waitForTimeout(600);
    await page.click('#extensionsMenuButton'); await page.waitForTimeout(300);
    await page.click('#cardsmith_open');
    await page.waitForSelector('.cs-root');
    await page.waitForTimeout(800);
    await R('[data-act="name"]').pressSequentially('Maren Holt', { delay: 40 });
    await R('textarea[data-act="answer"]').first().click();
    await R('textarea[data-act="answer"]').first().pressSequentially('A night-shift customs inspector at a fog-bound railway station checks bottled memories for smuggling.', { delay: 12 });
    await page.waitForTimeout(400);
    await R('[data-act="fill-all"]').click();
    await page.waitForFunction(() => /Filled \d+ answers/.test(document.querySelector('.cs-root .cs-status')?.innerText || ''), null, { timeout: 120000 });
    await page.waitForTimeout(600);
    const go = async (n) => { await R(`.cs-side [data-cact="goto"][data-n="${n}"]`).click(); await page.waitForTimeout(500); };
    // "Inspire me" on the idea.
    await R('[data-act="chapter"][data-i="0"]').click();
    await R('textarea[data-act="answer"]').first().click();
    await R('[data-act="inspire"]').click();
    await page.waitForSelector('.cs-root .cs-items li');
    await R('[data-act="hide-status"]').click();
    await shot('1-story-bible.png');

    // Card: brief, write (the opening is fixed automatically), check.
    await R('.cs-card-tab').click();
    await page.waitForTimeout(500);
    await R('[data-cact="brief"]').click(); await idle();
    await page.waitForTimeout(900);
    await R('[data-cact="limits-ok"]').click({ timeout: 1000 }).catch(() => {});
    await R('[data-cact="write"]').click(); await idle();
    await page.waitForTimeout(900);
    await shot('2-card-and-checks.png');

    // Save, then the health check.
    await go(3);
    await R('[data-cact="save"]').first().click(); await idle();
    await page.waitForTimeout(1200);
    await go(4);
    await R('[data-cact="health"]').click();
    await page.waitForSelector('#cardsmith_lock');
    await page.waitForTimeout(2500);
    await idle();
    await page.waitForTimeout(1000);
    await shot('3-health-check.png');

    // The transcripts: open them at the conflict scene.
    await page.evaluate(() => { document.querySelector('.cs-root [data-fold="tx"]').open = true; });
    await page.waitForTimeout(300);
    await into('#cs-tx-conflict', 'start');
    await shot('4-transcript.png');

    // Apply a fix, then see what it changed.
    await R('[data-cact="apply"]').first().click(); await idle();
    await page.waitForTimeout(2000);

    // A world, written as a lorebook.
    await R('[data-act="kind"][data-k="world"]').click();
    await R('[data-act="name"]').fill('Greymoor Line');
    await R('textarea[data-act="answer"]').first().fill('A railway where memories are drawn off, sealed in glass and taxed at the border.');
    await R('[data-act="fill-all"]').click();
    await page.waitForFunction(() => /Filled \d+ answers/.test(document.querySelector('.cs-root .cs-status')?.innerText || ''), null, { timeout: 120000 });
    await R('.cs-card-tab').click(); await page.waitForTimeout(400);
    await R('[data-cact="wwrite"], [data-cact="write"]').first().click(); await idle();
    await page.waitForTimeout(800);
    await R('[data-act="hide-status"]').click({ timeout: 800 }).catch(() => {});
    await shot('5-world.png');
    await page.waitForTimeout(1200);

    const video = page.video();
    await ctxRec.close();
    const webm = path.join(repo, 'demo.webm'); fs.copyFileSync(await video.path(), webm);
    console.log('saved demo.webm (make docs/demo.gif from it with ffmpeg, then delete it)');
} catch (e) {
    console.error(e); process.exitCode = 1;
} finally {
    await browser?.close();
    for (const p of procs) p.kill();
}

async function openST(page) {
    await page.goto(`http://127.0.0.1:${ST_PORT}/`);
    await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters !== undefined && document.querySelector('#cardsmith_open') && !document.getElementById('preloader'), null, { timeout: 60000 });
    const welcome = page.locator('dialog.popup[open] .popup-button-ok');
    await welcome.first().waitFor({ timeout: 4000 }).catch(() => {});
    if (await welcome.count()) { await welcome.first().click(); await page.waitForTimeout(500); }
}

async function connect(page) {
    await page.evaluate(({ port }) => {
        $('#main_api').val('openai').trigger('change');
        $('#chat_completion_source').val('custom').trigger('change');
        $('#custom_api_url_text').val(`http://127.0.0.1:${port}/v1`).trigger('input');
        $('#custom_model_id').val('demo-model').trigger('input');
        $('#api_button_openai').trigger('click');
    }, { port: MOCK_PORT });
    await page.waitForFunction(() => { const s = SillyTavern.getContext().onlineStatus; return s && s !== 'no_connection'; }, null, { timeout: 30000 });
}
