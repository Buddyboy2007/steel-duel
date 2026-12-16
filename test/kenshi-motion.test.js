import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { routeKenshi, blendKenshi, selectKenshi, sourceFrame, pickMotion } from '../web/kenshi-motion.js';
import { computePose } from '../src/sim/pose.js';
import { Match } from '../src/sim/match.js';
import rules from '../src/rules/index.js';

const pkg='assets/packs/kenshi-local/poses.json';
test('routes weapons and defensive actions to distinct source curves',()=>{
 const k=(weapon,style,kind='attack')=>routeKenshi({state:'action',loadout:{weapon},action:{kind,style}});
 assert.equal(k('maul','overhead'),'maulH');
 assert.equal(k('halberd','thrust'),'poleT');
 assert.equal(k('hatchet','horizontal_l'),'axeS');
 assert.equal(k('sword','thrust'),'swordT');
 assert.equal(k('sword',null,'evade'),'evade');
 assert.equal(routeKenshi({state:'idle',shieldRaise:.7}), 'block');
});
test('spear and shield selects available polearm attacks and retains authored defenses',()=>{
 const base={clips:{poleT:{name:'poleT'},stancePole:{name:'stancePole'}}};
 const er={er:true,clips:{swordT:{name:'swordT'},block:{name:'block'},stanceBlade:{name:'stanceBlade'}}};
 const snap={state:'action',loadout:{weapon:'spear',shield:'round'},action:{kind:'attack',style:'thrust'}};
 assert.equal(pickMotion(er,base,snap),base);
 assert.equal(pickMotion(er,{clips:{}},snap),er);
 assert.equal(pickMotion(er,base,{...snap,state:'idle',action:null,shieldRaise:.8}),er);
});
test('optional pack can be absent, and active sourced poses keep the contact anchors', {skip:!fs.existsSync(pkg)},()=>{
 const pack=JSON.parse(fs.readFileSync(pkg,'utf8'));
 assert.equal(pack.version,2);
 assert.equal(Object.keys(pack.clips).length,Object.values(pack.sources).reduce((a,b)=>a+b.clipCount,0));
 assert.ok(Object.values(pack.clips).filter(c=>c.role).length >= 220);
 for(const clip of Object.values(pack.clips)) assert.ok(sourceFrame(pack,clip,.43).handR.every(Number.isFinite));
 assert.ok(pack.variants.punch.length > 3 && pack.variants.kick.length > 3);
 assert.equal(new Set(Object.values(pack.clips).map(c=>c.source)).size,3);
 const initial=new Match({rules}).world.snapshot()[0];
 const pose=computePose(initial);
 assert.equal(blendKenshi(null,pose,initial),pose);
 const moving={...initial,state:'action',loadout:{...initial.loadout,weapon:'maul'},action:{kind:'attack',style:'overhead',phase:'active',t:.1,dur:.2}};
 const before=structuredClone(pose);
 const next=blendKenshi(pack,pose,moving);
 assert.ok(Object.values(next.joints).every(p=>p.every(Number.isFinite)));
 assert.notDeepEqual(next.joints.elbowR,pose.joints.elbowR);
 for(const k of ['handL','handR','ankleL','ankleR'])assert.deepEqual(next.joints[k],pose.joints[k]);
 assert.strictEqual(next.weapon,pose.weapon);
 assert.deepEqual(pose,before);
 const finish=blendKenshi(pack,pose,{...moving,action:{...moving.action,phase:'recovery',t:.2}});
 assert.deepEqual(finish,pose);
 const names=new Set(Array.from({length:60},(_,seed)=>selectKenshi(pack,{...moving,loadout:{weapon:'sword'},action:{...moving.action,style:'diag_r',seq:2}},seed).clip?.name));
 assert.ok(names.size>20);
 const wind=blendKenshi(pack,pose,{...moving,action:{...moving.action,phase:'windup',t:.06}});
 assert.notDeepEqual(wind.joints.handR,pose.joints.handR);
 assert.ok(wind.weapon.a.every((v,i)=>Math.abs((v-pose.weapon.a[i])-(wind.joints.handR[i]-pose.joints.handR[i]))<1e-7));
});

