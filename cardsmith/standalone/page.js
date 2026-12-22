// The standalone page: the model connection, around the same panel SillyTavern shows.
import { conn, saveConn, listModels, testConnection, start, settings, connEvents, hosted, keyInSession, onAskForModel } from './host.js';
import { t, setLang, onLang, isZh, errText } from '../i18n.js';
import { explain } from '../ui.js';

// The services' own OpenAI-compatible addresses (mainland China endpoints), each with a chat model that is
// not a reasoning model, so a beginner only has to paste a key. "List models" shows the rest. keys: where the key is made.
const PRESETS = {
    deepseek: { url: 'https://api.deepseek.com', model: 'deepseek-chat', keys: 'https://platform.deepseek.com/api_keys' },
    siliconflow: { url: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', keys: 'https://cloud.siliconflow.cn/account/ak' },
    kimi: { url: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-auto', keys: 'https://platform.moonshot.cn/console/api-keys' },
    dashscope: { url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', keys: 'https://bailian.console.aliyun.com/?tab=model#/api-key' },
    zhipu: { url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', keys: 'https://open.bigmodel.cn/usercenter/apikeys' },
    openrouter: { url: 'https://openrouter.ai/api/v1', model: '', keys: 'https://openrouter.ai/keys' },
    openai: { url: 'https://api.openai.com/v1', model: '', keys: 'https://platform.openai.com/api-keys' },
    ollama: { url: 'http://127.0.0.1:11434/v1', model: '' },
    lmstudio: { url: 'http://127.0.0.1:1234/v1', model: '' },
    custom: { url: '', model: '' },
};
const NOT_CHAT = /embed|rerank|whisper|tts|asr|speech|audio|moderation|bge-|cosyvoice|flux|stable-diffusion|kolors|image|vision-embed/i;
const $ = (id) => document.getElementById(id);
const panel = $('sa-conn'); const btn = $('sa-conn-btn'); const msg = $('sa-msg');
// conn.typed: the model was typed by hand, not filled in for the user.
conn.typed ??= Boolean(conn.model) && Boolean(PRESETS[conn.preset]?.model) && conn.model !== PRESETS[conn.preset].model;
const LOCAL = /127\.0\.0\.1|localhost|\[::1\]/; // a model on this computer needs no key
let said = null; // the last message, so it can be shown again in the other language
// A key goes only to the service it was typed for. The others typed since this page was opened are kept here, not stored.
const hostOf = (url) => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).host; } catch { return ''; } };
const keys = new Map(); let keyOf = conn.key ? hostOf(conn.url ?? '') : '';
function matchKey() {
    const box = $('sa-key'); const host = hostOf($('sa-url').value.trim());
    if (!host || host === keyOf) return;
    if (box.value.trim() && !keyOf) { keyOf = host; return; } // typed before there was an address
    if (box.value.trim()) keys.set(keyOf, box.value.trim());
    box.value = keys.get(host) ?? ''; keyOf = box.value ? host : '';
}
const services = [...$('sa-preset').options];
// Zhipu does not accept calls from web pages, so on the hosted page it is shown but cannot be picked.
if (hosted) { const z = services.find(o => o.value === 'zhipu'); z.dataset.i18n = 'sa.p.zhipu.web'; z.disabled = true; }

/** The page's own words (index.html marks them with data-i18n) in the UI language. */
function translate() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    document.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    // Services listed only in English; in Chinese their address still works under "Other".
    const sel = $('sa-preset');
    sel.replaceChildren(...services.filter(o => !(isZh() && o.hasAttribute('data-en-only'))));
    sel.value = [...sel.options].some(o => o.value === conn.preset) ? conn.preset : 'custom';
    label(); shape();
    if (said) say(...said);
}

