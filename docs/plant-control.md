# Neural treatment works (browser demo)

In the demo, select **Treatment works** in the side panel or right-click the
works office console. The game starts in **MANUAL**. Select **Auto control** to
let the simulated operator set the blower, chlorine dose and storm storage gate.
The panel shows incoming and treated flow, recent changes and maintenance
requests. **Storm on/off** starts a useful demonstration; the gate responds to
incoming water and queue pressure, not the weather toggle alone.

Touching the blower, chlorine dosing or gate control in the panel or at an
in-world station immediately hands control back to the player. A reload starts
in Manual and retains the existing saved facility settings. Screen raking,
sludge removal and effluent sampling remain with the player and the NPC crew.
Expand **Neighbourhood NPCs** and walk east of the demo house to find Rae, Sol
and Tess. Their roster shows which site they're at before it loads. The touch
panel is compact and scrollable.

## What the model does

The simulator uses a 7-input, 16-hidden-unit, 5-output network. It sees inlet
rate and queue, screen and sludge levels, dissolved oxygen, chlorine residual
and rain. Its outputs drive blower demand, dose reduction and storm storage,
plus separate rake and desludge advisories. It uses sustained load to add air,
then backs off as demand falls. It cuts the dose at elevated residual and
returns to normal near the simulated target. It holds the storm gate open while
the queue drains. The original intake, treatment and spill equations still
apply: the game can spill during an extreme storm or fail its permit if sludge
builds up. Explicit limits respond to a high queue, low oxygen and residual
outside the control band. Sample timing, hold times and hysteresis reduce
rapid switching. Invalid readings leave the settings unchanged and show a
warning. The neural network does not control the weather, NPC decisions or save.

Weights come from a deterministic simulator policy, not field data. The model
runs offline, without external dependencies, network access or real controls.
Its readings and thresholds are game units, not operating guidance for a real
plant. Real-world process references: [US EPA wastewater treatment primer](https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=2000UQWO.txt)
for aeration and disinfection and [US EPA flow equalization study](https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=300007H3.TXT)
for buffering peak flow.

```sh
node tool/train-plant-control.mjs --check
node --test test/plant-control.test.mjs test/npc-jobs.test.mjs
npm --prefix reddit ci
WBC_BROWSER_CASE=plant WBC_SCREENSHOTS=/tmp/wbc-proof node test/browser/plant-control.cjs
WBC_BROWSER_CASE=devices WBC_SCREENSHOTS=/tmp/wbc-proof node test/browser/plant-control.cjs
```

Optionally set `WBC_V11_ASSETS` to the old game assets when running the `plant`
case to verify service-worker migration before testing offline operation. The
controller is not enabled on the postcode and `/v2` routes, in the native
WebView, or in the Reddit build.
