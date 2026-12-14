// Cardsmith on its own, outside SillyTavern. This file stands in for the parts of SillyTavern the
// extension uses: settings (kept in this browser), the model call (any OpenAI-compatible API),
// saving (a PNG card file to import into SillyTavern) and the playtest (a small prompt of our own).
import { cardJson, characterBook, cardPng, downloadFile, fileName } from '../export.js';
import { buildMessages } from './chat.js';
import { apiBase, blockedMessage, unreachableMessage, isScopeError, scopeMessage, LOOPBACK } from './net.js';
import { isZh, t, tOr } from '../i18n.js';

const STORE = 'cardsmith.settings'; const CONN = 'cardsmith.connection'; const KEY = 'cardsmith.key';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const settings = { cardsmith: read(STORE, undefined) };
if (!settings.cardsmith) delete settings.cardsmith;
// Written 400 ms after the last change; on closing, only a write still pending is flushed, so an idle
// second tab does not overwrite what was saved in another one.
let saveTimer = null;
const flush = () => { saveTimer = null; localStorage.setItem(STORE, JSON.stringify(settings.cardsmith ?? {})); };
const saveSettings = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); };
addEventListener('beforeunload', () => { if (saveTimer !== null) { clearTimeout(saveTimer); flush(); } });

const here = globalThis.location ?? { protocol: '', hostname: 'localhost' };
const tauri = Boolean(globalThis.__TAURI__);
/** The hosted web page (GitHub Pages), as opposed to the desktop app or "Start Cardsmith" on this computer. */
export const hosted = !tauri && !LOOPBACK.test(here.hostname);
/**
 * On a shared https site every page of the same owner shares this browser's storage (all of someone's
 * github.io pages are one origin), so there the key is kept for this tab only, unless the user ticks
 * "Remember the key in this browser".
 */
export const keyInSession = hosted && here.protocol === 'https:';
const session = {
    get: () => { try { return sessionStorage.getItem(KEY) ?? ''; } catch { return ''; } },
    set: (v) => { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch { /* storage is off */ } },
};

export const conn = read(CONN, { preset: 'deepseek', url: 'https://api.deepseek.com', key: '', model: 'deepseek-chat' });
export function saveConn() {
    if (!keyInSession || conn.remember) { localStorage.setItem(CONN, JSON.stringify(conn)); if (keyInSession) session.set(''); return; }
    const { key, ...rest } = conn;
    localStorage.setItem(CONN, JSON.stringify(rest)); session.set(key ?? '');
}
// A key left in this site's storage by an older version moves to the tab's storage.
if (keyInSession && !conn.remember) { conn.key = session.get() || conn.key || ''; saveConn(); }
const connected = () => Boolean(conn.url && conn.model);
/** Fires "ok" when a model call works, so the page can show the connection as live again. */
export const connEvents = new EventTarget();

// Served by standalone/serve.mjs, requests go through it (no CORS trouble, the key stays on this machine).
// The relay only ever runs on this computer, so the hosted page does not look for it.
let viaServer = null;
async function useServer() {
    if (viaServer === null) {
        if (hosted) viaServer = false;
        else { try { const r = await fetch('/api/ping'); viaServer = r.ok && (await r.text()).trim() === 'ok'; } catch { viaServer = false; } }
    }
    return viaServer;
}

