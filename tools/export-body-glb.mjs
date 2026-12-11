// Writes original Steel Duel mesh + skin data as a Blender-compatible glTF binary.
import { writeFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { makeBodyRig, headG, bootG, REST } from '../web/body-mesh.js';
import { makeHand, poseHand } from '../web/hand.js';
const output=process.argv[2];
if(!output)throw Error('Usage: node tools/export-body-glb.mjs <destination.glb>');
globalThis.FileReader ??= class {
  readAsArrayBuffer(b){void b.arrayBuffer().then(v=>{this.result=v;this.onloadend?.();},e=>this.onerror?.(e));}
};
const skin=new T.MeshStandardMaterial({color:'#95664d',roughness:.87}), cloth=new T.MeshStandardMaterial({color:'#403c30',roughness:.94});
const rig=makeBodyRig(skin,cloth), scene=new T.Scene();
scene.add(rig.group);
const head=new T.Mesh(headG,skin);
head.name='Eyeless head';head.scale.set(.108,.125,.12);head.position.fromArray(REST.head);rig.group.add(head);
for(const [side,sign] of [['L',-1],['R',1]]){
 const hand=makeHand(sign,skin); hand.name='Hand '+side;
 poseHand(hand,REST['hand'+side],REST['elbow'+side],new T.Vector3(0,0,1),null,.2,.20);rig.group.add(hand);
 const boot=new T.Mesh(bootG,cloth);boot.name='Boot '+side;
 boot.position.set(REST['ankle'+side][0],.061,.063);boot.scale.set(.108,.25,.078);boot.rotation.x=Math.PI/2;rig.group.add(boot);
}
scene.updateMatrixWorld(true);
const data=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:true,trs:true});
const buf=Buffer.from(data);
if(buf.subarray(0,4).toString()!=='glTF')throw Error('Invalid export');
const json=JSON.parse(buf.subarray(20,20+buf.readUInt32LE(12)).toString('utf8').trim());
if(json.skins.length!==4)throw Error('Missing skins');
await writeFile(output,buf);
console.log(`Blender-ready GLB: ${json.meshes.length} meshes, ${json.skins.length} skins, ${buf.length} bytes`);
