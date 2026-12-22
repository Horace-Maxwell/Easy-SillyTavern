// After the questions: the brief, the card with its checks beside it, saving, and the health check. One page each.
import { ask, fatal } from './ask.js';
import { briefPrompt, corePrompt, openingPrompt, examplesPrompt, lorePrompt, flagged, loreFixPrompt, fixPrompt, readBrief, readCore, readOpening, readExamples, readLore, readFix, creatorNotes, loreEntries, hasCjk } from './card.js';
import { checkCard, maxParagraphs, tokensForParagraphs } from './checks.js';
import { saveCard, runPlaytest, updateSavedCard, updateSavedLore, entryTemplate } from './compat.js';
import { cardJson, characterBook, cardPng, cardPicture, downloadFile, fileName } from './export.js';
import { message, chatText, thinking } from './face.js';
import { Step, esc, spin, explain, reveal, entryHtml, readKeywords, changesHtml } from './ui.js';
import { t, tOr, list, qLabel } from './i18n.js';
import { questionsOf } from './chapters.js';
import { scriptsPrompt, readScripts, pickLoreEntry, codeFindings, judgePrompt, readJudge, judgeFindings, buildReport, langOf, playerName, keysPrompt, readKeys } from './playtest.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone); // running outside SillyTavern: saving downloads a PNG card file
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-');

export const FIELDS = [
    ['description', 'Description', 'Who the character is. The model reads it with every message.', 10],
    ['personality', 'Personality', 'The same in one line. Also read with every message.', 2],
    ['scenario', 'Scenario', 'Where the story opens. Also read with every message.', 4],
    ['first_mes', 'First message', 'What the player reads first. Later replies copy its style and length.', 8],
    ['mes_example', 'Example dialogue', 'Shows how they talk. Left out first in a very long chat.', 10],
    ['note', 'Character\'s note', 'A reminder placed near the newest message, so the voice does not drift.', 3],
];
const ALWAYS_SENT = ['description', 'personality', 'scenario', 'note'];
const AUTO_FIX = ['first_mes', 'description', 'mes_example'];