async function api(path, body, signal) {
    const url = apiBase(conn.url);
    const target = `${url}/${path === 'models' ? 'models' : 'chat/completions'}`;
    const headers = { 'Content-Type': 'application/json' }; if (conn.key) headers.Authorization = `Bearer ${conn.key}`;
    const init = path === 'models' ? { headers, signal } : { method: 'POST', headers, body: JSON.stringify(body), signal };
    const zh = isZh();
    let res;
    if (globalThis.__TAURI__?.http) {
        // The desktop app: the request is made by the app itself (Rust), so no CORS, and local models work too.
        try { res = await globalThis.__TAURI__.http.fetch(target, init); } catch (e) {
            if (signal?.aborted) throw e;
            const detail = String(e?.message ?? e);
            throw new Error(isScopeError(detail) ? scopeMessage(url, zh) : unreachableMessage(url, detail, zh));
        }
    } else if (await useServer()) {
        res = await fetch(`/api/${path === 'models' ? 'models' : 'chat'}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Cardsmith': '1' }, body: JSON.stringify({ url, key: conn.key, body }) });
    } else {
        // The hosted web page: straight from the browser, which works only if the API allows CORS.
        try { res = await fetch(target, init); } catch (e) { if (signal?.aborted) throw e; throw new Error(blockedMessage(url, zh)); }
    }
    const text = await res.text();
    let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) throw new Error(`status ${res.status}: ${j?.error?.message ?? j?.error ?? text.slice(0, 200)}`);
    if (!j) throw new Error('The API did not reply with JSON. Check the address.');
    return j;
}

/** One chat completion. Takes Cardsmith's {system, user} prompts, or ready-made messages. */
async function chat({ system, user, messages, maxTokens, temperature }, signal) {
    if (!connected()) throw new Error('No model is connected yet. Press "Connect a model" at the top.');
    const ask = (max) => api('chat', {
        model: conn.model, stream: false, max_tokens: max, temperature,
        messages: messages ?? [{ role: 'system', content: system }, { role: 'user', content: user }],
    }, signal);
    let j = await ask(maxTokens);
    // Reasoning models (deepseek-reasoner, R1, QwQ…) can spend the whole limit thinking and answer nothing:
    // give them one more go with room to finish.
    const cut = (r) => r.choices?.[0]?.finish_reason === 'length' && !String(r.choices?.[0]?.message?.content ?? '').trim();
    // Capped at 8192, the most many reasoning endpoints accept; if even that is refused, say why.
    if (cut(j) && maxTokens) j = await ask(Math.min(Math.max(maxTokens * 4, 4096), 8192)).catch(e => { if (/^status 400\b/.test(e.message)) return j; throw e; });
    if (cut(j)) throw new Error('The model used all its tokens thinking and gave no answer. Pick a model that does not think first (for DeepSeek: deepseek-chat).');
    if (!conn.ok) { conn.ok = true; saveConn(); connEvents.dispatchEvent(new Event('ok')); }
    return String(j.choices?.[0]?.message?.content ?? j.choices?.[0]?.text ?? '');
}

export async function listModels() {
    let j;
    // Some services (Zhipu) have no model list; then the name is typed by hand.
    try { j = await api('models'); } catch (e) { if (/^status 404\b/.test(e.message)) return []; throw e; }
    return (j.data ?? j.models ?? []).map(m => m.id ?? m.name).filter(Boolean).sort();
}

// No temperature (some reasoning models refuse one), and room for a model that thinks before it answers.
export async function testConnection() {
    const reply = await chat({ system: 'Reply with the single word OK.', user: 'Say OK.', maxTokens: 120 });
    return reply.trim();
}

// ---------- saving: a PNG card file ----------

// In the desktop app downloadFile asks where to save and returns the path; closing that window means
// nothing was saved. The name reported is the one the user picked, not the one suggested.
async function saved(pending, file) {
    const where = await pending;
    if (where === null) throw new Error('Not saved: the save window was closed. Press the button again to save.');
    return typeof where === 'string' && where ? where.split(/[\\/]/).pop() || file : file;
}

/** Same shape as compat.js saveCard, but the "saved card" is a file in the Downloads folder. */
export async function saveCard({ name, fields, creatorNotes, lore, cardsmith }) {
    const { entryTemplate } = await import('../compat.js');
    const book = characterBook(`${name} (Cardsmith)`, lore(await entryTemplate()));
    const card = cardJson({ name, fields, creatorNotes, book, cardsmith });
    const suggested = fileName(name, 'png');
    const file = await saved(downloadFile(await cardPng(name, card), suggested, 'image/png'), suggested);
    return { name, avatar: null, book: book.name, file };
}

/** A world is a lorebook file: SillyTavern names the lorebook after the file when it is imported. */
export async function saveWorld({ name, data }) {
    const suggested = fileName(name, 'json');
    const file = await saved(downloadFile(new TextEncoder().encode(JSON.stringify(data, null, 2)), suggested, 'application/json'), suggested);
    return { book: name, file };
}

// ---------- the playtest: plain chats with our own prompt ----------

export async function runPlaytest({ scripts, signal, personaName = 'Traveler', onProgress, card }) {
    const out = [];
    const maxTokens = 700;
    for (const [si, s] of scripts.entries()) {
        if (signal.aborted) break;
        const history = []; const turns = [];
        for (const [ti, text] of s.turns.entries()) {
            if (signal.aborted) break;
            onProgress(t('pt.progress', { i: si + 1, n: scripts.length, title: tOr(`pt.s.${s.title}`, s.title), ti: ti + 1, tn: s.turns.length }));
            history.push({ role: 'user', content: text });
            const { messages, fired } = buildMessages(card, history, personaName);
            let reply = '';
            for (let tries = 0; tries < 2 && !reply.trim() && !signal.aborted; tries++) {
                try { reply = await chat({ messages, maxTokens, temperature: 0.9 }, signal); } catch (e) { if (signal.aborted) break; if (tries) throw e; }
            }
            history.push({ role: 'assistant', content: reply });
            turns.push({ user: text, reply, fired });
        }
        out.push({ ...s, turns });
    }
    return out;
}

// ---------- the SillyTavern context the extension expects ----------

let mount = null;
globalThis.SillyTavern = {
    getContext: () => ({
        standalone: { saveCard, saveWorld, runPlaytest, updateSavedCard: async () => {}, updateSavedLore: async () => {}, restoreFromLog: async () => false },
        cardsmithCall: chat,
        mainApi: 'standalone',
        cardsmithModel: () => conn.model,
        extensionSettings: settings,
        saveSettingsDebounced: saveSettings,
        get onlineStatus() { return connected() && conn.ok ? 'Valid' : 'no_connection'; },
        POPUP_TYPE: { DISPLAY: 1 },
        callGenericPopup: (el) => { mount.replaceChildren(el); return new Promise(() => {}); },
        // Rough count: CJK characters are about one token each, other text about four characters a token.
        getTokenCountAsync: async (s) => { const t = String(s ?? ''); const cjk = (t.match(/[　-鿿가-힯]/g) ?? []).length; return cjk + Math.ceil((t.length - cjk) / 4); },
        characters: [], getCharacters: async () => {}, selectCharacterById: async () => {},
        eventSource: { on() {}, removeListener() {} }, eventTypes: {},
    }),
};

export async function start(el) {
    mount = el;
    const { openStoryBible } = await import('../index.js');
    openStoryBible();
}
