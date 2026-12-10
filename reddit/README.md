# Water-butt Craft for Reddit

A Devvit Web port of the existing voxel rainwater game. The post starts with a lightweight launch card. Press **Play in Reddit**, then **Enter the world** to explore the demo neighbourhood, build with blocks, compare standard and leaky rainwater butts, and run storms in Storm Lab.

- Desktop: WASD and Space to move and jump; drag or use the arrow keys to look; click to break and right-click to interact or place blocks.
- Mobile: use the joystick and Jump button; drag the scene to look, tap it to break, and hold to interact or place blocks.
- Progress is local to the browser or app webview if its storage is available. There is no cross-device save, player tracking, or Reddit profile lookup. The demo does not ask for a postcode or contact the real-place mapping services. The existing browser and Android editions are unchanged.

## Build and check

From this directory, with Node 22 or newer:

```sh
npm ci
npm test
npm run test:browser
```

The browser test requires Chrome or Chromium (set `CHROME_PATH` to the executable if it is not `/usr/bin/google-chrome`). It exercises the built files in a sandboxed browser iframe, not on Reddit. The build reuses `../assets/game/` and writes `dist/client/` and `dist/server/`. If the shared game changes, `build.mjs` checks its patch points so it does not silently produce a broken port.

## Private Reddit playtest

Use an eligible Reddit developer account and a private test community that account moderates. Register the app through the [Reddit Developer Portal](https://developers.reddit.com/my/apps) following the [Devvit quickstart](https://developers.reddit.com/docs/quickstart). Set `name` in `devvit.json` to the registered app slug if it differs. Keep app ownership and the test/community selection separate from any production account or subreddit.

```sh
npm run build
npx devvit login
npx devvit playtest YOUR_PRIVATE_TEST_SUBREDDIT
```

From the community's moderator menu, select **Create Water-butt Craft post**. Installing the app does not create a post automatically. Test the full flow as a moderator and a normal community member, on reddit.com and on the Android and iOS Reddit apps. Check launch, graphics, sound, touch, desktop controls, Storm Lab, and closing/reopening the game. Verify that ordinary members cannot see the create-post action. The app asks for Reddit API access only to create the moderator-requested post; the game needs no external network access.

For a public release, use a dedicated non-test game community and follow [Reddit's app review and launch process](https://developers.reddit.com/docs/guides/launch/launch-guide) after approval to submit. Nothing is exposed to public communities by the local build.
