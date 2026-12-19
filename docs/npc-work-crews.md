# Demo work crews

In the browser game at the root route, the **Neighbourhood NPCs** panel now
shows the original three residents and five workers. Open it on touch if it is
collapsed; the compact panel scrolls. The treatment works is east of the demo
house. The roster names the worksite rather than a blocked work area before its
terrain loads. Workers walk to
stations, animate their tools, report the result in the panel, and take breaks.

| Worksite | Worker | Tool and job |
| --- | --- | --- |
| Treatment works | Rae | Screen rake, removes some inlet blockage |
| Treatment works | Sol | Pump controller, moves some sludge to the digester |
| Treatment works | Tess | Sample bottle, records an effluent check |
| Demo house | Fern | Gutter pole, removes some leaves |
| Demo house | Ash | Rain gauge, records the rain rate and tank level |

The workers pick new starting positions each time the demo loads. Spawn is on
clear ground within the worker's worksite, with a route to the job station.
Paths are checked against the current blocks. If the player blocks a route or
removes a work station, the worker can't complete the job there. Each worker's
separate, hand-tuned neural network chooses work, a break, or storm stand-down
from urgency, fatigue, rain and time since their last job. No worker makes a
network request or learns from the player's data.

Workers do small maintenance jobs, not a full automatic cleanup. Existing
manual controls still work, and the crew never changes gate, blower or dosing
settings. **Pause jobs** stops all five workers until resumed or the page is
reloaded. They also pause during a Storm Lab run. Their current route and shift
are not saved. Completed maintenance still updates the existing game state.
The postcode game, `/v2`, Flutter gameplay and Reddit gameplay do not use these
crews.

## Try it locally

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory assets/game
```

Open `http://127.0.0.1:3000` in Chrome. For basic demo play, `assets/game/index.html`
can also be opened directly with Chrome. Use the local HTTP server to test PWA
caching. `/v2` routes still need the original nginx configuration and are not a
part of this gameplay change.
