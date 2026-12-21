// After the questions: the brief, the card with its checks beside it, saving, and the health check. One page each.
import { askJson } from './model.js';
import { briefPrompt, corePrompt, openingPrompt, examplesPrompt, lorePrompt, fixPrompt, readBrief, readCore, readOpening, readExamples, readLore, readFix, creatorNotes, loreEntries, hasCjk } from './card.js';
import { checkCard, maxParagraphs, tokensForParagraphs } from './checks.js';
import { saveCard, runPlaytest, updateSavedCard, updateSavedLore, entryTemplate } from './compat.js';
import { cardJson, characterBook, cardPng, downloadFile, fileName } from './export.js';
import { Step, esc, reveal, entryHtml, readKeywords } from './ui.js';
import { t, tOr, isZh, list } from './i18n.js';
import { scriptsPrompt, readScripts, pickLoreEntry, codeFindings, judgePrompt, readJudge, judgeFindings, buildReport, langOf, playerName, keysPrompt, readKeys } from './playtest.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone); // running outside SillyTavern: saving downloads a PNG card file
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-');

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

const [BRIEF, CARD, SAVE, HEALTH] = [1, 2, 3, 4];

export class CardStep extends Step {
    constructor(bible) { super(bible); this.open = {}; this.tokens = {}; }
    fresh() { this.warn = null; this.tokens = {}; this._tokFor = {}; }
    get c() {
        this.d.card ??= { brief: '', limitsOk: false, fields: {}, lore: [], fixed: [], saved: null };
        return this.d.card;
    }
    get has() { return Boolean(this.c.fields.description); }

    pages() {
        const c = this.d.card; const has = Boolean(c?.fields.description); const off = has ? '' : 'off';
        if (has) this.warn ??= this.problems().length;
        return [
            { n: BRIEF, name: t('step.brief'), state: c?.brief ? 'done' : 'todo' },
            { n: CARD, name: t('step.card'), state: off || (this.warn ? 'warn' : 'done'), badge: this.warn },
            { n: SAVE, name: t(alone() ? 'step.download' : 'step.save'), state: off || (c.saved ? 'done' : 'todo') },
            { n: HEALTH, name: t('step.health'), state: off || (c.health ? (c.health.report.cardProblems ? 'warn' : 'done') : 'todo'), badge: c?.health?.report.cardProblems },
        ];
    }
    home() { const c = this.c; return !this.has ? BRIEF : !c.saved ? CARD : c.health ? HEALTH : SAVE; }
    /** After writing failed there is no card to show: back to the brief, where the button is. */
    settle() { if (!this.has && this.page === CARD) this.page = BRIEF; }

    render(el) {
        const box = el ?? this.el;
        if (box && !box._csToggle) { // <details> toggles don't bubble: listen in the capture phase, once
            box._csToggle = true;
            box.addEventListener('toggle', e => { const k = e.target.dataset?.fold; if (k) this.open[k] = e.target.open; }, true);
        }
        super.render(el);
    }
    after() { if (this.has) this.countTokens(); }

    view() {
        const problems = this.has ? this.problems() : []; this.warn = this.has ? problems.length : null;
        return { [BRIEF]: () => this.briefView(), [CARD]: () => this.cardView(problems), [SAVE]: () => this.saveView(problems), [HEALTH]: () => this.healthView() }[this.page]();
    }

