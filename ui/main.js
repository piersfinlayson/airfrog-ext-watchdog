// Copyright (C) 2026 Piers Finlayson <piers@piers.rocks>
//
// MIT License

// The watchdog's UI, in the Airfrog UI's Watchdog tab. A command to the
// watchdog module contains nothing, to read the settings, or new settings.
// The reply contains the current settings, then 1 if the last heartbeat read
// didn't start because Airfrog was short of memory, otherwise 0. The module of
// Watchdog 0.1.1 and earlier replies with the settings alone. Settings, replies
// and missed heartbeat notifications are little-endian 32-bit values.

import {
    Airfrog, ExtensionFlag, Operation, RUNNING, SETTINGS, STOPPED, Service, TARGET_CARD, VALUES, WasmReason, WasmState,
    addStyle, dom, targetState,
} from './deps.js';
import { WATCHDOG, WATCHDOG_SETTINGS } from './messages.js';

const { button, card, changed, editable, field, h, input, message, rows, setPill, showErrors } = dom;

const COMMAND_MS = 2000;
const CLAIM_MS = 5000;
const RESET_MS = 35000;
/** How often the module's state is read again. */
const STATE_MS = 10000;
const MISSED_MAX = 10;
const SETTINGS_LEN = 12;
const REPLY_LEN = 16;
const U32_MAX = 0xffffffff;
const PERIOD_MIN_MS = 100;
const MISSES_MIN = 1;

/** The warning for each GET_EXTENSIONS reason. */
const REASONS = {
    [WasmReason.TIMED_OUT]: WATCHDOG.TIMED_OUT,
    [WasmReason.CRASHED]: WATCHDOG.CRASHED,
    [WasmReason.NOT_ENOUGH_MEMORY]: WATCHDOG.NO_MEMORY,
    [WasmReason.OTHER_WAMR_VERSION]: WATCHDOG.OTHER_WAMR,
    [WasmReason.STOPPED_BY_EXTENSION]: WATCHDOG.TIMER_FAILED,
    [WasmReason.INCOMPATIBLE_FIRMWARE]: WATCHDOG.INCOMPATIBLE,
};

let airfrog = null;
let watchdog = null;
/** This extension's name, found from its metadata's UI address */
let name = null;
/** This extension's GET_EXTENSIONS entry */
let entry = null;
/** Whether Airfrog is short of the memory to check the heartbeat, from the module's last reply */
let noMemory = false;
/** The module's settings, from its last reply */
let settings = null;
let resetting = false;

const warning = h('section', { class: 'card warn', role: 'status', hidden: true });
const status = rows([['target', TARGET_CARD.TITLE]]);
const missed = h('ul', { class: 'plain missed', 'aria-live': 'polite' }, h('li', {}, WATCHDOG.NONE_MISSED));
const msg = message();
const resetButton = button(TARGET_CARD.RESET, reset);
const actions = h('div', { class: 'row actions' }, resetButton);
const watchdogCard = card(WATCHDOG.TITLE, null, status.element, h('h3', {}, WATCHDOG.MISSED_TITLE), missed, actions,
    msg);

const settingsMsg = message();
const form = editable(h('form', { onsubmit: (e) => { e.preventDefault(); form.run(save); } },
    field(WATCHDOG_SETTINGS.HEARTBEAT, Object.assign(input('heartbeat', { class: 'mono' }), { spellcheck: false }),
        WATCHDOG_SETTINGS.HEARTBEAT_TIP),
    field(WATCHDOG_SETTINGS.PERIOD, input('periodMs', { inputMode: 'numeric' }),
        WATCHDOG_SETTINGS.PERIOD_TIP(PERIOD_MIN_MS)),
    field(WATCHDOG_SETTINGS.MISSES, input('misses', { inputMode: 'numeric' }),
        WATCHDOG_SETTINGS.MISSES_TIP(MISSES_MIN)),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, SETTINGS.SAVE)),
    settingsMsg), (f) => changed(f) && connected());
const settingsCard = card(WATCHDOG_SETTINGS.TITLE, null, form);
settingsCard.hidden = true;

