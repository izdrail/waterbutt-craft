# Optional real-WebGL saved-place regression

Requires Node, Playwright and Chrome. Not part of the fast Node unit suite.
Install Playwright outside the repo or in a scratch directory, then set
`NODE_PATH` if necessary. Capture the JSON response from the game's SS120AX
world-pack request in browser network tools; keep that response outside git.
This test expects the known 179-building SS120AX pack. It intercepts the game's
static assets with this checkout and serves that supplied pack, without changing
the deployed site or a real user's browser storage.

```
WBC_PACK=/tmp/ss120ax-pack.json WBC_SCREENSHOTS=/tmp/wbc-evidence \
  node test/browser/saved-place.cjs
```

`CHROME_PATH` overrides `/usr/bin/google-chrome`. The ephemeral browser blocks
service workers and uses software WebGL. The test verifies old camera recovery,
retained water level/block edit, new pose context, overlay-accessible recovery
button and absence of page errors. Inspect both saved PNGs for visible buildings;
the assertions alone do not establish that houses are visible. It does not test
the production service-worker update or Stefan's actual browser storage.

## Demo residents and offline PWA smoke test

Install the existing Reddit dev dependencies (`npm --prefix reddit ci`), then:

```
WBC_SCREENSHOTS=/tmp/wbc-evidence node test/browser/npc.cjs
```

This launches Chrome against a local checkout. It checks dry play, divergent
choices in steady rain, live movement in a storm, arrival under the porch,
service-worker precache and an offline reload, no demo residents in postcode
mode, and the panel on a landscape touch viewport. The test throttles rendered
frames and advances the last few simulated seconds directly after checking live
movement, to account for CPU-only WebGL. The optional screenshots should still
be inspected for clipping and legibility. No private postcode pack is needed.

## Browser demo work crews

```sh
WBC_SCREENSHOTS=/tmp/wbc-crew-proof node test/browser/npc-jobs.cjs
# Optional: add WBC_V10_ASSETS=/path/to/previous/assets/game for the installed-cache upgrade check.
```

This exercises live movement, each tool animation and job, changes to the plant
and gutter state, the pause control, new randomized placement after reload,
offline play, touch and a local file launch. The simulated Flutter bridge still
shows the three original residents; this is not a native APK test. Frame
updates are advanced directly after movement is verified to avoid a long wait
on software WebGL. The screenshot camera positions are chosen in the test.
For a slower machine, run `WBC_BROWSER_CASE=gameplay`, `devices`, or `upgrade`
separately. The upgrade case requires `WBC_V10_ASSETS`.

## Neural treatment works and crew discoverability

Run the local Chromium plant and devices cases separately on a slow software
GPU. See [the plant control notes](../../docs/plant-control.md) for commands and
the optional v11 cache fixture. The plant case uses the exact game simulation
loop functions to advance wet and recovery phases faster than real time. It
checks the real blower, dose and gate settings, manual override, offline play
and both `/v2` entry routes. The devices case checks the mobile roster and the
simulated legacy WebView bridge; it does not build or test a native APK.
