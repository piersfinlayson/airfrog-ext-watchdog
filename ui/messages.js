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
    RESTART: 'Watchdog not running. Restart Airfrog.',
    TIMED_OUT: 'Watchdog timed out. Restart Airfrog.',
    CRASHED: 'Watchdog crashed. Restart Airfrog.',
    NO_MEMORY: 'Not enough memory for the watchdog. Remove an extension, then restart Airfrog.',
    OTHER_WAMR: 'Watchdog built for another Airfrog firmware. Select Reinstall in the Extensions tab.',
    /** OTHER_WAMR for an unsigned watchdog, installed from its file. The Extensions tab doesn't have Reinstall for it. */
    OTHER_WAMR_UNSIGNED: 'Watchdog built for another Airfrog firmware. Select Install from file in the Extensions tab.',
    /** The warning while Airfrog doesn't have enough memory to read the heartbeat. */
    NOT_CHECKING: 'Not enough memory to check the heartbeat. Close other Airfrog pages or remove an extension.',
    TIMER_FAILED: 'Watchdog timer failed. Restart Airfrog.',
    INCOMPATIBLE: 'Watchdog not supported by this Airfrog firmware. Update Airfrog firmware.',
    /** An empty reply, as Airfrog didn't have enough memory for the settings. */
    NO_REPLY: 'Not enough memory on Airfrog.',
    /** A reply too short for the settings. */
    UNRECOGNISED_REPLY: 'Invalid reply from the watchdog.',
};

export const WATCHDOG_SETTINGS = {
    TITLE: 'Settings',
    HEARTBEAT: 'Heartbeat address',
    HEARTBEAT_TIP: 'Address of the counter the target firmware increments, in hex. A multiple of 4.',
    PERIOD: 'Period (ms)',
    PERIOD_TIP: (min) => `Time between heartbeat reads. Minimum ${min} ms.`,
    MISSES: 'Missed heartbeats before reset',
    MISSES_TIP: (min) => `Heartbeats missed in a row that reset the target. Minimum ${min}.`,
    INVALID_HEARTBEAT: 'Heartbeat address must be a multiple of 4 in hex.',
    INVALID_PERIOD: (min) => `Period must be at least ${min} ms.`,
    INVALID_MISSES: (min) => `Missed heartbeats before reset must be at least ${min}.`,
    /** The module applied the settings. It saves them in flash afterwards and can't report a failure. */
    CHANGED: 'Settings changed.',
    /** The module kept its settings. */
    NOT_SAVED: 'Save failed. Settings invalid.',
};