function connected() {
    return Boolean(airfrog) && !airfrog.isClosed();
}

function render() {
    const target = airfrog?.getTarget();
    status.values.target.textContent = target ? targetState(target).text : VALUES.NONE;
    resetButton.hidden = !target?.identified() || !target.supports(Service.RESET, Operation.RESET_RESET);
    actions.hidden = resetButton.hidden;
    resetButton.disabled = resetting || !connected();
    form.refresh();
}

function encode(s) {
    const data = new Uint8Array(SETTINGS_LEN);
    const v = new DataView(data.buffer);
    [s.heartbeat, s.periodMs, s.misses].forEach((x, i) => v.setUint32(i * 4, x, true));
    return data;
}

/** The settings in a reply. Throws for a reply too short for them. */
function decode(reply) {
    if (reply.length < SETTINGS_LEN) {
        throw new Error(reply.length ? WATCHDOG.UNRECOGNISED_REPLY : WATCHDOG.NO_REPLY);
    }
    const v = new DataView(reply.buffer, reply.byteOffset, SETTINGS_LEN);
    return { heartbeat: v.getUint32(0, true), periodMs: v.getUint32(4, true), misses: v.getUint32(8, true) };
}

function hex(v) {
    return `0x${v.toString(16).toUpperCase().padStart(8, '0')}`;
}

/** A field's value as a 32-bit number, or null. */
function parse(text, isHex) {
    const t = text.trim();
    const ok = isHex ? /^(0x)?[0-9a-f]{1,8}$/i.test(t) : /^\d{1,10}$/.test(t);
    const v = ok ? (isHex ? parseInt(t.replace(/^0x/i, ''), 16) : Number(t)) : NaN;
    return v <= U32_MAX ? v : null;
}

/** Displays settings, and in the fields unless the user has edited them. */
function fill(s) {
    settings = s;
    if (!form.dirty) {
        form.elements.heartbeat.value = hex(s.heartbeat);
        form.elements.periodMs.value = String(s.periodMs);
        form.elements.misses.value = String(s.misses);
        form.filled();
    }
}

/**
 * This extension's GET_EXTENSIONS entry. The extension is the one whose
 * metadata has this page's address as its UI.
 */
async function ownEntry() {
    const entries = await airfrog.getExtensions();
    for (const e of name ? [] : entries) {
        const metadata = await airfrog.getExtensionMetadata(e.name).catch(() => null);
        if (metadata?.ui && new URL(metadata.ui).href === location.href) {
            name = e.name;
            break;
        }
    }
    return entries.find(x => x.name === name) ?? null;
}

/** Displays the module's state. */
function showState() {
    if (!entry) {
        return;
    }
    const running = entry.wasmState === WasmState.RUNNING;
    const notChecking = running && noMemory;
    setPill(watchdogCard.pill, running ? RUNNING : STOPPED, notChecking ? 'warn' : running ? 'ok' : '');
    const unsigned = entry.flags & ExtensionFlag.UNSIGNED;
    warning.textContent = notChecking ? WATCHDOG.NOT_CHECKING
        : unsigned && entry.wasmReason === WasmReason.OTHER_WAMR_VERSION ? WATCHDOG.OTHER_WAMR_UNSIGNED
            : REASONS[entry.wasmReason] ?? WATCHDOG.RESTART;
    warning.hidden = running && !notChecking;
    settingsCard.hidden = !running || !settings;
}

/** Sends the module a command and displays its state. Returns the reply. */
async function command(data) {
    const reply = await watchdog.command(data, COMMAND_MS);
    noMemory = !reply.length || (reply.length >= REPLY_LEN
        && new DataView(reply.buffer, reply.byteOffset).getUint32(SETTINGS_LEN, true) === 1);
    showState();
    return reply;
}

/**
 * Reads the module's state with GET_EXTENSIONS and displays it. When the module
 * runs, also sends it a command, unless sendCommand is false, for whether it
 * can check the heartbeat and for the settings when they haven't been read.
 */
