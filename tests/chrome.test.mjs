// Copyright (C) 2026 Piers Finlayson <piers@piers.rocks>
//
// MIT License

// The watchdog's UI in Airfrog's full user interface in headless Chrome,
// against airfrog-site's fake Airfrog with a fake watchdog module. The test
// packages the extension with its UI at a local address and serves the UI
// and the package's model 1 image. A local HTTPS server stands in for
// meta.piers.rocks and images.airfrog.org with the released client library,
// or airfrog-site's when that version isn't released, and airfrog-site's
// setup module.
//
// Checks the Watchdog tab, the card, the settings, the background and text in
// light and dark mode, the frame's height, missed heartbeats, invalid
// settings, Save, settings the module doesn't keep, Reset target, the
// warning while Airfrog is short of memory, the module's state read after a
// failed command and every 10 s, the warning for each kind of stop, the
// connection closing and the page outside the Airfrog UI. GET_EXTENSIONS's state and reason come from window.wdState in the page.
//
// Usage: node tests/chrome.test.mjs [SHOTS], with airfrog-site's Node.js,
// after airfrog-site's ci/build-setup.sh and ci/test-deps.sh and make in this
// directory. Full-page screenshots go to SHOTS, tests/shots by default.
//   AIRFROG_SITE   airfrog-site (default: airfrog-site beside this directory)
//   AIRFROG_EXT    airfrog-ext (default: airfrog-ext on the PATH)
//   AIRFROG_WAMRC  wamrc, as for airfrog-ext package
//   CHROME         Chrome's path (default: macOS's)

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..');
const ROOT = path.resolve(process.env.AIRFROG_SITE ?? path.join(PROJECT, '../airfrog-site'));
const { Cdp, releasedFile } = await import(path.join(ROOT, 'tests/js/chrome/harness.mjs'));
const AIRFROG_EXT = process.env.AIRFROG_EXT ?? 'airfrog-ext';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = path.resolve(process.argv[2] ?? path.join(HERE, 'shots'));
const PAGE_PORT = 18780;
const UI_PORT = 18208;
const HTTPS_PORT = 18209;
const UI = `http://localhost:${UI_PORT}/ui/watchdog/`;
const IMAGE = `http://localhost:${UI_PORT}/model-1.bin`;
// An empty extensions manifest on a local address, so the Airfrog UI loads a local UI.
const EXTENSIONS = `http://127.0.0.1:${UI_PORT}/extensions/manifest.json`;
const EMPTY = JSON.stringify({ type: 'extensions', version: 1, extensions: {} });
const PAGE_ORIGIN = `http://localhost:${PAGE_PORT}`;
const PAGE = `${PAGE_ORIGIN}/tests/ui/browser/`;

