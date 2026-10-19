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
