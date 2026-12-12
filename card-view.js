// Stage 2 screen: brief -> write the card -> check -> save into SillyTavern.
import { askJson } from './model.js';
import { briefPrompt, corePrompt, openingPrompt, examplesPrompt, lorePrompt, fixPrompt, readBrief, readCore, readOpening, readExamples, readLore, readFix, creatorNotes, loreEntries, hasCjk } from './card.js';
import { checkCard, maxParagraphs, tokensForParagraphs } from './checks.js';
import { saveCard, runPlaytest, updateSavedCard, updateSavedLore, entryTemplate } from './compat.js';
import { cardJson, characterBook, cardPng, downloadFile, fileName } from './export.js';
import { scriptsPrompt, readScripts, pickLoreEntry, codeFindings, judgePrompt, readJudge, judgeFindings, buildReport, langOf, playerName, keysPrompt, readKeys } from './playtest.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone); // running outside SillyTavern: saving downloads a PNG card file
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

export const FIELDS = [
    ['description', 'Description', 'Who {{char}} is. Always sent.', 10],
    ['personality', 'Personality', 'One line. Always sent.', 2],
    ['scenario', 'Scenario', 'Where the story opens. Always sent.', 4],
    ['first_mes', 'First message', 'The opening. Every reply copies its style.', 8],
    ['mes_example', 'Example dialogue', 'Shows the voice. Dropped first when the context is full.', 10],
    ['note', 'Character\'s note', 'Repeated near the end of every prompt to keep the voice from drifting.', 3],
];
const ALWAYS_SENT = ['description', 'personality', 'scenario', 'note'];
const AUTO_FIX = ['first_mes', 'description', 'mes_example'];

export class CardStep {
    constructor(bible) {
        this.b = bible;
        this.ctl = null;
        this.working = '';   // text of the running step, '' when idle
        this.workingStep = 0; // which of the 5 steps is running, so its spinner shows where the user is looking
        this.notice = '';
        this.open = {};      // which folded parts the user opened, kept across re-renders
        this.tokens = {};
    }
    get d() { return this.b.d; }
    get c() {
        this.d.card ??= { brief: '', limitsOk: false, fields: {}, lore: [], fixed: [], saved: null };
        return this.d.card;
    }
    save() { ctx().saveSettingsDebounced(); }

