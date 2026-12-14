// The equipped kit chooses the guard. Legacy stance IDs below are internal simulation templates only.
import { WEAPONS } from './catalog.js';
import { stanceFits, resolveStance } from './stances.js';
export function kitStanceOf(lo) {
  const w=WEAPONS[lo?.weapon];if(!w)return null;
  const sh=lo.shield&&lo.shield!=='none';
  if(w.category==='unarmed'||w.category==='fist')return 'fists';
  if(w.category==='whip'||w.category==='flail')return sh?'lashShield':'lash';
  if(w.category==='staff')return 'staff';
  if(w.category==='polearm')return sh?'poleShield':'pole';
  if(w.dual||w.id.startsWith('dual'))return 'dual';
  if(w.category==='mace'||w.category==='hammer'||['greatclub','club','pick'].includes(w.look))return sh?'hammerShield':'heavyHammer';
  if(w.category==='axe')return sh?'axeShield':w.hands===2?'heavyAxe':'quick';
  if(w.hands===2)return 'heavyBlade';
  if(w.category==='dagger')return 'quick';
  return sh?'bladeShield':'blade';
}

const cards={
  bladeShield:['Sword and shield','Shield leads; blade waits beside the hip.','wall'],
  hammerShield:['Hammer and shield','Shield forward, heavy head close to the shoulder.','hip'],
  axeShield:['Axe and shield','Wide weapon-side carry behind the shield.','hip'],
  lashShield:['Lash and shield','Shield forward, shortened carry with the lash hanging low.','hip'],
  blade:['One-handed blade','A relaxed one-hand carry, point slightly forward.','plow'],
  quick:['Light weapon','Weapon stays low and out to the side.','hip'],
  heavyBlade:['Two-handed sword','Both hands stay together in a braced diagonal guard.','plow'],
  heavyAxe:['Two-handed axe','Both hands support the haft, with the head on the weapon side.','tail'],
  heavyHammer:['Two-handed hammer','Braced carry with the heavy head close to the weapon-side shoulder.','tail'],
  pole:['Polearm','Forward point with the haft supported according to grip.','longpoint'],
  poleShield:['Spear and shield','Shield leads while the spear points toward the opponent.','longpoint'],
  staff:['Spell staff','Staff upright with the casting line clear.','hip'],
  lash:['Lash','Loose hanging carry, out from the lead leg.','tail'],
  fists:['Unarmed guard','Hands near the face, elbows tucked in.','highfists'],
  dual:['Paired weapons','Compact, separate lead and rear carries.','plow'],
};
export function kitCard(lo) {
  const id=kitStanceOf(lo), c=cards[id]; if(!c)return null;
  return {id,name:c[0],blurb:c[1],template:stanceFits(c[2],lo)?c[2]:resolveStance(null,lo)};
}
