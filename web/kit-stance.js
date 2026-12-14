// Idle carries inspired by the reference duels. These affect the drawing only; the sim and contact poses stay intact.
import { WEAPONS } from '../src/sim/catalog.js';
import { kitStanceOf } from '../src/sim/kit-guards.js';
export { kitStanceOf };
const add=(a,b)=>a.map((x,i)=>x+b[i]), sub=(a,b)=>a.map((x,i)=>x-b[i]), mul=(a,k)=>a.map(x=>x*k);
const len=a=>Math.hypot(...a), unit=(a,fb)=>len(a)>1e-8?mul(a,1/len(a)):fb;
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0), mix=(a,b,k)=>a.map((x,i)=>x+(b[i]-x)*k);
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
// hand target relative to shoulder (+out, +up, +forward); direction in the same local frame
// Reference holds sampled at 3:54–3:57 (sword/shield and long haft), 5:35–5:38 and 17:18–17:21 (casting),
// and 12:39–12:42 / 13:05–13:08 (club/head held close, then a committed lift).
// Lashes use a separate relaxed carry; the video did not provide a clean sustained lash guard.
const kits={
  bladeShield:[[.115,-.255,.135],[.29,.15,.95],.74], hammerShield:[[.135,-.13,.10],[.30,.74,.32],.69],
  axeShield:[[.165,-.205,.085],[.48,.42,.59],.64], lashShield:[[.135,-.275,.045],[.25,-.88,.43],.77],
  blade:[[.10,-.215,.21],[.17,.41,.89],.61], quick:[[.13,-.23,.13],[.40,.16,.83],.59],
  heavyBlade:[[.045,-.175,.245],[-.29,.52,.80],.60], heavyAxe:[[.16,-.15,.14],[.43,.61,.40],.61],
  heavyHammer:[[.17,-.12,.115],[.45,.79,.24],.61], pole:[[.08,-.235,.255],[.045,.14,.98],.63],
  poleShield:[[.15,-.19,.21],[.08,.10,.99],.70],
  staff:[[.12,-.135,.11],[.185,.93,.27],.70], lash:[[.16,-.28,-.025],[.36,-.89,.27],.80],
  fists:[[.03,-.09,.23],[.16,.28,.91],.34], dual:[[.13,-.20,.16],[.25,.60,.68],.53],
};

function elbow(shoulder,hand,hint,u,v,fb) {
  const D=sub(hand,shoulder), d=clamp(len(D),Math.abs(u-v)+1e-5,u+v-1e-5),axis=unit(D,fb);
  const x=(u*u-v*v+d*d)/(2*d), h=Math.sqrt(Math.max(0,u*u-x*x));
  const A=sub(hint,shoulder), side=unit(sub(A,mul(axis,dot(A,axis))),fb);
  return add(add(shoulder,mul(axis,x)),mul(side,h));
}
export function shapeKitGuard(p,snap) {
  const w=WEAPONS[snap?.loadout?.weapon],J=p?.joints,W=p?.weapon;
  if(!w||!J||!W?.grip||p.rag||p.flask||['dead','down','clinch','stagger'].includes(snap.state))return p;
  const a=snap.action;
  const phase=snap.state==='idle'&&!a?1:a?.kind==='attack'&&a.phase==='windup'?1-smooth((a.t??0)/Math.max(a.dur??.01,.01)):0;
  const kind=kitStanceOf(snap.loadout);if(!kind||phase<=.004)return p;
  const shieldRaised=p.shield?(snap.shieldRaise??0):0;
  const [[x,y,z],dir,strength]=kits[kind], k=phase*strength*(1-.65*clamp(snap.stepAmp??0,0,1))*(1-.34*shieldRaised);
  const f=unit([p.fwd?.[0]??Math.sin(snap.yaw??0),0,p.fwd?.[2]??Math.cos(snap.yaw??0)],[0,0,1]),side=[f[2],0,-f[0]];
  const local=([x,y,z])=>add(add(mul(side,x),[0,y,0]),mul(f,z));
  // Waist and both feet stay on the original pose, and the shield arm stays put while blocking.
  const out={...J}, target=add(J.shoulderR,local([x,y,z]));
  const hand = mix(J.handR,target,k), old=unit(sub(W.b,W.a),f);
  const aim=unit(mix(old,unit(local(dir),old),k*.73),old);
  const bias=J.elbowR;
  const place=(s,h)=>{
    const shoulder=J['shoulder'+s],e=J['elbow'+s],cur=J['hand'+s];
    const u=len(sub(e,shoulder)), v=len(sub(cur,e)), d=sub(h,shoulder), mag=len(d);
    if(!u||!v||!mag)return cur;
    const reach=clamp(mag,Math.abs(u-v)+.002,u+v-.003);
    const h1=add(shoulder,mul(d,reach/mag));out['hand'+s]=h1;
    out['elbow'+s]=elbow(shoulder,h1,s==='R'?bias:e,u,v,mul(side,s==='R'?1:-1));
    return h1;
  };
  const grip=add(W.grip,sub(place('R',hand),J.handR));
  const axis=dot(sub(W.a,W.grip),old), tip=dot(sub(W.b,W.grip),old);
  if(w.hands===2&&kind!=='fists') {
    // A braced hand follows the rotated haft, preserving its original offset from the primary grip.
    const reach=dot(sub(J.handL,W.grip),old);
    const offset=sub(sub(J.handL,W.grip),mul(old,reach));
    place('L',add(add(grip,mul(aim,reach)),offset));
  } else if(kind==='fists'||kind==='dual'){
    place('L',mix(J.handL,add(J.shoulderL,local([-.05,-.10,.25])),k*.85));
  }
  return {...p,joints:out,weapon:{...W,grip,a:add(grip,mul(aim,axis)),b:add(grip,mul(aim,tip)),dir:aim}};
}