    // ---------- render ----------
    render(el) {
        this.el = el ?? this.el;
        if (!this.el._csToggle) { // <details> toggles don't bubble: listen in the capture phase, once
            this.el._csToggle = true;
            this.el.addEventListener('toggle', e => { const k = e.target.dataset?.fold; if (k) this.open[k] = e.target.open; }, true);
        }
        // Re-rendering replaces the text boxes; keep the cursor where the writer left it.
        const f = document.activeElement; const keep = f && this.el.contains(f) && f.id ? { id: f.id, s: f.selectionStart, e: f.selectionEnd, top: f.scrollTop } : null;
        this.paint();
        if (keep) {
            const n = document.getElementById(keep.id);
            if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); n.scrollTop = keep.top; } catch { /* not a text box */ } }
        }
    }

    paint() {
        const c = this.c; const a = this.d.answers;
        const aiLimits = this.d.ai['contract.content_limits'] && !c.limitsOk;
        const hasCard = Boolean(c.fields.description);
        const problems = hasCard ? this.problems() : [];
        const busy = Boolean(this.working);
        const empty = !Object.values(a).some(v => v?.trim());
        const errors = problems.filter(p => p.level === 'error').length;
        // The one step that needs the user next; everything before it is done.
        const next = !c.brief ? 1 : !hasCard ? 2 : !c.saved ? 4 : !c.health ? 5 : 0;
        const steps = [['Brief', c.brief ? 'done' : 'todo'], ['Card', hasCard ? 'done' : 'todo'],
            ['Check', !hasCard ? 'todo' : problems.length ? 'warn' : 'done'], [alone() ? 'Download' : 'Save', c.saved ? 'done' : 'todo'],
            ['Health check', c.health ? (c.health.report.cardProblems ? 'warn' : 'done') : 'todo']];
        const cur = (n) => (n === next ? 'cs-current' : '');
        const solo = alone(); const canTest = Boolean(c.saved) || solo;
        this.el.innerHTML = `
            <header class="cs-ch-head">
                <h3>Write the card <small class="cs-cn">出卡</small></h3>
                <p>Turns your Story Bible into a character card you can chat with. <span class="cs-dim">About 6 to 8 model calls.</span></p>
            </header>
            <ol class="cs-steps" aria-label="Steps">${steps.map(([name, st], i) => `<li class="cs-st-${st} ${i + 1 === next ? 'cs-st-next' : ''}">
                <button type="button" class="cs-st-btn" data-cact="goto" data-n="${i + 1}" ${i + 1 === next ? 'aria-current="step"' : ''}>
                <span class="cs-st-mark" aria-hidden="true">${st === 'done' ? '✓' : st === 'warn' ? '!' : i + 1}</span>${name}<span class="cs-sr">${st === 'done' ? ', done' : st === 'warn' ? ', needs a look' : i + 1 === next ? ', next' : ''}</span></button></li>`).join('')}</ol>
            ${empty ? '<p class="cs-error">The Story Bible is empty. Answer at least the first chapter, or use "Fill every blank".</p>' : ''}

            ${hasCard ? `<details class="cs-step cs-fold" id="cs-step-1" data-fold="brief" ${this.open.brief ? 'open' : ''}>
                <summary><h4>1. Brief</h4> <span class="cs-dim">done. Open it to read or change the plan</span></summary>` : `<section class="cs-step ${cur(1)}" id="cs-step-1">
                <h4>1. Brief</h4>`}
                <p class="cs-dim">A short plan the writer follows. Read it and change anything that is wrong before writing the card.</p>
                ${aiLimits ? `<div class="cs-callout">
                    <b>Check your content limits.</b> The model filled these in for you, and they are your call:
                    <blockquote>${esc(a['contract.content_limits'])}</blockquote>
                    <button class="menu_button" data-cact="limits-ok">Keep these</button>
                    <button class="menu_button" data-cact="limits-edit">Change them</button>
                </div>` : ''}
                ${c.brief ? `<textarea class="text_pole cs-brief" rows="9" data-cfield="brief" aria-label="Brief">${esc(c.brief)}</textarea>` : ''}
                <div class="cs-row">
                    <button class="menu_button ${c.brief ? '' : 'cs-primary'}" data-cact="brief" ${busy || empty ? 'disabled' : ''}>${c.brief ? 'Redraft the brief' : 'Draft the brief'}</button>
                </div>
                ${this.loadingHtml(1)}
            ${hasCard ? '</details>' : '</section>'}

            <section class="cs-step ${cur(2)}" id="cs-step-2">
                <h4>2. Card</h4>
                <div class="cs-row">
                    <button class="menu_button ${c.brief && !hasCard ? 'cs-primary' : ''}" data-cact="write" ${busy || !c.brief || aiLimits ? 'disabled' : ''}
                        title="${aiLimits ? 'Confirm the content limits first' : ''}">${hasCard ? 'Write it again' : 'Write the card'}</button>
                    ${!c.brief ? '<span class="cs-dim">Draft the brief first.</span>' : aiLimits ? '<span class="cs-dim">Confirm the content limits first.</span>' : ''}
                </div>
                ${this.loadingHtml(2)}
                ${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}
                ${hasCard ? this.fieldsHtml(problems) : ''}
            </section>

            ${hasCard ? `<section class="cs-step ${errors ? 'cs-current' : ''}" id="cs-step-3">
                <h4>3. Check</h4>
                ${problems.length ? `<ul class="cs-problems">${problems.map(p => `<li class="cs-${p.level}"><b>${p.level === 'error' ? 'Fix' : 'Look'}</b> ${esc(labelOf(p.field))}: ${esc(p.text)}</li>`).join('')}</ul>`
                    : '<p class="cs-good">No problems found by the checks.</p>'}
                <p class="cs-dim">These checks are rules in code. They catch format mistakes, not whether the story is good; that is what the health check in step 5 is for.</p>
            </section>

            <section class="cs-step ${cur(4)}" id="cs-step-4">
                <h4>4. ${solo ? 'Download' : 'Save'}</h4>
                ${this.lengthTip()}
                ${solo ? (c.saved ? `<p class="cs-good">Downloaded <b>${esc(c.saved.file)}</b>, with the lorebook <b>${esc(c.saved.book)}</b> inside it.</p>
                    <p class="cs-dim">In SillyTavern, open the character list, press <i>Import character from file</i> and choose this PNG. The first time you open the character, SillyTavern asks whether to import its lorebook: say Yes. Changed something here? Download it again.</p>
                    <div class="cs-row"><button class="menu_button" data-cact="save" ${busy ? 'disabled' : ''}>Download again</button></div>`
                : `<p class="cs-dim">A PNG character card with its lorebook inside, ready to import into SillyTavern or any app that reads character cards.</p>
                    <div class="cs-row"><button class="menu_button cs-primary" data-cact="save" ${busy ? 'disabled' : ''}>Download the card (PNG)</button>
                    ${problems.some(p => p.level === 'error') ? '<span class="cs-dim">There are still problems marked "Fix". You can download anyway.</span>' : ''}</div>`)
                : c.saved ? `<p class="cs-good">Saved as <b>${esc(c.saved.name)}</b>, with the lorebook <b>${esc(c.saved.book)}</b> attached.</p>
                    <p class="cs-dim">To give the character a picture, open it in SillyTavern's character list and click its avatar.</p>
                    <div class="cs-row"><button class="menu_button cs-primary" data-cact="open">Open the chat</button>
                    <button class="menu_button" data-cact="png" ${busy ? 'disabled' : ''} title="A PNG character card with the lorebook inside, to share or keep">Download as PNG</button>
                    <button class="menu_button" data-cact="save" ${busy ? 'disabled' : ''}>Save another copy</button></div>`
                : `<div class="cs-row"><button class="menu_button cs-primary" data-cact="save" ${busy ? 'disabled' : ''}>Save to SillyTavern</button>
                    ${problems.some(p => p.level === 'error') ? '<span class="cs-dim">There are still problems marked "Fix". You can save anyway.</span>' : ''}</div>`}
                ${this.loadingHtml(4)}
            </section>

            <section class="cs-step ${cur(5)}" id="cs-step-5">
                <h4>5. Health check <small class="cs-cn">试玩体检</small></h4>
                <p class="cs-dim">${solo ? 'Cardsmith plays four short scenes with the card, using the model you connected, then checks the replies. About 20 model calls, one to three minutes. In SillyTavern your own preset can change how the card behaves; the extension version tests with that.'
                    : 'Cardsmith plays four short scenes with the saved card in temporary chats, using your own model and preset, then checks the replies. About 20 model calls, one to three minutes. Your chats, persona and lorebooks are put back afterwards.'}</p>
                <div class="cs-row"><button class="menu_button ${canTest && !c.health ? 'cs-primary' : ''}" data-cact="health" ${busy || !canTest ? 'disabled' : ''}>${c.health ? 'Run the playtest again' : 'Run the playtest'}</button>
                    ${!canTest ? '<span class="cs-dim">Save the card first.</span>' : ''}</div>
                ${this.loadingHtml(5)}
                ${c.health ? this.reportHtml() : ''}
            </section>` : ''}`;
        if (hasCard) this.countTokens();
    }

    reportHtml() {
        const h = this.c.health; const r = h.report;
        const fails = r.items.filter(f => !f.ok);
        const card = fails.filter(f => !f.advisory && f.cause === 'card');
        const outside = fails.filter(f => !f.advisory && f.cause !== 'card');
        const notes = fails.filter(f => f.advisory);
        const passed = r.items.filter(f => f.ok);
        const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
        // One line a beginner can read at a glance: what to fix, where, and how much passed.
        const summary = !fails.length
            ? '<p class="cs-sum cs-good" role="status"><b>✓ All clear.</b> No problems showed up in these 4 scenes. Models vary from run to run, so a rerun can turn up something new.</p>'
            : `<p class="cs-sum" role="status">${[card.length ? `<b class="cs-n-fail">${plural(card.length, 'problem')} in the card</b>` : '',
                outside.length ? `<b class="cs-n-out">${outside.length} from the model or settings</b>` : '',
                `<span class="cs-good">${passed.length} passed</span>`, notes.length ? `<span class="cs-dim">${plural(notes.length, 'note')}</span>` : ''].filter(Boolean).join(' · ')}</p>`;
        const where = (f) => f.script ? `<button type="button" class="cs-link" data-cact="tx" data-t="${slug(f.script)}${f.turn ? `-${f.turn}` : ''}">${esc(f.script)}${f.turn ? `, turn ${f.turn}` : ''}</button>` : '';
        const item = (f) => `<li class="${f.advisory ? 'cs-adv' : f.cause === 'card' ? 'cs-fail' : 'cs-out'}">
                <b>${esc(f.title)}</b>${f.advisory ? '' : `<span class="cs-cause">${f.cause === 'card' ? 'card' : f.cause === 'settings' ? 'settings' : 'model or preset'}</span>`}
                ${f.quote ? `<q>${esc(f.quote.slice(0, 220))}</q>` : ''}
                <div class="cs-dim">${where(f)}${f.script && f.extra ? ' · ' : ''}${esc(f.extra || '')}</div><div>${esc(f.fix)}</div>
                ${!f.advisory && f.cause === 'card' && f.fields?.length && !f.applied && (this.c.saved || alone()) ? `<div class="cs-row"><button class="menu_button cs-primary" data-cact="apply" data-id="${f.id}" ${this.working ? 'disabled' : ''}>Apply a fix to ${esc(f.fields.map(x => x === 'lore_keys' ? `the keywords of "${f.extra}"` : labelOf(x).toLowerCase()).join(' and '))}</button></div>` : ''}
                ${f.applied ? `<div class="cs-good">${alone() ? 'Fix applied. Download the card again to keep it.' : 'Fix applied to the saved card.'} ${f.extra2 ? esc(f.extra2) + ' ' : ''}Run the playtest again to check it.</div>` : ''}
            </li>`;
        const group = (title, help, list) => list.length ? `<h5 class="cs-group">${title} <span class="cs-dim">${help}</span></h5><ul class="cs-report">${list.map(item).join('')}</ul>` : '';
        return `${summary}
            ${group('Fix in your card', 'These come from the card itself.', card)}
            ${group('Outside the card', 'Check your model, preset or SillyTavern settings; rewriting the card won\'t help.', outside)}
            ${group('Notes for reference', 'Worth a look, not necessarily a problem.', notes)}
            ${passed.length ? `<details class="cs-passed" data-fold="passed" ${this.open.passed ? 'open' : ''}><summary><span class="cs-good">✓ ${passed.length} checks passed</span> <span class="cs-dim">${passed.slice(0, 3).map(f => esc(f.title)).join(' · ')}${passed.length > 3 ? ' …' : ''}</span></summary>
                <ul class="cs-report">${passed.map(f => `<li class="cs-pass"><b>✓ ${esc(f.title)}</b></li>`).join('')}</ul></details>` : ''}
            <p class="cs-dim">Your model reads the transcripts and answers each check; treat it as a second opinion, not a score. A clean playtest shows how the card behaves with your current model and preset.</p>
            <details data-fold="tx" ${this.open.tx ? 'open' : ''}><summary>Show the playtest transcripts</summary>${h.transcripts.map(t => `<section id="cs-tx-${slug(t.title)}"><h5>${esc(t.title)}</h5><div class="cs-transcript">${t.turns.map((x, i) => `<span class="cs-turn" id="cs-tx-${slug(t.title)}-${i + 1}">Turn ${i + 1}</span>\nYou: ${esc(x.user)}\n${esc(this.d.name)}: ${esc(x.reply)}${x.fired.length ? `\n<span class="cs-fired">[lorebook: ${esc(x.fired.join(', '))}]</span>` : ''}`).join('\n\n')}</div></section>`).join('')}</details>`;
    }

    /** Spinner, what is happening, seconds so far, and Stop: shown inside the step that is running. */
    loadingHtml(n) {
        if (!this.working || this.workingStep !== n) return '';
        const s = Math.round((Date.now() - this.startedAt) / 1000);
        return `<div class="cs-loading" role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${esc(this.working)}</span> <span class="cs-elapsed cs-dim">${s}s</span> <button class="cs-link" data-cact="stop">Stop</button></div>`;
    }

    health() {
        return this.run('Playtest', async (signal, step) => {
            const c = this.c;
            const entry = pickLoreEntry(c.lore, c.fields.first_mes);
            const lang = langOf(`${c.fields.description} ${c.fields.first_mes}`); const name = playerName(lang);
            // Test what is on screen: edits made after saving go into the saved card first.
            step('updating the saved card with your edits…');
            if (c.saved && !alone()) {
                await updateSavedCard(c.saved.avatar, c.fields);
                await updateSavedLore(c.saved.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
            }
            step('writing the test lines…');
            const scripts = await askJson(ctx(), scriptsPrompt({ brief: c.brief, fields: c.fields, entry, lang }), raw => readScripts(raw, entry, lang), signal);
            const transcripts = await runPlaytest({ avatar: c.saved?.avatar, scripts, signal, personaName: name, onProgress: step, onStop: () => this.ctl.abort(), card: { name: this.d.name, fields: c.fields, lore: c.lore } });
            if (signal.aborted) throw new Error('Stopped.'); // a half-run playtest must not replace the last report
            const findings = codeFindings(transcripts, this.d.answers, { name, charName: this.d.name?.trim() || '', cardText: `${c.fields.description}\n${c.fields.note}` });
            for (const [i, t] of transcripts.entries()) {
                if (signal.aborted) break;
                step(`checking the replies (${i + 1} of ${transcripts.length})…`);
                try {
                    const j = await askJson(ctx(), judgePrompt({ transcript: t, brief: c.brief, examples: c.fields.mes_example, note: c.fields.note, description: c.fields.description, personality: c.fields.personality }), raw => readJudge(raw, t), signal);
                    findings.push(...judgeFindings(t, j));
                } catch (e) { if (signal.aborted) throw e; console.warn('[Cardsmith] judge', e); }
            }
            if (signal.aborted) throw new Error('Stopped.');
            c.health = { at: Date.now(), report: buildReport(findings), transcripts };
        }, 5);
    }

    applyFix(id) {
        const f = this.c.health?.report.items.find(x => x.id === id);
        if (!f?.fields?.length) return;
        const problem = `${f.fix}${f.quote ? ` Example from the playtest: "${f.quote.slice(0, 200)}"` : ''}`;
        return this.run('Fixing', async (signal, step) => {
            const c = this.c; const base = { answers: this.d.answers, name: this.d.name, brief: c.brief };
            for (const field of f.fields) {
                if (field === 'lore_keys') {
                    // Only the entry that did not fire: new keywords, everything else in the lorebook stays as it is.
                    const e = c.lore.find(x => x.comment === f.extra);
                    if (!e) throw new Error('That lorebook entry is no longer in the card.');
                    step(`keywords for "${e.comment}"…`);
                    const others = c.lore.filter(x => x !== e).flatMap(x => x.keys);
                    let got = await askJson(ctx(), keysPrompt({ entry: e, question: f.quote, others }), readKeys, signal);
                    if (got.keys.length < 2) { // too many everyday words: ask once more, naming them
                        const again = await askJson(ctx(), keysPrompt({ entry: e, question: f.quote, others, rejected: got.rejected }), readKeys, signal);
                        got = { keys: [...new Set([...got.keys, ...again.keys])] };
                    }
                    // No word a player would type is specific to it: it is a core idea, so send it every time.
                    if (!got.keys.length) { e.constant = true; f.extra2 = 'No specific keyword exists for this entry, so it is now always on (it is sent with every message).'; } else e.keys = got.keys;
                    await updateSavedLore(c.saved?.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
                } else {
                    step(`${labelOf(field).toLowerCase()}…`);
                    c.fields[field] = await askJson(ctx(), fixPrompt({ ...base, field, text: c.fields[field], problems: [problem] }), readFix, signal);
                    await updateSavedCard(c.saved?.avatar, { [field]: c.fields[field] });
                }
            }
            f.applied = true;
        }, 5);
    }

    /** The Contract's reply length vs the user's response length setting; cut-off replies look like a broken card. */
    lengthTip() {
        const c = ctx(); const paras = maxParagraphs(this.d.answers['contract.narration']);
        if (!paras || c.mainApi !== 'openai') return '';
        const have = Number(c.chatCompletionSettings.openai_max_tokens) || 0; const need = tokensForParagraphs(paras);
        if (have >= need) return '';
        return `<div class="cs-callout"><b>Replies may get cut off.</b> Your Contract asks for up to ${paras} paragraphs, which needs about ${need} tokens, but SillyTavern is set to stop replies at ${have}.
            To fix it: open the sliders icon (AI Response Configuration) at the top and raise <i>Max Response Length (tokens)</i> to ${Math.ceil(need / 100) * 100} or more.</div>`;
    }

    fieldsHtml(problems) {
        const c = this.c;
        const byField = (f) => problems.filter(p => p.field === f);
        const total = ALWAYS_SENT.reduce((s, k) => s + (this.tokens[k] ?? 0), 0);
        return `
            <p class="cs-dim">Always sent with every message: <b class="cs-tok-total">${total || '…'}</b> tokens (rough estimate).</p>
            ${c.fixed.length ? `<p class="cs-notice">Fixed automatically after the checks: ${c.fixed.map(esc).join(', ')}.</p>` : ''}
            ${FIELDS.map(([k, label, help, rows]) => {
                const probs = byField(k);
                return `<div class="cs-field ${probs.some(p => p.level === 'error') ? 'cs-has-error' : ''}">
                    <label for="cs-f-${k}"><b>${label}</b> <span class="cs-dim">${help}</span> <span class="cs-tok" data-tok="${k}">${this.tokens[k] ?? ''}${this.tokens[k] != null ? ' tokens' : ''}</span></label>
                    <textarea id="cs-f-${k}" class="text_pole" rows="${rows}" data-cfield="${k}">${esc(c.fields[k] ?? '')}</textarea>
                    ${probs.length ? `<div class="cs-row"><span class="cs-dim">${probs.length} problem${probs.length > 1 ? 's' : ''} below.</span> <button class="menu_button" data-cact="fix" data-f="${k}" ${this.working ? 'disabled' : ''}>Fix with AI</button></div>` : ''}
                </div>`;
            }).join('')}
            <details class="cs-field cs-fold" data-fold="lore" ${this.open.lore || byField('lore').length ? 'open' : ''}>
                <summary><b>Lorebook</b> <span class="cs-dim">${c.lore.length} ${c.lore.length === 1 ? 'entry' : 'entries'}. Facts that are only sent when one of their keywords comes up in the chat.</span></summary>
                ${c.lore.map((e, i) => `<div class="cs-lore">
                    <input class="text_pole" id="cs-l-${i}-comment" data-lore="${i}" data-part="comment" value="${esc(e.comment)}" aria-label="Entry title">
                    <input class="text_pole" id="cs-l-${i}-keys" data-lore="${i}" data-part="keys" value="${esc(e.keys.join(', '))}" aria-label="Keywords, separated by commas" title="Keywords, separated by commas">
                    <textarea class="text_pole" rows="2" id="cs-l-${i}-content" data-lore="${i}" data-part="content" aria-label="Entry text">${esc(e.content)}</textarea>
                    <button class="cs-link" data-cact="lore-del" data-i="${i}">Remove</button>
                </div>`).join('')}
                <div class="cs-row"><button class="menu_button" data-cact="lore-add">Add an entry</button>
                ${byField('lore').length ? `<button class="menu_button" data-cact="fix" data-f="lore" ${this.working ? 'disabled' : ''}>Fix with AI</button> <span class="cs-dim">${byField('lore').length} problem${byField('lore').length > 1 ? 's' : ''} below.</span>` : ''}</div>
            </details>`;
    }

    problems() {
        const c = this.c;
        const total = ALWAYS_SENT.every(k => this.tokens[k] != null) ? ALWAYS_SENT.reduce((s, k) => s + this.tokens[k], 0) : null;
        return checkCard({ fields: c.fields, lore: c.lore, answers: this.d.answers, tokens: total });
    }

    async countTokens() {
        const c = this.c; let changed = false;
        for (const [k] of FIELDS) {
            const v = c.fields[k] ?? '';
            if (this._tokFor?.[k] === v) continue;
            try { this.tokens[k] = await ctx().getTokenCountAsync(v); } catch { this.tokens[k] = Math.ceil(v.length / 4); }
            (this._tokFor ??= {})[k] = v; changed = true;
        }
        if (changed) this.render();
    }

    // ---------- model steps ----------
    async run(label, fn, stepNo = 2) {
        if (this.working) return;
        this.ctl = new AbortController();
        this.notice = ''; this.workingStep = stepNo; this.startedAt = Date.now();
        // Model calls can take a minute without streaming: count the seconds so it never looks frozen.
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        try { await fn(this.ctl.signal, (t) => { this.working = `${label}: ${t}`; this.render(); }); }
        catch (e) { this.notice = `<span class="cs-error">${esc(this.ctl.signal.aborted ? 'Stopped.' : `Could not finish: ${e.message || e}`)}</span>`; }
        finally {
            clearInterval(tick); this.working = ''; this.save(); this.render();
            // Bring the result into view: the step that just finished, or the next one.
            const next = this.el?.querySelector('.cs-current, .cs-notice');
            if (next && stepNo !== 5) next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }

    draftBrief() {
        return this.run('Brief', async (signal, step) => {
            step('drafting…');
            this.c.brief = await askJson(ctx(), briefPrompt({ answers: this.d.answers, name: this.d.name }), readBrief, signal);
        }, 1);
    }

    write() {
        return this.run('Writing', async (signal, step) => {
            const base = { answers: this.d.answers, name: this.d.name, brief: this.c.brief };
            const c = this.c; c.saved = null; c.fixed = []; c.health = null;
            step('description, personality, scenario, note (1 of 4)…');
            const core = await askJson(ctx(), corePrompt(base), readCore, signal);
            c.fields = { ...core }; this.save();
            step('first message (2 of 4)…');
            c.fields.first_mes = await askJson(ctx(), openingPrompt({ ...base, core }), readOpening, signal);
            step('example dialogue (3 of 4)…');
            c.fields.mes_example = await askJson(ctx(), examplesPrompt({ ...base, core }), readExamples, signal);
            step('lorebook (4 of 4)…');
            c.lore = await askJson(ctx(), lorePrompt(base), readLore, signal);
            this.save();
            // One automatic repair pass for hard errors, so a beginner gets a clean card without knowing the rules.
            await this.countTokens();
            for (const f of AUTO_FIX) {
                const errs = this.problems().filter(p => p.field === f && p.level === 'error');
                if (!errs.length) continue;
                step(`fixing the ${labelOf(f).toLowerCase()}…`);
                c.fields[f] = await askJson(ctx(), fixPrompt({ ...base, field: f, text: c.fields[f], problems: errs.map(p => p.text) }), readFix, signal);
                c.fixed.push(labelOf(f).toLowerCase());
            }
        });
    }

    fix(field) {
        const probs = this.problems().filter(p => p.field === field);
        if (!probs.length) return;
        return this.run('Fixing', async (signal, step) => {
            step(`${labelOf(field).toLowerCase()}…`);
            if (field === 'lore') {
                this.c.lore = await askJson(ctx(), lorePrompt({ answers: this.d.answers, name: this.d.name, brief: this.c.brief, problems: probs.map(p => p.text) }), readLore, signal);
                return;
            }
            this.c.fields[field] = await askJson(ctx(), fixPrompt({ answers: this.d.answers, name: this.d.name, brief: this.c.brief, field, text: this.c.fields[field], problems: probs.map(p => p.text) }), readFix, signal);
        });
    }

    saveToTavern() {
        return this.run('Saving', async (_signal, step) => {
            step(alone() ? 'making the PNG file…' : 'creating the lorebook and the character…');
            const c = this.c; const a = this.d.answers;
            const cjk = hasCjk(Object.values(a).join(' '));
            const res = await saveCard({
                name: this.d.name?.trim() || 'Unnamed character',
                fields: c.fields,
                creatorNotes: creatorNotes(a),
                lore: (template) => loreEntries(c.lore, template, { cjk }),
                cardsmith: { version: 1, answers: a, brief: c.brief },
            });
            c.saved = res;
            this.notice = '';
        }, 4);
    }

    /** The card as a PNG file, the way SillyTavern exports characters, with the lorebook inside. */
    downloadPng() {
        return this.run('Downloading', async () => {
            const c = this.c; const a = this.d.answers; const name = this.d.name?.trim() || 'Unnamed character';
            const book = characterBook(c.saved?.book || `${name} (Cardsmith)`, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(a).join(' ')) }));
            const card = cardJson({ name, fields: c.fields, creatorNotes: creatorNotes(a), book, cardsmith: { version: 1, answers: a, brief: c.brief } });
            downloadFile(await cardPng(name, card), fileName(name, 'png'), 'image/png');
        }, 4);
    }

    // ---------- events ----------
    onClick(btn) {
        const act = btn.dataset.cact; const c = this.c;
        if (act === 'brief') this.draftBrief();
        else if (act === 'write') this.write();
        else if (act === 'fix') this.fix(btn.dataset.f);
        else if (act === 'save') this.saveToTavern();
        else if (act === 'png') this.downloadPng();
        else if (act === 'health') this.health();
        else if (act === 'apply') this.applyFix(btn.dataset.id);
        else if (act === 'stop') this.ctl?.abort();
        else if (act === 'limits-ok') { c.limitsOk = true; this.save(); this.render(); }
        else if (act === 'limits-edit') { this.b.goTo(1, 'contract.content_limits'); }
        else if (act === 'lore-add') { c.lore.push({ comment: 'New entry', keys: [], content: '' }); this.save(); this.render(); }
        else if (act === 'lore-del') { c.lore.splice(Number(btn.dataset.i), 1); this.save(); this.render(); }
        else if (act === 'open') this.run('Opening', async () => {
            await updateSavedCard(c.saved.avatar, c.fields); // edits made after saving
            await updateSavedLore(c.saved.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
            await ctx().getCharacters?.();
            const i = ctx().characters.findIndex(ch => ch.avatar === c.saved.avatar);
            if (i >= 0) { await ctx().selectCharacterById(i); document.querySelector('dialog.popup[open] .popup-button-close')?.click(); }
        }, 4);
        else if (act === 'goto') this.el.querySelector(`#cs-step-${btn.dataset.n}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        else if (act === 'tx') {
            const d = this.el.querySelector('[data-fold="tx"]'); if (d) { d.open = true; this.open.tx = true; }
            (this.el.querySelector(`#cs-tx-${CSS.escape(btn.dataset.t)}`) ?? this.el.querySelector(`#cs-tx-${CSS.escape(btn.dataset.t.replace(/-\d+$/, ''))}`))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
    }

    onInput(t) {
        const c = this.c;
        if (t.dataset.cfield === 'brief') c.brief = t.value;
        else if (t.dataset.cfield) c.fields[t.dataset.cfield] = t.value;
        else if (t.dataset.lore != null) {
            const e = c.lore[Number(t.dataset.lore)];
            if (t.dataset.part === 'keys') e.keys = t.value.split(',').map(s => s.trim()).filter(Boolean);
            else e[t.dataset.part] = t.value;
        }
        this.save();
    }

    /** Re-run the checks after typing stops, without re-rendering the field being typed in. */
    onIdle() {
        if (this.c.fields.description) this.render();
    }
}

function labelOf(field) {
    if (field === 'lore') return 'Lorebook';
    if (field === 'tokens') return 'Size';
    return FIELDS.find(f => f[0] === field)?.[1] ?? field;
}
