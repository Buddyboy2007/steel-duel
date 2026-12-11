import { loadKenshi, sourceFrame } from './kenshi-motion.js';
const $ = id => document.getElementById(id), cvs=$('view'), g=cvs.getContext('2d');
const pack=await loadKenshi();
const info=$('info'),sel=$('clip'),src=$('src'),scrub=$('scrub'),play=$('play');
const cuts=[['pelvis','chest'],['chest','neck'],['neck','head'],...['L','R'].flatMap(s=>[['chest','shoulder'+s],['shoulder'+s,'elbow'+s],['elbow'+s,'hand'+s],['pelvis','hip'+s],['hip'+s,'knee'+s],['knee'+s,'ankle'+s]])];
let playing=true, t=0, last=performance.now();
if(!pack){info.value='No local Kenshi pack was found on this machine.';}
else{
 const fill=()=>{
  sel.replaceChildren();
  for(const [key,c] of Object.entries(pack.clips).filter(([,c])=>!src.value||c.source===src.value).sort((a,b)=>a[1].name.localeCompare(b[1].name))){
   const op=new Option(c.name+' · '+c.source,key);sel.add(op);
  }
  t=0;
 };
 fill();src.onchange=fill;sel.onchange=()=>{t=0;};
 play.onclick=()=>{playing=!playing;play.textContent=playing?'Pause':'Play';};
 scrub.oninput=()=>{t=+scrub.value/1000;playing=false;play.textContent='Play';};
 const frame=now=>{
  const c=pack.clips[sel.value]; if(!c){requestAnimationFrame(frame);return;}
  if(playing)t=(t+Math.min(.05,(now-last)/1000)/Math.max(.1,c.duration))%1;
  last=now;scrub.value=Math.round(t*1000);info.value=c.name+' · '+c.source+' · '+c.duration.toFixed(2)+' s · '+(c.role?'Auto Battles: '+c.role:'Library preview only')+' · '+Object.keys(pack.clips).length+' source clips';
  const f=sourceFrame(pack,c,t), angle=+$('angle').value*Math.PI/180, cs=Math.cos(angle),sn=Math.sin(angle);
  const offset=f?.pelvis?.[1]??0;
  const p=([x,y,z],hip=false)=>[480+(x*cs+z*sn)*275,321-(y+(hip?0:offset))*275+(z*cs-x*sn)*70];
  g.fillStyle='#211a15';g.fillRect(0,0,960,540);
  g.strokeStyle='#653f28';g.lineWidth=2;g.beginPath();g.moveTo(95,465);g.lineTo(865,465);g.stroke();
  if(f){
   for(const [a,b] of cuts){if(!f[a]||!f[b])continue;
    const v=p(f[a],a==='pelvis'),w=p(f[b],b==='pelvis');
    g.strokeStyle=b.endsWith('R')?'#e9b476':b.endsWith('L')?'#90c4cc':'#f3e4c2';g.lineWidth=7;g.lineCap='round';
    g.beginPath();g.moveTo(...v);g.lineTo(...w);g.stroke();
    g.fillStyle='#f7dec3';g.beginPath();g.arc(...w,b==='head'?13:5,0,Math.PI*2);g.fill();
   }
  }
  requestAnimationFrame(frame);
 };
 requestAnimationFrame(frame);
}
