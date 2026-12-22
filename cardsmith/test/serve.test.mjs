// The local server behind "Start Cardsmith": what it serves, whom it answers, and what it passes on.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';

const listen = (server, port = 0) => new Promise(r => server.listen(port, '127.0.0.1', () => r(server.address().port)));
/** Start it and wait for its first line of output. */
function start(port) {
    const p = spawn(process.execPath, ['standalone/serve.mjs', '--port', String(port), '--no-open']);
    const said = new Promise((res, rej) => { let s = ''; p.stdout.on('data', d => { s += d; if (/http\S+/.test(s)) res(s); }); p.on('exit', c => rej(new Error(`exit ${c}: ${s}`))); });
    return { p, said, exit: new Promise(r => p.on('exit', r)) };
}
/** A request as it is written, for what fetch would tidy up or refuse to send. */
const raw = (port, head) => new Promise((res) => { let s = ''; const c = net.connect(port, '127.0.0.1', () => c.write(`${head}\r\nConnection: close\r\n\r\n`)); c.on('data', d => { s += d; }); c.on('close', () => res(s)); });
async function freePort() { const s = net.createServer(); const port = await listen(s); await new Promise(r => s.close(r)); return port; }

test('the local server: odd addresses, other sites, the relay, and a port in use', async (t) => {
    const got = [];
    const api = http.createServer((req, res) => { const parts = []; req.on('data', d => parts.push(d)); req.on('end', () => {
        got.push({ url: req.url, auth: req.headers.authorization, body: Buffer.concat(parts).toString('utf8') });
        res.writeHead(req.url.includes('models') ? 200 : 418, { 'Content-Type': 'application/json' }).end('{"data":[{"id":"模型"}]}');
    }); });
    const upstream = `http://127.0.0.1:${await listen(api)}/v1`;
    const port = await freePort(); const s = start(port); t.after(() => { s.p.kill(); api.close(); });
    assert.match(await s.said, new RegExp(`127\\.0\\.0\\.1:${port}/standalone/`));
    const base = `http://127.0.0.1:${port}`;

    for (const path of ['//', '//%', '/%E0%A4%A', '/../../etc/passwd', '/.git/config', '/nothing']) assert.match(await raw(port, `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1`), /^HTTP\/1\.1 (?:404|500)/, path);
    assert.match(await raw(port, 'GET /standalone/ HTTP/1.1\r\nHost: evil.example'), /^HTTP\/1\.1 403/); // a name pointed at this computer
    assert.equal(await (await fetch(`${base}/api/ping`)).text(), 'ok'); // still there
    const page = await fetch(`${base}/standalone/`);
    assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);

    const relay = (path, body, headers = { 'X-Cardsmith': '1' }) => fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal((await relay('/api/chat', { url: upstream }, {})).status, 403); // not from the page
    const long = '灯灭了，人就会忘了自己的名字。'.repeat(20000);
    const chat = await relay('/api/chat', { url: `${upstream}/chat/completions`, key: ' sk-1 ', body: { messages: [{ role: 'user', content: long }] } });
    assert.equal(chat.status, 418); assert.equal((await chat.json()).data[0].id, '模型');
    assert.equal(got[0].url, '/v1/chat/completions'); assert.equal(got[0].auth, 'Bearer sk-1');
    assert.equal(JSON.parse(got[0].body).messages[0].content === long, true); // no character was cut in two on the way
    assert.equal((await relay('/api/models', { url: upstream })).status, 200); assert.equal(got[1].auth, undefined);
    assert.match((await (await relay('/api/chat', { url: upstream, key: '密钥：sk-1' })).json()).error, /only the key itself/);
    assert.match((await (await relay('/api/chat', { url: 'file:///etc/passwd' })).json()).error, /http:\/\//);
    assert.equal((await relay('/api/chat', { url: `http://127.0.0.1:${await freePort()}` })).status, 502);
    assert.equal(got.length, 2);

    const again = start(port); assert.match(await again.said, new RegExp(`already running at ${base}`)); assert.equal(await again.exit, 0); // no second copy
    const other = http.createServer((q, r) => r.end('something else')); const taken = await listen(other); t.after(() => other.close());
    const next = start(taken); t.after(() => next.p.kill());
    const said = await next.said; assert.match(said, /is running at/); assert.doesNotMatch(said, new RegExp(`:${taken}/`)); // another program's page is not Cardsmith
});

test('the relay follows a move, keeps the key at home, passes packed replies on, and tells another copy apart', async (t) => {
    const seen = []; const { gzipSync } = await import('node:zlib');
    const make = (answer) => http.createServer((req, res) => { req.resume(); req.on('end', () => { seen.push([req.method, req.url, req.headers.authorization]); answer(req, res); }); });
    const away = make((q, r) => r.end('{"away":1}')); const awayPort = await listen(away);
    const api = make((q, r) => {
        if (q.url.startsWith('/old/')) r.writeHead(301, { Location: q.url.replace('/old/', '/v1/') }).end();
        else if (q.url.startsWith('/away/')) r.writeHead(307, { Location: `http://localhost:${awayPort}/v1/models` }).end();
        else if (q.url.startsWith('/loop/')) r.writeHead(302, { Location: q.url }).end();
        else r.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' }).end(gzipSync('{"ok":"好"}'));
    });
    const up = `http://127.0.0.1:${await listen(api)}`; const port = await freePort(); const s = start(port);
    t.after(() => { s.p.kill(); api.close(); away.close(); }); await s.said;
    const relay = (path, url) => fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'X-Cardsmith': '1' }, body: JSON.stringify({ url, key: 'sk-1', body: { a: 1 } }) });
    assert.deepEqual(await (await relay('/api/models', `${up}/old`)).json(), { ok: '好' });
    assert.deepEqual(await (await relay('/api/chat', `${up}/old`)).json(), { ok: '好' });
    assert.deepEqual(seen.splice(0), [['GET', '/old/models', 'Bearer sk-1'], ['GET', '/v1/models', 'Bearer sk-1'], ['POST', '/old/chat/completions', 'Bearer sk-1'], ['POST', '/v1/chat/completions', 'Bearer sk-1']]);
    assert.deepEqual(await (await relay('/api/models', `${up}/away`)).json(), { away: 1 });
    assert.equal(seen.at(-1)[2], undefined); // another host never sees the key
    assert.equal((await relay('/api/models', `${up}/loop`)).status, 302);

    // An older copy only says "ok": opening it would hide that the new one never started.
    const old = http.createServer((q, r) => r.end('ok')); const taken = await listen(old); t.after(() => old.close());
    const next = start(taken); assert.match(await next.said, /Another copy of Cardsmith is still open/); assert.equal(await next.exit, 1);
});