let failures = 0;
const check = (ok, what) => {
    if (!ok) failures++;
    process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${what}\n`);
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-test-'));

// The package, with the UI at UI.
const meta = JSON.parse(fs.readFileSync(path.join(PROJECT, 'extension-meta.json'), 'utf8'));
fs.mkdirSync(path.join(tmp, 'ext', path.dirname(meta.build_output)), { recursive: true });
fs.writeFileSync(path.join(tmp, 'ext/extension-meta.json'), JSON.stringify({ ...meta, ui: UI }, null, 2));
fs.copyFileSync(path.join(PROJECT, meta.build_output), path.join(tmp, 'ext', meta.build_output));
execFileSync(AIRFROG_EXT, ['package'], { cwd: path.join(tmp, 'ext'), stdio: ['ignore', 'ignore', 'inherit'] });
const afx = path.join(tmp, 'ext', `${meta.name}-${meta.version}.afx`);
const entry = execFileSync('unzip', ['-Z1', afx]).toString().split('\n').find(n => /^images\/model-1-wamr-/.test(n));
const image = execFileSync('unzip', ['-p', afx, entry], { maxBuffer: 1 << 24 });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function send(res, file) {
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }).end();
        return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(fs.readFileSync(file));
}

// The UI, the model 1 image and the extensions manifest, signed by
// serve.mjs with the test key.
const uiServer = http.createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const body = p === '/model-1.bin' ? image : p === '/extensions/manifest.json' ? EMPTY
        : p === '/extensions/manifest.json.minisig'
            ? Buffer.from(await (await fetch(`${PAGE_ORIGIN}/sign`, { method: 'POST', body: EMPTY })).arrayBuffer())
            : null;
    if (body) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Access-Control-Allow-Origin': '*' }).end(body);
        return;
    }
    const rel = p.startsWith('/ui/watchdog/') && !p.includes('..') ? p.slice('/ui/watchdog/'.length) || 'index.html'
        : null;
    send(res, rel && path.join(PROJECT, 'ui', rel));
});
await new Promise(r => uiServer.listen(UI_PORT, '127.0.0.1', r));

// meta.piers.rocks's Airfrog manifest, and images.airfrog.org's client
// library and setup module.
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test',
    '-keyout', path.join(tmp, 'key.pem'), '-out', path.join(tmp, 'cert.pem')], { stdio: 'ignore' });
const sites = https.createServer({ key: fs.readFileSync(path.join(tmp, 'key.pem')),
    cert: fs.readFileSync(path.join(tmp, 'cert.pem')) }, (req, res) => {
    const host = (req.headers.host ?? '').split(':')[0];
    const p = decodeURIComponent(new URL(req.url, 'https://localhost').pathname);
    if (host === 'meta.piers.rocks' && p === '/airfrog/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
            .end(JSON.stringify({ js_library: 'https://images.airfrog.org/js/' }));
        return;
    }
    const file = host !== 'images.airfrog.org' || p.includes('..') ? null
        : /^\/js\/v[^/]+\//.test(p) ? releasedFile(host, p) ?? path.join(ROOT, 'js', p.replace(/^\/js\/v[^/]+\//, ''))
            : /^\/firmware\/airfrog-[^/]+\/v[^/]+\/setup\.js$/.test(p) ? path.join(ROOT, 'build/setup/setup.js') : null;
    send(res, file);
});
await new Promise(r => sites.listen(HTTPS_PORT, '127.0.0.1', r));

const server = spawn(process.execPath, [path.join(ROOT, 'tests/ui/browser/serve.mjs'), String(PAGE_PORT)],
    { stdio: 'ignore' });
for (let i = 0; i < 100; i++) {
    if (await fetch(PAGE).then(r => r.ok, () => false)) break;
    await new Promise(r => setTimeout(r, 100));
}
const profile = path.join(tmp, 'chrome');
const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors',
    `--host-resolver-rules=MAP meta.piers.rocks 127.0.0.1:${HTTPS_PORT},MAP images.airfrog.org 127.0.0.1:${HTTPS_PORT}`,
    'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let stderr = '';
const keep = (text) => { stderr += text; };
chrome.stderr.setEncoding('utf8').on('data', keep);
chrome.on('error', (e) => { stderr += e.message; });
const started = Date.now();
let port = null;
while (!port && Date.now() - started < 30000) {
    await new Promise(r => setTimeout(r, 100));
    try {
        port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
    } catch (e) {
        // Not written yet
    }
}
if (!port) {
    let exit = null;
    if (chrome.signalCode) exit = `killed by ${chrome.signalCode}`;
    // Without a pid, Chrome never ran and exitCode is spawn's error number
    else if (chrome.pid && chrome.exitCode !== null) exit = `exit code ${chrome.exitCode}`;
    throw new Error(['Chrome didn\'t start', stderr.trimEnd(), exit].filter(Boolean).join('\n'));
}
process.stdout.write(`Chrome started in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
// The pipe is still read, so Chrome never blocks writing to it
chrome.stderr.off('data', keep);
const cdp = await Cdp.connect(`ws://127.0.0.1:${port[0]}${port[1]}`);
fs.mkdirSync(SHOTS, { recursive: true });

const tabs = `[...document.querySelectorAll('nav button')].filter(b => !b.hidden).map(b => b.textContent).join()`;
const click = (label, within = 'document') => `(() => { const b = [...${within}.querySelectorAll('button')]
    .find(b => b.textContent === ${JSON.stringify(label)} && b.offsetParent && !b.disabled); b.click(); return true; })()`;
const cards = `document.querySelectorAll('.card:not(.warn)')`;
const msg = `${cards}[0].querySelector('.msg').textContent`;
const settingsMsg = `${cards}[1].querySelector('.msg')`;
const missed = `[...document.querySelectorAll('ul.missed li')].map(l => l.textContent)`;

// The fake watchdog module: it replies with its settings and noMemory, and keeps
// valid new settings, unless keep is false. sets counts the settings it
// receives. replyLen is the length of its replies: 12 as from Watchdog 0.1.1,
// or 0 as when Airfrog doesn't have enough memory for one.
const MODULE = `(() => {
    window.wd = { settings: [0x20000100, 5000, 3], noMemory: 0, replyLen: 16, keep: true, sets: 0 };
    window.fake.config.modules.watchdog = (data) => {
        if (data.length === 12) {
            wd.sets++;
            const v = new DataView(data.buffer, data.byteOffset, 12);
            const s = [0, 4, 8].map(i => v.getUint32(i, true));
            if (wd.keep && s[0] % 4 === 0 && s[1] >= 100 && s[2] > 0) wd.settings = s;
        }
        const reply = new Uint8Array(16);
        [...wd.settings, wd.noMemory].forEach((x, i) => new DataView(reply.buffer).setUint32(i * 4, x, true));
        return [...reply.subarray(0, wd.replyLen)];
    };
    return true;
})()`;

// GET_EXTENSIONS with window.wdState's flags added, state and reason for
// every extension.
const STATES = `(() => {
    window.wdState = { flags: 0, state: 1, reason: 0 };
    const S = [...window.fake.sessions][0].constructor;
    const get = S.prototype.airfrogCmd;
    S.prototype.airfrogCmd = function (cmd, f) {
        if (cmd !== 0x17) return get.call(this, cmd, f);
        const sized = (b) => [b.length & 0xff, b.length >> 8, ...b];
        const out = [window.fake.extensions.length, 0];
        for (const e of window.fake.extensions) {
            out.push(...sized([e.flags | wdState.flags, 0, wdState.state, 0, wdState.reason, 0, ...sized(e.header)]));
        }
        return this.reply(new Uint8Array(out));
    };
    return true;
})()`;
const setState = (flags, state, reason) => `(window.wdState = { flags: ${flags}, state: ${state}, reason: ${reason} }, true)`;
const pill = `document.querySelector('.card .pill')`;
const warning = `document.querySelector('.card.warn')`;

/** Saves a full-page screenshot. */
async function shot(page, name) {
    await new Promise(r => setTimeout(r, 300));
    const { data } = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}

/** Evaluates expression in the watchdog's frame. */
async function inFrame(page, expression) {
    const { frameTree } = await page.call('Page.getFrameTree');
    const find = (t) => (t.frame.url.startsWith(UI) ? t.frame : (t.childFrames ?? []).map(find).find(Boolean));
    const frame = find(frameTree);
    if (!frame) {
        return null;
    }
    const { executionContextId } = await page.call('Page.createIsolatedWorld', { frameId: frame.id });
    const r = await page.call('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true,
        awaitPromise: true });
    return r.result.value;
}

