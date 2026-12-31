// Run with Three.js r160 installed: node tests/cloth-rig.mjs
// No browser/GPU needed: GLTFLoader parses the actual shipped GLBs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CharacterAnimator,fitModel} from '../js/characters.js';

// Textures are irrelevant to CPU skinning. Stub image decoding, not meshes.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,data,{type});}};
const dir=new URL('../models/',import.meta.url);
function load(name){
  const b=fs.readFileSync(new URL(name+'.glb',dir));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
}
function meshList(root){const out=[];root.traverse(o=>{if(o.isSkinnedMesh)out.push(o);});return out;}
const v=new THREE.Vector3();
function point(m,i){return m.getVertexPosition(i,v).clone();}
function snapshot(meshes){return meshes.map(m=>Array.from({length:m.geometry.attributes.position.count},(_,i)=>point(m,i)));}
function update(root){root.updateMatrixWorld(true);for(const m of meshList(root))m.skeleton.update();}
for(const [modelName,expected,height] of [['amaan',6,1.75],['mitraman',8,2.15]]){
  const asset=await load(modelName),root=new THREE.Group();root.add(fitModel(asset.scene,height));
  update(root);const meshes=meshList(root),original=meshes.map(m=>m.geometry),base=snapshot(meshes);
  const animator=new CharacterAnimator(asset.scene,asset.animations);
  assert.ok(animator.cloth,modelName+' cloth rig missing');
  assert.equal(animator.cloth.joints.length,expected);
  update(root);
  let changedMeshes=0,affectedVertices=0,restError=0;
  for(let n=0;n<meshes.length;n++){
    const m=meshes[n],g=m.geometry,skin=g.attributes.skinIndex,w=g.attributes.skinWeight;
    if(g!==original[n]&&m.skeleton.bones.some(b=>b.name.startsWith('RaazCloth_'))){
      changedMeshes++;
      for(let i=0;i<skin.count;i++){
        const ids=[skin.getX(i),skin.getY(i),skin.getZ(i),skin.getW(i)];
        const ww=[w.getX(i),w.getY(i),w.getZ(i),w.getW(i)];
        assert.ok(Math.abs(ww.reduce((a,b)=>a+b,0)-1)<1e-5);
        assert.ok(ids.every(id=>id>=0&&id<m.skeleton.bones.length));
        if(ids.some((id,k)=>m.skeleton.bones[id]?.name.startsWith('RaazCloth_')&&ww[k]>0))affectedVertices++;
      }
    }
    for(let i=0;i<base[n].length;i++)restError=Math.max(restError,point(m,i).distanceTo(base[n][i]));
  }
  assert.equal(changedMeshes,3);assert.ok(affectedVertices>500);assert.ok(restError<2e-6,restError+' bind pose mismatch');
  // Compare against identical copies without spring offsets while preserving
  // exactly the same base animation. Non-garment meshes must never deform.
  const paths=asset.animations.map(c=>c.name);
  let maxOffset=0,maxVertexShift=0,untouchedError=0;
  for(const state of ['Idle','Walk','Run','Speak','PoseNamaste','PoseWave','PoseVictory','Attack','RecoverWalk','Recover','Flash','LookAround']){
    if(!animator.find(state)||!paths.includes(state))continue;
    animator.play(state,false,true);
    for(let frame=0;frame<55;frame++){
      const dt=frame%9===0?.05:1/60;
      const moving=state==='Run'||state==='Walk'||state==='RecoverWalk';
      if(moving){root.position.z+=dt*(state==='Run'?5:2.5);root.rotation.y+=dt*.6;}
      animator.update(dt,state);update(root);
      for(const j of animator.cloth.joints){
        assert.ok(j.bone.position.toArray().every(Number.isFinite));assert.ok(j.bone.position.length()<=j.limit+1e-6);
        maxOffset=Math.max(maxOffset,j.bone.position.length());
      }
      if(frame%10!==0)continue;
      const active=snapshot(meshes);
      const positions=animator.cloth.joints.map(j=>j.bone.position.clone());
      for(const j of animator.cloth.joints)j.bone.position.set(0,0,0);
      update(root);
      for(let m=0;m<meshes.length;m++){
        for(let i=0;i<active[m].length;i++){
          const delta=point(meshes[m],i).distanceTo(active[m][i]);
          if(meshes[m].geometry===original[m])untouchedError=Math.max(untouchedError,delta);
          else maxVertexShift=Math.max(maxVertexShift,delta);
        }
      }
      animator.cloth.joints.forEach((j,i)=>j.bone.position.copy(positions[i]));
    }
  }
  assert.ok(maxOffset>.003,'cloth never moves');assert.ok(maxVertexShift>.001,'garment vertices do not move');
  assert.ok(maxVertexShift<.06,'garment motion too large');assert.ok(untouchedError<2e-6,'non-clothing changed');
  // Clone for capture cinematic: existing cloth bones should be reused,
  // not duplicated or shared with the live character.
  const copied=clone(root),copyAnimator=new CharacterAnimator(copied,asset.animations);
  assert.equal(copyAnimator.cloth.joints.length,expected);
  const copiedBones=[];copied.traverse(o=>{if(o.isBone&&o.name.startsWith('RaazCloth_'))copiedBones.push(o);});
  assert.equal(copiedBones.length,expected);
  copyAnimator.cloth.joints.forEach(j=>assert.ok(!animator.cloth.joints.some(k=>k.bone===j.bone)));
  copyAnimator.update(.05,'Attack');
  copyAnimator.dispose();
  // Stop from sprint / teleport / low frame rate. No explosive deformation.
  animator.play('Run',false,true);
  for(let i=0;i<30;i++){root.position.z+=.08;animator.update(1/60,'Run');}
  root.position.z+=100;animator.update(.05,'Idle');animator.update(.5,'Idle');
  for(let i=0;i<180;i++)animator.update(1/60,'Idle');
  for(const j of animator.cloth.joints)assert.ok(j.bone.position.length()<.001);
  console.log(modelName, paths.length+' original clips, '+expected+' cloth joints, '+affectedVertices+' garment vertices, rest error='+restError.toExponential(2)+', max vertex shift='+maxVertexShift.toFixed(4)+'m');
  animator.dispose();
}
console.log('Cloth rigs: bind-pose preservation, original clips, garment-only motion, clone safety, settling and frame stability passed.');
