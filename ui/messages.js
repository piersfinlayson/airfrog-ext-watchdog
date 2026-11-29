// Copyright (C) 2026 Piers Finlayson <piers@piers.rocks>
//
// MIT License

// The texts the watchdog's UI displays. Texts the Airfrog UI also displays
// are the client library's, in deps.js.

export const WATCHDOG = {
    TITLE: 'Watchdog',
    MISSED_TITLE: 'Missed heartbeats',
    NONE_MISSED: 'None.',
    /** A missed heartbeat notification, by the count. */
    MISSED: (count) => `${count} missed in a row.`,
    READING: 'Reading settings…',
    /** The warning while the module isn't running, by GET_EXTENSIONS's reason. */
    RESTART: 'Restart Airfrog.',
    TIMED_OUT: 'Watchdog timed out. Restart Airfrog.',
    CRASHED: 'Watchdog crashed. Restart Airfrog.',
    NO_MEMORY: 'Not enough memory for the watchdog. Remove an extension, then restart Airfrog.',
    OTHER_WAMR: 'Watchdog built for another Airfrog firmware. Select Reinstall in the Extensions tab.',
    /** OTHER_WAMR for an unsigned watchdog, installed from its file. The Extensions tab doesn't have Reinstall for it. */
    OTHER_WAMR_UNSIGNED: 'Watchdog built for another Airfrog firmware. Select Install from file in the Extensions tab.',
    TIMER_FAILED: 'Watchdog timer failed. Restart Airfrog.',
    INCOMPATIBLE: 'Watchdog not supported by this Airfrog firmware. Update Airfrog firmware.',
    /** A reply too short for the settings. */
    UNRECOGNISED_REPLY: 'Unrecognised reply from the watchdog.',
};

export const WATCHDOG_SETTINGS = {
    TITLE: 'Settings',
    HEARTBEAT: 'Heartbeat address',
    HEARTBEAT_TIP: 'Address of the counter the target firmware increments, in hex. A multiple of 4.',
    PERIOD: 'Period (ms)',
    PERIOD_TIP: (min, max) => `Time between heartbeat reads. ${min} to ${max} ms.`,
    MISSES: 'Missed heartbeats before reset',
    MISSES_TIP: (min, max) => `Heartbeats missed in a row that reset the target. ${min} to ${max}.`,
    INVALID_HEARTBEAT: 'Invalid heartbeat address. Use a multiple of 4 in hex.',
    INVALID_PERIOD: (min, max) => `Invalid period. Use ${min} to ${max} ms.`,
    INVALID_MISSES: (min, max) => `Invalid missed heartbeats. Use ${min} to ${max}.`,
    /** The module applied the settings. It saves them in flash afterwards and can't report a failure. */
    CHANGED: 'Settings changed.',
    /** The module kept its settings. */
    NOT_SAVED: 'Save failed. Settings invalid.',
};
