import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../assets/game/plant-control.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../assets/game/index.html', import.meta.url), 'utf8');
// Use the exact browser plant equations and controller without Three.js or mocks
// of the actuators. Flow below is simulated incoming volume, not treatment rate.
const plant = html.match(/const PL=\{[^]*?(?=const tk=)/)[0];
function setup(auto) {
  const sim = runInNewContext(`${source}
    const plantControl=WbcPlant.create(),S={drain:0,ww:0,rain:false},RAIN={i:0};
    const toast=()=>{}; ${plant} ({ctl:plantControl, p:PL, S, RAIN, plant, scores:WbcPlant.scores})`);
  const { ctl, p, S, RAIN } = sim;
  ctl.setAuto(auto);
  function advance(seconds, litersPerSecond=0, rain=0) {
    S.rain=rain>0; RAIN.i=rain;
    for(let i=0;i<Math.round(seconds/.05);i++) { S.drain+=litersPerSecond*.05; sim.plant(.05); }
  }
  return {...sim, advance, settings:()=>[p.aer,p.chl,p.gate]};
}

test('versioned browser neural policy is reproducible', () => {
  execFileSync(process.execPath, [new URL('../tool/train-plant-control.mjs', import.meta.url).pathname, '--check']);
  const sw = readFileSync(new URL('../assets/game/sw.js', import.meta.url), 'utf8');
  const nginx = readFileSync(new URL('../nginx-waterbutt.conf', import.meta.url), 'utf8');
  assert.match(sw,/wbc-v12/);
  assert.match(sw,/\.\/plant-control\.js\?v=12/);
  assert.match(html,/src="\.\/plant-control\.js\?v=12"/);
  assert.match(nginx,/location = \/v2\/plant-control\.js \{ try_files \/plant-control\.js =404; \}/);
});

test('the neural inference reacts to each live reading, rather than reading an on/off storm flag', () => {
  const { p, scores } = setup(false);
  const base=scores(p,0,0), variations=[scores(p,14,0),scores({...p,inq:225},0,0),scores({...p,scr:.8},0,0),scores({...p,slu:.8},0,0),scores({...p,DO:.40},0,0),scores({...p,cl:.51},0,0),scores(p,0,60)];
  const sensitiveHeads=[0,2,3,4,0,1,2];
  variations.forEach((value,i)=>assert.ok(value[sensitiveHeads[i]]>base[sensitiveHeads[i]]+.075,`input ${i}: ${value} vs ${base}`));
  assert.equal(scores({...p,cl:NaN},0,0),null);
});

test('dry -> wet -> recovery drives actual controls, extends wet-weather storage without inventing capacity', () => {
  const a=setup(true), m=setup(false);
  for(const sim of [a,m])sim.advance(4);
  assert.deepEqual(a.settings(),[2,2,false]);
  // Starting rain without incoming runoff is not enough to open the gate.
  a.advance(4,0,60);assert.equal(a.p.gate,false);
  for(const sim of [a,m])sim.advance(27,32,60);
  assert.deepEqual(a.settings(),[3,2,true]);
  assert.deepEqual(m.settings(),[2,2,false]);
  assert.ok(a.p.DO>m.p.DO+.20);
  assert.ok(a.p.inq>400 && a.p.cso===0 && m.p.cso>100);
  assert.match(a.ctl.status().decisions.join(' '),/Storm gate OPEN: \d{1,2} L queued/);
  assert.ok(Math.abs(a.p.inq+a.p.cso+(a.p.slu-.15)/.0005-32*27)<1e-6);
  a.advance(80);
  assert.deepEqual(a.settings(),[2,2,false]);
  assert.equal(a.p.inq,0);
  assert.match(a.ctl.status().decisions.join(' '),/Storm gate closed/);
  // No permit guarantee or backdoor: a depleted works still needs the crew.
  assert.ok(a.ctl.status().advice.includes('Desludge tank 1'));
  assert.equal(a.p.sl,0);
  assert.equal(a.p.q.ok,false);
  a.advance(75,70,60);
  assert.ok(a.p.inq<=1000 && a.p.cso>0);
});

test('above-target chlorine falls and returns to normal without overcorrecting', () => {
  const { p, ctl, advance }=setup(true);
  p.cl=.51;
  advance(.05);
  assert.equal(p.chl,1);
  assert.match(ctl.status().decisions[0],/^Dose LOW: residual/); // network, not high alarm guard
  let low=p.cl;
  for(let i=0;i<20;i++){advance(.25);low=Math.min(low,p.cl);}
  assert.equal(p.chl,2);
  assert.ok(low>=.38 && p.cl<.41);
  p.cl=.67;p.chl=3;advance(.05);assert.equal(p.chl,1);
  p.cl=.1;advance(.05);assert.equal(p.chl,2);
});

test('limits protect narrow capacity/oxygen margins and pause on invalid readings', () => {
  const { p, ctl }=setup(true);
  ctl.step(.05,p,0,0); // Enter the sample interval; guards still run each frame.
  Object.assign(p,{DO:.27,inq:330,cl:.61});ctl.step(.05,p,0,0);
  assert.deepEqual([p.aer,p.chl,p.gate],[3,1,true]);
  Object.assign(p,{DO:NaN,inq:520,chl:3});ctl.step(.05,p,0,0);
  assert.deepEqual([p.aer,p.chl,p.gate],[3,3,true]);
  assert.match(ctl.status().reading,/Holding current settings/);
  p.DO=.5;ctl.step(.05,p,0,0);assert.equal(p.chl,1);assert.equal(ctl.status().reading,'');
  ctl.setAuto(false);
  Object.assign(p,{aer:0,chl:3,gate:false});ctl.step(.05,p,500,60);
  assert.deepEqual([p.aer,p.chl,p.gate],[0,3,false]);
});
