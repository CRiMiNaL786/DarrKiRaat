// Run: node tests/motion-rig.mjs (Three.js r160 installed).
// CPU tests load the exact shipped GLBs; texture decoding is stubbed only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CharacterAnimator,fitModel,ScareView} from '../js/characters.js';
import {solveTwoBone} from '../js/motion-rig.js';

globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,data,{type});}};
const V=()=>new THREE.Vector3();
const models=new URL('../models/',import.meta.url);
async function actor(name,height){
  const bytes=fs.readFileSync(new URL(name+'.glb',models));
  const asset=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const root=new THREE.Group(),fitted=fitModel(asset.scene,height);root.add(fitted);
  const animator=new CharacterAnimator(asset.scene,asset.animations);
  return {asset,root,fitted,animator};
}
function tick(a,dt,state,speed,intent={}){
  a.root.position.x+=Math.sin(a.root.rotation.y)*speed*dt;
  a.root.position.z+=Math.cos(a.root.rotation.y)*speed*dt;
  a.animator.update(dt,state,1,{speed,...intent});
  a.animator.updateFace(dt,intent.speech||0);
  a.root.updateMatrixWorld(true);
}
function shoeMeshes(root){const r=[];root.traverse(m=>{if(m.isSkinnedMesh&&['Shoe rubber','Polished oxblood leather'].includes(m.material.name))r.push(m);});return r;}
function lowestSole(shoes){
  const p=V();let y=Infinity;
  for(const m of shoes){m.skeleton.update();for(let i=0;i<m.geometry.attributes.position.count;i++){m.getVertexPosition(i,p).applyMatrix4(m.matrixWorld);y=Math.min(y,p.y);}}
  return y;
}
const hip=V().set(0,.6,0),pole=V().set(0,0,1);
for(const target of [V().set(0,.1,.16),V().set(.2,-4,6),hip.clone(),V().set(0,.6,.2)]){
  const l1=.305,l2=.26,{knee,ankle}=solveTwoBone(hip,target,l1,l2,pole);
  assert.ok(Math.abs(hip.distanceTo(knee)-l1)<1e-7);
  assert.ok(Math.abs(knee.distanceTo(ankle)-l2)<1e-7);
  assert.ok([...knee.toArray(),...ankle.toArray()].every(Number.isFinite));
}

