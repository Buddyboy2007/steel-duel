import { attackContactPhase } from '../src/sim/pose.js';
// Kenshi's authored pose is retargeted onto the display rig. The sim never reads the result.
import { RANGED, WEAPONS } from '../src/sim/catalog.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t), plus=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]);
const scale=(a,k)=>a.map(v=>v*k), norm=(a)=>Math.hypot(...a), dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
const unit=(a,d=[0,1,0])=>norm(a)>.00001?scale(a,1/norm(a)):d;
const lerp=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
function limit(a,m){return norm(a)>m?scale(a,m/norm(a)):a;}
function bone(a,b,len,backup){return plus(a,scale(unit(sub(b,a),backup),len));}
function elbow(a,hand,target,L,F) {
  const d=sub(hand,a),length=norm(d),axis=unit(d),reach=clamp(length,Math.abs(L-F)+.00001,L+F-.00001);
  const q=(L*L-F*F+reach*reach)/(2*reach),h=Math.sqrt(Math.max(0,L*L-q*q));
  const offset=sub(target,a), side=unit(sub(offset,scale(axis,dot(offset,axis))),unit(sub([0,0,1],scale(axis,axis[2])),[1,0,0]));
  return plus(plus(a,scale(axis,q)),scale(side,h));
}

// ?anim=er: the original sword-and-shield set (tools/blender/build_er_clips.py -> web/models/er-moves.json) adds
// stagger, guard-up circling and a held shield. It only drives shield users; everyone else keeps the Kenshi pack.
// Families: '' sword-and-shield, '1h:' a one-hander with the off hand free, '2h:' two-handers. Fists stay on Kenshi.
export function erFamily(snap){
  const l=snap?.loadout, W=WEAPONS[l?.weapon], cat=W?.category;
  if(!W||cat==='unarmed'||cat==='fist')return null;
  return l.shield&&l.shield!=='none'?'':W.hands===2?'2h:':'1h:';
}
const casting = snap => snap?.state === 'action' && snap.action?.kind === 'shoot' &&
  (snap.action.magic || RANGED[snap.action.ranged]?.magic);
export const erApplies=snap=>erFamily(snap)!=null || casting(snap);
function weaponClip(key, snap) {
  const { weapon, shield } = snap.loadout ?? {};
  const item = WEAPONS[weapon];
  const a = snap.action;
  const attacking = a?.kind === 'attack' || a?.kind === 'counter';
  const walking = /^(walk|strafe)/.test(key);
  if (item?.category === 'whip') {
    if (key === 'stanceBlade') return 'lash:stanceBlade';
    if (walking || key === 'blockStagger' || key === 'block') return 'lash:' + key;
    if (attacking) {
      const move = a.lashMotion ?? (a.close ? 'lashFlick'
        : a.style === 'thrust' ? 'lashReach' : 'lashSweep');
      return weapon === 'chainwhip' && a.style ? 'chain:' + move : move;
    }
  }
  if (item?.category === 'polearm' && item.hands === 1 && shield && shield !== 'none') {
    if (attacking) return a.style === 'thrust' ? 'spear:swordT' : 'spear:swordS';
    return 'spear:' + (key.startsWith('stance') ? 'stanceBlade' : key);
  }
  if (item?.category === 'polearm') {
    if (key.startsWith('stance')) return 'pole:stanceBlade';
    if (attacking) return a.style === 'thrust' ? 'pole:thrust' : 'pole:sweep';
  }
  if (item?.category === 'dagger') {
    if (key.startsWith('stance')) return 'dagger:stanceBlade';
    if (attacking && a.style !== 'thrust') return 'dagger:cut';
  }
  if (item?.category === 'staff') {
    if (key === 'cast' || key === 'hitStagger' || walking) return 'staff:' + key;
    if (key.startsWith('stance')) return 'staff:stanceBlade';
  }
  if (item?.category === 'axe' && item.hands === 1) {
    if (key.startsWith('stance')) return 'axe:stanceBlade';
    if (attacking) return a.style === 'overhead' ? 'axe:heavy' : 'axe:sweep';
  }
  if (item?.category === 'mace' && item.hands === 2) {
    if (key.startsWith('stance')) return 'maul:stanceBlade';
    if (attacking) return a.style === 'overhead' ? 'maul:heavy' : 'maul:sweep';
  }
  if (item?.category === 'sword' && attacking && a.style?.startsWith('diag_')) return erFamily(snap) + 'swordD';
  return null;
}
function erKey(key,snap,pack){
  if (!key) return key;
  const specific = weaponClip(key, snap);
  if (specific && pack.clips?.[specific]) return specific;
  const fam=erFamily(snap); if(fam==null)return key;
  const a=snap.action, h=a?.style?.startsWith('overhead'), t=a?.style?.startsWith('thrust');
  let k=key;
  if(/^(maul|heavy|axe|pole|sword)[SHT]$/.test(key))k=fam==='2h:'?(t?'thrust':h?'swingH':'swingS'):(t?'swordT':h?'swordH':'swordS');
  if(key.startsWith('stance'))k='stanceBlade';
  return pack.clips[fam+k]?fam+k:k;
}
export function pickMotion(er,base,snap){
  // A one-handed spear behind a shield needs the polearm guard and thrust, not the sword family.
  // Retain the authored defensive and locomotion clips, and use the local polearm clips when available.
  const weapon=WEAPONS[snap?.loadout?.weapon], action=snap?.action;
  const spearShield=weapon?.category==='polearm'&&weapon.hands===1&&snap?.loadout?.shield&&snap.loadout.shield!=='none';
  const usePole=spearShield&&((snap.state==='idle'&&(snap.stepAmp??0)<.2&&!(snap.shieldRaise>0)) ||
    (snap.state==='action'&&['attack','counter'].includes(action?.kind)));
  const authored = selectKenshi(er, snap).clip;
  if (usePole && !authored?.name?.startsWith('spear:') && selectKenshi(base,snap).clip) return base;
  return er&&erApplies(snap)&&authored?er:base;
}

