/* Watchdog extension module. Resets the target when the target firmware stops
 * incrementing a heartbeat counter in target RAM.
 *
 * Every period_ms the watchdog module:
 * - reads the heartbeat counter over SWD
 * - counts a missed heartbeat if the counter is unchanged or the read fails
 * - after each missed heartbeat, notifies every client of the number of
 *   heartbeats missed in a row
 * - resets the target when settings.misses heartbeats are missed in a row
 *
 * The watchdog UI retrieves and changes the settings with a command. The reply
 * also reports whether Airfrog has enough memory to read the heartbeat counter.
 */
#include <stddef.h>
#include "airfrog_ext.h"

/* Watchdog settings, saved in Airfrog non-volatile storage under the key
 * "settings". Commands and replies contain the fields in order as
 * little-endian 32-bit values. */
typedef struct {
    /* Heartbeat counter address in target RAM, a multiple of 4. */
    uint32_t heartbeat;
    /* Period between heartbeat reads, at least 100 ms. */
    uint32_t period_ms;
    /* Missed heartbeats in a row that trigger a reset, at least 1. */
    uint32_t misses;
} settings_t;

/* Current settings. The initial values are the defaults used when no valid
 * settings are saved. */
static settings_t settings = { 0x20000100, 5000, 3 };

/* Heartbeat timer. timer is valid only while timer_running is true. */
static afx_timer_t timer;
static bool timer_running;

/* - last: heartbeat counter value from the last successful read
 * - misses: number of heartbeats missed in a row */
static uint32_t last, misses;

/* A command's reply. */
static struct {
    settings_t settings;
    /* 1 if the last heartbeat read didn't start because Airfrog was short of
     * memory, otherwise 0. */
    uint32_t no_memory;
} reply;

static bool valid(const settings_t *s)
{
    return s->heartbeat % 4 == 0 && s->period_ms >= 100 && s->misses > 0;
}

/* Reset completion callback. */
static void reset_done(void *ctx, afx_err_t status, const uint8_t *data, uint32_t len)
{
    (void)ctx;
    (void)data;
    (void)len;
    if (status != AFX_OK)
        afx_logf(AFX_LOG_ERROR, "reset failed: %s", afx_err_name(status));
    afx_release();
}

/* Claims the target and starts a reset. The target is released when the reset
 * completes or fails to start. */
static void reset_target(void)
{
    afx_err_t err = afx_claim();
    if (err == AFX_OK) {
        err = afx_reset(reset_done, NULL);
        if (err != AFX_OK)
            afx_release();
    }
    if (err != AFX_OK)
        afx_logf(AFX_LOG_ERROR, "reset: %s", afx_err_name(err));
}

/* Heartbeat read completion callback. A failed read counts as a missed
 * heartbeat because a hung target may not respond over SWD. */
static void read_done(void *ctx, afx_err_t status, const uint8_t *data, uint32_t len)
{
    (void)ctx;
    (void)len;
    if (status == AFX_OK && afx_u32(data) != last) {
        last = afx_u32(data);
        misses = 0;
        return;
    }
    if (status != AFX_OK)
        afx_logf(AFX_LOG_WARN, "heartbeat read failed: %s", afx_err_name(status));
    misses++;
    afx_notify(AFX_ALL_CLIENTS, &misses, sizeof misses);
    if (misses < settings.misses)
        return;

    misses = 0;
    afx_log(AFX_LOG_WARN, "no heartbeat, resetting the target");
    reset_target();
}

/* Heartbeat timer callback. Reads the heartbeat counter over SWD, unless the
 * previous read hasn't completed. */
static void tick(void *ctx, afx_timer_t t)
{
    (void)ctx;
    (void)t;
    afx_err_t err = afx_swd_read(settings.heartbeat, 4, 4, 0, read_done, NULL);
    reply.no_memory = err == AFX_ERR_NO_MEMORY;
    if (err != AFX_OK && err != AFX_ERR_IN_PROGRESS)
        afx_logf(AFX_LOG_ERROR, "heartbeat read: %s", afx_err_name(err));
}

/* Starts or restarts the heartbeat timer with the current period. Stops the
 * module if the timer fails to start. */
static void start_timer(void)
{
    if (timer_running)
        afx_timer_stop(timer);
    afx_err_t err = afx_timer_start(settings.period_ms, true, tick, NULL, &timer);
    timer_running = err == AFX_OK;
    if (err != AFX_OK) {
        afx_logf(AFX_LOG_ERROR, "timer: %s", afx_err_name(err));
        afx_stop();
    }
}

/* Settings save completion callback. */
static void save_done(void *ctx, afx_err_t status, const uint8_t *data, uint32_t len)
{
    (void)ctx;
    (void)data;
    (void)len;
    if (status != AFX_OK)
        afx_logf(AFX_LOG_ERROR, "saving settings: %s", afx_err_name(status));
}

/* Command handler. A command from the watchdog UI contains:
 * - nothing, to retrieve the settings
 * - new settings, to apply and save them
 *
 * The reply contains the current settings and no_memory. If Airfrog is short of
 * memory for the reply, the UI receives an empty one. */
static void command(void *ctx, afx_client_t client, const uint8_t *data, uint32_t len)
{
    (void)ctx;
    (void)client;
    if (len == sizeof(settings_t)) {
        settings_t new = { afx_u32(data), afx_u32(data + 4), afx_u32(data + 8) };
        if (valid(&new)) {
            afx_err_t err = afx_value_save("settings", &new, sizeof new, save_done, NULL);
            if (err != AFX_OK)
                afx_logf(AFX_LOG_ERROR, "saving settings: %s", afx_err_name(err));
            settings = new;
            start_timer();
        }
    }
    reply.settings = settings;
    afx_reply(&reply, sizeof reply);
}

/* Module entry point. */
void afx_start(void)
{
    settings_t saved;
    uint32_t len;

    if (afx_value_load("settings", &saved, sizeof saved, &len) == AFX_OK
        && len == sizeof saved && valid(&saved))
        settings = saved;
    afx_on_command(command, NULL);
    start_timer();
}
