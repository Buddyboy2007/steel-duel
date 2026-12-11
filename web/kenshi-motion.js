// Kenshi's authored pose is retargeted onto the display rig. The sim never reads the result.
import { WEAPONS } from '../src/sim/catalog.js';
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

export function routeKenshi(snap) {
  const a=snap?.action,w=snap?.loadout?.weapon ?? '', cat=WEAPONS[w]?.category;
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
  const key=routeKenshi(snap), opts=pack?.variants?.[key];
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

export function blendKenshi(pack,pose,snap,{seed=0,clock=0,amount=1}={}) {
  if(!pack||!pose?.joints||pose.rag||snap?.state==='dead'||snap?.state==='down')return pose;
  const {key,clip}=selectKenshi(pack,snap,seed);
  if(!clip?.raw?.length)return pose;
  const a=snap.action, phase=clamp((a?.t??0)/Math.max(.001,a?.dur??1),0,1);
  const standing=key.startsWith('stance'), guard=key==='block'&&snap.state==='idle', dodge=key==='evade'||key==='roll';
  const contact=clamp(clip.peak ?? .48,.23,.78), load=contact*.68, end=contact+(1-contact)*.43;
  let t=guard?snap.shieldRaise:a?.phase==='windup'?mix(0,load,phase)
    :a?.phase==='active'?(phase<.5?mix(load,contact,phase*2):mix(contact,end,(phase-.5)*2))
    :a?.phase==='recovery'?mix(end,1,phase):0;
  if(dodge)t=a?.phase==='windup'?phase*.25:a?.phase==='active'?.25+phase*.5:.75+phase*.25;
  if(standing)t=.5-.5*Math.cos(clock*2.5/(clip.duration||1));
  const src=sourceFrame(pack,clip,t), from=sourceFrame(pack,clip,0);
  if(!src||!from)return pose;
  const w=(standing?.24:guard?.48:.84)*amount*(standing?1:smooth(Math.min(1,t*10,(1-t)*10)));
  if(!(w>0))return pose;
  const yaw=snap.yaw??0, cs=Math.cos(yaw),sn=Math.sin(yaw);
  const mirrored=!!a?.style?.endsWith('_l') || (dodge && (a?.dir?.[0]??0)<0);
  const label=k=>mirrored?k.replace(/([LR])$/,m=>m==='L'?'R':'L'):k;
  const rot=([x,y,z])=>{x=mirrored?-x:x;return [x*cs+z*sn,y,z*cs-x*sn];};
  const base=pose.joints,J={...base}, seg=(x,y)=>norm(sub(base[x],base[y]));
  const direction=(x,y)=>rot(sub(src[label(x)],src[label(y)]));
  const blend=(k,target,cap,gain=1)=>{if(base[k])J[k]=plus(base[k],scale(limit(sub(target,base[k]),cap),w*gain));};
  J.pelvis=plus(base.pelvis,[0,clamp(src.pelvis[1],-.16,.14)*w,0]);
  for(const [p,k,cap] of [['pelvis','chest',.25],['chest','neck',.22],['neck','head',.23]])
    blend(k,bone(J[p],plus(J[p],direction(k,p)),seg(k,p),unit(sub(base[k],base[p]))),cap);
  for(const s of ['L','R']){
    const back=direction('shoulder'+s,'chest'), sh='shoulder'+s,el='elbow'+s,hand='hand'+s;
    blend(sh,bone(J.chest,plus(J.chest,back),seg('chest',sh),unit(sub(base[sh],base.chest))),.20);
    blend(el,bone(J[sh],plus(J[sh],direction(el,sh)),seg(sh,el),unit(sub(base[el],base[sh]))),.27);
    const hip='hip'+s,knee='knee'+s,foot='ankle'+s;
    blend(hip,plus(J.pelvis,rot(src[label(hip)])),.08);
    // A stationary heavy swing stays planted. Evasions and airborne kicks retain bounded source foot motion.
    if(dodge || (key==='kick'&&base[foot][1]>.17)){
      const df=rot(sub(src[label(foot)],from[label(foot)]));
      blend(foot,plus(base[foot],df),dodge?.11:.17);
      J[foot][1]=Math.max(.045,J[foot][1]);
    }
    const sourceKnee=plus(J.pelvis,rot(src[label(knee)]));
    J[knee]=elbow(J[hip],J[foot],lerp(base[knee],sourceKnee,w*.82),seg(hip,knee),seg(knee,foot));
  }

  let weapon=pose.weapon;
  // Keep the exact sim grip in the active contact phase. Windups and recovery can
  // show the stronger source hand poses, without sliding a weapon out of either hand.
  if(!standing&&!guard&&!dodge&&a?.phase!=='active'&&weapon?.a&&weapon?.b){
    const clearance=smooth(a.phase==='windup'?1-phase:phase), isFist=key==='punch'||key==='kick';
    const preferred=weapon.grip&&norm(sub(weapon.grip,base.handL))+.01<norm(sub(weapon.grip,base.handR))?'handL':'handR';
    const offset=scale(limit(sub(plus(J.pelvis,rot(src[label(preferred)])),base[preferred]),.25),w*clearance);
    J[preferred]=plus(base[preferred],offset);
    if(WEAPONS[snap.loadout.weapon]?.hands===2&&!isFist&&!pose.shield&&!pose.flask)J.handL=plus(base.handL,offset);
    if(isFist){const off=preferred==='handL'?'handR':'handL';
      J[off]=plus(base[off],scale(limit(sub(plus(J.pelvis,rot(src[label(off)])),base[off]),.18),w*clearance));}
    weapon={...weapon,a:plus(weapon.a,offset),b:plus(weapon.b,offset),...(weapon.grip?{grip:plus(weapon.grip,offset)}:{})};
  }
  return {...pose,joints:J,weapon,headUp:unit(sub(J.head,J.neck)),kenshiClip:clip.name};
}

export async function loadKenshi() {
  try {
    const r=await fetch('/assets/packs/kenshi-local/poses.json');
    if(!r.ok)return null;
    const p=await r.json();
    return p.version===2&&p.clips ? p : null;
  } catch { return null; }
}
