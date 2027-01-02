// CPU-only test of the shipped player GLB and V5 locomotion at game speeds.
// Canvas is stubbed only for the small camera screen texture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {CharacterAnimator,fitModel} from '../js/characters.js';
import {AmaanReporter,supportsReporter,SNAP_LIFT} from '../js/amaan-reporter.js';
import {replaceBakedCameraAndCurlHands} from '../js/amaan-props.js';
globalThis.self=globalThis;
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,data,{type});}};
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.document={createElement(){return {getContext(){return {fillRect(){},strokeRect(){},fillText(){},createLinearGradient(){return {addColorStop(){}}}}}}}};
const file=fs.readFileSync(new URL('../models/amaan.glb', import.meta.url));
const {scene:model,animations}=await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
assert(supportsReporter(model));
const stats=replaceBakedCameraAndCurlHands(model);
assert(stats.removed>100&&stats.curled>=8&&stats.releaseVertices>100);
const root=new THREE.Group(),carrier=new THREE.Group();carrier.add(root);root.add(fitModel(model,1.75));
const anim=new CharacterAnimator(model,animations),rig=new AmaanReporter(model,root,anim,stats);
assert.equal(anim.motion,null);assert.ok(anim.expression&&anim.cloth);
let count=0;rig.equipment.camera.g.traverse(o=>{if(o.isMesh)count++});assert(count<18,'static camera parts should be batched by material');
assert.equal(rig.equipment.camera.g.parent,root);
const V=()=>new THREE.Vector3();
function step(dt,kind,speed,torch=false){
 carrier.position.z+=Math.cos(carrier.rotation.y)*speed*dt;
 carrier.position.x+=Math.sin(carrier.rotation.y)*speed*dt;
 rig.tick(dt,kind,speed,{torch,expression:kind==='Run'?'effort':undefined,tired:kind==='RecoverWalk'});
 root.updateMatrixWorld(true);
 const m=rig.natural.stats();
 for(const v of Object.values(m.legs))assert(Number.isFinite(v.reachError)&&Number.isFinite(v.kneeAngle));
 for(const v of Object.values(m.wrists))assert(Number.isFinite(v.angle)&&Number.isFinite(v.reach));
 return m;
}
const shoes=[];model.traverse(m=>{if(m.isSkinnedMesh&&m.material.name==='Shoe rubber')shoes.push(m)});
function sole(){
 let min=Infinity;const p=V();
 for(const m of shoes){m.skeleton.update();for(let i=0;i<m.geometry.attributes.position.count;i+=3){m.getVertexPosition(i,p).applyMatrix4(m.matrixWorld);min=Math.min(min,p.y);}}
 return min;
}
for(const [kind,speed] of [['Idle',0],['Walk',1.02],['Walk',3.9],['Run',2.6],['Run',6.8],['RecoverWalk',3.9],['Idle',0]]){
 let run=0,flight=0,plant=0,knee=0,minY=Infinity,maxReach=0;
 for(let i=0;i<150;i++){
  const m=step(1/60,kind,speed,i%30<15);if(i<60)continue;
  run=m.run;flight+=!m.legs.l.stance&&!m.legs.r.stance;plant+=m.legs.l.stance||m.legs.r.stance;
  knee=Math.max(knee,m.legs.l.kneeAngle,m.legs.r.kneeAngle);maxReach=Math.max(maxReach,m.legs.l.reachError,m.legs.r.reachError);
  if(i%6===0)minY=Math.min(minY,sole());
 }
 console.log(kind,speed,{run,flight,plant,knee,minY,maxReach});
 if(kind==='Run'){assert(run>.95);assert(flight>4&&plant>4);assert(knee>40);}
 else assert(run<.05,'walk must not be treated as sprint');
 assert(maxReach<.085,'large IK correction: '+maxReach);
 assert(minY>-.012,'major floor penetration: '+minY);
}
for(let i=0;i<120;i++){carrier.rotation.y+=.016;step(i%5===0?1/20:1/60,'Run',6.8,true);}
carrier.position.set(100,0,-100);rig.reset();for(let i=0;i<90;i++)step(1/60,'Idle',0,true);
let stowed=rig.strap.stats();assert(stowed.held===0&&stowed.reach===0);
assert(rig.snap());
for(let i=0;i<Math.ceil(SNAP_LIFT*60);i++)step(1/60,'Idle',0,true);
let held=rig.strap.stats();assert(held.held>.98);assert(held.camera[1]>stowed.camera[1]+.35);
assert(!rig.snap(),'no double shutter during the pickup');
for(let i=0;i<70;i++)step(1/60,'Idle',0,true);
let released=rig.strap.stats();assert(released.held===0&&released.reach===0);assert(Math.abs(released.camera[1]-stowed.camera[1])<.08);
assert(rig.snap());rig.cancelSnap();step(1/60,'Idle',0);assert(rig.strap.stats().held===0);
console.log('PASS original GLB, skin and cloth, batched camera, separate walk/run, foot contact & lift, camera reach/lift/release, interruption and teleport.');
