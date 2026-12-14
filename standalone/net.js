// Why a model call from the page failed, in words a beginner can act on. Pure, so the tests can run it.

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

/** 'zhipu', 'ollama', 'lmstudio', 'local' or 'other', from the API address. */
export function serviceOf(url) {
    let u; try { u = new URL(url); } catch { return 'other'; }
    if (/(^|\.)bigmodel\.cn$/i.test(u.hostname)) return 'zhipu';
    if (!LOCAL.test(u.hostname)) return 'other';
    return u.port === '11434' ? 'ollama' : u.port === '1234' ? 'lmstudio' : 'local';
}

/**
 * The browser could not reach the API at all (fetch threw): the service is not running, or it does not
 * let web pages call it (CORS). The page cannot tell which, so say both and name the likely fix.
 */
export function blockedMessage(url, zh = false) {
    const s = serviceOf(url);
    if (zh) {
        const head = `网页连不上 ${url}：可能是服务没有运行，也可能是它不允许网页直接调用（CORS）。`;
        if (s === 'zhipu') return `${head}智谱的接口不允许网页直接调用，请改用 Cardsmith 桌面版，或者双击 “Start Cardsmith” 文件在本机运行。`;
        if (s === 'ollama') return `${head}请先确认 Ollama 已经打开。网页版要连本机的 Ollama，需要先设置环境变量 OLLAMA_ORIGINS=${pageOrigin()} 再重启 Ollama；更简单的办法是用 Cardsmith 桌面版。`;
        if (s === 'lmstudio') return `${head}请先确认 LM Studio 的本地服务已经启动，并在它的服务设置里打开 “Enable CORS”；或者改用 Cardsmith 桌面版。`;
        if (s === 'local') return `${head}本机上的模型需要允许网页调用（CORS），或者改用 Cardsmith 桌面版。`;
        return `${head}请检查地址是否正确；如果地址没错，这个服务可能只允许程序调用，请改用 Cardsmith 桌面版。`;
    }
    const head = `The page could not reach ${url}. Either the service is not running, or it does not let web pages call it (CORS).`;
    if (s === 'zhipu') return `${head} Zhipu (bigmodel.cn) blocks calls from web pages: use the Cardsmith desktop app, or double-click "Start Cardsmith" to run it on this computer.`;
    if (s === 'ollama') return `${head} Check that Ollama is running. To use it from this web page, set OLLAMA_ORIGINS=${pageOrigin()} and restart Ollama, or use the Cardsmith desktop app, which needs no setup.`;
    if (s === 'lmstudio') return `${head} Check that LM Studio's local server is started and turn on "Enable CORS" in its server settings, or use the Cardsmith desktop app.`;
    if (s === 'local') return `${head} A model on this computer must allow web pages (CORS), or use the Cardsmith desktop app.`;
    return `${head} Check the address. If it is right, this service only takes calls from programs: use the Cardsmith desktop app.`;
}

/** The desktop app reached nothing: no CORS there, so the service is down or the address is wrong. */
export function unreachableMessage(url, detail, zh = false) {
    const local = serviceOf(url) !== 'other' && serviceOf(url) !== 'zhipu';
    if (zh) return `连不上 ${url}。${local ? '请确认本机的模型服务已经启动。' : '请检查地址和网络。'}（${detail}）`;
    return `Could not reach ${url}. ${local ? 'Check that the model server on this computer is running.' : 'Check the address and your internet connection.'} (${detail})`;
}

function pageOrigin() { try { return location.origin; } catch { return '*'; } }