    briefView() {
        const c = this.c; const a = this.d.answers; const busy = Boolean(this.working);
        const aiLimits = this.d.ai['contract.content_limits'] && !c.limitsOk;
        const empty = !Object.values(a).some(v => v?.trim());
        const plan = [['step.brief', 'cs.plan.brief'], ['step.card', 'cs.plan.card'], [alone() ? 'step.download' : 'step.save', alone() ? 'cs.plan.download' : 'cs.plan.save'], ['step.health', 'cs.plan.health']];
        return {
            id: 'cs-p-brief', title: t('step.brief'), intro: t('cs.briefHelp'),
            body: `${this.noticeHtml()}${empty ? `<p class="cs-callout">${t('cs.empty')}</p>` : ''}
                ${aiLimits ? `<div class="cs-callout">
                    ${t('cs.limits')}
                    <blockquote>${esc(a['contract.content_limits'])}</blockquote>
                    <div class="cs-row">${this.btn('limits-ok', t('cs.limitsOk'), { primary: Boolean(c.brief) })}${this.btn('limits-edit', t('cs.limitsEdit'))}</div>
                </div>` : ''}
                ${this.loadingHtml(BRIEF)}
                ${c.brief ? `<textarea id="cs-brief" class="text_pole cs-brief" data-cfield="brief" aria-label="${t('step.brief')}">${esc(c.brief)}</textarea>`
                    : `<h4>${t('cs.plan')}</h4><ol class="cs-plan">${plan.map(([k, v]) => `<li><b>${t(k)}</b> ${t(v)}</li>`).join('')}</ol>`}`,
            left: c.brief ? this.btn('brief', t('cs.redraft'), { off: busy || empty }) : `<span class="cs-dim">${t('cs.calls')}</span>`,
            right: !c.brief ? this.btn('brief', t('cs.draft'), { primary: true, off: busy || empty })
                : `${aiLimits ? `<span class="cs-dim">${t('cs.limitsFirst')}</span>` : ''}${this.btn('write', t(this.has ? 'cs.again' : 'card.write'), { primary: !this.has, off: busy || aiLimits })}${this.has ? this.next(CARD) : ''}`,
        };
    }

    cardView(problems) {
        const c = this.c; const busy = Boolean(this.working); const total = ALWAYS_SENT.reduce((s, k) => s + (this.tokens[k] ?? 0), 0);
        const solo = alone();
        return {
            id: 'cs-p-card', title: t('step.card'), intro: this.has ? t('f.always', { n: total || '…' }) : '',
            body: `${this.noticeHtml()}${this.loadingHtml(CARD)}
                ${c.fixed.length ? `<p class="cs-dim">${esc(t('f.autoFixed', { list: list(c.fixed.map(f => (FIELDS.some(x => x[0] === f) ? labelOf(f) : f).toLowerCase())) }))}</p>` : ''}
                ${this.has ? this.fieldsHtml(problems) : ''}`,
            rail: this.has ? this.checkHtml(problems) : '',
            left: this.btn('write', t('cs.again'), { off: busy }),
            right: !this.has ? '' : c.saved ? this.next(SAVE) : this.btn('save', t(solo ? 'cs.dlCard' : 'saveToST'), { primary: true, off: busy }),
        };
    }

    /** The checks, beside the card: each names its field, and a click goes there. */
    checkHtml(problems) {
        // Beside the card, each field's "Fix with AI" is here; without room for that it is under the field itself.
        const last = (p) => this.b.railed && (p.field === 'lore' || FIELDS.some(([k]) => k === p.field)) && problems.findLast(x => x.field === p.field) === p;
        return `<section class="cs-panel" id="cs-check"><h4>${t('step.check')}</h4>
            ${problems.length ? `<ul class="cs-problems">${problems.map(p => `<li class="cs-${p.level}"><b>${t(p.level === 'error' ? 'p.fix' : 'p.look')}</b>
                <button class="cs-link" data-cact="jump" data-f="${p.field}">${esc(labelOf(p.field))}</button> ${esc(problemText(p))}${last(p) ? `<div class="cs-row">${this.fixBtn(p.field)}</div>` : ''}</li>`).join('')}</ul>`
                : `<p class="cs-good">${t('p.none')}</p>`}
            ${problems.some(p => p.level === 'error') && !this.c.saved ? `<p class="cs-dim">${t(alone() ? 'p.stillDl' : 'p.stillSave')}</p>` : ''}
            <p class="cs-dim">${t('cs.checksHelp')}</p></section>`;
    }

