# Water-butt Craft for Reddit

A Devvit Web port of the existing voxel rainwater game. The post starts with a lightweight launch card. Press **Play in Reddit**, then **Enter the world** to explore the demo neighbourhood, build with blocks, compare standard and leaky rainwater butts, and run storms in Storm Lab.

- Desktop: WASD and Space to move and jump; drag or use the arrow keys to look; click to break and right-click to interact or place blocks.
- Mobile: use the joystick and Jump button; drag the scene to look, tap it to break, and hold to interact or place blocks.
- Progress is local to the browser or app webview if its storage is available. There is no cross-device save, player tracking, or Reddit profile lookup. The demo world is fixed. A small **Look up** box checks a UK postcode against postcodes.io through the app server and shows the area name only; it does not rebuild the world from real data (see below). The existing browser and Android editions are unchanged.

## Multiplayer

Everyone who opens the same Reddit post shares one room (Devvit realtime channel `wbc_<postId>`).

- Other players appear as coloured blocky figures; positions are sent about 5 times a second (slower as the room fills, to stay under Devvit's 100 messages per second per install). Rooms show up to 12 other players.
- Send budget: client ids are random and untrusted, so limits are counted per install and per post in Redis one-second windows (atomic increments, shared by all server instances), not per player: presence 30/s and total 45/s for the install, presence 10/s and total 20/s per post. Fixed windows can double at a boundary, so the worst case is 90 per rolling second, under Devvit's documented 100 messages/s per install (tested). Presence is dropped first; edits use the headroom. Over budget the server answers 429 with a retry hint; clients back off presence and queue edits (max 60) for retry. Rejected requests are refunded. Not guaranteed: failed refunds or sends only over-count (safe); the real ceiling and Redis behaviour can only be confirmed in a Reddit playtest. With the 20/s post cap, a room of more than about 12 players sees slower presence updates.
- Placed and broken blocks are relayed to everyone and stored in Redis (up to 4000 edits per post), so late joiners see them.
- The client only calls the app's own `/api/mp/*` routes. The server validates every message (ids, ranges, block types, message size, per-player rate limits). Players are anonymous random ids; there is no Reddit username lookup.
- If realtime is not available the game falls back to solo play and shows "Solo" in the top left.
- Not synced: Storm Lab, rain, water-butt levels and the garden stay per player.

## Postcode

`GET /api/postcode?q=SS120AX` runs on the server and calls only `https://api.postcodes.io` (the single domain in `permissions.http.domains`, which Reddit reviews). The full LiDAR postcode twin (`worldpack.izdrail.com`, Overpass, Environment Agency) is deliberately not included: it needs more domains in the review and a larger world payload. Add them to `devvit.json` and port the real-place loader only if reviewers allow it.

## Build and check

From this directory, with Node 22 or newer:

```sh
npm ci
npm test
npm run test:browser   # solo flow plus a relayed second player
```

The browser test requires Chrome or Chromium (set `CHROME_PATH` to the executable if it is not `/usr/bin/google-chrome`). It exercises the built files in a sandboxed browser iframe, not on Reddit. The build reuses `../assets/game/` and writes `dist/client/` and `dist/server/`. If the shared game changes, `build.mjs` checks its patch points so it does not silently produce a broken port.

## Private Reddit playtest

Use an eligible Reddit developer account and a private test community that account moderates. Register the app through the [Reddit Developer Portal](https://developers.reddit.com/my/apps) following the [Devvit quickstart](https://developers.reddit.com/docs/quickstart). Set `name` in `devvit.json` to the registered app slug if it differs. Keep app ownership and the test/community selection separate from any production account or subreddit.

```sh
npm run build
npx devvit login
npx devvit playtest YOUR_PRIVATE_TEST_SUBREDDIT
```

From the community's moderator menu, select **Create Water-butt Craft post**. Installing the app does not create a post automatically. Test the full flow as a moderator and a normal community member, on reddit.com and on the Android and iOS Reddit apps. Check launch, graphics, sound, touch, desktop controls, Storm Lab, and closing/reopening the game. Verify that ordinary members cannot see the create-post action. The app asks for Reddit API access to create the moderator-requested post, realtime and Redis for multiplayer, and one HTTP domain (api.postcodes.io). Open the post in two browsers or devices to check that players and block edits show up on both.

For a public release, use a dedicated non-test game community and follow [Reddit's app review and launch process](https://developers.reddit.com/docs/guides/launch/launch-guide) after approval to submit. Nothing is exposed to public communities by the local build.
