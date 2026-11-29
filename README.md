# Watchdog

An Airfrog extension to reset the target microcontroller when its RAM heartbeat stops.

Set the heartbeat address after installing it. Until the heartbeat address matches 
your firmware's RAM counter, the watchdog will keep resetting the microcontroller.

## Building

```sh
make WASI_SDK=DIR
airfrog-ext package
```

This writes `watchdog-VERSION.afx`.

See [airfrog-ext](https://github.com/piersfinlayson/airfrog-v2/blob/main/rust/airfrog-ext/README.md) for `DIR` and wamrc.