async function readState(sendCommand = true) {
    if (!connected()) {
        return;
    }
    try {
        entry = await ownEntry();
    } catch (e) {
        return;
    }
    showState();
    if (entry?.wasmState !== WasmState.RUNNING || !sendCommand) {
        return;
    }
    if (settings) {
        await command(new Uint8Array(0)).catch(() => null);
    } else {
        await read();
    }
}

/** The text for a command's failure, after reading the module's state. */
async function failed(e, failure) {
    await readState(false);
    return e.code === 'NOT_RUNNING' ? '' : `${failure} ${e.message}`;
}

async function read() {
    msg.say(WATCHDOG.READING);
    try {
        fill(decode(await command(new Uint8Array(0))));
        settingsCard.hidden = false;
        msg.say('');
    } catch (e) {
        msg.say(await failed(e, SETTINGS.READ_FAILED), 'bad');
    }
}

async function save() {
    const f = form.elements;
    const wanted = { heartbeat: parse(f.heartbeat.value, true), periodMs: parse(f.periodMs.value, false),
        misses: parse(f.misses.value, false) };
    const errors = [];
    if (wanted.heartbeat === null || wanted.heartbeat % 4) {
        errors.push({ field: 'heartbeat', message: WATCHDOG_SETTINGS.INVALID_HEARTBEAT });
    }
    if (wanted.periodMs === null || wanted.periodMs < PERIOD_MIN_MS) {
        errors.push({ field: 'periodMs', message: WATCHDOG_SETTINGS.INVALID_PERIOD(PERIOD_MIN_MS) });
    }
    if (wanted.misses === null || wanted.misses < MISSES_MIN) {
        errors.push({ field: 'misses', message: WATCHDOG_SETTINGS.INVALID_MISSES(MISSES_MIN) });
    }
    if (!showErrors(form, settingsMsg, errors)) {
        return;
    }
    settingsMsg.say(SETTINGS.SAVING);
    try {
        const now = decode(await command(encode(wanted)));
        if (JSON.stringify(now) !== JSON.stringify(wanted)) {
            settings = now;
            settingsMsg.say(WATCHDOG_SETTINGS.NOT_SAVED, 'bad');
            return;
        }
        form.dirty = false;
        fill(now);
        settingsMsg.say(WATCHDOG_SETTINGS.CHANGED, 'ok');
    } catch (e) {
        settingsMsg.say(await failed(e, SETTINGS.SAVE_FAILED), 'bad');
    }
}

async function reset() {
    resetting = true;
    render();
    msg.say(TARGET_CARD.RESETTING);
    try {
        await airfrog.claim(CLAIM_MS);
        try {
            await airfrog.targetCmd(Service.RESET, Operation.RESET_RESET, new Uint8Array(0), RESET_MS);
        } finally {
            airfrog.release();
        }
        msg.say('');
    } catch (e) {
        msg.say(TARGET_CARD.RESET_FAILED(e.message), 'bad');
        await readState(false);
    } finally {
        resetting = false;
        render();
    }
}

/** Lists a missed heartbeat notification, newest first. */
function showMissed(data) {
    if (data.length < 4) {
        return;
    }
    const count = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true);
    const now = new Date();
    if (!missed.querySelector('time')) {
        missed.replaceChildren();
    }
    missed.prepend(h('li', {}, h('time', { dateTime: now.toISOString() }, now.toLocaleTimeString()), ' ',
        WATCHDOG.MISSED(count)));
    while (missed.children.length > MISSED_MAX) {
        missed.lastChild.remove();
    }
}

addStyle();
document.title = WATCHDOG.TITLE;
document.body.replaceChildren(warning, watchdogCard, settingsCard);
render();
try {
    airfrog = await Airfrog.connectExtension();
    const poll = setInterval(() => readState(), STATE_MS);
    airfrog.addEventListener('target', render);
    airfrog.addEventListener('close', (e) => {
        clearInterval(poll);
        setPill(watchdogCard.pill, null);
        msg.say(e.detail.message, 'bad');
        render();
    });
    watchdog = airfrog.extension();
    watchdog.addEventListener('notify', (e) => showMissed(e.detail));
    render();
    await readState();
    if (!name) {
        await read();
    }
} catch (e) {
    msg.say(e.message, 'bad');
}
