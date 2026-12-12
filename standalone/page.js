// The standalone page: the model connection at the top, the Story Bible below.
import { conn, saveConn, listModels, testConnection, start } from './host.js';

const PRESETS = {
    deepseek: { url: 'https://api.deepseek.com', model: 'deepseek-chat' },
    openrouter: { url: 'https://openrouter.ai/api/v1', model: '' },
    openai: { url: 'https://api.openai.com/v1', model: '' },
    ollama: { url: 'http://127.0.0.1:11434/v1', model: '' },
    lmstudio: { url: 'http://127.0.0.1:1234/v1', model: '' },
    custom: { url: '', model: '' },
};
const $ = (id) => document.getElementById(id);
const panel = $('sa-conn'); const btn = $('sa-conn-btn'); const msg = $('sa-msg');

function show(open) { panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) $('sa-url').focus(); }
function label() {
    const ok = Boolean(conn.url && conn.model && conn.ok);
    $('sa-conn-label').textContent = ok ? conn.model : 'Connect a model';
    btn.classList.toggle('sa-ok', ok);
    btn.title = ok ? `Connected: ${conn.url}` : 'Connect a model first';
}
function fill() {
    $('sa-preset').value = conn.preset in PRESETS ? conn.preset : 'custom';
    $('sa-url').value = conn.url ?? ''; $('sa-key').value = conn.key ?? ''; $('sa-model').value = conn.model ?? '';
}
function read() {
    conn.preset = $('sa-preset').value; conn.url = $('sa-url').value.trim(); conn.key = $('sa-key').value.trim(); conn.model = $('sa-model').value.trim();
    conn.ok = false; saveConn(); label();
}
const say = (text, bad = false) => { msg.textContent = text; msg.className = bad ? 'cs-error' : 'sa-dim'; };

btn.addEventListener('click', () => show(panel.hidden));
$('sa-preset').addEventListener('change', () => {
    const p = PRESETS[$('sa-preset').value];
    $('sa-url').value = p.url; if (p.model || $('sa-preset').value !== 'custom') $('sa-model').value = p.model;
    read(); say(p.model ? '' : 'Press "List models" to pick one, or type its name.');
});
for (const id of ['sa-url', 'sa-key', 'sa-model']) $(id).addEventListener('change', read);
$('sa-list').addEventListener('click', async () => {
    read(); say('Asking the API for its models…');
    try {
        const ids = await listModels();
        $('sa-models').replaceChildren(...ids.map(id => Object.assign(document.createElement('option'), { value: id })));
        if (!conn.model && ids.length) { $('sa-model').value = ids[0]; read(); }
        say(ids.length ? `${ids.length} models. Click the Model box to choose one.` : 'The API listed no models; type the name yourself.');
    } catch (e) { say(e.message, true); }
});
$('sa-test').addEventListener('click', async () => {
    read();
    if (!conn.url || !conn.model) { say('Fill in the API address and the model first.', true); return; }
    say('Sending a test message…'); $('sa-test').disabled = true;
    try {
        const r = await testConnection();
        conn.ok = true; saveConn(); label();
        say(`Connected. The model replied: ${r.slice(0, 60)}`);
        window.__cardsmith?.renderChapter?.();
        setTimeout(() => { if (conn.ok) show(false); }, 1200);
    } catch (e) { say(e.message, true); } finally { $('sa-test').disabled = false; }
});

fill(); label();
if (!conn.ok) show(true);
start($('sa-app'));
