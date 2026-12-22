// Everything Cardsmith needs from SillyTavern that is not on getContext(), in one place,
// so a SillyTavern update that moves something breaks here and nowhere else.
// Verified against SillyTavern 1.19.0.
import { t, tOr } from './i18n.js';

const ctx = () => SillyTavern.getContext();
// Running on its own (standalone/host.js): the same calls, answered without SillyTavern.
const alone = () => ctx().standalone;

// Copy of SillyTavern 1.19's lorebook entry defaults, used only if its own template cannot be loaded.
const FALLBACK_ENTRY = {
    key: [], keysecondary: [], comment: '', content: '', constant: false, vectorized: false, selective: true, selectiveLogic: 0,
    addMemo: false, order: 100, position: 0, disable: false, ignoreBudget: false, excludeRecursion: false, preventRecursion: false,
    matchPersonaDescription: false, matchCharacterDescription: false, matchCharacterPersonality: false, matchCharacterDepthPrompt: false,
    matchScenario: false, matchCreatorNotes: false, delayUntilRecursion: 0, probability: 100, useProbability: true, depth: 4,
    outletName: '', group: '', groupOverride: false, groupWeight: 100, scanDepth: null, caseSensitive: null, matchWholeWords: null,
    useGroupScoring: null, automationId: '', role: 0, sticky: null, cooldown: null, delay: null, triggers: [],
};

export async function entryTemplate() {
    if (alone()) return FALLBACK_ENTRY;
    try {
        const wi = await import('/scripts/world-info.js');
        if (wi.newWorldInfoEntryTemplate && typeof wi.newWorldInfoEntryTemplate === 'object') return wi.newWorldInfoEntryTemplate;
    } catch { /* fall through */ }
    return FALLBACK_ENTRY;
}