    saveView(problems) {
        const c = this.c; const busy = Boolean(this.working); const solo = alone(); const saved = c.saved;
        const still = !saved && problems.some(p => p.level === 'error') ? `<p class="cs-dim">${t(solo ? 'p.stillDl' : 'p.stillSave')}</p>` : '';
        return {
            id: 'cs-p-save', title: t(solo ? 'step.download' : 'step.save'), intro: saved ? '' : t(solo ? 'cs.pngHelp' : 'cs.saveHelp'),
            body: `${this.noticeHtml()}${this.loadingHtml(SAVE)}${still}
                ${!saved ? '' : solo ? `<p class="cs-good">${t('cs.downloaded', { file: esc(saved.file), book: esc(saved.book) })}</p>
                    <h4>${t('import.head')}</h4><ol class="cs-howto"><li>${t('cs.import1')}</li><li>${t('cs.import2')}</li><li>${t('cs.import3')}</li></ol><p class="cs-dim">${t('import.again')}</p>`
                : `<p class="cs-good">${t('cs.saved', { name: esc(saved.name), book: esc(saved.book) })}</p><p>${t('cs.avatar')}</p>
                    <div class="cs-row">${this.btn('png', t('cs.png'), { off: busy, title: t('cs.png.title') })}${this.btn('save', t('cs.saveCopy'), { off: busy })}</div>`}
                ${this.lengthTip()}`,
            left: this.back(),
            right: !saved ? this.btn('save', t(solo ? 'cs.dlCard' : 'saveToST'), { primary: true, off: busy })
                : solo ? `${this.btn('save', t('dlAgain'), { off: busy })}${this.next(HEALTH)}` : `${this.next(HEALTH, false)}${this.btn('open', t('cs.openChat'), { primary: true, off: busy })}`,
        };
    }

    healthView() {
        const c = this.c; const busy = Boolean(this.working); const can = Boolean(c.saved) || alone(); const h = c.health;
        return {
            id: 'cs-p-health', title: t('step.health'), intro: h ? '' : t(alone() ? 'cs.health.alone' : 'cs.health.st'),
            body: `${this.noticeHtml()}${this.loadingHtml(HEALTH)}${h ? this.reportHtml() : ''}`,
            rail: h ? this.transcriptsHtml(h) : '',
            left: this.back(),
            right: can ? this.btn('health', t(h ? 'cs.testAgain' : 'cs.test'), { primary: !h, off: busy }) : `<span class="cs-dim">${t('cs.saveFirst')}</span>${this.next(SAVE)}`,
        };
    }

    reportHtml() {
        const r = this.c.health.report;
        const fails = r.items.filter(f => !f.ok);
        const card = fails.filter(f => !f.advisory && f.cause === 'card');
        const outside = fails.filter(f => !f.advisory && f.cause !== 'card');
        const notes = fails.filter(f => f.advisory);
        const passed = r.items.filter(f => f.ok);
        const n = (k, num) => t(k, { n: num, s: num === 1 ? '' : 's' });
        // What a beginner needs at a glance: what to fix, where, and how much passed.
        const summary = !fails.length
            ? `<p class="cs-sum cs-good" role="status">${t('rep.clear')}</p>`
            : `<p class="cs-sum" role="status">${[card.length ? `<b class="cs-n-fail">${n('rep.inCard', card.length)}</b>` : '',
                outside.length ? `<b class="cs-n-out">${n('rep.outside', outside.length)}</b>` : '',
                `<span class="cs-good">${n('rep.passed', passed.length)}</span>`, notes.length ? `<span class="cs-dim">${n('rep.notes', notes.length)}</span>` : ''].filter(Boolean).join('')}</p>`;
        const where = (f) => f.script ? `<button type="button" class="cs-link" data-cact="tx" data-t="${slug(f.script)}${f.turn ? `-${f.turn}` : ''}">${esc(tOr(`pt.s.${f.script}`, f.script))}${f.turn ? t('rep.turn', { n: f.turn }) : ''}</button>` : '';
        const extra = (f) => (f.guess ? `${f.reason} ${t('rep.guess')}`.trim() : f.ex ? t(f.ex.k, f.ex.v) : f.extra) || '';
        const item = (f) => `<li class="${f.advisory ? 'cs-adv' : f.cause === 'card' ? 'cs-fail' : 'cs-out'}">
                <div><b>${esc(titleOf(f))}</b>${f.advisory || f.cause === 'card' ? '' : ` <span class="cs-tag">${t(f.cause === 'settings' ? 'rep.cause.settings' : 'rep.cause.model')}</span>`}</div>
                ${f.quote ? `<q>${esc(f.quote.slice(0, 220))}</q>` : ''}
                <div class="cs-dim">${where(f)} ${esc(extra(f))}</div><p>${esc(fixOf(f))}</p>
                ${!f.advisory && f.cause === 'card' && f.fields?.length && !f.applied && (this.c.saved || alone()) ? `<div class="cs-row">${this.btn('apply', esc(t('rep.apply', { what: f.fields.map(x => x === 'lore_keys' ? t('rep.keysOf', { x: f.extra }) : labelOf(x).toLowerCase()).join(t('rep.and')) })), { off: Boolean(this.working), extra: `data-id="${f.id}"` })}</div>` : ''}
                ${f.applied ? `<div class="cs-good">${t(alone() ? 'rep.applied.alone' : 'rep.applied.st')} ${f.extra2 ? esc(t(f.extra2)) + ' ' : ''}${t('rep.rerun')}</div>` : ''}
            </li>`;
        const group = (title, help, list) => list.length ? `<h4>${title} <span class="cs-dim">${help}</span></h4><ul class="cs-report">${list.map(item).join('')}</ul>` : '';
        return `${summary}
            ${group(t('rep.g.card'), t('rep.g.card.help'), card)}
            ${group(t('rep.g.out'), t('rep.g.out.help'), outside)}
            ${group(t('rep.g.notes'), t('rep.g.notes.help'), notes)}
            ${passed.length ? `<details class="cs-passed" data-fold="passed" ${this.open.passed ? 'open' : ''}><summary>${t('rep.passedN', { n: passed.length })}</summary>
                <ul>${passed.map(f => `<li>${esc(titleOf(f))}</li>`).join('')}</ul></details>` : ''}
            <p class="cs-dim">${t('rep.reviewer')}</p>`;
    }

