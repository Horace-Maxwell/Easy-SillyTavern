// Desktop app only: tell the user when a newer Cardsmith is out, and install it on request.
import { t, onLang } from '../i18n.js';

const app = globalThis.__TAURI__;

async function checkForUpdate() {
    const update = await app.updater.check();
    if (!update) return;
    const btn = Object.assign(document.createElement('button'), { className: 'menu_button', type: 'button' });
    let state = 'up.to';
    const paint = () => { btn.textContent = t(state, { v: update.version }); if (state !== 'up.failed') btn.title = t('up.title'); };
    btn.addEventListener('click', async () => {
        btn.disabled = true; state = 'up.downloading'; paint();
        try { await update.downloadAndInstall(); await app.process.relaunch(); }
        catch (e) { btn.disabled = false; state = 'up.failed'; paint(); btn.title = String(e?.message ?? e); }
    });
    paint(); onLang(paint);
    document.getElementById('sa-conn-btn')?.before(btn);
}

// Quietly: no internet or no release yet is not worth a message.
if (app?.updater) setTimeout(() => checkForUpdate().catch(() => {}), 3000);