export function routeKenshi(snap,pack) {
  const a=snap?.action,w=snap?.loadout?.weapon ?? '', cat=WEAPONS[w]?.category;
  if(pack?.er){
    if(casting(snap))return 'cast';
    if(snap?.state==='action'&&cat==='whip'&&['attack','counter'].includes(a?.kind))return 'lashSweep';
    if(snap?.state==='stagger')return (snap.shieldRaise??0)>.3?'blockStagger':'hitStagger';
    // a moving fighter circles (the cycle clips carry the shield at the chin); a still one shows the block
    if(snap?.state==='idle'&&(snap.stepAmp??0)>=.2){
      const [x,z]=snap.stepDir??[0,1];
      return Math.abs(x)>Math.abs(z)?(x>0?'strafeR':'strafeL'):(z>=0?'walkF':'walkB');
    }
    if(snap?.state==='idle'&&(snap.shieldRaise??0)>0)return 'block';
  }
  const fists=cat==='unarmed'||cat==='fist';
  const heavy=w==='maul'||w==='greataxe'||(WEAPONS[w]?.hands===2&&cat==='mace');
  if (snap?.state==='idle' && snap.shieldRaise>0 && snap.shieldRaise<.999) return 'block';
  if (snap?.state==='idle' && (snap.stepAmp??0)<.20) {
    if(fists)return 'stanceFist'; if(heavy)return 'stanceHeavy';
    if(cat==='polearm'||cat==='staff')return 'stancePole';
    if(cat==='axe')return 'stanceAxe';
    if(cat)return 'stanceBlade';
  }
  if(snap?.state!=='action'||!a)return null;
  if(a.kind==='roll') return 'roll';
  if(a.kind==='evade'||a.kind==='slip')return 'evade';
  if(a.kind==='kick'||a.mma?.kind==='kick') return 'kick';
  if(a.kind==='punch'||(fists&&['attack','counter'].includes(a.kind))) return 'punch';
  if(a.kind==='bash')return 'block';
  if(!['attack','counter'].includes(a.kind))return null;
  const h=a.style==='overhead', t=a.style==='thrust';
  if(cat==='mace'||cat==='flail')return h?'maulH':'maulS';
  if(w==='greataxe')return h?'heavyH':'heavyS';
  if(cat==='axe')return h?'axeH':'axeS';
  if(cat==='polearm'||cat==='staff')return t?'poleT':'poleS';
  if(cat==='sword'||cat==='dagger')return t?'swordT':h?'swordH':'swordS';
  return null;
}

