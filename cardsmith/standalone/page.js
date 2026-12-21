// The standalone page: the model connection, around the same panel SillyTavern shows.
import { conn, saveConn, listModels, testConnection, start, settings, connEvents, hosted, keyInSession } from './host.js';
import { t, setLang, onLang, isZh, errText } from '../i18n.js';

// The services' own OpenAI-compatible addresses (mainland China endpoints), each with a chat model that is
// not a reasoning model, so a beginner can press "Connect and test" straight away. "List models" shows the rest.
const PRESETS = {
    deepseek: { url: 'https://api.deepseek.com', model: 'deepseek-chat' },
    siliconflow: { url: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
    kimi: { url: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-auto' },
    dashscope: { url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    zhipu: { url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    openrouter: { url: 'https://openrouter.ai/api/v1', model: '' },
    openai: { url: 'https://api.openai.com/v1', model: '' },
    ollama: { url: 'http://127.0.0.1:11434/v1', model: '' },
    lmstudio: { url: 'http://127.0.0.1:1234/v1', model: '' },
    custom: { url: '', model: '' },
};
const NOT_CHAT = /embed|rerank|whisper|tts|asr|speech|audio|moderation|bge-|cosyvoice|flux|stable-diffusion|kolors|image|vision-embed/i;
const $ = (id) => document.getElementById(id);
const panel = $('sa-conn'); const btn = $('sa-conn-btn'); const msg = $('sa-msg');
let connected = Boolean(conn.ok); // a model has worked here before
// conn.typed: the model was typed by hand, not filled in for the user.
conn.typed ??= Boolean(conn.model) && Boolean(PRESETS[conn.preset]?.model) && conn.model !== PRESETS[conn.preset].model;
let said = null; // the last message, so it can be shown again in the other language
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
    label();
    if (said) say(...said);
}

// Until a model has been connected, the panel sits above the page instead of covering its start (and the 中文 switch).
function show(open) { panel.hidden = !open; panel.classList.toggle('sa-first', !connected); btn.setAttribute('aria-expanded', String(open)); if (open) $('sa-url').focus(); }
function label() {
    const ok = Boolean(conn.url && conn.model && conn.ok);
    $('sa-conn-label').textContent = ok ? conn.model : t('sa.connect');
    $('sa-title').textContent = t(connected ? 'sa.conn.aria' : 'sa.first');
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
    msg.textContent = what instanceof Error ? errText(what.message) : what ? t(what, vars) : '';
    msg.className = bad ? 'cs-error' : 'sa-dim';
}

btn.addEventListener('click', () => show(panel.hidden));
// Once it has worked, the connection is a drop-down: Escape or a click elsewhere puts it away.
const away = () => { if (!panel.hidden && !panel.classList.contains('sa-first')) show(false); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && !panel.classList.contains('sa-first')) { away(); btn.focus(); } });
document.addEventListener('pointerdown', e => { if (!panel.contains(e.target) && !btn.contains(e.target)) away(); });
$('sa-preset').addEventListener('change', () => {
    const p = PRESETS[$('sa-preset').value];
    $('sa-url').value = p.url;
    // "Other" keeps a model typed by hand, but not another service's default: "List models" then picks one that exists.
    if ($('sa-preset').value !== 'custom' || !conn.typed) { $('sa-model').value = p.model; conn.typed = false; }
    read(); say(p.model ? '' : 'sa.pick');
});
$('sa-model').addEventListener('input', () => { conn.typed = Boolean($('sa-model').value.trim()); });
// Saved as you type, so closing the window right after an edit keeps it.
for (const id of ['sa-url', 'sa-key', 'sa-model']) { $(id).addEventListener('input', read); $(id).addEventListener('change', read); }
$('sa-remember').addEventListener('change', () => { conn.remember = $('sa-remember').checked; saveConn(); });
// Any model call that works shows the connection as live again.
connEvents.addEventListener('ok', () => {
    label(); connected = true;
    if (panel.classList.contains('sa-first')) setTimeout(() => { if (conn.ok) show(false); }, 1200);
});
$('sa-list').addEventListener('click', async () => {
    read(); say('sa.asking');
    try {
        const ids = await listModels();
        $('sa-models').replaceChildren(...ids.map(id => Object.assign(document.createElement('option'), { value: id })));
        // Lists mix in embedding, rerank and speech models, which cannot chat: never pick one of those for the user.
        const chatty = ids.find(id => !NOT_CHAT.test(id));
        if (chatty && (!conn.model || (!conn.typed && !ids.includes(conn.model)))) { $('sa-model').value = chatty; read(); }
        say(ids.length ? 'sa.models' : 'sa.noModels', { n: ids.length });
    } catch (e) { say(e, null, true); }
});
$('sa-test').addEventListener('click', async () => {
    read();
    if (!conn.url || !conn.model) { say('sa.fillFirst', null, true); return; }
    say('sa.sending'); $('sa-test').disabled = true;
    try {
        const r = await testConnection();
        conn.ok = true; connected = true; saveConn(); label();
        say('sa.ok', { r: r ? r.slice(0, 60) : t('sa.emptyReply') });
        window.__cardsmith?.renderChapter?.();
        setTimeout(() => { if (conn.ok) show(false); }, 1200);
    } catch (e) { say(e, null, true); } finally { $('sa-test').disabled = false; }
});

// The language: the Story Bible's 中文 switch, saved with its settings; before the first visit, the browser's.
if (settings.cardsmith?.showCn != null) setLang(settings.cardsmith.showCn ? 'zh' : 'en');
onLang(translate);
fill(); translate();
if (!conn.ok) show(true);
start($('sa-app')).then(() => {
    // One bar at the top: the name, what to make, the language, the model. The connection opens under it.
    const top = document.querySelector('.cs-top');
    top.prepend($('sa-brand')); top.append(...[...$('sa-top').children]); top.after(panel); $('sa-top').remove();
});