async function frameUntil(page, expression, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const v = await inFrame(page, expression).catch(() => null);
        if (v) return v;
        if (Date.now() > deadline) throw new Error(`timed out waiting in the frame for ${expression}`);
        await new Promise(r => setTimeout(r, 100));
    }
}

async function scheme(page, value) {
    await page.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
}

/** Types value into the settings field name, as a user does. */
const type = (name, value) => `(() => { const f = document.querySelector('form').elements.${name};
    f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;

/** Opens the full user interface with the watchdog installed, on its tab, once the settings are read. */
async function open() {
    const page = await cdp.open(`${PAGE}?${new URLSearchParams({ extensions: EXTENSIONS, installed: IMAGE })}#extensions`);
    await page.call('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false });
    await scheme(page, 'light');
    await page.until(`(c => c && !c.hidden && !c.inert)(document.querySelector('.content'))
        && document.querySelector('nav button')?.textContent === 'Watchdog'`, 15000);
    await page.eval(MODULE);
    await page.eval(STATES);
    await page.eval(click('Watchdog'));
    await frameUntil(page, `document.querySelector('.card .pill')?.textContent === 'Running'`, 15000);
    return page;
}

try {
    const ui = await open();
    check(await ui.eval(tabs) === 'Watchdog,Target,Network,System,Advanced,Extensions',
        `the Watchdog tab is left of Target (${await ui.eval(tabs)})`);
    const card = await inFrame(ui, `[document.querySelector('.card h2').textContent,
        document.querySelector('.card .pill').className,
        [...document.querySelectorAll('dl.kv dt, dl.kv dd')].map(e => e.textContent).join('|'),
        document.querySelector('h3').textContent, ${missed}.join('|'),
        [...document.querySelectorAll('.actions button')].filter(b => !b.hidden).map(b => b.textContent).join(),
        ${msg}, document.querySelector('.card.warn').hidden]`);
    check(card.join('#') === 'Watchdog#pill ok#Target|One ROM: Running#Missed heartbeats#None.#Reset target##true',
        `the Watchdog card (${card.join('#')})`);
    const settings = await inFrame(ui, `[${cards}[1].querySelector('h2').textContent,
        [...document.querySelectorAll('form label > span')].map(l => l.firstChild.textContent).join('|'),
        [...document.querySelector('form').elements].filter(e => e.name).map(e => e.value).join('|'),
        document.querySelector('form button').disabled]`);
    check(settings.join('#') === 'Settings#Heartbeat address|Period (ms)|Missed heartbeats before reset'
        + '#0x20000100|5000|3#true', `the Settings card, read from the module, Save disabled (${settings.join('#')})`);

    const keyboard = await inFrame(ui, `(f => [f.periodMs.inputMode, f.misses.inputMode, f.heartbeat.spellcheck])
        (document.querySelector('form').elements).join()`);
    check(keyboard === 'numeric,numeric,false', `numeric keyboards and the address unchecked for spelling (${keyboard})`);
    const frameHeight = `document.querySelector('iframe[title="Watchdog"]').getBoundingClientRect().height`;
    const pageHeight = `Math.ceil(document.documentElement.getBoundingClientRect().height)`;
    await new Promise(r => setTimeout(r, 300));
    const sizes = [await ui.eval(frameHeight), await inFrame(ui, pageHeight),
        await inFrame(ui, 'document.documentElement.scrollHeight <= innerHeight')];
    check(sizes[0] === sizes[1] && sizes[2], `the frame is as high as its page and doesn't scroll (${sizes})`);
    const colours = `[getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color,
        getComputedStyle(document.querySelector('.card:not(.warn)')).backgroundColor]`;
    check((await inFrame(ui, colours)).join() === (await ui.eval(colours)).join(),
        `light: the frame's background, text and card match the Airfrog UI's (${await inFrame(ui, colours)})`);
    await shot(ui, 'running-light');
    await scheme(ui, 'dark');
    await new Promise(r => setTimeout(r, 200));
    const dark = await inFrame(ui, colours);
    check(dark.join() === (await ui.eval(colours)).join() && dark[0] === 'rgb(17, 20, 23)',
        `dark: the frame's background, text and card match the Airfrog UI's (${dark})`);
    await shot(ui, 'running-dark');
    await scheme(ui, 'light');

    // Missed heartbeats, the third resetting the target
    for (const n of [1, 2, 3]) {
        await ui.eval(`window.fake.notify('watchdog', [${n}, 0, 0, 0]), true`);
    }
    await frameUntil(ui, `${missed}.length === 3`, 5000);
    const lines = await inFrame(ui, `[...document.querySelectorAll('ul.missed li')]
        .map(l => l.textContent.replace(l.querySelector('time').textContent, 'TIME')).join('|')`);
    check(lines === 'TIME 3 missed in a row.|TIME 2 missed in a row.|TIME 1 missed in a row.',
        `missed heartbeats, newest first, each after its time and a space (${lines})`);
    for (let n = 4; n <= 12; n++) {
        await ui.eval(`window.fake.notify('watchdog', [${n}, 0, 0, 0]), true`);
    }
    await frameUntil(ui, `${missed}[0].endsWith(' 12 missed in a row.')`, 5000);
    check(await inFrame(ui, `${missed}.length`) === 10, 'at most 10 missed heartbeats are listed');
    await shot(ui, 'missed');

    // Invalid settings
    await inFrame(ui, type('heartbeat', '0x20000101'));
    await inFrame(ui, type('periodMs', '50'));
    await inFrame(ui, type('misses', '0'));
    await inFrame(ui, click('Save'));
    const invalid = await inFrame(ui, `${settingsMsg}.textContent + '|' + ${settingsMsg}.className + '|'
        + document.querySelectorAll('form [aria-invalid]').length`);
    check(invalid === 'Heartbeat address must be a multiple of 4 in hex. Period must be at least 100 ms. '
        + 'Missed heartbeats before reset must be at least 1.|msg bad|3', `invalid settings are marked (${invalid})`);
    await shot(ui, 'invalid');
    check(await ui.eval('wd.sets') === 0, 'invalid settings aren\'t sent');

    // Save
    await inFrame(ui, type('heartbeat', '40054028'));
    await inFrame(ui, type('periodMs', '1000'));
    await inFrame(ui, type('misses', '5'));
    await inFrame(ui, click('Save'));
    await frameUntil(ui, `${settingsMsg}.textContent === 'Settings changed.'`, 5000);
    const saved = await inFrame(ui, `[${settingsMsg}.className, document.querySelector('form').elements.heartbeat.value,
        document.querySelector('form button').disabled, document.querySelectorAll('form [aria-invalid]').length]`);
    check(saved.join('|') === 'msg ok|0x40054028|true|0' && await ui.eval('wd.settings.join()')
        === String([0x40054028, 1000, 5]), `Save sends the settings and displays them (${saved.join('|')})`);
    await shot(ui, 'saved');
    await inFrame(ui, type('misses', '6'));
    check(await inFrame(ui, `${settingsMsg}.textContent`) === '', 'Settings changed. clears on an edit');
    await ui.eval('wd.keep = false');
    await inFrame(ui, click('Save'));
    await frameUntil(ui, `${settingsMsg}.textContent !== '' && ${settingsMsg}.textContent !== 'Saving…'`, 5000);
    check(await inFrame(ui, `${settingsMsg}.textContent + '|' + document.querySelector('form').elements.misses.value`)
        === 'Save failed. Settings invalid.|6', 'settings the module doesn\'t keep: Save failed, the field kept');
    await ui.eval('wd.keep = true');

    // Reset target
    await ui.eval('window.fake.config.resetMs = 800');
    await inFrame(ui, `(() => { const row = document.querySelector('dl.kv dd');
        document.body.dataset.rows = row.textContent;
        new MutationObserver(() => { document.body.dataset.rows += '|' + row.textContent; })
            .observe(row, { childList: true, characterData: true, subtree: true });
        return true; })()`);
    await inFrame(ui, click('Reset target'));
    await frameUntil(ui, `${msg} === 'Resetting target…'`, 5000);
    check(await inFrame(ui, `document.querySelector('.actions button').disabled`), 'Reset target is disabled while it runs');
    await frameUntil(ui, `${msg} === '' && !document.querySelector('.actions button').disabled`, 10000);
    await frameUntil(ui, `/Identifying\\|One ROM: Running$/.test(document.body.dataset.rows)`, 5000);
    check(true, 'Reset target resets the target and the Target row follows it');
    await ui.eval('window.fake.config.busyHolder = ""');
    await inFrame(ui, click('Reset target'));
    await frameUntil(ui, `/^Reset failed/.test(${msg})`, 5000);
    check(await inFrame(ui, msg) === 'Reset failed. Target in use. Try again later.',
        `a failed reset (${await inFrame(ui, msg)})`);
    await ui.eval('window.fake.config.busyHolder = null');

    // Airfrog is short of memory for the heartbeat read, then for the reply too
    const notChecking = 'Not enough memory to check the heartbeat. Close other Airfrog pages or remove an extension.';
    const memoryState = `[${warning}.hidden ? '' : ${warning}.textContent, ${pill}.textContent, ${pill}.className,
        ${cards}[1].hidden].join('|')`;
    await ui.eval('wd.noMemory = 1, true');
    await frameUntil(ui, `!${warning}.hidden`, 15000);
    let memory = await inFrame(ui, memoryState);
    check(memory === `${notChecking}|Running|pill warn|false`, `the heartbeat isn't read for lack of memory (${memory})`);
    await shot(ui, 'not-checking');
    await ui.eval('wd.noMemory = 0, true');
    await frameUntil(ui, `${warning}.hidden`, 15000);
    memory = await inFrame(ui, memoryState);
    check(memory === '|Running|pill ok|false', `the heartbeat is read again (${memory})`);
    await ui.eval('wd.replyLen = 0, true');
    await inFrame(ui, type('misses', '4'));
    await inFrame(ui, click('Save'));
    await frameUntil(ui, `${settingsMsg}.className === 'msg bad'`, 5000);
    memory = await inFrame(ui, `${memoryState} + '|' + ${settingsMsg}.textContent`);
    check(memory === `${notChecking}|Running|pill warn|false|Save failed. Not enough memory on Airfrog.`,
        `an empty reply for lack of memory (${memory})`);
    await ui.eval('wd.replyLen = 12, true');
    await frameUntil(ui, `${warning}.hidden`, 15000);
    memory = await inFrame(ui, memoryState);
    check(memory === '|Running|pill ok|false', `a reply from Watchdog 0.1.1 (${memory})`);
    await ui.eval('wd.replyLen = 16, true');

    // A failed command reads the module's state: stopped, its timer failed
    await ui.eval(setState(0, 2, 5));
    await ui.eval('delete window.fake.config.modules.watchdog, true');
    await inFrame(ui, click('Save'));
    await frameUntil(ui, `!${warning}.hidden`, 5000);
    const stopped = await inFrame(ui, `[${warning}.textContent, ${pill}.textContent, ${pill}.className,
        ${cards}[1].hidden, ${settingsMsg}.textContent]`);
    check(stopped.join('|') === 'Watchdog timer failed. Restart Airfrog.|Stopped|pill|true|',
        `after a failed command: the reason's warning, Stopped and the settings hidden (${stopped.join('|')})`);
    check(!/not running/i.test(await inFrame(ui, 'document.body.innerText')), 'the stopped state is displayed once');
    await shot(ui, 'stopped');

    // The state read every 10 s, without a command: running again, crashed, then timed out
    await ui.eval(MODULE);
    await ui.eval(setState(0, 1, 0));
    await frameUntil(ui, `${warning}.hidden && ${pill}.textContent === 'Running' && !${cards}[1].hidden`, 15000);
    check(true, 'the state read every 10 s displays Running and the settings again');
    await ui.eval(setState(0, 2, 2));
    await frameUntil(ui, `${pill}.textContent === 'Stopped'`, 15000);
    check(await inFrame(ui, `${warning}.textContent + '|' + ${cards}[1].hidden`)
        === 'Watchdog crashed. Restart Airfrog.|true', 'the state read every 10 s displays a crash');
    await shot(ui, 'crashed');
    await ui.eval(setState(0, 2, 1));
    await frameUntil(ui, `/timed out/.test(${warning}.textContent)`, 15000);
    check(await inFrame(ui, `${warning}.textContent`) === 'Watchdog timed out. Restart Airfrog.',
        'the state read every 10 s displays a timeout');

    // Built for another WAMR version, installed from the repository and unsigned
    await ui.eval(setState(0, 3, 4));
    await frameUntil(ui, `/Reinstall/.test(${warning}.textContent)`, 15000);
    check(await inFrame(ui, `${warning}.textContent`)
        === 'Watchdog built for another Airfrog firmware. Select Reinstall in the Extensions tab.',
    'another WAMR version, from the repository: Reinstall');
    await ui.eval(setState(2, 3, 4));
    await frameUntil(ui, `/Install from file/.test(${warning}.textContent)`, 15000);
    check(await inFrame(ui, `${warning}.textContent`)
        === 'Watchdog built for another Airfrog firmware. Select Install from file in the Extensions tab.',
    'another WAMR version, unsigned: Install from file');
    await shot(ui, 'unsigned-other-wamr');

    // Not started for lack of memory, after Airfrog reconnects and the UI reloads
    await ui.eval(setState(0, 3, 3));
    await inFrame(ui, `document.body.dataset.before = '1', true`);
    await ui.eval('window.fake.closeAll(1001), true');
    await frameUntil(ui, `!document.body.dataset.before && /memory/.test(${warning}.textContent)`, 20000);
    check(await inFrame(ui, `${warning}.textContent + '|' + ${pill}.textContent + '|' + ${cards}[1].hidden`)
        === 'Not enough memory for the watchdog. Remove an extension, then restart Airfrog.|Stopped|true',
    'not started for lack of memory, after the UI reloads');
    await shot(ui, 'not-enough-memory');

    // Airfrog closes the extension UI's connection alone.
    await ui.eval(setState(0, 1, 0));
    await inFrame(ui, `document.body.dataset.before = '1', true`);
    await ui.eval('window.fake.closeAll(1001), true');
    await frameUntil(ui, `!document.body.dataset.before && ${pill}.textContent === 'Running' && !${cards}[1].hidden`,
        20000);
    await ui.eval('[...window.fake.sessions].at(-1).close(1006), true');
    await frameUntil(ui, `${cards}[0].querySelector('.msg').className === 'msg bad'`, 5000);
    const lost = await inFrame(ui, `${msg} + '|' + [...document.querySelectorAll('button')]
        .filter(b => b.offsetParent && !b.disabled).length + '|' + ${pill}.hidden`);
    check(/\.\|0\|true$/.test(lost) && lost.length > 8,
        `the connection's close is displayed, every button disabled and the pill hidden (${lost})`);
    await new Promise(r => setTimeout(r, 300));
    const closedSizes = [await ui.eval(frameHeight), await inFrame(ui, pageHeight)];
    check(closedSizes[0] === closedSizes[1], `the frame stays as high as its page after the close (${closedSizes})`);
    await shot(ui, 'connection-closed');

    // Outside the Airfrog UI
    const alone = await cdp.open(UI);
    await alone.until(`/Open this extension from its tab in the Airfrog UI\\./.test(document.body.innerText)`, 15000);
    check(await alone.eval(`[...document.querySelectorAll('button')].filter(b => b.offsetParent).length + '|'
        + document.querySelector('.card .pill').hidden + '|' + document.querySelectorAll('.card')[2].hidden`)
        === '0|true|true', 'outside the Airfrog UI: its message, no pill, Reset target or settings');
    await alone.call('Emulation.setDeviceMetricsOverride', { width: 720, height: 500, deviceScaleFactor: 1, mobile: false });
    await shot(alone, 'outside-airfrog-ui');

    for (const p of [ui, alone]) {
        const errors = p.console.filter(l => l.startsWith('EXCEPTION'));
        check(errors.length === 0, `no exceptions (${errors.join(' | ')})`);
    }
} catch (e) {
    failures++;
    process.stdout.write(`FAIL ${e.message}\n`);
} finally {
    cdp.close();
    chrome.kill();
    server.kill();
    for (const s of [uiServer, sites]) {
        s.close();
        s.closeAllConnections?.();
    }
    await new Promise(r => setTimeout(r, 300));
    fs.rmSync(tmp, { recursive: true, force: true });
}
process.stdout.write(failures ? `${failures} FAILED\n` : 'all passed\n');
process.exit(failures ? 1 : 0);