// The connection is asked for when something needs it, not before: until then there is only the page to write on.
let waiting = null; // answers whoever pressed a button that needs a model
let closing = null; // closes itself a moment after a test that worked
function show(why = false) { clearTimeout(closing); $('sa-why').hidden = !why; shape(); $('sa-adv').open = !knows(); panel.showModal(); $(keyless() && conn.url && !conn.key ? 'sa-key' : 'sa-preset').focus(); }
/** Does this service need nothing but a key? Then its address and model stay folded away. */
const knows = () => Boolean(PRESETS[$('sa-preset').value]?.model);
const keyless = () => !LOCAL.test($('sa-url').value);
/** The boxes this service needs: no key for a model on this computer, and where to get one for the others. */
function shape() {
    const p = PRESETS[$('sa-preset').value] ?? PRESETS.custom;
    $('sa-key-box').hidden = !keyless(); $('sa-get').hidden = !p.keys; $('sa-get').href = p.keys ?? '#'; $('sa-get').textContent = t('sa.getKey');
}
function close() { if (panel.open) panel.close(); }
panel.addEventListener('close', () => { const done = waiting; waiting = null; done?.(Boolean(conn.ok)); });
onAskForModel(() => new Promise(ok => { waiting?.(false); waiting = ok; if (!panel.open) show(true); }));
function label() {
    const ok = Boolean(conn.url && conn.model && conn.ok);
    $('sa-conn-label').textContent = ok ? conn.model : t('sa.connect');
    btn.classList.toggle('sa-ok', ok);
    btn.title = ok ? t('sa.connected', { url: conn.url }) : t('sa.connectFirst');
}
function fill() {
    $('sa-preset').value = conn.preset in PRESETS ? conn.preset : 'custom';
    $('sa-url').value = conn.url ?? ''; $('sa-key').value = conn.key ?? ''; $('sa-model').value = conn.model ?? '';
    $('sa-remember-row').hidden = !keyInSession; $('sa-remember').checked = Boolean(conn.remember);
}
/** Takes what is in the boxes; a changed address, key or model has to be tested (or used) again. */
function read() {
    const was = [conn.url, conn.key, conn.model].join('\n');
    conn.url = $('sa-url').value.trim();
    // A service the Chinese list leaves out shows as "Other" there: it is still the same service.
    const shown = $('sa-preset').value; const hidden = services.find(o => o.value === conn.preset && !o.isConnected);
    if (!(shown === 'custom' && hidden && conn.url === PRESETS[conn.preset]?.url)) conn.preset = shown;
    conn.key = $('sa-key').value.trim(); conn.model = $('sa-model').value.trim();
    if ([conn.url, conn.key, conn.model].join('\n') !== was) conn.ok = false;
    saveConn(); label();
}
// say(key, vars, bad) for the page's own words; say(error, null, bad) for an error message.
function say(what, vars = null, bad = false) {
    said = [what, vars, bad];
    // The dialog is where the key is: no need to say where to look for it.
    msg.textContent = what instanceof Error ? (/status 40[13]\b/.test(what.message) ? t('sa.badKey') : /status 402\b/.test(what.message) ? explain(what) : errText(what.message)) : what ? t(what, vars) : '';
    msg.className = bad ? 'cs-error' : 'sa-dim';
}