function uniqueBookName(base) {
    const names = new Set(ctx().getWorldInfoNames());
    if (!names.has(base)) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} (${i})`)) return `${base} (${i})`;
}

/** Save a world as a new lorebook in SillyTavern. Returns the name it was saved under. */
export async function saveWorld({ name, data }) {
    if (alone()) return alone().saveWorld({ name, data });
    const c = ctx();
    const book = uniqueBookName(name);
    await c.saveWorldInfo(book, data, true);
    await c.updateWorldInfoList();
    return { book };
}

/**
 * Turn global lorebooks on or off through SillyTavern's own lorebook picker, the way a click would, in one change.
 * Not the /world command: that one splits names on commas, and STscript reads | and {{ }} in them.
 * The picker's options are indexes into world_names (SillyTavern 1.19); if that ever changes, nothing is touched.
 * @returns {Promise<boolean>} whether every book is now in the state asked for
 */
async function setGlobalWorlds(names, on) {
    if (!names.length) return true;
    const wi = await import('/scripts/world-info.js');
    const sel = globalThis.$('#world_info');
    const idx = names.map(n => (wi.world_names ?? []).indexOf(n)).filter(i => i >= 0 && sel.find(`option[value="${i}"]`).length);
    if (idx.length !== names.length) return false;
    const val = new Set((sel.val() ?? []).map(String));
    for (const i of idx) { if (on) val.add(String(i)); else val.delete(String(i)); }
    sel.val([...val]).trigger('change');
    return names.every(n => wi.selected_world_info.includes(n) === on);
}

/** Turn a lorebook on for every chat (SillyTavern's global lorebooks). Throws if SillyTavern did not take it. */
export async function activateWorld(book) {
    if (!await setGlobalWorlds([book], true)) throw new Error('SillyTavern did not turn the lorebook on. Turn it on in the World Info panel.');
}

/**
 * Lorebook first, then the character bound to it.
 * @returns {Promise<{name: string, avatar: string, book: string}>}
 */
export async function saveCard({ name, fields, creatorNotes, lore, cardsmith, art }) {
    if (alone()) return alone().saveCard({ name, fields, creatorNotes, lore, cardsmith, art });
    const c = ctx();
    const { cardImage } = await import('./export.js'); const picture = await cardImage(name, art); // first: when it cannot be drawn, nothing has been saved yet
    const book = uniqueBookName(`${name} (Cardsmith)`);
    await c.saveWorldInfo(book, lore(await entryTemplate()), true);
    await c.updateWorldInfoList();

    const fd = new FormData();
    fd.append('ch_name', name);
    fd.append('description', fields.description ?? '');
    fd.append('personality', fields.personality ?? '');
    fd.append('scenario', fields.scenario ?? '');
    fd.append('first_mes', fields.first_mes ?? '');
    fd.append('mes_example', fields.mes_example ?? '');
    fd.append('creator_notes', creatorNotes ?? '');
    fd.append('talkativeness', '0.5');
    fd.append('world', book);
    fd.append('depth_prompt_prompt', fields.note ?? '');
    fd.append('depth_prompt_depth', '4');
    fd.append('depth_prompt_role', 'system');
    fd.append('json_data', JSON.stringify({ data: { extensions: { cardsmith } } }));
    fd.append('avatar', new Blob([picture], { type: 'image/png' }), 'avatar.png');
    const headers = c.getRequestHeaders(); delete headers['Content-Type'];
    const res = await fetch('/api/characters/create', { method: 'POST', headers, body: fd });
    if (!res.ok) throw new Error(`SillyTavern refused to create the character (status ${res.status}).`);
    const avatar = (await res.text()).trim();
    await c.getCharacters();
    return { name, avatar, book };
}

/**
 * SillyTavern's World Info scan settings, for the keyword trial: recursive scan, whole words, case, recursion steps,
 * and the budget (a share of the context). null in the standalone page, or when SillyTavern does not export them.
 */
export async function scanSettings() {
    if (alone()) return null;
    try {
        const wi = await import('/scripts/world-info.js');
        if (typeof wi.world_info_recursive !== 'boolean') return null;
        return { recursive: wi.world_info_recursive, wholeWords: Boolean(wi.world_info_match_whole_words), caseSensitive: Boolean(wi.world_info_case_sensitive), maxSteps: Number(wi.world_info_max_recursion_steps) || 0, budget: Number(wi.world_info_budget) || 25, cap: Number(wi.world_info_budget_cap) || 0 };
    } catch { return null; }
}

// ---------------------------------------------------------------------------------------------
// Stage 3: driving a playtest. These functions are not on getContext(), so they are imported
// directly and checked first; if any is missing the playtest is switched off, card writing still works.

const NEEDS = {
    '/script.js': ['doNewChat', 'sendMessageAsUser', 'deleteCharacterChatByName', 'setUserName', 'saveSettings'],
    '/scripts/personas.js': ['setUserAvatar'],
    '/scripts/world-info.js': ['selected_world_info', 'world_names'],
};
let mods = null;
/** @returns {Promise<string[]>} names of missing functions; empty when the playtest can run */
export async function playtestMissing() {
    if (alone()) return [];
    const missing = []; const got = {};
    for (const [path, names] of Object.entries(NEEDS)) {
        let m = {}; try { m = await import(path); } catch { /* counted below */ }
        for (const n of names) { if (m[n] === undefined) missing.push(`${path.split('/').pop()}: ${n}`); }
        got[path] = m;
    }
    if (!missing.length) mods = { sc: got['/script.js'], per: got['/scripts/personas.js'], wi: got['/scripts/world-info.js'] };
    return missing;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const TEMP_AVATAR = 'cardsmith-tester.png';
const settingsOf = () => ctx().extensionSettings.cardsmith;

function lockScreen(text) {
    let el = document.getElementById('cardsmith_lock');
    if (!el) {
        el = document.createElement('div'); el.id = 'cardsmith_lock';
        el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', t('pt.lock.aria'));
        el.innerHTML = `<div class="cs-lock-box"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span role="status"></span><p>${t('pt.lock')}</p><button class="menu_button">${t('stop')}</button></div>`;
        el._returnFocus = document.activeElement;
        document.body.appendChild(el);
        el.querySelector('button').focus();
    }
    el.querySelector('span').textContent = text;
    return el;
}
const unlockScreen = () => {
    const el = document.getElementById('cardsmith_lock'); if (!el) return;
    const back = el._returnFocus; el.remove();
    if (back?.isConnected) back.focus({ preventScroll: true });
};

/** Resolves when SillyTavern reports this generation finished (or stopped). Register before calling generate; always cancel. */
function generationDone(timeoutMs = 180000) {
    const es = ctx().eventSource; let finish;
    const promise = new Promise(res => {
        finish = () => { es.removeListener('generation_ended', finish); es.removeListener('generation_stopped', finish); clearTimeout(tm); res(); };
        const tm = setTimeout(finish, timeoutMs);
        es.on('generation_ended', finish); es.on('generation_stopped', finish);
    });
    return { promise, cancel: () => finish() };
}

/**
 * Generate and wait until it is really over: the finished event, or (when an error path never shows the
 * stop button and so never fires it) the stop button staying hidden for 3 seconds. A generate() that
 * throws counts as a failed reply, so the caller's retry still runs.
 */
async function generateAndWait(type, signal) {
    const done = generationDone(); let over = false; done.promise.then(() => { over = true; });
    try {
        try { await ctx().generate(type); } catch (e) { console.warn('[Cardsmith] generate failed', e); return; }
        let hidden = 0;
        while (!over && !signal.aborted && hidden < 10) {
            await sleep(300);
            hidden = $('#mes_stop').is(':visible') ? 0 : hidden + 1;
        }
    } finally { done.cancel(); }
}

/** After generation is over: give the last message a moment to settle, then stop when it holds still (or stays empty). */
async function replySettled(before, signal) {
    let prev = null; let empty = 0;
    for (let i = 0; i < 20 && !signal?.aborted; i++) {
        await sleep(250);
        const chat = ctx().chat; const last = chat.at(-1);
        const has = chat.length > before + 1 && !last.is_user && last.mes;
        if (has && last.mes === prev) return;
        if (!has && ++empty >= 3) return;
        prev = has ? last.mes : null;
    }
}

/** Where the character is in SillyTavern's list. The list is empty for a moment whenever it is read again: wait for it instead of taking the character for deleted. */
async function listed(avatar, wait = 8000) {
    for (const end = Date.now() + wait; ;) {
        const i = ctx().characters.findIndex(ch => ch.avatar === avatar);
        if (i >= 0 || Date.now() > end) return i;
        await sleep(200);
    }
}

/** The names of the chats a character has on disk. */
async function chatsOf(avatar) {
    const res = await fetch('/api/characters/chats', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) });
    if (!res.ok) throw new Error(`SillyTavern did not list the chats (status ${res.status}).`);
    return Object.values(await res.json() || {}).filter(x => x?.file_name).map(x => String(x.file_name).replace(/\.jsonl$/, ''));
}

/** Put everything back from the recovery log. Safe to call twice. */
export async function restoreFromLog() {
    if (alone()) return false;
    const log = settingsOf()?.recovery;
    if (!log) return false;
    if (!mods && (await playtestMissing()).length) return false;
    const c = ctx(); const { sc, per } = mods;
    // persona
    if (!log.chatsLeft) try {
        const pu = c.powerUserSettings;
        await per.setUserAvatar(log.persona.avatar, { toastPersonaNameChange: false });
        sc.setUserName(log.persona.name, { toastPersonaNameChange: false });
        pu.persona_description = log.persona.desc; pu.persona_description_position = log.persona.pos;
        if (log.persona.descEntry) pu.persona_descriptions[log.persona.avatar] = log.persona.descEntry; else delete pu.persona_descriptions[log.persona.avatar];
        delete pu.personas[TEMP_AVATAR]; delete pu.persona_descriptions[TEMP_AVATAR];
        await fetch('/api/avatars/delete', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar: TEMP_AVATAR }) });
    } catch (e) { console.warn('[Cardsmith] persona restore', e); }
    // global lorebooks
    // A book deleted since is skipped; the rest come back.
    if (!log.chatsLeft) try { await setGlobalWorlds((log.muted ?? []).filter(n => mods.wi.world_names?.includes(n)), true); } catch (e) { console.warn('[Cardsmith] lorebook restore', e); }
    // back to the original character and chat, then delete the throwaway chats
    if (!log.chatsLeft) try {
        const at = log.origAvatar ? await listed(log.origAvatar) : -1;
        if (at >= 0) {
            await c.selectCharacterById(at); await sleep(600);
            if (log.origChat && c.characters[await listed(log.origAvatar)].chat !== log.origChat) { await c.openCharacterChat(log.origChat); await sleep(600); }
        }
    } catch (e) { console.warn('[Cardsmith] chat restore', e); }
    let left = log.tempChats ?? [];
    for (let round = 0; left.length && round < 3; round++) {
        if (round) await sleep(1000);
        try {
            const ci = await listed(log.charAvatar); if (ci < 0) { left = []; break; } // the character was deleted, and its chats with it
            const own = () => ctx().characterId == ci && c.characters[ci]?.chat;
            // If nothing was open before, the screen is still on a throwaway chat: move to one of the card's own chats first.
            if (left.includes(own())) {
                const keep = (await chatsOf(log.charAvatar)).find(n => !log.tempChats.includes(n));
                if (keep) { await c.openCharacterChat(keep); await sleep(600); }
            }
            for (const chat of left) if (own() !== chat) await sc.deleteCharacterChatByName(ci, chat); // never the chat on screen
            const there = await chatsOf(log.charAvatar); left = left.filter(n => there.includes(n));
        } catch (e) { console.warn('[Cardsmith] delete temp chats', e); }
    }
    // Some could not be deleted: only those are remembered, and the next start tries again, up to three times.
    if (left.length && (log.chatsLeft ?? 0) < 3) settingsOf().recovery = { charAvatar: log.charAvatar, tempChats: left, chatsLeft: (log.chatsLeft ?? 0) + 1 };
    else delete settingsOf().recovery;
    await sc.saveSettings();
    return true;
}

/**
 * Run the scripts against a saved character in throwaway chats.
 * onTurn(scene, turns so far, the line being answered): so the scenes can be watched as they are played.
 * @param {{avatar:string, scripts:Array, signal:AbortSignal, onProgress:(t:string)=>void, onTurn:Function}} o
 * @returns {Promise<Array>} transcripts: [{...script, turns:[{user, reply, fired}]}]
 */
export async function runPlaytest({ avatar, scripts, signal, personaName = 'Traveler', onProgress, onTurn, onStop, card }) {
    if (alone()) return alone().runPlaytest({ scripts, signal, personaName, onProgress, onTurn, card });
    const missing = await playtestMissing();
    if (missing.length) throw new Error(`This SillyTavern version is missing what the playtest needs (${missing.join(', ')}).`);
    const c = ctx(); const { sc, per, wi } = mods;
    if (c.onlineStatus === 'no_connection') throw new Error('SillyTavern is not connected to a model. Connect in API Connections (the plug icon), then run the playtest again.');
    if (c.groupId) throw new Error('Close the group chat first; the playtest needs a one-on-one chat.');
    const ci = c.characters.findIndex(ch => ch.avatar === avatar);
    if (ci < 0) throw new Error('The saved character was not found. Save the card again.');

    // 1. recovery log, written before anything changes
    const pu = c.powerUserSettings; const cur = c.characters[c.characterId];
    settingsOf().recovery = {
        at: Date.now(), charAvatar: avatar, origAvatar: cur?.avatar ?? null, origChat: cur?.chat ?? null,
        persona: { avatar: per.user_avatar, name: c.name1, desc: pu.persona_description, pos: pu.persona_description_position, descEntry: structuredClone(pu.persona_descriptions[per.user_avatar] ?? null) },
        muted: [...wi.selected_world_info], tempChats: [],
    };
    await sc.saveSettings();
    const log = settingsOf().recovery;
    const lock = lockScreen(t('pt.ready'));
    lock.querySelector('button').onclick = () => { lock.querySelector('span').textContent = t('pt.stopping'); onStop?.(); try { ctx().stopGeneration?.(); } catch { /* nothing running */ } };
    const out = [];
    try {
        // 2. neutral persona
        const cv = document.createElement('canvas'); cv.width = cv.height = 1;
        const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
        const fd = new FormData(); fd.append('avatar', blob, TEMP_AVATAR); fd.append('overwrite_name', TEMP_AVATAR);
        const h = c.getRequestHeaders(); delete h['Content-Type'];
        await fetch('/api/avatars/upload', { method: 'POST', headers: h, body: fd });
        pu.personas[TEMP_AVATAR] = personaName;
        pu.persona_descriptions[TEMP_AVATAR] = { description: '', position: 0 };
        await per.setUserAvatar(TEMP_AVATAR, { toastPersonaNameChange: false });
        // 3. mute global lorebooks (the card's own lorebook is bound to the character and stays on)
        if (!await setGlobalWorlds(log.muted, false)) console.warn('[Cardsmith] could not mute the global lorebooks', log.muted);
        // 4. the card
        await c.selectCharacterById(ci); await sleep(800);
        let fired = [];
        const onWi = (entries) => { fired.push(...entries.map(e => e.comment)); };
        c.eventSource.on('world_info_activated', onWi);
        try {
            for (const [si, s] of scripts.entries()) {
                if (signal.aborted) break;
                await sc.doNewChat(); await sleep(700);
                log.tempChats.push(c.characters[await listed(avatar)].chat); await sc.saveSettings();
                const turns = [];
                for (const [ti, text] of s.turns.entries()) {
                    if (signal.aborted) break;
                    const msg = t('pt.progress', { i: si + 1, n: scripts.length, title: tOr(`pt.s.${s.title}`, s.title), ti: ti + 1, tn: s.turns.length });
                    onProgress(msg); lock.querySelector('span').textContent = msg;
                    onTurn?.(si, turns, text);
                    fired = [];
                    const before = ctx().chat.length;
                    await sc.sendMessageAsUser(text, '');
                    await generateAndWait('normal', signal);
                    await replySettled(before, signal);
                    if (!ctx().chat.at(-1)?.mes?.trim() || ctx().chat.at(-1).is_user) { // empty or failed: one retry
                        fired = [];
                        await generateAndWait(ctx().chat.at(-1)?.is_user ? 'normal' : 'swipe', signal);
                        await replySettled(before, signal);
                    }
                    const last = ctx().chat.at(-1);
                    turns.push({ user: text, reply: last && !last.is_user ? String(last.mes ?? '') : '', fired: [...new Set(fired)] });
                    onTurn?.(si, turns, '');
                }
                out.push({ ...s, turns });
            }
        } finally { c.eventSource.removeListener('world_info_activated', onWi); }
    } finally {
        lock.querySelector('span').textContent = t('pt.restoring');
        await restoreFromLog();
        unlockScreen();
    }
    return out;
}

/** Update fields of a saved character in place (used by "Apply fix" after a playtest). */
export async function updateSavedCard(avatar, fields) {
    if (alone() || !avatar) return;
    const c = ctx();
    const data = { data: {} };
    for (const k of ['description', 'personality', 'scenario', 'first_mes', 'mes_example']) if (fields[k] != null) { data[k] = fields[k]; data.data[k] = fields[k]; }
    if (fields.note != null) data.data.extensions = { depth_prompt: { prompt: fields.note, depth: 4, role: 'system' } };
    const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar, ...data }) });
    if (!res.ok) throw new Error(`SillyTavern refused the update (status ${res.status}).`);
    await c.getCharacters();
}

/** Another picture for a saved character. */
export async function updateSavedPicture(avatar, name, art) {
    if (alone() || !avatar) return;
    const c = ctx(); const { cardImage } = await import('./export.js');
    const fd = new FormData(); fd.append('avatar_url', avatar);
    fd.append('avatar', new Blob([await cardImage(name, art)], { type: 'image/png' }), 'avatar.png');
    const headers = c.getRequestHeaders(); delete headers['Content-Type'];
    const res = await fetch('/api/characters/edit-avatar', { method: 'POST', headers, body: fd });
    if (!res.ok) throw new Error(`SillyTavern refused the update (status ${res.status}).`);
    // The browser keeps the old small picture under the same address: ask for it afresh.
    await Promise.allSettled([`/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`, `/characters/${encodeURIComponent(avatar)}`].map(u => fetch(u, { cache: 'reload' })));
    await c.getCharacters();
}

/** Replace the entries of a saved lorebook. */
export async function updateSavedLore(book, data) {
    if (alone() || !book) return;
    await ctx().saveWorldInfo(book, data, true);
}