for(const [name,height,clipCount] of [['amaan',1.75,8],['mitraman',2.15,9]]){
  const a=await actor(name,height),m=a.animator.motion,face=a.animator.expression;
  assert.equal(a.asset.animations.length,clipCount);
  assert.ok(m&&face);assert.equal(face.brows.length,2);
  assert.equal(m.legs.length,2);
  const shoes=shoeMeshes(a.root);
  let maxIK=0,maxReach=0,maxSlip=0,minSole=Infinity,turnReach=0;
  for(const [state,speed] of [['Walk',.65],['Walk',1.5],['Walk',3.9],['Run',6.8],['Walk',2.4]]){
    const previous=[null,null],contact=[false,false];let drift=0,samples=0,swings=0,plants=0;
    for(let i=0;i<260;i++){
      tick(a,1/60,state,speed);
      if(i<90)continue;
      for(let j=0;j<2;j++){
        const l=m.legs[j],p=l.foot.getWorldPosition(V());
        assert.ok(p.toArray().every(Number.isFinite));
        maxIK=Math.max(maxIK,l.ankleError);maxReach=Math.max(maxReach,l.reachError);
        if(l.contact&&contact[j]){drift+=p.distanceTo(previous[j])*60;samples++;}
        if(l.contact)plants++;else swings++;
        previous[j]=p;contact[j]=l.contact;
        const hip=l.thigh.getWorldPosition(V()),knee=l.shin.getWorldPosition(V());
        assert.ok(Math.abs(hip.distanceTo(knee)-l.l1*m.scale.y)<1e-5);
        assert.ok(Math.abs(knee.distanceTo(p)-l.l2*m.scale.y)<1e-5);
      }
      if(i%8===0)minSole=Math.min(minSole,lowestSole(shoes));
    }
    assert.ok(samples>20&&plants>0&&swings>0,'both contact and swing phases');
    maxSlip=Math.max(maxSlip,drift/samples);
  }
  assert.ok(maxIK<.0001, 'IK error '+maxIK);
  assert.ok(maxReach<.035, 'excess reach '+maxReach);
  assert.ok(maxSlip<.045, 'planted foot drift '+maxSlip);
  assert.ok(minSole>-.012, 'ground penetration '+minSole);

  // Normalized phase persists across run/walk transitions; authored arms
  // continue to run on their existing animation tracks.
  const oldPhase=a.animator.current.time/a.animator.current.getClip().duration;
  a.animator.play('Run');
  assert.ok(Math.abs(a.animator.current.time/a.animator.current.getClip().duration-oldPhase)<1e-6);
  // 15–60fps and abrupt turns/cutscene relocation.
  for(let i=0;i<160;i++){
    const dt=i%5===0?1/15:1/60;
    a.root.rotation.y+=dt*(i<80?2.7:-3.2);
    if(i===90)a.root.position.x+=80;
    tick(a,dt,i<120?'Run':'Idle',i<120?6.8:0,{lookYaw:.25,lookPitch:-.1});
    for(const l of m.legs){turnReach=Math.max(turnReach,l.reachError);assert.ok(l.ankleError<.0002);assert.ok(l.foot.quaternion.toArray().every(Number.isFinite));}
  }
  for(let i=0;i<100;i++)tick(a,1/60,'Idle',0);
  assert.ok(m.gaitWeight<.001&&m.stride<.001,'settle after stop');
  assert.ok(lowestSole(shoes)>-.012);
  // Preview is in-place but still displays real IK leg cycling.
  const start=a.root.position.clone();let range=0;
  for(let i=0;i<100;i++){a.animator.update(1/60,'Walk',1,{preview:true});range=Math.max(range,m.legs[0].target.y-m.legs[0].rest.y);}
  assert.ok(range>.03&&a.root.position.distanceTo(start)===0);

  // The hair primitive adds exactly two isolated 275-vertex eyebrows.
  // No scalp/moustache or other original facial geometry is reweighted.
  const hair=[];a.root.traverse(o=>{if(o.isSkinnedMesh&&o.skeleton.bones.some(b=>b.name.startsWith('RaazBrow_')))hair.push(o);});
  assert.equal(hair.length,1);
  const brows=face.brows,ids=hair[0].geometry.attributes.skinIndex,w=hair[0].geometry.attributes.skinWeight;let affected=0;
  for(let i=0;i<ids.count;i++)if(hair[0].skeleton.bones[ids.getX(i)]?.name.startsWith('RaazBrow_')){affected++;assert.ok(Math.abs(w.getX(i)-1)<1e-6);}
  assert.equal(affected,550);
  for(let i=0;i<90;i++)a.animator.updateFace(1/60,0);
  const neutral=brows.map(b=>b.position.y);
  a.animator.intent={expression:'fear'};for(let i=0;i<60;i++)a.animator.updateFace(1/60,.3);
  assert.ok(brows.every((b,i)=>b.position.y>neutral[i]+.004),'fear raises brow');
  a.animator.intent={expression:'pursuit'};for(let i=0;i<60;i++)a.animator.updateFace(1/60,0);
  assert.ok(brows.every(b=>b.position.y<-.004),'pursuit lowers brow');
  const closed=face.jaw.quaternion.clone();
  a.animator.intent={expression:'speaking'};for(let i=0;i<60;i++)a.animator.updateFace(1/60,1);
  assert.ok(closed.angleTo(face.jaw.quaternion)>.12,'voice opens jaw');
  // Clone a running/emoting character like the scare view. Runtime facial
  // and cloth skeletons must be private to the clone, and not duplicate.
  const copied=clone(a.fitted),c=new CharacterAnimator(copied,a.asset.animations);
  assert.equal(c.expression.brows.length,2);assert.ok(c.expression.brows.every(b=>!brows.includes(b)));
  assert.equal(c.motion.legs.length,2);
  c.trigger(name==='mitraman'?'Attack':'Flash');c.update(.05,name==='mitraman'?'Attack':'Flash');c.updateFace(.05,.6);
  c.dispose();
  if(name==='mitraman'){const scare=new ScareView(a.fitted,a.asset.animations);scare.draw({render(){}},.05,1);scare.dispose();}
  console.log(name+': '+clipCount+' original clips, '+affected+' brow vertices, max steady planted slip '+maxSlip.toFixed(5)+' m/s, IK error '+maxIK.toExponential(2)+' m, sole min '+minSole.toFixed(4)+' m, turn reach correction '+turnReach.toFixed(3)+'m');
  a.animator.dispose();
}
console.log('PASS live two-bone IK, ground contacts, gait phase transitions, planted feet, low FPS, teleports, face expressions, original clips, and cinematic clone isolation.');
