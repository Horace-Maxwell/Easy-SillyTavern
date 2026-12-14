// The last step of the World Bible: write the lorebook -> check -> save it into SillyTavern or download it.
import { askJson } from './model.js';
import { hasCjk } from './card.js';
import { TYPES, TYPE_ORDER, worldCorePrompt, worldPeoplePrompt, readWorld, worldBook, checkWorld } from './world.js';
import { saveWorld, activateWorld, entryTemplate } from './compat.js';
import { downloadFile, fileName } from './export.js';

const ctx = () => SillyTavern.getContext();
const alone = () => Boolean(ctx().standalone);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

export class WorldStep {
    constructor(bible) {
        this.b = bible;
        this.ctl = null;
        this.working = '';
        this.workingStep = 0;
        this.notice = '';
        this.constTokens = null;
    }
    get d() { return this.b.d; }
    get w() {
        this.d.world ??= { lore: [], saved: null };
        return this.d.world;
    }
    get name() { return this.d.name?.trim() || 'Unnamed world'; }
    get cjk() { return hasCjk(Object.values(this.d.answers).join(' ')); }
    save() { ctx().saveSettingsDebounced(); }

    render(el) {
        this.el = el ?? this.el;
        const f = document.activeElement; const keep = f && this.el.contains(f) && f.id ? { id: f.id, s: f.selectionStart, e: f.selectionEnd } : null;
        this.paint();
        if (keep) { const n = document.getElementById(keep.id); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch { /* checkbox */ } } }
    }

    paint() {
        const w = this.w; const has = w.lore.length > 0; const busy = Boolean(this.working); const solo = alone();
        const empty = !Object.values(this.d.answers).some(v => v?.trim());
        const problems = has ? checkWorld(w.lore, { tokens: this.constTokens }) : [];
        const next = !has ? 1 : !w.saved ? 3 : 0;
        const steps = [['Lorebook', has ? 'done' : 'todo'], ['Check', !has ? 'todo' : problems.length ? 'warn' : 'done'], [solo ? 'Download' : 'Save', w.saved ? 'done' : 'todo']];
        const cur = (n) => (n === next ? 'cs-current' : '');
        this.el.innerHTML = `
            <header class="cs-ch-head">
                <h3>Write the lorebook <small class="cs-cn">出世界书</small></h3>
                <p>Turns your World Bible into a lorebook: an overview and rules that are always sent, and entries for places, powers and people that are sent when they come up in the chat. <span class="cs-dim">Two model calls.</span></p>
            </header>
            <ol class="cs-steps" aria-label="Steps">${steps.map(([name, st], i) => `<li class="cs-st-${st} ${i + 1 === next ? 'cs-st-next' : ''}">
                <button type="button" class="cs-st-btn" data-cact="goto" data-n="${i + 1}" ${i + 1 === next ? 'aria-current="step"' : ''}>
                <span class="cs-st-mark" aria-hidden="true">${st === 'done' ? '✓' : st === 'warn' ? '!' : i + 1}</span>${name}</button></li>`).join('')}</ol>
            ${empty ? '<p class="cs-error">The World Bible is empty. Answer at least the first chapter, or use "Fill every blank".</p>' : ''}

            <section class="cs-step ${cur(1)}" id="cs-step-1">
                <h4>1. Lorebook</h4>
                <div class="cs-row">
                    <button class="menu_button ${has ? '' : 'cs-primary'}" data-cact="write" ${busy || empty ? 'disabled' : ''}>${has ? 'Write it again' : 'Write the lorebook'}</button>
                    ${has ? `<span class="cs-dim">${w.lore.length} entries. Always sent with every message: <b>${this.constTokens ?? '…'}</b> tokens (rough estimate).</span>` : ''}
                </div>
                ${this.loadingHtml(1)}
                ${this.notice ? `<p class="cs-notice" role="alert">${this.notice}</p>` : ''}
                ${has ? this.entriesHtml() : ''}
            </section>

            ${has ? `<section class="cs-step ${problems.some(p => p.level === 'error') ? 'cs-current' : ''}" id="cs-step-2">
                <h4>2. Check</h4>
                ${problems.length ? `<ul class="cs-problems">${problems.map(p => `<li class="cs-${p.level}"><b>${p.level === 'error' ? 'Fix' : 'Look'}</b> ${esc(p.text)}</li>`).join('')}</ul>
                    <div class="cs-row"><button class="menu_button" data-cact="fix" ${busy ? 'disabled' : ''}>Write it again, avoiding these</button> <span class="cs-dim">Or edit the entries above; the checks rerun as you type.</span></div>`
                    : '<p class="cs-good">No problems found by the checks.</p>'}
                <p class="cs-dim">These checks are rules in code: keywords, always-on size, entries that never name their subject. They don't judge the story.</p>
            </section>

            <section class="cs-step ${cur(3)}" id="cs-step-3">
                <h4>3. ${solo ? 'Download' : 'Save'}</h4>
                ${solo ? `${w.saved ? `<p class="cs-good">Downloaded <b>${esc(w.saved.file)}</b>.</p>` : ''}
                    <p class="cs-dim">In SillyTavern, open <i>World Info</i> (the book icon at the top), press <i>Import World Info</i> and choose this file. Then pick it in the list of active worlds to use it in every chat, or link it to a character. RisuAI and Agnai import the same file.</p>
                    <div class="cs-row"><button class="menu_button ${w.saved ? '' : 'cs-primary'}" data-cact="save" ${busy ? 'disabled' : ''}>${w.saved ? 'Download again' : 'Download the lorebook (.json)'}</button></div>`
                : w.saved ? `<p class="cs-good">Saved as the lorebook <b>${esc(w.saved.book)}</b>${w.saved.active ? ', on for every chat' : ''}.</p>
                    <p class="cs-dim">${w.saved.active ? 'It is now one of SillyTavern\'s active worlds, so its entries come up in any chat. Turn it off in World Info when you don\'t want it.' : 'Turn it on for every chat, or open a character and link it in the character\'s lorebook settings (the globe icon).'} Changed something here? Save again.</p>
                    <div class="cs-row">${w.saved.active ? '' : '<button class="menu_button cs-primary" data-cact="activate">Turn it on for every chat</button>'}
                    <button class="menu_button" data-cact="json" ${busy ? 'disabled' : ''}>Download as .json</button>
                    <button class="menu_button" data-cact="save" ${busy ? 'disabled' : ''}>Save the changes</button></div>`
                : `<div class="cs-row"><button class="menu_button cs-primary" data-cact="save" ${busy || !has ? 'disabled' : ''}>Save to SillyTavern</button>
                    <button class="menu_button" data-cact="json" ${busy || !has ? 'disabled' : ''}>Download as .json</button>
                    ${!has ? '<span class="cs-dim">Write the lorebook first.</span>' : problems.some(p => p.level === 'error') ? '<span class="cs-dim">There are still problems marked "Fix". You can save anyway.</span>' : ''}</div>`}
                ${this.loadingHtml(3)}
            </section>` : ''}`;
        if (has) this.countTokens();
    }

    entriesHtml() {
        const lore = this.w.lore;
        return TYPE_ORDER.map(t => {
            const idx = lore.map((e, i) => (e.type === t ? i : -1)).filter(i => i >= 0);
            if (!idx.length) return '';
            return `<h5 class="cs-group">${esc(TYPES[t].label)} <small class="cs-cn">${esc(TYPES[t].cn)}</small> <span class="cs-dim">${esc(TYPES[t].help)}</span></h5>
                ${idx.map(i => { const e = lore[i]; return `<div class="cs-lore">
                    <input class="text_pole" id="cs-l-${i}-comment" data-lore="${i}" data-part="comment" value="${esc(e.comment)}" aria-label="Entry title">
                    <input class="text_pole" id="cs-l-${i}-keys" data-lore="${i}" data-part="keys" value="${esc(e.keys.join(', '))}" aria-label="Keywords, separated by commas" title="Keywords, separated by commas" placeholder="${e.constant ? 'Not needed: always on' : 'Keywords, separated by commas'}">
                    <textarea class="text_pole" rows="3" id="cs-l-${i}-content" data-lore="${i}" data-part="content" aria-label="Entry text">${esc(e.content)}</textarea>
                    <label class="cs-toggle" title="Always on: sent with every message, keywords or not"><input type="checkbox" id="cs-l-${i}-constant" data-lore="${i}" data-part="constant" ${e.constant ? 'checked' : ''}> Always on</label>
                    <button class="cs-link" data-cact="lore-del" data-i="${i}">Remove</button>
                </div>`; }).join('')}`;
        }).join('') + '<div class="cs-row"><button class="menu_button" data-cact="lore-add">Add an entry</button></div>';
    }

    loadingHtml(n) {
        if (!this.working || this.workingStep !== n) return '';
        const s = Math.round((Date.now() - this.startedAt) / 1000);
        return `<div class="cs-loading" role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${esc(this.working)}</span> <span class="cs-elapsed cs-dim">${s}s</span> <button class="cs-link" data-cact="stop">Stop</button></div>`;
    }

    async countTokens() {
        const text = this.w.lore.filter(e => e.constant).map(e => e.content).join('\n');
        if (this._tokFor === text) return;
        this._tokFor = text;
        try { this.constTokens = await ctx().getTokenCountAsync(text); } catch { this.constTokens = Math.ceil(text.length / 4); }
        this.render();
    }

    async run(label, fn, stepNo) {
        if (this.working) return;
        this.ctl = new AbortController();
        this.notice = ''; this.workingStep = stepNo; this.startedAt = Date.now();
        const tick = setInterval(() => { const el = this.el?.querySelector('.cs-elapsed'); if (el) el.textContent = `${Math.round((Date.now() - this.startedAt) / 1000)}s`; }, 1000);
        try { await fn(this.ctl.signal, (t) => { this.working = `${label}: ${t}`; this.render(); }); }
        catch (e) { this.notice = `<span class="cs-error">${esc(this.ctl.signal.aborted ? 'Stopped.' : `Could not finish: ${e.message || e}`)}</span>`; }
        finally {
            clearInterval(tick); this.working = ''; this.save(); this.render();
            this.el?.querySelector('.cs-current, .cs-notice')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }

    write(problems = []) {
        return this.run('Writing', async (signal, step) => {
            const base = { answers: this.d.answers, name: this.d.name, problems };
            step('overview, rules, places and powers (1 of 2)…');
            const core = await askJson(ctx(), worldCorePrompt(base), readWorld, signal);
            step('people, daily life, the past and hooks (2 of 2)…');
            const rest = await askJson(ctx(), worldPeoplePrompt({ ...base, core }), readWorld, signal);
            this.w.lore = [...core, ...rest.filter(e => e.type !== 'overview')];
            this.w.saved = null;
        }, 1);
    }

    async book() { return worldBook(this.w.lore, await entryTemplate(), { cjk: this.cjk }); }

    saveIt() {
        return this.run('Saving', async (_signal, step) => {
            step(alone() ? 'making the file…' : 'creating the lorebook…');
            const keepName = !alone() && this.w.saved?.book; // saving again updates the same lorebook
            const res = keepName ? await this.update(keepName) : await saveWorld({ name: this.name, data: await this.book() });
            this.w.saved = { ...this.w.saved, ...res };
        }, 3);
    }

    async update(book) {
        await ctx().saveWorldInfo(book, await this.book(), true);
        return { book };
    }

    downloadJson() {
        return this.run('Downloading', async () => {
            downloadFile(new TextEncoder().encode(JSON.stringify(await this.book(), null, 2)), fileName(this.w.saved?.book || this.name, 'json'), 'application/json');
        }, 3);
    }

    onClick(btn) {
        const act = btn.dataset.cact; const w = this.w;
        if (act === 'write') this.write();
        else if (act === 'fix') this.write(checkWorld(w.lore, { tokens: this.constTokens }).map(p => p.text));
        else if (act === 'save') this.saveIt();
        else if (act === 'json') this.downloadJson();
        else if (act === 'activate') this.run('Turning on', async () => { await activateWorld(w.saved.book); w.saved.active = true; }, 3);
        else if (act === 'stop') this.ctl?.abort();
        else if (act === 'lore-add') { w.lore.push({ type: 'custom', comment: 'New entry', keys: [], content: '', constant: false }); this.save(); this.render(); }
        else if (act === 'lore-del') { w.lore.splice(Number(btn.dataset.i), 1); this.save(); this.render(); }
        else if (act === 'goto') this.el.querySelector(`#cs-step-${btn.dataset.n}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    onInput(t) {
        const e = this.w.lore[Number(t.dataset.lore)]; if (!e) return;
        if (t.dataset.part === 'keys') e.keys = t.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
        else if (t.dataset.part === 'constant') { e.constant = t.checked; this.save(); this.render(); return; }
        else e[t.dataset.part] = t.value;
        this.save();
    }

    onIdle() { if (this.w.lore.length) this.render(); }
}