    /** The four scenes, beside the findings: a finding's "Conflict, turn 2" goes to that turn. */
    transcriptsHtml(h) {
        return `<details class="cs-panel" data-fold="tx" ${this.open.tx ?? this.b.railed ? 'open' : ''}><summary>${t('rep.tx')}</summary>
            ${h.transcripts.map(s => `<section id="cs-tx-${slug(s.title)}"><h5>${esc(tOr(`pt.s.${s.title}`, s.title))}</h5><div class="cs-transcript">${s.turns.map((x, i) => `<div class="cs-turn" id="cs-tx-${slug(s.title)}-${i + 1}"><span class="cs-dim">${t('rep.turnN', { n: i + 1 })}</span>
                <p><b>${t('rep.you')}</b>${esc(x.user)}</p><p><b>${esc(this.d.name || t('unnamed.card'))}</b>${esc(x.reply)}</p>${x.fired.length ? `<span class="cs-fired">${esc(t('rep.fired', { x: list(x.fired) }))}</span>` : ''}</div>`).join('')}</div></section>`).join('')}</details>`;
    }

    health() {
        return this.run(t('run.playtest'), async (signal, step) => {
            const c = this.c;
            const entry = pickLoreEntry(c.lore, c.fields.first_mes);
            const lang = langOf(`${c.fields.description} ${c.fields.first_mes}`); const name = playerName(lang);
            // Test what is on screen: edits made after saving go into the saved card first.
            step(t('run.update'));
            if (c.saved && !alone()) {
                await updateSavedCard(c.saved.avatar, c.fields);
                await updateSavedLore(c.saved.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
            }
            step(t('run.lines'));
            const scripts = await askJson(ctx(), scriptsPrompt({ brief: c.brief, fields: c.fields, entry, lang }), raw => readScripts(raw, entry, lang), signal);
            const transcripts = await runPlaytest({ avatar: c.saved?.avatar, scripts, signal, personaName: name, onProgress: step, onStop: () => this.ctl.abort(), card: { name: this.d.name, fields: c.fields, lore: c.lore } });
            if (signal.aborted) throw new Error('Stopped.'); // a half-run playtest must not replace the last report
            const findings = codeFindings(transcripts, this.d.answers, { name, charName: this.d.name?.trim() || '', cardText: `${c.fields.description}\n${c.fields.note}` });
            for (const [i, tr] of transcripts.entries()) {
                if (signal.aborted) break;
                step(t('run.judge', { i: i + 1, n: transcripts.length }));
                try {
                    const j = await askJson(ctx(), judgePrompt({ transcript: tr, brief: c.brief, examples: c.fields.mes_example, note: c.fields.note, description: c.fields.description, personality: c.fields.personality }), raw => readJudge(raw, tr), signal);
                    findings.push(...judgeFindings(tr, j));
                } catch (e) { if (signal.aborted) throw e; console.warn('[Cardsmith] judge', e); }
            }
            if (signal.aborted) throw new Error('Stopped.');
            c.health = { at: Date.now(), report: buildReport(findings), transcripts };
        }, HEALTH);
    }

    applyFix(id) {
        const f = this.c.health?.report.items.find(x => x.id === id);
        if (!f?.fields?.length) return;
        const problem = `${f.fix}${f.quote ? ` Example from the playtest: "${f.quote.slice(0, 200)}"` : ''}`;
        return this.run(t('run.fixing'), async (signal, step) => {
            const c = this.c; const base = { book: this.d.book, answers: this.d.answers, name: this.d.name, brief: c.brief };
            for (const field of f.fields) {
                if (field === 'lore_keys') {
                    // Only the entry that did not fire: new keywords, everything else in the lorebook stays as it is.
                    const e = c.lore.find(x => x.comment === f.extra);
                    if (!e) throw new Error('That lorebook entry is no longer in the card.');
                    step(t('run.keysFor', { x: e.comment }));
                    const others = c.lore.filter(x => x !== e).flatMap(x => x.keys);
                    let got = await askJson(ctx(), keysPrompt({ entry: e, question: f.quote, others }), readKeys, signal);
                    if (got.keys.length < 2) { // too many everyday words: ask once more, naming them
                        const again = await askJson(ctx(), keysPrompt({ entry: e, question: f.quote, others, rejected: got.rejected }), readKeys, signal);
                        got = { keys: [...new Set([...got.keys, ...again.keys])] };
                    }
                    // No word a player would type is specific to it: it is a core idea, so send it every time.
                    if (!got.keys.length) { e.constant = true; f.extra2 = 'rep.alwaysOn'; } else e.keys = got.keys;
                    await updateSavedLore(c.saved?.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
                } else {
                    step(t('run.field', { f: labelOf(field).toLowerCase() }));
                    c.fields[field] = await askJson(ctx(), fixPrompt({ ...base, field, text: c.fields[field], problems: [problem] }), readFix, signal);
                    await updateSavedCard(c.saved?.avatar, { [field]: c.fields[field] });
                }
            }
            f.applied = true;
        }, HEALTH);
    }

    /** The Contract's reply length vs the user's response length setting; cut-off replies look like a broken card. */
    lengthTip() {
        const c = ctx(); const paras = maxParagraphs(this.d.answers['contract.narration']);
        if (!paras || c.mainApi !== 'openai') return '';
        const have = Number(c.chatCompletionSettings.openai_max_tokens) || 0; const need = tokensForParagraphs(paras);
        if (have >= need) return '';
        return `<div class="cs-callout">${t('len.cut', { paras, need, have, min: Math.ceil(need / 100) * 100 })}</div>`;
    }

    fixBtn(k) { return this.btn('fix', t('f.fixAi'), { off: Boolean(this.working), extra: `data-f="${k}"` }); }

    fieldsHtml(problems) {
        const c = this.c;
        const byField = (f) => problems.filter(p => p.field === f);
        const fix = (k, probs) => (this.b.railed ? '' : `<div class="cs-field-fix">${probs.map(p => `<p class="cs-${p.level}">${esc(problemText(p))}</p>`).join('')}${this.fixBtn(k)}</div>`);
        const lore = byField('lore');
        return `${FIELDS.map(([k]) => {
                const probs = byField(k);
                return `<div class="cs-field ${probs.some(p => p.level === 'error') ? 'cs-has-error' : probs.length ? 'cs-has-warn' : ''}">
                    <div class="cs-q-head"><label for="cs-f-${k}">${labelOf(k)}</label><span class="cs-tag cs-tok">${this.tokens[k] != null ? t('f.tokens', { n: this.tokens[k] }) : ''}</span></div>
                    <p class="cs-hint">${t(`field.${k}.help`)}</p>
                    <textarea id="cs-f-${k}" class="text_pole" data-cfield="${k}">${esc(c.fields[k] ?? '')}</textarea>
                    ${probs.length ? fix(k, probs) : ''}
                </div>`;
            }).join('')}
            <details class="cs-field cs-fold" id="cs-f-lore" data-fold="lore" ${this.open.lore || lore.length ? 'open' : ''}>
                <summary><b>${t('field.lore')}</b> <span class="cs-dim">${t('f.loreSum', { n: c.lore.length, entries: { t: c.lore.length === 1 ? 'f.entry' : 'f.entries' } })}</span></summary>
                ${lore.length ? fix('lore', lore) : ''}
                <div class="cs-lorelist">${c.lore.map((e, i) => entryHtml(e, i)).join('')}</div>
                <div class="cs-row">${this.btn('lore-add', t('lore.add'))}</div>
            </details>`;
    }

    problems() {
        const c = this.c;
        const total = ALWAYS_SENT.every(k => this.tokens[k] != null) ? ALWAYS_SENT.reduce((s, k) => s + this.tokens[k], 0) : null;
        return checkCard({ fields: c.fields, lore: c.lore, answers: this.d.answers, tokens: total, late: this.d.book?.late });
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
    draftBrief() {
        return this.run(t('run.brief'), async (signal, step) => {
            step(t('run.drafting'));
            this.c.brief = await askJson(ctx(), briefPrompt({ book: this.d.book, answers: this.d.answers, name: this.d.name }), readBrief, signal);
        }, BRIEF);
    }

    write() {
        return this.run(t('run.writing'), async (signal, step) => {
            const base = { book: this.d.book, answers: this.d.answers, name: this.d.name, brief: this.c.brief };
            const c = this.c; c.saved = null; c.fixed = []; c.health = null;
            step(t('run.core'));
            const core = await askJson(ctx(), corePrompt(base), readCore, signal);
            c.fields = { ...core }; this.save();
            step(t('run.first'));
            c.fields.first_mes = await askJson(ctx(), openingPrompt({ ...base, core }), readOpening, signal);
            step(t('run.examples'));
            c.fields.mes_example = await askJson(ctx(), examplesPrompt({ ...base, core }), readExamples, signal);
            step(t('run.lore'));
            // Made from a book: its own entries, already checked against the text, rather than new ones.
            c.lore = this.d.book?.lore?.length ? structuredClone(this.d.book.lore) : await askJson(ctx(), lorePrompt(base), readLore, signal);
            this.save();
            // One automatic repair pass for hard errors, so a beginner gets a clean card without knowing the rules.
            await this.countTokens();
            for (const f of AUTO_FIX) {
                const errs = this.problems().filter(p => p.field === f && p.level === 'error');
                if (!errs.length) continue;
                step(t('run.fixField', { f: labelOf(f).toLowerCase() }));
                c.fields[f] = await askJson(ctx(), fixPrompt({ ...base, field: f, text: c.fields[f], problems: errs.map(p => p.text) }), readFix, signal);
                c.fixed.push(f); // the field key; shown in the UI language
            }
        }, CARD);
    }

    fix(field) {
        const probs = this.problems().filter(p => p.field === field);
        if (!probs.length) return;
        return this.run(t('run.fixing'), async (signal, step) => {
            step(t('run.field', { f: labelOf(field).toLowerCase() }));
            if (field === 'lore') {
                this.c.lore = await askJson(ctx(), lorePrompt({ book: this.d.book, answers: this.d.answers, name: this.d.name, brief: this.c.brief, problems: probs.map(p => p.text) }), readLore, signal);
                return;
            }
            this.c.fields[field] = await askJson(ctx(), fixPrompt({ book: this.d.book, answers: this.d.answers, name: this.d.name, brief: this.c.brief, field, text: this.c.fields[field], problems: probs.map(p => p.text) }), readFix, signal);
        }, CARD);
    }

    saveToTavern() {
        return this.run(t('run.saving'), async (_signal, step) => {
            step(t(alone() ? 'run.png' : 'run.createCard'));
            const c = this.c; const a = this.d.answers;
            const cjk = hasCjk(Object.values(a).join(' '));
            const res = await saveCard({
                name: this.d.name?.trim() || t('unnamed.card'),
                fields: c.fields,
                creatorNotes: creatorNotes(a),
                lore: (template) => loreEntries(c.lore, template, { cjk }),
                cardsmith: { version: 1, answers: a, brief: c.brief },
            });
            c.saved = res;
        }, SAVE);
    }

    /** The card as a PNG file, the way SillyTavern exports characters, with the lorebook inside. */
    downloadPng() {
        return this.run(t('run.downloading'), async () => {
            const c = this.c; const a = this.d.answers; const name = this.d.name?.trim() || t('unnamed.card');
            const book = characterBook(c.saved?.book || `${name} (Cardsmith)`, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(a).join(' ')) }));
            const card = cardJson({ name, fields: c.fields, creatorNotes: creatorNotes(a), book, cardsmith: { version: 1, answers: a, brief: c.brief } });
            downloadFile(await cardPng(name, card), fileName(name, 'png'), 'image/png');
        }, SAVE);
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
        else if (act === 'lore-add') { c.lore.push({ comment: t('lore.new'), keys: [], content: '' }); this.save(); this.render(); }
        else if (act === 'lore-del') { c.lore.splice(Number(btn.dataset.i), 1); this.save(); this.render(); }
        else if (act === 'open') this.run(t('run.opening'), async () => {
            await updateSavedCard(c.saved.avatar, c.fields); // edits made after saving
            await updateSavedLore(c.saved.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
            await ctx().getCharacters?.();
            const i = ctx().characters.findIndex(ch => ch.avatar === c.saved.avatar);
            if (i >= 0) { await ctx().selectCharacterById(i); document.querySelector('dialog.popup[open] .popup-button-close')?.click(); }
        }, SAVE);
        else if (act === 'jump') {
            // A finding about the whole card or the lorebook has no box of its own.
            const f = btn.dataset.f; const box = this.el.querySelector(`#cs-f-${CSS.escape(f)}`); if (!box) return;
            if (f === 'lore') { box.open = true; this.open.lore = true; } else box.focus({ preventScroll: true });
            reveal(box.closest('.cs-field'), 'start');
        }
        else if (act === 'tx') {
            const d = this.el.querySelector('[data-fold="tx"]'); if (d) { d.open = true; this.open.tx = true; }
            const at = this.el.querySelector(`#cs-tx-${CSS.escape(btn.dataset.t)}`) ?? this.el.querySelector(`#cs-tx-${CSS.escape(btn.dataset.t.replace(/-\d+$/, ''))}`);
            this.el.querySelectorAll('.cs-turn.cs-here').forEach(x => x.classList.remove('cs-here')); at?.classList.add('cs-here');
            reveal(at, 'start');
        }
    }

    onInput(t) {
        const c = this.c;
        if (t.dataset.cfield === 'brief') c.brief = t.value;
        else if (t.dataset.cfield) c.fields[t.dataset.cfield] = t.value;
        else if (t.dataset.lore != null) {
            const e = c.lore[Number(t.dataset.lore)];
            if (t.dataset.part === 'keys') e.keys = readKeywords(t.value);
            else e[t.dataset.part] = t.value;
        }
        this.save();
    }

    /** Re-run the checks after typing stops, without re-rendering the field being typed in. */
    onIdle() {
        if (this.has) this.render();
    }
}

function labelOf(field) {
    return ['lore', 'tokens', ...FIELDS.map(f => f[0])].includes(field) ? t(`field.${field}`) : field;
}
/** A check's message in the UI language; p.text stays English for the model prompts. */
const problemText = (p) => (p.key ? t(p.key, p.vars) : p.text);
// A finding's title and advice in the UI language. The report keeps them in English (playtest.js CHECKS).
const titleOf = (f) => (isZh() ? tOr(`pt.${f.id}`, f.title) : f.title);
const fixOf = (f) => (!f.fix ? '' : f.fixKey ? t(f.fixKey) : isZh() ? tOr(`pt.${f.id}.fix`, f.fix) : f.fix);
