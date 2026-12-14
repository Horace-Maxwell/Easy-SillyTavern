// Desktop app only: tell the user when a newer Cardsmith is out, and install it on request.
const app = globalThis.__TAURI__;

async function checkForUpdate() {
    const update = await app.updater.check();
    if (!update) return;
    const zh = /^zh/i.test(navigator.language || '');
    const btn = Object.assign(document.createElement('button'), {
        className: 'menu_button', type: 'button',
        textContent: zh ? `更新到 ${update.version}` : `Update to ${update.version}`,
        title: zh ? '下载新版本并重新打开 Cardsmith' : 'Download the new version and restart Cardsmith',
    });
    btn.addEventListener('click', async () => {
        btn.disabled = true; btn.textContent = zh ? '正在下载…' : 'Downloading…';
        try { await update.downloadAndInstall(); await app.process.relaunch(); }
        catch (e) { btn.disabled = false; btn.textContent = zh ? '更新失败，点此重试' : 'Update failed, try again'; btn.title = String(e?.message ?? e); }
    });
    document.getElementById('sa-conn-btn')?.before(btn);
}

// Quietly: no internet or no release yet is not worth a message.
if (app?.updater) setTimeout(() => checkForUpdate().catch(() => {}), 3000);
