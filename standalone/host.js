// Cardsmith on its own, outside SillyTavern. This file stands in for the parts of SillyTavern the
// extension uses: settings (kept in this browser), the model call (any OpenAI-compatible API),
// saving (a PNG card file to import into SillyTavern) and the playtest (a small prompt of our own).
import { cardJson, characterBook, cardPng, downloadFile, fileName } from '../export.js';
import { buildMessages } from './chat.js';
import { blockedMessage, unreachableMessage } from './net.js';
import { isZh, t, tOr } from '../i18n.js';

const STORE = 'cardsmith.settings'; const CONN = 'cardsmith.connection';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const settings = { cardsmith: read(STORE, undefined) };
if (!settings.cardsmith) delete settings.cardsmith;
let saveTimer = null;
const saveSettings = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => localStorage.setItem(STORE, JSON.stringify(settings.cardsmith ?? {})), 400); };
addEventListener('beforeunload', () => { clearTimeout(saveTimer); localStorage.setItem(STORE, JSON.stringify(settings.cardsmith ?? {})); });

export const conn = read(CONN, { preset: 'deepseek', url: 'https://api.deepseek.com', key: '', model: 'deepseek-chat' });
export const saveConn = () => localStorage.setItem(CONN, JSON.stringify(conn));
const connected = () => Boolean(conn.url && conn.model);

// Served by standalone/serve.mjs, requests go through it (no CORS trouble, the key stays on this machine).
let viaServer = null;
async function useServer() {
    if (viaServer === null) { try { viaServer = (await fetch('/api/ping')).ok; } catch { viaServer = false; } }
    return viaServer;
}

async function api(path, body, signal) {
    const url = conn.url.replace(/\/+$/, '');
    const target = `${url}/${path === 'models' ? 'models' : 'chat/completions'}`;
    const headers = { 'Content-Type': 'application/json' }; if (conn.key) headers.Authorization = `Bearer ${conn.key}`;
    const init = path === 'models' ? { headers, signal } : { method: 'POST', headers, body: JSON.stringify(body), signal };
    const zh = isZh();
    let res;
    if (globalThis.__TAURI__?.http) {
        // The desktop app: the request is made by the app itself (Rust), so no CORS, and local models work too.
        try { res = await globalThis.__TAURI__.http.fetch(target, init); } catch (e) { if (signal?.aborted) throw e; throw new Error(unreachableMessage(url, String(e?.message ?? e), zh)); }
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
    if (!connected()) throw new Error('No model is connected yet. Open "Model" at the top and connect one.');
    const j = await api('chat', {
        model: conn.model, stream: false, max_tokens: maxTokens, temperature,
        messages: messages ?? [{ role: 'system', content: system }, { role: 'user', content: user }],
    }, signal);
    return String(j.choices?.[0]?.message?.content ?? j.choices?.[0]?.text ?? '');
}

export async function listModels() {
    const j = await api('models');
    return (j.data ?? j.models ?? []).map(m => m.id ?? m.name).filter(Boolean).sort();
}

export async function testConnection() {
    const reply = await chat({ system: 'Reply with the single word OK.', user: 'Say OK.', maxTokens: 20, temperature: 0 });
    return reply.trim();
}

// ---------- saving: a PNG card file ----------

// In the desktop app downloadFile asks where to save; closing that window means nothing was saved.
async function saved(pending) {
    if (pending && await pending === null) throw new Error('Not saved: the save window was closed. Press the button again to save.');
}

/** Same shape as compat.js saveCard, but the "saved card" is a file in the Downloads folder. */
export async function saveCard({ name, fields, creatorNotes, lore, cardsmith }) {
    const { entryTemplate } = await import('../compat.js');
    const book = characterBook(`${name} (Cardsmith)`, lore(await entryTemplate()));
    const card = cardJson({ name, fields, creatorNotes, book, cardsmith });
    const file = fileName(name, 'png');
    await saved(downloadFile(await cardPng(name, card), file, 'image/png'));
    return { name, avatar: null, book: book.name, file };
}

/** A world is a lorebook file: SillyTavern names the lorebook after the file when it is imported. */
export async function saveWorld({ name, data }) {
    const file = fileName(name, 'json');
    await saved(downloadFile(new TextEncoder().encode(JSON.stringify(data, null, 2)), file, 'application/json'));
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
