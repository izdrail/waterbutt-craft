# Water-butt Craft (Android + PWA)

A voxel game about rainwater: capture rain in a water-butt, keep it out of the
drains, and run the treatment works through the storm.

This is the **izdrail copy** of the Water-butt Craft sim. Source of the game:
`OurRainwater/sim.ourrainwater.com`, branch `minecraft` (`index.html`, Three.js
r128). The ORW org is **read-only**: no code, PRs, issues or deploys there.

## Layout

- Real-place mode (digital twin): the "Real place (P)" button (or
  `?place=POSTCODE` in the URL) rebuilds a UK neighbourhood in-world from free
  open data - postcodes.io locates the postcode, OpenStreetMap (Overpass API)
  supplies real building outlines, roads, water and trees, rasterised
  client-side into the voxel engine (`genRW`). Building heights are real only
  where OSM mappers recorded them (most are 2-storey estimates); terrain is
  flat (measured EA LiDAR terrain needs a server-side builder - the RACT route
  in ORW, currently off and out of scope here). Needs internet for the lookup;
  the demo world stays fully offline. Attribution shown in-game (OSM ODbL).
  Structure mirrors ORW sim PR #4, with the RACT pack loader swapped for the
  on-device OSM builder. Storm / Storm Lab stay demo-only in this version.
- `assets/game/` - the game, as a self-contained offline-capable PWA:
  self-hosted `vendor/three.min.js` (r128, the exact version the game was
  written against), `manifest.webmanifest`, `sw.js` (cache-first), IndexedDB
  save (`wbc-save-1`, localStorage fallback), pause-on-hide, and touch
  controls (left virtual joystick to move, drag to look, tap to break,
  hold to place/use, JUMP button).
- `lib/`, `pubspec.yaml` - the Flutter Android shell: a full-screen
  `webview_flutter` WebView loading the bundled `assets/game/index.html`
  (landscape, immersive). The game is served from an https appassets origin,
  so IndexedDB and the service worker work offline in the app too.
- `test/` - `node --test` structural tests for the PWA pass, plus the Flutter
  widget test (`flutter test`).
- `tool/apply_pwa_patch.py` / `tool/apply_realplace_patch.py` - the one-time
  patches that turned the ORW copy into the PWA and added real-place mode
  (kept for provenance; refuse to run twice).
- `tool/patch_android.py` - patches the generated `android/` scaffolding in CI
  (app label, env-driven release signing).
- `Dockerfile` - static (nginx) deploy of the PWA, for Coolify.

`android/` is generated, not committed: CI runs
`flutter create --platforms android --org com.izdrail --project-name waterbutt_craft .`
and then `tool/patch_android.py`. Application id: `com.izdrail.waterbutt_craft`.

## CI (GitHub Actions, `.github/workflows/android-apk.yml`)

Same model as the greaderapp workflow: `test` (node + flutter tests) gates
`apk` (debug APK always; signed release AAB + APK when the signing secrets
exist), then `emulator-shot` installs the debug APK on a real Android
emulator and uploads boot + in-game screenshots.

### Signing secrets (repo Settings -> Secrets and variables -> Actions)

| Secret | Content |
|---|---|
| `KEYSTORE_BASE64` | base64 of the upload keystore |
| `KEYSTORE_PASSWORD` | keystore store password |
| `KEY_PASSWORD` | key password |
| `KEY_ALIAS` | key alias (defaults to `waterbutt`) |

The keystore itself never goes in git or chat. Release builds no-op until the
secrets exist.

## Local dev

- Game only: `make up` (or any static server over `assets/game/`), then
  http://localhost:3000 - or just open `assets/game/index.html`.
- App: `flutter create --platforms android --org com.izdrail --project-name waterbutt_craft .`,
  `flutter pub get`, `flutter run` (device or emulator).

## Tests

`node --test test/*.test.mjs` and `flutter test` (the Android workflow runs on main, matching version tags, or manual dispatch).

### Saved real-place camera recovery (0.3.8)

A historical save could overwrite the new building-side spawn after the LiDAR
world loaded, leaving the player at the postcode in a field while the caption
still described the calculated spawn. That is not a missing-building mesh:
buildings beyond the streamed chunk radius/fog are not visible from that pose.

Real-place saves now carry a source/size/height-basis pose version. Invalid or
legacy positions far from buildings recover to the building start while saved
edits and simulation progress remain. Compatible intentional exploration is
retained. **Find buildings** is available before play and during play for manual
recovery. The initial relocated view has a ten-metre building setback rather
than a three-metre wall close-up. This is a camera/viewpoint repair, not a new
building dataset, surveyed facade model or a database migration. No stored save
is cleared. Service-worker asset cache advances to v8; online navigation remains
network-first.

## Reddit development build

See [Water-butt Craft for Reddit](reddit/README.md) for the Devvit build, browser smoke tests, and private playtest steps. The Reddit edition packages the built-in demo world; the full web build and Android edition still have real-place mode.

## Demo residents

In the built-in demo, expand **Neighbourhood NPCs** to watch Nia, Iris and Moss.
Press **R** for steady rain or **T** for a storm. They can patrol, check runoff,
walk to the porch for shelter, or stop to rest. The panel shows each decision
along with the rain, tank and tiredness inputs. Moss heads for the porch in rain
that Nia and Iris will stay out in. Blocks in their way stop them until cleared.

Each resident runs a separately trained 3-input, 12-hidden-unit, 4-output
neural network in the browser, offline. The training set is synthetic and
reflects different designer-authored priorities. To regenerate the weights,
run `node tool/train-npc-models.mjs`. No remote service, live learning, save
changes or autonomous edits to the player's world. NPCs are decorative with
respect to players and the water simulation. The same demo assets ship in the
PWA and Android wrapper, and Reddit NPCs are local to each visitor. Real-place
postcode worlds do not spawn these demo residents.

## Digital twin v2 local preview

See [local setup, scope and testing](docs/digital-twin-v2.md). This preview uses
existing postcode data and is opt-in on loopback only. The normal browser game,
Android build and Reddit game are unchanged by enabling it locally.
