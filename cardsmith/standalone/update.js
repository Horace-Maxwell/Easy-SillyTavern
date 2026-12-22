// Desktop app only: tell the user when a newer Cardsmith is out, and install it on request.
// The check asks GitHub for the latest release's version, once, a few seconds after the app opens.
import { t, onLang } from '../i18n.js';

export const RELEASES = 'https://github.com/Horace-Maxwell/SillyTavern-Cardsmith/releases';

/** Checks for a newer version; when there is one, puts an "Update to x" button before the model button. */
export async function checkForUpdate(app = globalThis.__TAURI__, doc = globalThis.document) {
    const update = await app.updater.check();
    if (!update) return null;
    const btn = Object.assign(doc.createElement('button'), { className: 'menu_button', type: 'button' });
    let state = 'up.to';
    let manual = null; // the Releases link, once installing has failed
    const paint = () => {
        btn.textContent = t(state, { v: update.version }); if (state !== 'up.failed') btn.title = t('up.title');
        if (manual && !manual.dataset.copied) { manual.textContent = t('up.manual'); manual.title = t('up.copy', { url: RELEASES }); }
    };
    btn.addEventListener('click', async () => {
        btn.disabled = true; state = 'up.downloading'; paint();
        try {
            if (update.download && update.install) {
                await update.download();
                // Installing ends the app at once on Windows: save what was typed in the last moment first.
                globalThis.dispatchEvent?.(new Event('beforeunload'));
                await update.install();
            } else await update.downloadAndInstall();
            await app.process.relaunch();
        }
        catch (e) {
            btn.disabled = false; state = 'up.failed';
            if (!manual) { manual = releasesLink(doc); btn.after(manual); }
            paint(); btn.title = String(e?.message ?? e);
        }
    });
    paint(); onLang(paint);
    doc.getElementById('sa-conn-btn')?.before(btn);
    return btn;
}

/**
 * Where to download the new version by hand (GitHub can be slow or out of reach where the user is). The app
 * cannot open the browser, and following the link would replace Cardsmith's own window, so a click copies
 * the address instead; if copying is not allowed either, the link shows the address to type in.
 */
function releasesLink(doc) {
    // A button, not a link: a Cmd/Ctrl- or middle-click on a link would still navigate the app's only window.
    const a = Object.assign(doc.createElement('button'), { type: 'button', className: 'cs-link sa-update-link', title: RELEASES });
    a.addEventListener('click', async (e) => {
        e.preventDefault();
        try { await globalThis.navigator.clipboard.writeText(RELEASES); a.dataset.copied = '1'; a.textContent = t('up.copied'); }
        catch { a.dataset.copied = '1'; a.textContent = RELEASES; }
    });
    return a;
}

// Quietly: no internet or no release yet is not worth a message.
if (globalThis.__TAURI__?.updater) setTimeout(() => checkForUpdate().catch(() => {}), 3000);