test('authored walking clips move the display feet without changing the weapon or input pose', {skip:!fs.existsSync('web/models/er-moves.json')},()=>{
 const pack=JSON.parse(fs.readFileSync('web/models/er-moves.json','utf8'));
 const initial=new Match({rules}).world.snapshot()[0], pose=computePose(initial), before=structuredClone(pose);
 const walking={...initial,id:'walk-test',state:'idle',loadout:{...initial.loadout,weapon:'sword',shield:'none'},stepAmp:.9,stepDir:[0,1],walkPhase:Math.PI};
 for(let i=0;i<8;i++) blendKenshi(pack,pose,walking,{clock:i*.04});
 const result=blendKenshi(pack,pose,walking,{clock:.32});
 assert.ok(['ankleL','ankleR'].some(k=>result.joints[k].some((v,i)=>Math.abs(v-pose.joints[k][i])>1e-4)));
 assert.strictEqual(result.weapon,pose.weapon);
 assert.deepEqual(pose,before);
});

test('the lash knights and magic casts use their authored release curves', () => {
  const pack = JSON.parse(fs.readFileSync('web/models/er-moves.json', 'utf8'));
  const match = new Match({ scenario: 'lash_knights', rules });
  assert.deepEqual(Object.values(match.loadouts).map(l => l.weapon), ['whip', 'chainwhip']);
  for (const [weapon, action, expected] of [
    ['whip', { kind: 'attack' }, 'lashSweep'],
    ['chainwhip', { kind: 'counter' }, 'lashSweep'],
    ['staff', { kind: 'shoot', magic: true }, 'staff:cast'],
    ['whip', { kind: 'attack', style: 'diag_r', lashMotion: 'lashFlick' }, 'lashFlick'],
    ['chainwhip', { kind: 'attack', style: 'diag_r', lashMotion: 'lashReach' }, 'chain:lashReach'],
    ['maul', { kind: 'attack', style: 'overhead' }, 'maul:heavy'],
    ['hatchet', { kind: 'attack', style: 'overhead' }, 'axe:heavy'],
  ]) {
    const snap = { state: 'action', loadout: { weapon }, action };
    const { clip } = selectKenshi(pack, snap);
    assert.equal(clip.name, expected);
    const { load, contact, end } = clip.marks;
    assert.ok(load < contact && contact < end);
    assert.ok(sourceFrame(pack, clip, contact).handR.every(Number.isFinite));
  }
});

test('diagonal attacks and raised specialty guards use their own authored actions', () => {
  const pack = JSON.parse(fs.readFileSync('web/models/er-moves.json', 'utf8'));
  for (const [weapon, shield, name] of [
    ['sword', 'none', '1h:swordD'],
    ['sword', 'round', 'swordD'],
    ['greatsword', 'none', '2h:swordD'],
  ]) {
    const snap = { state: 'action', loadout: { weapon, shield }, action: { kind: 'attack', style: 'diag_l' } };
    const { clip } = selectKenshi(pack, snap);
    const sweep = selectKenshi(pack, { ...snap, action: { ...snap.action, style: 'horizontal_l' } }).clip;
    assert.equal(clip.name, name);
    assert.notDeepEqual(sourceFrame(pack, clip, clip.marks.load), sourceFrame(pack, sweep, sweep.marks.load));
  }
  for (const [weapon, shield, name] of [['whip', 'tower', 'lash:block'], ['spear', 'round', 'spear:block']]) {
    assert.equal(selectKenshi(pack, { state: 'idle', loadout: { weapon, shield }, shieldRaise: .8 }).clip.name, name);
  }
});