export function selectKenshi(pack,snap,seed=0){
  const key=pack?.er?erKey(routeKenshi(snap,pack),snap,pack):routeKenshi(snap,pack), opts=pack?.variants?.[key];
  const sample=snap?.action?.seq ?? (snap?.guard?.s<0?1:0);
  const hash=(Math.imul((seed ^ sample) >>>0,0x9e3779b1) ^ (snap?.id==='blue'?0x72cc:0)) >>> 0;
  const chosen=opts?.length?opts[hash % opts.length]:key;
  return {key,clip:pack?.clips?.[chosen]??pack?.clips?.[key]??null};
}

export function sourceFrame(pack, clip, progress){
  if(!clip?.raw?.length||!pack?.joints)return null;
  const r=clamp(progress,0,1)*(clip.raw.length-1), i=Math.floor(r), j=Math.min(i+1,clip.raw.length-1), t=r-i;
  return Object.fromEntries(pack.joints.map((key,k)=>[key,[0,1,2].map(q=>mix(clip.raw[i][k*3+q],clip.raw[j][k*3+q],t))]));
}

// ER clips change on a tick (guard -> swing, swing -> stagger). Crossfade the source pose and its weight per
// fighter so the switch is never a one-tick jump; a fighter arriving from no clip fades in from weight 0.
const erMemo=new Map();
function crossfade(id,key,src,w,clock,duration){
  let M=erMemo.get(id);
  if(!M||clock<M.clock||clock-M.clock>.1)M={key,src,w:0,clock,from:src,fromW:0,t0:clock};
  else if(M.key!==key){M.from=M.src;M.fromW=M.w;M.t0=clock;}
  const r=smooth(clamp((clock-M.t0)/duration,0,1));
  const out=r<1?Object.fromEntries(Object.keys(src).map(k=>[k,lerp(M.from[k]??src[k],src[k],r)])):src, ow=r<1?mix(M.fromW,w,r):w;
  erMemo.set(id,{...M,key,src:out,w:ow,clock});
  return [out,ow];
}

// Stagger clips play across the whole stagger: remember the countdown it started from, per fighter.
const staggerFrom=new Map();
function staggerProgress(snap){
  const r=staggerFrom.get(snap.id), T=snap.stateT??0;
  const T0=r?.state==='stagger'&&T<=r.T+1e-4?r.T0:T;
  staggerFrom.set(snap.id,{state:snap.state,T,T0});
  return snap.state==='stagger'?clamp(1-T/Math.max(.05,T0),0,1):0;
}