btn.addEventListener('click', () => show());
$('sa-close').addEventListener('click', close);
panel.addEventListener('pointerdown', e => { // the dimmed page around it; the dialog's own edge and scroll bar are not that
    const r = panel.getBoundingClientRect(); if (e.target === panel && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
});
// The desktop app has one window and cannot open the browser: there the address is copied instead of followed.
$('sa-get').addEventListener('click', async e => {
    if (!globalThis.__TAURI__) return;
    e.preventDefault(); const url = $('sa-get').href;
    try { await navigator.clipboard.writeText(url); say('up.copied'); } catch { say('up.copy', { url }); }
});
$('sa-key').addEventListener('input', () => { keyOf = $('sa-key').value.trim() ? hostOf($('sa-url').value.trim()) : ''; });
$('sa-url').addEventListener('change', matchKey);
$('sa-url').addEventListener('input', shape); // as it is typed: on leaving the box, the button being pressed would move away
$('sa-preset').addEventListener('change', () => {
    const p = PRESETS[$('sa-preset').value];
    $('sa-url').value = p.url;
    // "Other" keeps a model typed by hand, but not another service's default: "List models" then picks one that exists.
    if ($('sa-preset').value !== 'custom' || !conn.typed) { $('sa-model').value = p.model; conn.typed = false; }
    if (p.url) matchKey(); else { if (keyOf) keys.set(keyOf, $('sa-key').value.trim()); $('sa-key').value = keyOf = ''; } // "Other": no address yet
    read(); shape(); $('sa-adv').open = !p.model; say(p.model ? '' : $('sa-preset').value === 'custom' ? 'sa.fillFirst' : 'sa.pick');
});
$('sa-model').addEventListener('input', () => { conn.typed = Boolean($('sa-model').value.trim()); });
// Saved as you type, so closing the window right after an edit keeps it.
for (const id of ['sa-url', 'sa-key', 'sa-model']) { $(id).addEventListener('input', read); $(id).addEventListener('change', read); }
$('sa-remember').addEventListener('change', () => { conn.remember = $('sa-remember').checked; saveConn(); });
// Any model call that works shows the connection as live again.
connEvents.addEventListener('ok', label); connEvents.addEventListener('bad', label);
async function models() {
    const ids = await listModels();
    $('sa-models').replaceChildren(...ids.map(id => Object.assign(document.createElement('option'), { value: id })));
    // Lists mix in embedding, rerank and speech models, which cannot chat: never pick one of those for the user.
    const chatty = ids.find(id => !NOT_CHAT.test(id));
    if (chatty && (!conn.model || (!conn.typed && !ids.includes(conn.model)))) { $('sa-model').value = chatty; read(); }
    return ids;
}
$('sa-list').addEventListener('click', async () => {
    read(); say('sa.asking');
    try { const ids = await models(); say(ids.length > 1 ? 'sa.models' : ids.length ? 'sa.model1' : 'sa.noModels', { n: ids.length }); } catch (e) { say(e, null, true); }
});
$('sa-test').addEventListener('click', async () => {
    read();
    // Nothing is sent before there is a key to send: a service would only answer that it is missing.
    if (keyless() && !conn.key && PRESETS[conn.preset]?.keys) { say('sa.needKey', null, true); $('sa-key').focus(); return; }
    if (!conn.url) { $('sa-adv').open = true; say('sa.fillFirst', null, true); $('sa-url').focus(); return; }
    $('sa-test').disabled = true;
    try {
        if (!conn.model) { say('sa.asking'); await models(); }
        if (!conn.model) { $('sa-adv').open = true; say('sa.noModels', null, true); return; }
        say('sa.sending');
        const r = await testConnection();
        conn.ok = true; saveConn(); label();
        say('sa.ok', { r: r ? r.slice(0, 60) : t('sa.emptyReply') });
        window.__cardsmith?.renderChapter?.();
        closing = setTimeout(() => { if (conn.ok) close(); }, waiting ? 500 : 1200);
    } catch (e) { say(e, null, true); } finally { $('sa-test').disabled = false; }
});

// The language: the Story Bible's 中文 switch, saved with its settings; before the first visit, the browser's.
if (settings.cardsmith?.showCn != null) setLang(settings.cardsmith.showCn ? 'zh' : 'en');
onLang(translate);
fill(); translate();
start($('sa-app')).then(() => {
    // One bar at the top: the name, what to make, the language, the model.
    const top = document.querySelector('.cs-top');
    top.prepend($('sa-brand')); top.append(...[...$('sa-top').children]); document.querySelector('.cs-root').append(panel); $('sa-top').remove();
});