const [BRIEF, CARD, SAVE, HEALTH] = [1, 2, 3, 4];
const SCENES = ['Everyday', 'Conflict', 'World questions', 'Quiet player'];
/** The card is written in these pieces, in this order; what each fills in. */
const PIECES = [['brief', 'step.brief'], ['core', 'field.description'], ['first', 'field.first_mes'], ['talk', 'field.mes_example'], ['lore', 'field.lore'], ['check', 'step.check']];
const tag = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export class CardStep extends Step {
    constructor(bible) { super(bible); this.open = {}; this.tokens = {}; this.changed = {}; }
    fresh() { this.warn = null; this.tokens = {}; this._tokFor = {}; this.changed = {}; }
    get c() {
        this.d.card ??= { brief: '', limitsOk: false, fields: {}, lore: [], fixed: [], saved: null };
        return this.d.card;
    }
    get store() { return this.c; }
    get has() { return Boolean(this.c.fields.description); }

    /** On its own the card is tried out before it is downloaded; in SillyTavern the test runs on the saved character. */
    pages() {
        const c = this.d.card; const has = Boolean(c?.fields.description); const off = has ? '' : 'off';
        if (has) this.warn ??= this.problems().length;
        const p = c?.part; const bad = c?.health ? toFix(c.health.report).length : 0;
        const save = { n: SAVE, name: t(alone() ? 'step.download' : 'step.save'), state: off || (!c.saved ? 'todo' : this.outdated ? 'warn' : 'done') };
        const health = { n: HEALTH, name: t('step.health'), state: off || (c.health ? (bad ? 'warn' : 'done') : 'todo'), badge: bad };
        return [
            { n: BRIEF, name: t('step.brief'), state: c?.brief ? 'done' : 'todo' },
            { n: CARD, name: t('step.card'), state: p && !has ? 'todo' : off || (this.warn ? 'warn' : 'done'), badge: this.warn, share: p && !has ? PIECES.filter(([k]) => p.got[k]).length / PIECES.length : undefined },
            ...(alone() ? [health, save] : [save, health]),
        ];
    }
    home() {
        const c = this.c; if (!this.has) return c.part ? CARD : BRIEF;
        if (alone()) return c.saved ? SAVE : c.health ? HEALTH : CARD;
        return !c.saved ? CARD : c.health ? HEALTH : SAVE;
    }
    /** The list of answered chapters leads here: write the plan at once, there is nothing to decide before it. */
    begin() { if (!this.has && !this.c.brief) this.draftBrief(); }
    /** After writing failed with nothing to show for it: back to the brief, where the button is. */
    settle() { if (!this.has && !this.c.part && this.page === CARD) this.page = BRIEF; }
    /** Undo stands where the card or its brief is on screen. */
    undoOn(page) { return page !== SAVE; }
    showsName(page) { return page === SAVE; }
    swapped() { this.changed = {}; this.warn = null; }

    // ----- what has changed since -----
    /** What the saved card or the downloaded file was made of. SillyTavern keeps the name the character was saved under. */
    get print() { const c = this.c; return tag(JSON.stringify([alone() ? this.d.name?.trim() ?? '' : '', FIELDS.map(([k]) => c.fields[k] ?? ''), c.lore, alone() ? tag(this.d.art ?? '') : ''])); }
    get outdated() { const s = this.d.card?.saved; return Boolean(s?.of) && s.of !== this.print; }
    /** The answers that were changed since the brief (or the card) was written from them. */
    since(from) { return !from ? [] : questionsOf('card').filter(q => (from.answers?.[q.key] ?? '').trim() !== (this.d.answers[q.key] ?? '').trim()); }
    now(brief = this.c.brief) { return { answers: { ...this.d.answers }, brief }; }

    /** The answers or the brief moved on after the card was written: say which, and offer to bring it up to date. */
    staleHtml() {
        const c = this.c; if (!this.has || !c.from || this.working) return '';
        const qs = this.since(c.from); const brief = c.from.brief !== undefined && c.from.brief !== c.brief; if (!qs.length && !brief) return '';
        const names = list(qs.slice(0, 4).map(qLabel)) + (qs.length > 4 ? t('cover.andMore', { n: qs.length - 4 }) : '');
        return `<div class="cs-callout" id="cs-stale"><p>${esc(qs.length ? t(qs.length === 1 ? 'stale.answer' : 'stale.answers', { n: qs.length, names }) : t('stale.brief'))}</p>
            <div class="cs-row">${this.btn('update-card', t('stale.go'))}<button class="cs-link cs-quiet" data-cact="stale-ok">${t('stale.keep')}</button></div></div>`;
    }

    render(el) {
        const box = el ?? this.el;
        if (box && !box._csToggle) { // <details> toggles don't bubble: listen in the capture phase, once
            box._csToggle = true;
            box.addEventListener('toggle', e => { const k = e.target.dataset?.fold; if (k) this.open[k] = e.target.open; }, true);
        }
        super.render(el);
    }
    after() {
        if (this.has) this.countTokens();
        // The finished card as SillyTavern will show it: the very picture the file is made with.
        const img = this.$('#cs-final'); if (img) cardPicture(this.d.name?.trim() || t('unnamed.card'), this.d.art).then(cv => { img.src = cv.toDataURL('image/jpeg', 0.9); }, () => {});
    }

    view() {
        const problems = this.has ? this.problems() : []; this.warn = this.has ? problems.length : null;
        return { [BRIEF]: () => this.briefView(), [CARD]: () => this.cardView(problems), [SAVE]: () => this.saveView(problems), [HEALTH]: () => this.healthView() }[this.page]();
    }

    briefView() {
        const c = this.c; const a = this.d.answers; const busy = Boolean(this.working);
        const aiLimits = this.d.ai['contract.content_limits'] && !c.limitsOk;
        const empty = !Object.values(a).some(v => v?.trim());
        const at = this.b.stops().findIndex(x => x.n === BRIEF) + 1;
        const plan = this.pages().map(p => [p.name, { [BRIEF]: 'cs.plan.brief', [CARD]: 'cs.plan.card', [SAVE]: alone() ? 'cs.plan.download' : 'cs.plan.save', [HEALTH]: 'cs.plan.health' }[p.n]]);
        if (empty && !c.brief) return {
            id: 'cs-p-brief', title: t('step.brief'), intro: t('cs.briefHelp'), body: `<p class="cs-callout">${t('cs.empty')}</p>`,
            right: `<button class="menu_button cs-primary" data-act="chapter" data-i="0">${t('cs.toFirst')}</button>`,
        };
        const moved = c.brief && !busy ? this.since(c.briefFrom) : [];
        return {
            id: 'cs-p-brief', title: t('step.brief'), intro: t('cs.briefHelp'),
            body: `${this.noticeHtml()}${this.loadingHtml(BRIEF)}
                ${this.has ? this.staleHtml() : moved.length ? `<p class="cs-callout">${esc(t('stale.briefOld', { names: list(moved.slice(0, 4).map(qLabel)) }))}</p>` : ''}
                ${busy && !c.brief ? '' : this.b.nameHtml()}
                ${aiLimits ? `<div class="cs-callout">
                    ${t('cs.limits')}
                    <blockquote>${esc(a['contract.content_limits'])}</blockquote>
                    <div class="cs-row">${this.btn('limits-ok', t('cs.limitsOk'), { primary: Boolean(c.brief) })}${this.btn('limits-edit', t('cs.limitsEdit'))}</div>
                </div>` : ''}
                ${c.brief ? `<textarea id="cs-brief" class="text_pole cs-plain cs-brief" data-cfield="brief" aria-label="${t('step.brief')}">${esc(c.brief)}</textarea>`
                    : `<h4>${t('cs.plan')}</h4><ol class="cs-scenes" style="counter-reset: s ${at - 1}">${plan.map(([k, v]) => `<li><b>${esc(k)}</b><span>${t(v)}</span></li>`).join('')}</ol>`}`,
            left: c.brief ? this.btn('brief', t('cs.redraft'), { off: busy }) : `<span class="cs-dim">${t('cs.calls')}</span>`,
            right: !c.brief ? this.btn('brief', t('cs.draft'), { primary: true, off: busy })
                : this.has ? this.next(CARD)
                : `${aiLimits ? `<span class="cs-dim">${t('cs.limitsFirst')}</span>` : ''}${this.connectBtn()}${this.btn('write', t(this.halfway ? 'part.go' : 'card.write'), { primary: true, off: busy || aiLimits })}`,
        };
    }

    cardView(problems) {
        const c = this.c; const busy = Boolean(this.working); const total = ALWAYS_SENT.reduce((s, k) => s + (this.tokens[k] ?? 0), 0);
        if (c.part && (!this.has || (busy && this.writing))) return this.partView();
        return {
            id: 'cs-p-card', title: t('step.card'), intro: t(total > 2000 ? 'f.size.big' : 'f.size', { n: total || '…' }),
            body: `${this.noticeHtml()}${this.loadingHtml(CARD)}
                ${this.halfway && !busy ? `<div class="cs-callout"><p>${t('part.kept')}</p><div class="cs-row">${this.btn('write', t('part.go'))}<button class="cs-link cs-quiet" data-cact="part-drop">${t('part.drop')}</button></div></div>` : ''}
                ${this.staleHtml()}${this.checkHtml(problems)}
                ${c.fixed.length ? `<p class="cs-dim">${esc(t('f.autoFixed', { list: list(c.fixed.map(f => (FIELDS.some(x => x[0] === f) ? labelOf(f) : f).toLowerCase())) }))}</p>` : ''}
                ${this.fieldsHtml(problems)}`,
            left: this.btn('rewrite', t('cs.again'), { off: busy }),
            right: alone() ? `${this.btn('save', t('cs.dlCard'), { off: busy })}${this.next(HEALTH)}` : c.saved ? this.next(SAVE) : this.btn('save', t('saveToST'), { primary: true, off: busy }),
        };
    }

    /** While the card is written: its pieces, each with the first words of it as it comes in. */
    partView() {
        const p = this.c.part; const busy = Boolean(this.working); const at = PIECES.findIndex(([k]) => !p.got[k]);
        const first = (s) => esc(String(s ?? '').replace(/\s*\n\s*/g, ' ').slice(0, 220));
        const text = { brief: p.brief, core: p.fields.description, first: p.fields.first_mes, talk: String(p.fields.mes_example ?? '').replace(/<START>\s*/gi, ''), lore: list((p.lore ?? []).map(e => e.comment)), check: '' };
        return {
            id: 'cs-p-card', title: t(busy ? 'part.head' : 'part.stopped'), intro: busy ? t(this.has ? 'part.safe' : 'build.wait') : t(this.halfway ? 'part.saved' : 'part.old'),
            body: `${this.noticeHtml()}${this.loadingHtml(CARD)}<ol class="cs-build">${PIECES.map(([k, name], i) => `<li class="${p.got[k] ? 'cs-done' : busy && i === at ? 'cs-now' : ''} ${busy && i === at - 1 ? 'cs-fresh' : ''}"><b>${t(name)}</b><span>${p.got[k] ? first(text[k]) || t('part.ok') : busy && i === at ? spin : ''}</span></li>`).join('')}</ol>`,
            left: busy ? '' : this.btn('part-drop', t('part.toBrief'), { quiet: true }),
            right: busy ? '' : `${this.connectBtn()}${this.btn('write', t(this.halfway ? 'part.go' : 'cs.again'), { primary: true })}`,
        };
    }

    /** What the checks found, in one line: each name leads to its field, where the finding and the way to fix it are. */
    checkHtml(problems) {
        const own = (p) => p.field === 'lore' || FIELDS.some(([k]) => k === p.field);
        const fields = [...new Set(problems.filter(own).map(p => p.field))]; const rest = problems.filter(p => !own(p));
        const errs = problems.filter(p => p.level === 'error').length;
        return `<section class="cs-check ${errs ? 'cs-has-error' : problems.length ? '' : 'cs-all-good'}" id="cs-check"><p><b>${problems.length ? t('p.found', { n: problems.length }) : t('p.none')}</b>
                ${fields.map(k => `<button class="cs-link" data-cact="jump" data-f="${k}">${esc(labelOf(k))}</button>`).join('')}</p>
            ${rest.map(p => `<p>${esc(problemText(p))}</p>`).join('')}
            <p class="cs-dim">${t('cs.checksHelp')}</p></section>`;
    }

    /** The finished card: how it will look among the characters, the file, and how to bring it in. */
    saveView(problems) {
        const c = this.c; const busy = Boolean(this.working); const solo = alone(); const saved = c.saved; const old = this.outdated; const name = this.d.name?.trim() || t('unnamed.card');
        const still = !saved && problems.some(p => p.level === 'error') ? `<p class="cs-dim">${t(solo ? 'p.stillDl' : 'p.stillSave')}</p>` : '';
        const has = [t('final.first'), t('final.examples'), ...(c.lore.length ? [t('final.lore', { n: c.lore.length })] : [])];
        const head = !saved ? 'final.ready' : old ? (solo ? 'final.changed' : 'final.changed.st') : solo ? 'final.got' : 'final.done';
        return {
            id: 'cs-p-save', compact: true, title: this.d.name?.trim() ? t(head, { name: esc(name) }) : t(solo ? 'step.download' : 'step.save'), intro: saved ? '' : t(solo ? 'cs.pngHelp' : 'cs.saveHelp'),
            body: `${this.noticeHtml()}${this.loadingHtml(SAVE)}${this.b.nameHtml()}
                <div class="cs-final"><img id="cs-final" alt="${esc(t('final.alt', { name }))}" width="200" height="300">
                    <div>${saved ? '' : `<p>${t('final.holds')}</p><ul class="cs-holds">${has.map(x => `<li>${x}</li>`).join('')}</ul>${still}`}
                    ${!saved ? '' : solo ? `${old ? `<p>${t('final.changedHelp', { file: esc(saved.file) })}</p>` : `<p class="cs-good">${t('cs.downloaded', { file: esc(saved.file), book: esc(saved.book) })}</p>`}
                        <h4>${t('import.head')}</h4><ol class="cs-howto"><li>${t('cs.import1')}</li><li>${t('cs.import2')}</li><li>${t('cs.import3')}</li></ol>`
                    : `${old ? `<p>${t('final.changedHelp.st')}</p>` : `<p class="cs-good">${t('cs.saved', { name: esc(saved.name), book: esc(saved.book) })}</p>`}
                        <div class="cs-row">${this.btn('png', t('cs.png'), { off: busy, title: t('cs.png.title') })}${this.btn('save', t('cs.saveCopy'), { off: busy })}</div>`}
                    ${this.d.art ? '' : `<p class="cs-dim">${t(saved && !solo ? 'cs.avatar' : 'final.picture')}</p>`}</div></div>
                ${this.lengthTip()}`,
            left: this.back(),
            right: !saved ? this.btn('save', t(solo ? 'cs.dlCard' : 'saveToST'), { primary: true, off: busy })
                : solo ? this.btn('save', t(old ? 'final.dlNew' : 'dlAgain'), { primary: old, off: busy })
                : `${this.next(HEALTH, false)}${old ? this.btn('push', t('ws.saveChanges'), { primary: true, off: busy }) : this.btn('open', t('cs.openChat'), { primary: true, off: busy })}`,
        };
    }

    healthView() {
        const c = this.c; const busy = Boolean(this.working) && this.workingStep === HEALTH; const can = Boolean(c.saved) || alone(); const h = c.health; const live = busy && this.live;
        const report = h && !(busy && this.testing); // a fix being written leaves the report where it is
        const at = live ? live.at : -1; const done = (i) => live && (i < at || live.judging);
        const scenes = (live ? live.scripts.map(x => x.title) : SCENES).map((s, i) => `<li class="${done(i) ? 'cs-done' : live && i === at ? 'cs-now' : ''}"><b>${esc(tOr(`pt.s.${s}`, s))}</b><span>${t(`scene.${slug(s)}`)}</span></li>`).join('');
        const run = this.btn('health', t(h ? 'cs.testAgain' : 'cs.test'), { primary: !h || !alone(), off: Boolean(this.working) });
        return {
            id: 'cs-p-health', title: t('step.health'), intro: h || busy ? '' : t(alone() ? 'cs.health.alone' : 'cs.health.st'),
            body: `${this.noticeHtml()}${this.loadingHtml(HEALTH)}${report ? this.reportHtml() : `<ol class="cs-scenes ${live ? 'cs-live' : ''}">${scenes}</ol>`}`,
            aside: live ? this.liveHtml() : report ? this.transcriptsHtml(h) : '',
            left: this.back(),
            right: !can ? `<span class="cs-dim">${t('cs.saveFirst')}</span>${this.next(SAVE)}` : `${this.connectBtn()}${alone() ? (busy ? this.next(SAVE, false) : h ? `${run}${this.next(SAVE)}` : `${this.next(SAVE, false)}${run}`) : run}`,
        };
    }

    reportHtml() {
        const r = this.c.health.report;
        const fails = r.items.filter(f => !f.ok);
        const card = fails.filter(f => !f.advisory && f.cause === 'card'); const open = toFix(r).length; const fixed = card.length - open;
        const outside = fails.filter(f => !f.advisory && f.cause !== 'card');
        const notes = fails.filter(f => f.advisory);
        const passed = r.items.filter(f => f.ok);
        const n = (k, num) => t(k, { n: num, s: num === 1 ? '' : 's' });
        // What a beginner needs at a glance: what to fix, where, and how much passed.
        const unread = r.unjudged ?? [];
        const summary = !fails.length && !unread.length
            ? `<p class="cs-sum cs-good" role="status">${t('rep.clear')}</p>`
            : `<p class="cs-sum" role="status">${[open ? `<b class="cs-n-fail">${n('rep.inCard', open)}</b>` : '', fixed ? `<b class="cs-good">${n('rep.fixedN', fixed)}</b>` : '',
                outside.length ? `<b class="cs-n-out">${n('rep.outside', outside.length)}</b>` : '',
                `<span class="cs-good">${n('rep.passed', passed.length)}</span>`, notes.length ? `<span class="cs-dim">${n('rep.notes', notes.length)}</span>` : ''].filter(Boolean).join('')}</p>`;
        const where = (f) => f.script ? `<button type="button" class="cs-link" data-cact="tx" data-t="${slug(f.script)}${f.turn ? `-${f.turn}` : ''}">${esc(tOr(`pt.s.${f.script}`, f.script))}${f.turn ? t('rep.turn', { n: f.turn }) : ''}</button>` : '';
        const extra = (f) => (f.guess ? `${f.reason} ${t('rep.guess')}`.trim() : f.ex ? t(f.ex.k, f.ex.v) : f.extra) || '';
        const item = (f) => `<li class="${f.applied ? 'cs-fixed' : f.advisory ? 'cs-adv' : f.cause === 'card' ? 'cs-fail' : 'cs-out'}">
                <div><b>${esc(titleOf(f))}</b>${f.advisory || f.cause === 'card' ? '' : ` <span class="cs-tag">${t(f.cause === 'settings' ? 'rep.cause.settings' : 'rep.cause.model')}</span>`}</div>
                ${f.quote ? `<q>${esc(this.quoteOf(f))}</q>` : ''}
                <div class="cs-dim">${where(f)} ${esc(extra(f))}</div><p>${esc(fixOf(f))}</p>
                ${!f.advisory && f.cause === 'card' && f.fields?.length && !f.applied && (this.c.saved || alone()) ? this.loadingHtml(HEALTH, f.id) || `<div class="cs-row">${this.btn('apply', esc(t('rep.apply', { what: f.fields.map(x => x === 'lore_keys' ? t('rep.keysOf', { x: f.extra }) : labelOf(x).toLowerCase()).join(t('rep.and')) })), { off: Boolean(this.working), extra: `data-id="${f.id}"` })}</div>` : ''}
                ${f.applied ? `<div class="cs-good">${t(alone() ? 'rep.applied.alone' : 'rep.applied.st')} ${f.extra2 ? esc(t(f.extra2)) + ' ' : ''}${t('rep.rerun')}</div>${f.was ? this.changesHtml(f.was) : ''}` : ''}
            </li>`;
        const group = (title, help, list) => list.length ? `<h4>${title} <span class="cs-dim">${help}</span></h4><ul class="cs-report">${list.map(item).join('')}</ul>` : '';
        const gap = unread.length ? `<div class="cs-callout" role="status"><p>${t('rep.unjudged', { x: esc(list(unread.map(s => tOr(`pt.s.${s}`, s)))) })}${r.why ? ` ${esc(explain(new Error(r.why)))}` : ''}</p></div>` : '';
        return `${summary}${gap}
            ${group(t('rep.g.card'), t('rep.g.card.help'), card)}
            ${group(t('rep.g.out'), t('rep.g.out.help'), outside)}
            ${group(t('rep.g.notes'), t('rep.g.notes.help'), notes)}
            ${passed.length ? `<details class="cs-passed" data-fold="passed" ${this.open.passed ? 'open' : ''}><summary>${t('rep.passedN', { n: passed.length })}</summary>
                <ul>${passed.map(f => `<li>${esc(titleOf(f))}</li>`).join('')}</ul></details>` : ''}
            <p class="cs-dim">${t('rep.reviewer')}</p>`;
    }

    /** The line a finding is about, from the start of a word: some are cut out of the middle of a reply. */
    quoteOf(f) {
        const all = this.c.health.transcripts; const q = f.quote.slice(0, 220); const s = f.script && all.find(x => x.title === f.script);
        for (const x of s ? s.turns : all.flatMap(y => y.turns)) {
            const i = x.reply?.indexOf(f.quote) ?? -1; if (i < 0) continue;
            let a = i; while (a > 0 && i - a < 24 && /[\p{L}\p{N}'’]/u.test(x.reply[a - 1]) && !/[\u3400-\u9fff]/.test(x.reply[a - 1])) a--;
            const z = i + f.quote.length;
            return `${a > 0 && !/[.!?。！？"”*\n]\s*$/.test(x.reply.slice(0, a)) ? '…' : ''}${x.reply.slice(a, a + 220 + i - a).slice(0, z - a)}${z - a > 220 ? '…' : ''}`;
        }
        return q;
    }

    /** What a fix changed, word by word. was: [[field, text before]]. */
    changesHtml(was) {
        const c = this.c;
        return `<details class="cs-changed" data-fold="was"><summary>${t('f.changed')}</summary>${was.map(([k, v]) => `<p class="cs-diff-text">${changesHtml(v, k === 'lore' ? '' : c.fields[k])}</p>`).join('')}</details>`;
    }

    /** The playtest as it is played, beside the list of its scenes. */
    liveHtml() {
        const { scripts, at, turns, saying } = this.live; const s = scripts[at]; if (!s) return '';
        const char = this.d.name || t('unnamed.card'); const names = this.names(char);
        return `<section class="cs-panel" aria-live="off"><h4>${esc(t('pt.scene', { i: at + 1, n: scripts.length, title: tOr(`pt.s.${s.title}`, s.title) }))}</h4>
            <div class="cs-chat">${message(char, chatText(this.c.fields.first_mes, names), { art: this.d.art })}${turns.map(x => `${message(t('rep.you'), chatText(x.user, names), { mine: true })}${message(char, chatText(x.reply, names), { art: this.d.art })}`).join('')}
            ${saying ? `${message(t('rep.you'), chatText(saying, names), { mine: true })}${message(char, thinking, { art: this.d.art })}` : ''}</div></section>`;
    }
    names(char) { return { char, user: playerName(langOf(`${this.c.fields.description} ${this.c.fields.first_mes}`)) }; }

    /** The four scenes, beside the findings, as a chat shows them: a finding's "Conflict, turn 2" goes to that turn. */
    transcriptsHtml(h) {
        const char = this.d.name || t('unnamed.card'); const user = t('rep.you'); const names = this.names(char);
        return `<section class="cs-panel" data-fold="tx"><h4>${t('rep.tx')}</h4>
            ${h.transcripts.map(s => `<section id="cs-tx-${slug(s.title)}"><h5>${esc(tOr(`pt.s.${s.title}`, s.title))}</h5><div class="cs-chat cs-transcript">${s.turns.map((x, i) => `<div class="cs-turn" id="cs-tx-${slug(s.title)}-${i + 1}"><span class="cs-sr">${t('rep.turnN', { n: i + 1 })}</span>
                ${message(user, chatText(x.user, names), { mine: true })}${message(char, chatText(x.reply, names), { art: this.d.art })}${x.fired.length ? `<span class="cs-fired">${esc(t('rep.fired', { x: list(x.fired) }))}</span>` : ''}</div>`).join('')}</div></section>`).join('')}</section>`;
    }

    health() {
        this.live = null; this.testing = true;
        return this.run(t('run.playtest'), async (signal, step) => {
            const c = this.c;
            const entry = pickLoreEntry(c.lore, c.fields.first_mes);
            const lang = langOf(`${c.fields.description} ${c.fields.first_mes}`); const name = playerName(lang);
            // Test what is on screen: edits made after saving go into the saved card first.
            step(t('run.update'));
            await this.push();
            step(t('run.lines'));
            const scripts = await ask(ctx(), scriptsPrompt({ brief: c.brief, fields: c.fields, entry, lang }), raw => readScripts(raw, entry, lang), signal);
            const onTurn = (at, turns, saying) => { this.live = { scripts, at, turns: [...turns], saying }; this.render(); this.b.$('.cs-beside')?.scrollTo({ top: 1e6 }); };
            const transcripts = await runPlaytest({ avatar: c.saved?.avatar, scripts, signal, personaName: name, onProgress: step, onTurn, onStop: () => this.ctl.abort(), card: { name: this.d.name, fields: c.fields, lore: c.lore } });
            if (this.live) this.live.judging = true;
            if (signal.aborted) throw new Error('Stopped.'); // a half-run playtest must not replace the last report
            const findings = codeFindings(transcripts, this.d.answers, { name, charName: this.d.name?.trim() || '', cardText: `${c.fields.description}\n${c.fields.note}` });
            const unjudged = []; let why = null; // scenes nobody read: the report says so
            for (const [i, tr] of transcripts.entries()) {
                if (signal.aborted) break;
                if (fatal(why)) { unjudged.push(tr.title); continue; } // no key or no money: the next would fail as well
                step(t('run.judge', { i: i + 1, n: transcripts.length }));
                try {
                    const j = await ask(ctx(), judgePrompt({ transcript: tr, brief: c.brief, examples: c.fields.mes_example, note: c.fields.note, description: c.fields.description, personality: c.fields.personality }), raw => readJudge(raw, tr), signal);
                    findings.push(...judgeFindings(tr, j));
                } catch (e) { if (signal.aborted) throw e; unjudged.push(tr.title); why = e; console.warn('[Cardsmith] judge', e); }
            }
            if (signal.aborted) throw new Error('Stopped.');
            c.health = { at: Date.now(), report: { ...buildReport(findings, { unjudged }), ...(why ? { why: String(why.message ?? why) } : {}) }, transcripts };
        }, HEALTH).finally(() => { this.live = null; this.testing = false; });
    }

    /** Edits made since the card was saved go into the saved character and its lorebook. */
    async push() {
        const c = this.c; if (!c.saved || alone()) return;
        await updateSavedCard(c.saved.avatar, c.fields);
        await updateSavedLore(c.saved.book, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(this.d.answers).join(' ')) }));
        c.saved.of = this.print;
    }

    applyFix(id) {
        const f = this.c.health?.report.items.find(x => x.id === id);
        if (!f?.fields?.length) return;
        const problem = `${f.fix}${f.quote ? ` Example from the playtest: "${f.quote.slice(0, 200)}"` : ''}`;
        return this.run(t('run.fixing'), async (signal, step) => {
            const c = this.c; const base = { book: this.d.book, answers: this.d.answers, name: this.d.name, brief: c.brief };
            const fields = { ...c.fields }; const lore = structuredClone(c.lore); const was = []; let extra2; // changed together, once every part is written
            for (const field of f.fields) {
                if (field === 'lore_keys') {
                    // Only the entry that did not fire: new keywords, everything else in the lorebook stays as it is.
                    const e = lore.find(x => x.comment === f.extra);
                    if (!e) throw new Error('That lorebook entry is no longer in the card.');
                    step(t('run.keysFor', { x: e.comment }));
                    const others = lore.filter(x => x !== e).flatMap(x => x.keys);
                    let got = await ask(ctx(), keysPrompt({ entry: e, question: f.quote, others }), readKeys, signal);
                    if (got.keys.length < 2) { // too many everyday words: ask once more, naming them
                        const again = await ask(ctx(), keysPrompt({ entry: e, question: f.quote, others, rejected: got.rejected }), readKeys, signal);
                        got = { keys: [...new Set([...got.keys, ...again.keys])] };
                    }
                    // No word a player would type is specific to it: it is a core idea, so send it every time.
                    if (!got.keys.length) { e.constant = true; extra2 = 'rep.alwaysOn'; } else e.keys = got.keys;
                } else {
                    step(t('run.field', { f: labelOf(field).toLowerCase() }));
                    fields[field] = await ask(ctx(), fixPrompt({ ...base, field, text: c.fields[field], problems: [problem] }), readFix, signal);
                    was.push([field, c.fields[field]]);
                }
            }
            if (signal.aborted) throw new Error('Stopped.');
            this.keep('undo.fix', [...f.fields.map(x => (x === 'lore_keys' ? 'lore' : `fields.${x}`)), 'health'], () => ({ f: list(f.fields.map(x => labelOf(x === 'lore_keys' ? 'lore' : x).toLowerCase())) }));
            Object.assign(c, { fields, lore }); Object.assign(f, { applied: true, was, ...(extra2 ? { extra2 } : {}) });
            await this.push();
        }, HEALTH, id);
    }

    /** The Contract's reply length vs the user's response length setting; cut-off replies look like a broken card. */
    lengthTip() {
        const c = ctx(); const paras = maxParagraphs(this.d.answers['contract.narration']);
        if (!paras || c.mainApi !== 'openai') return '';
        const have = Number(c.chatCompletionSettings.openai_max_tokens) || 0; const need = tokensForParagraphs(paras);
        if (have >= need) return '';
        return `<div class="cs-callout">${t('len.cut', { paras, need, have, min: Math.ceil(need / 100) * 100 })}</div>`;
    }

    /** An answer from the model for one field, in place of the text there; the text before it can be put back. */
    replace(field, text) {
        this.keep('undo.fix', [`fields.${field}`], () => ({ f: labelOf(field).toLowerCase() })); this.changed[field] = this.c.fields[field]; this.c.fields[field] = text;
    }

    fixBtn(k) { return this.btn('fix', t('f.fixAi'), { off: Boolean(this.working), extra: `data-f="${k}"` }); }

    fieldsHtml(problems) {
        const c = this.c;
        const byField = (f) => problems.filter(p => p.field === f);
        const fix = (k, probs) => `<div class="cs-field-fix ${probs.some(p => p.level === 'error') ? 'cs-bad' : ''}"><div>${probs.map(p => `<p class="cs-${p.level}">${esc(problemText(p))}</p>`).join('')}</div>${this.loadingHtml(CARD, k) || this.fixBtn(k)}</div>`;
        const lore = byField('lore');
        return `${FIELDS.map(([k]) => {
                const probs = byField(k);
                return `<div class="cs-field">
                    <div class="cs-q-head"><label for="cs-f-${k}">${labelOf(k)}</label><span class="cs-tok">${this.tokens[k] != null ? t('f.tokens', { n: this.tokens[k] }) : ''}</span><span class="cs-dim">${t(`field.${k}.help`)}</span></div>
                    <textarea id="cs-f-${k}" class="text_pole cs-plain" data-cfield="${k}">${esc(c.fields[k] ?? '')}</textarea>
                    ${this.changed[k] !== undefined ? this.changesHtml([[k, this.changed[k]]]) : ''}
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

    problems(c = this.c) {
        const total = c === this.d.card && ALWAYS_SENT.every(k => this.tokens[k] != null) ? ALWAYS_SENT.reduce((s, k) => s + this.tokens[k], 0) : null;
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
            step(t('run.drafting')); const from = this.now();
            const brief = await ask(ctx(), briefPrompt({ book: this.d.book, answers: this.d.answers, name: this.d.name }), readBrief, signal);
            if (this.c.brief) this.keep('undo.brief', ['brief', 'briefFrom']);
            this.c.brief = brief; this.c.briefFrom = from;
        }, BRIEF);
    }

    /**
     * Write the card. It grows in c.part, piece by piece, and takes the place of the card only when it is whole: a call that
     * fails halfway costs nothing, and going on starts at the piece that failed. fresh: not the one begun before. brief: from
     * the answers again, not from the brief as it stands.
     */
    write({ fresh = false, brief = false } = {}) {
        const c = this.c; if (this.working) return undefined; if (this.b.filling) { this.b.status(t('wait'), true); return undefined; }
        if (fresh || !this.halfway) c.part = { ...this.now(), of: this.asked, name: this.d.name, fields: {}, lore: null, fixed: [], got: brief ? {} : { brief: true } };
        this.writing = true;
        return this.run(t('run.writing'), async (signal, step) => {
            const p = c.part; const base = () => ({ book: this.d.book, answers: p.answers, name: p.name, brief: p.brief });
            const piece = async (k, text, fn) => { if (p.got[k]) return; step(t(text)); await fn(); if (signal.aborted) throw new Error('Stopped.'); p.got[k] = true; this.save(); };
            const core = () => Object.fromEntries(['description', 'personality', 'scenario', 'note'].map(k => [k, p.fields[k]]));
            await piece('brief', 'run.briefFirst', async () => { p.brief = await ask(ctx(), briefPrompt(base()), readBrief, signal); });
            await piece('core', 'run.core', async () => { p.fields = { ...p.fields, ...await ask(ctx(), corePrompt(base()), readCore, signal) }; });
            await piece('first', 'run.first', async () => { p.fields.first_mes = await ask(ctx(), openingPrompt({ ...base(), core: core() }), readOpening, signal); });
            await piece('talk', 'run.examples', async () => { p.fields.mes_example = await ask(ctx(), examplesPrompt({ ...base(), core: core() }), readExamples, signal); });
            // Made from a book: its own entries, already checked against the text, rather than new ones.
            await piece('lore', 'run.lore', async () => { p.lore = this.d.book?.lore?.length ? structuredClone(this.d.book.lore) : await ask(ctx(), lorePrompt(base()), readLore, signal); });
            // One automatic repair pass for hard errors, so a beginner gets a clean card without knowing the rules.
            await piece('check', 'run.check', async () => {
                for (const f of AUTO_FIX) {
                    const errs = this.problems(p).filter(x => x.field === f && x.level === 'error');
                    if (!errs.length || p.fixed.includes(f)) continue;
                    step(t('run.fixField', { f: labelOf(f).toLowerCase() }));
                    p.fields[f] = await ask(ctx(), fixPrompt({ ...base(), field: f, text: p.fields[f], problems: errs.map(x => x.text) }), readFix, signal);
                    p.fixed.push(f); // the field key; shown in the UI language
                }
            });
            if (this.has) this.keep('undo.rewrite', ['brief', 'briefFrom', 'fields', 'lore', 'fixed', 'from', 'health']);
            const from = { answers: p.answers, brief: p.brief };
            Object.assign(c, { brief: p.brief, fields: p.fields, lore: p.lore, fixed: p.fixed, from, health: null }); if (brief) c.briefFrom = from;
            delete c.part; this.changed = {}; this.warn = null;
        }, CARD).finally(() => { this.writing = false; });
    }

    /** What the card is written from, as it stands now; a card begun from something else is not gone on with. */
    get asked() { return tag(JSON.stringify([this.d.name?.trim() ?? '', this.c.brief, Object.entries(this.d.answers).filter(([, v]) => v?.trim()).sort()])); }
    get halfway() { return Boolean(this.c.part) && this.c.part.of === this.asked; }

    fix(field) {
        const probs = this.problems().filter(p => p.field === field);
        if (!probs.length) return;
        return this.run(t('run.fixing'), async (signal, step) => {
            step(t('run.field', { f: labelOf(field).toLowerCase() }));
            const base = { book: this.d.book, answers: this.d.answers, name: this.d.name, brief: this.c.brief, problems: probs.map(p => p.text) };
            if (field === 'lore') {
                // Only the entries something is wrong with: the others may be the user's own, or already looked over.
                const old = this.c.lore; const lore = [...old]; const all = flagged(old, probs);
                for (let n = 0; n < all.length; n += 10) { // a book's lorebook can have dozens
                    const at = all.slice(n, n + 10);
                    const got = await ask(ctx(), loreFixPrompt({ ...base, lore, at }), raw => { const out = readLore(raw); if (out.length !== at.length) throw new Error('The model returned no usable lorebook entries.'); return out; }, signal);
                    got.forEach((e, k) => { lore[at[k]] = { ...lore[at[k]], ...e }; });
                }
                this.keep('undo.lore', ['lore']); this.c.lore = lore; return;
            }
            const text = await ask(ctx(), fixPrompt({ ...base, field, text: this.c.fields[field] }), readFix, signal);
            this.replace(field, text);
        }, CARD, field);
    }

    saveToTavern() {
        if (this.b.askName(SAVE)) return;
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
                art: this.d.art,
            });
            c.saved = { ...res, of: this.print };
        }, SAVE);
    }

    /** The card as a PNG file, the way SillyTavern exports characters, with the lorebook inside. */
    downloadPng() {
        return this.run(t('run.downloading'), async () => {
            const c = this.c; const a = this.d.answers; const name = this.d.name?.trim() || t('unnamed.card');
            const book = characterBook(c.saved?.book || `${name} (Cardsmith)`, loreEntries(c.lore, await entryTemplate(), { cjk: hasCjk(Object.values(a).join(' ')) }));
            const card = cardJson({ name, fields: c.fields, creatorNotes: creatorNotes(a), book, cardsmith: { version: 1, answers: a, brief: c.brief } });
            downloadFile(await cardPng(name, card, this.d.art), fileName(name, 'png'), 'image/png');
        }, SAVE);
    }

    // ---------- events ----------
    onClick(btn) {
        const act = btn.dataset.cact; const c = this.c;
        if (this.common(act)) return;
        if (act === 'brief') this.draftBrief();
        else if (act === 'write') this.write();
        else if (act === 'rewrite') this.write({ fresh: true });
        else if (act === 'update-card') this.write({ fresh: true, brief: this.since(c.briefFrom ?? c.from).length > 0 });
        else if (act === 'stale-ok') { c.from = this.now(); this.save(); this.render(); }
        else if (act === 'part-drop') { delete c.part; this.notice = ''; this.settle(); this.save(); this.render(); }
        else if (act === 'fix') this.fix(btn.dataset.f);
        else if (act === 'save') this.saveToTavern();
        else if (act === 'push') this.run(t('run.saving'), async (_signal, step) => { step(t('run.update')); await this.push(); }, SAVE);
        else if (act === 'png') this.downloadPng();
        else if (act === 'health') this.health();
        else if (act === 'apply') this.applyFix(btn.dataset.id);
        else if (act === 'limits-ok') { c.limitsOk = true; this.save(); this.render(); }
        else if (act === 'limits-edit') { this.b.goTo(1, 'contract.content_limits'); }
        else if (act === 'lore-add') {
            c.lore.push({ comment: t('lore.new'), keys: [], content: '' }); this.save(); this.render();
            const n = this.el.querySelector(`#cs-l-${c.lore.length - 1}-comment`); n?.focus({ preventScroll: true }); n?.select(); reveal(n?.closest('.cs-lore'), 'center');
        }
        else if (act === 'lore-del') { this.takeOut(Number(btn.dataset.i)); this.save(); this.render(); }
        else if (act === 'open') this.run(t('run.opening'), async () => {
            await this.push();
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
            const at = this.$(`#cs-tx-${CSS.escape(btn.dataset.t)}`) ?? this.$(`#cs-tx-${CSS.escape(btn.dataset.t.replace(/-\d+$/, ''))}`);
            this.b.root.querySelectorAll('.cs-turn.cs-here').forEach(x => x.classList.remove('cs-here')); at?.classList.add('cs-here');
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
        this.past.fwd = []; this.save(); // typed over: there is nothing to do again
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
// A finding's title and advice in the UI language. The report keeps them in English (playtest.js CHECKS), and names what a
// good card does; a failed check is named after what went wrong.
const titleOf = (f) => tOr(f.ok ? `pt.${f.id}` : `pt.${f.id}.bad`, f.title);
const fixOf = (f) => (!f.fix ? '' : f.fixKey ? t(f.fixKey) : tOr(`pt.${f.id}.fix`, f.fix));
/** What the card itself still has to answer for. */
const toFix = (r) => r.items.filter(f => !f.ok && !f.advisory && f.cause === 'card' && !f.applied);