export function blendKenshi(pack,pose,snap,{seed=0,clock=0,amount=1}={}) {
  const stagT=pack?.er&&snap?.id?staggerProgress(snap):0;
  if(!pack||!pose?.joints||pose.rag||snap?.state==='dead'||snap?.state==='down')return pose;
  const {key,clip}=selectKenshi(pack,snap,seed);
  if(!clip?.raw?.length)return pose;
  const a=snap.action, phase=clamp((a?.t??0)/Math.max(.001,a?.dur??1),0,1);
  const bk=key.replace(/^\w+:/,'');   // ER family prefix off ('2h:swingS' -> 'swingS')
  const standing=bk.startsWith('stance'), guard=bk==='block'&&snap.state==='idle', dodge=bk==='evade'||bk==='roll';
  const er=!!pack.er, cycle=er&&/^(strafe|walk)/.test(bk), stag=er&&bk.endsWith('Stagger');
  // ER clips carry their own marks: load = end of the held beat, contact, end of follow-through.
  const m=clip.marks, contact=m?m.contact:clamp(clip.peak ?? .48,.23,.78), load=m?m.load:contact*.68, end=m?m.end:contact+(1-contact)*.43;
  const strikeBeat = attackContactPhase(a);
  let t=guard?snap.shieldRaise:a?.phase==='windup'?mix(0,load,phase)
    :a?.phase==='active'?(phase<strikeBeat ? mix(load,contact,phase/strikeBeat) : mix(contact,end,(phase-strikeBeat)/(1-strikeBeat)))
    :a?.phase==='recovery'?mix(end,1,phase):0;
  if (bk === 'cast') {
    // The spell spawns at the start of active, from the simulated left hand.
    if (a.phase === 'windup') {
      // Keep the charged silhouette through most of the windup and release at the simulation boundary.
      const releaseAt = key === 'staff:cast' ? .84 : .8;
      t = phase < releaseAt ? mix(0, load, phase / releaseAt) : mix(load, contact, (phase - releaseAt) / (1 - releaseAt));
    }
    if (a.phase === 'active') t = mix(contact, end, phase);
  }
  if(dodge)t=a?.phase==='windup'?phase*.25:a?.phase==='active'?.25+phase*.5:.75+phase*.25;
  if(stag)t=stagT;
  if(cycle)t=((snap.walkPhase??0)/(2*Math.PI))%1;
  if(standing)t=.5;   // hold the guard: looping the stance clip back and forth read as the fighters wiggling (user)
  let src=sourceFrame(pack,clip,t); const from=sourceFrame(pack,clip,0);
  if(!src||!from)return pose;
  const W=pack.weights??{}, steady=er||standing;   // ER clips start and end on the guard; the crossfade does the edges
  let w=(standing?W.stance??.24:guard?W.guard??.48:cycle?W.cycle??.5:stag?W.stagger??.84:W.action??.84)*amount
    *(steady?1:smooth(Math.min(1,t*10,(1-t)*10)));
  if (er && snap.id != null) {
    const fade = stag ? .055 : a?.durs?.windup ? clamp(a.durs.windup * .30, .045, .12) : .12;
    [src,w] = crossfade(snap.id, key, src, w, clock, fade);
  }
  if(!(w>0))return pose;
  const yaw=snap.yaw??0, cs=Math.cos(yaw),sn=Math.sin(yaw);
  const mirrored=!!a?.style?.endsWith('_l') || (dodge && (a?.dir?.[0]??0)<0);
  const label=k=>mirrored?k.replace(/([LR])$/,m=>m==='L'?'R':'L'):k;
  const rot=([x,y,z])=>{x=mirrored?-x:x;return [x*cs+z*sn,y,z*cs-x*sn];};
  const base=pose.joints,J={...base}, seg=(x,y)=>norm(sub(base[x],base[y]));
  const direction=(x,y)=>rot(sub(src[label(x)],src[label(y)]));
  const blend=(k,target,cap,gain=1)=>{if(base[k])J[k]=plus(base[k],scale(limit(sub(target,base[k]),cap),w*gain));};
  // ER strikes carry the pelvis over the feet (root travel on the lunge, cosmetic: the sim keeps the hitbox); others
  // only the drop. Hips follow by the same amount, so the cap on them grows with it.
  const root=er&&!dodge?limit(rot([src.pelvis[0],0,src.pelvis[2]]),.18):[0,0,0], rootLen=norm(root)*w;
  J.pelvis=plus(base.pelvis,plus([0,clamp(src.pelvis[1],-.16,.14)*w,0],scale(root,w)));
  const weaponData = WEAPONS[snap.loadout?.weapon];
  const striking = er && ['attack', 'counter'].includes(a?.kind);
  const committed = striking && (a.style === 'thrust' || weaponData?.hands === 2 || a.lashMotion === 'lashReach');
  const stepWidth = weaponData?.category === 'whip' ? .13 : weaponData?.hands === 2 ? .21 : .16;
  const plant = a?.phase === 'windup' ? smooth(clamp((phase - .70) / .30, 0, 1))
    : a?.phase === 'active' ? 1 : 1 - smooth(clamp((phase - .25) / .75, 0, 1));
  const lift = committed && a.phase !== 'active' ? Math.sin(Math.PI * plant) * .065 : 0;
  for(const [p,k,cap] of [['pelvis','chest',.25],['chest','neck',.22],['neck','head',.23]])
    blend(k,bone(J[p],plus(J[p],direction(k,p)),seg(k,p),unit(sub(base[k],base[p]))),cap);
  for(const s of ['L','R']){
    const back=direction('shoulder'+s,'chest'), sh='shoulder'+s,el='elbow'+s,hand='hand'+s;
    blend(sh,bone(J.chest,plus(J.chest,back),seg('chest',sh),unit(sub(base[sh],base.chest))),.20);
    // ER: while the blade is live the sim hand sweeps fast; a full-strength clip elbow fights it (jerk spikes)
    const elGain=er&&a?.phase==='active'&&s===(mirrored?'L':'R')?.4:er&&stag?.6:1;
    blend(el,bone(J[sh],plus(J[sh],direction(el,sh)),seg(sh,el),unit(sub(base[el],base[sh]))),.27,elGain);
    const hip='hip'+s,knee='knee'+s,foot='ankle'+s;
    blend(hip,plus(J.pelvis,rot(src[label(hip)])),.08+rootLen/Math.max(w,1e-3));
    // Walking clips contribute a bounded step, while stationary swings remain planted.
    // The simulation still owns travel and contact; this only gives the display rig a gait.
    if(cycle || dodge || (key==='kick'&&base[foot][1]>.17)){
      const df=rot(sub(src[label(foot)],from[label(foot)]));
      const stride = cycle ? clamp(snap.stepAmp ?? 0, 0, 1) : 1;
      blend(foot,plus(base[foot],scale(df,stride)),cycle?.10:dodge?.11:.17);
      J[foot][1]=Math.max(.045,J[foot][1]);
    }
    if (committed && s === (mirrored ? 'R' : 'L')) {
      const step = scale(rot([0, 0, stepWidth]), plant);
      blend(foot, plus(base[foot], plus(step, [0, lift, 0])), .24);
    }
    const sourceKnee=plus(J.pelvis,rot(src[label(knee)]));
    J[knee]=elbow(J[hip],J[foot],lerp(base[knee],sourceKnee,w*.82),seg(hip,knee),seg(knee,foot));
  }

  let weapon=pose.weapon;
  // Keep the exact sim grip in the active contact phase. Windups and recovery can
  // show the stronger source hand poses, without sliding a weapon out of either hand.
  if (er && casting(snap) && !pose.shield && a.phase !== 'active') {
    const influence = a.phase === 'windup' ? Math.sin(Math.PI * phase) ** 2 : phase * (1 - phase) * 3;
    blend('handL', plus(J.pelvis, rot(src.handL)), .28, influence);
  } else if(a&&!standing&&!guard&&!dodge&&a.phase!=='active'&&weapon?.a&&weapon?.b){
    const clearance=er ? Math.sin(Math.PI * phase) ** 2 : smooth(a.phase==='windup'?1-phase:phase), isFist=key==='punch'||key==='kick';
    const preferred=weapon.grip&&norm(sub(weapon.grip,base.handL))+.01<norm(sub(weapon.grip,base.handR))?'handL':'handR';
    const offset=scale(limit(sub(plus(J.pelvis,rot(src[label(preferred)])),base[preferred]),.25),w*clearance);
    J[preferred]=plus(base[preferred],offset);
    if(WEAPONS[snap.loadout.weapon]?.hands===2&&!isFist&&!pose.shield&&!pose.flask)J.handL=plus(base.handL,offset);
    if(isFist){const off=preferred==='handL'?'handR':'handL';
      J[off]=plus(base[off],scale(limit(sub(plus(J.pelvis,rot(src[label(off)])),base[off]),.18),w*clearance));}
    weapon={...weapon,a:plus(weapon.a,offset),b:plus(weapon.b,offset),...(weapon.grip?{grip:plus(weapon.grip,offset)}:{})};
  }
  if (er && !pose.shield && !pose.flask && WEAPONS[snap.loadout.weapon]?.hands === 1 &&
      !casting(snap) && a && !mirrored && a.phase !== 'active' && a.kind !== 'punch') {
    const reach = Math.sin(Math.PI * phase) ** 2;
    blend('handL', plus(J.pelvis, rot(src.handL)), .17, reach);
  }
  return {...pose,joints:J,weapon,headUp:unit(sub(J.head,J.neck)),kenshiClip:clip.name};
}

export async function loadKenshi(url='/assets/packs/kenshi-local/poses.json') {
  try {
    const r=await fetch(url);
    if(!r.ok)return null;
    const p=await r.json();
    return p.version===2&&p.clips ? p : null;
  } catch { return null; }
}
