import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {CharacterAnimator} from '../js/characters.js';
import {CharacterDetail} from '../js/character-detail.js';
import {AdaptiveResolution,applyTextureClarity} from '../js/render-performance.js';
import {PalaceFog} from '../js/palace-fog.js';
import {loadPreferences} from '../js/settings.js';
globalThis.self=globalThis;globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});globalThis.ProgressEvent??=class{constructor(type,data){Object.assign(this,data,{type});}};
const auto=new AdaptiveResolution('auto',true,3);assert.equal(auto.tier,'low');assert.equal(auto.ratio,.85);
for(let i=0;i<200;i++)auto.sample(1/15);assert(auto.ratio<=.55);
for(let i=0;i<1000;i++)auto.sample(1/60);assert(auto.ratio>.55&&auto.ratio<=.85);
auto.select('high');assert.equal(auto.tier,'high');assert.equal(auto.ratio,1.85);
for(let i=0;i<300;i++)auto.sample(1/18);
assert.equal(auto.ratio,1.4);
assert.equal(auto.tier,'high');
// Low-DPR devices must not be supersampled beyond their native resolution.
assert.equal(new AdaptiveResolution('high',true,1).ratio,1);
assert.equal(new AdaptiveResolution('high',true,1).min,1);
const mediumPhone=new AdaptiveResolution('medium',true,3);
assert.equal(mediumPhone.ratio,1.25);
for(let i=0;i<400;i++)mediumPhone.sample(1/18);
assert.equal(mediumPhone.ratio,.85);
for(let i=0;i<1600;i++)auto.sample(1/60);
assert(auto.ratio>1.4&&auto.ratio<=1.85);
const texture=new THREE.Texture(),flat=new THREE.Texture();flat.generateMipmaps=false;
const texScene=new THREE.Scene();texScene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({map:texture})),new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({map:flat})));
assert.equal(applyTextureClarity(texScene,'high',16),4);assert.equal(texture.anisotropy,4);assert.equal(flat.anisotropy,1);
applyTextureClarity(texScene,'medium',16);assert.equal(texture.anisotropy,2);
applyTextureClarity(texScene,'low',16);assert.equal(texture.anisotropy,1);
applyTextureClarity(texScene,'high',2);assert.equal(texture.anisotropy,2);
assert.equal(new AdaptiveResolution('high',false,3).ratio,2);
assert.equal(loadPreferences({getItem:()=>JSON.stringify({graphics:'medium'})}).graphics,'auto');
assert.equal(loadPreferences({getItem:()=>JSON.stringify({graphics:'medium',graphicsV17:true})}).graphics,'medium');
const fog=new PalaceFog(),scene=new THREE.Scene(),m=new THREE.MeshStandardMaterial();scene.add(new THREE.Mesh(new THREE.BoxGeometry(),m));fog.register(scene);fog.setTier('high');
const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};m.onBeforeCompile(shader,null);
assert(shader.vertexShader.includes('vPalaceWorld=(modelMatrix*palacePosition).xyz'));assert(shader.fragmentShader.includes('i<6'));assert(shader.fragmentShader.includes('cameraPosition'));assert(shader.uniforms.palaceTorch);
fog.setTier('medium');const medium={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};m.onBeforeCompile(medium,null);assert(medium.fragmentShader.includes('i<3'));
fog.setTier('low');const low={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};m.onBeforeCompile(low,null);assert(!low.fragmentShader.includes('vPalaceWorld'));
for(const name of ['amaan','mitraman']){
 const buf=fs.readFileSync(new URL('../models/'+name+'.glb',import.meta.url));
 const asset=await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'');
 const animator=new CharacterAnimator(asset.scene,asset.animations),detail=new CharacterDetail(asset.scene);
 const count=()=>{let tris=0;asset.scene.traverse(o=>{if(o.isMesh)tris+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;});return tris;};
 const before=count();detail.update(false,2);assert.equal(count(),before);
 for(let i=0;i<=detail.parts.length;i++)detail.update(true,2);
 const after=count();console.log(name,before,'->',after,'triangles;',detail.parts.filter(p=>p.high).length,'subdivided parts');assert(after>before*2.8);
 for(const p of detail.parts)if(p.high){
  const base=p.base.attributes.position,hi=p.high.attributes.position,w=p.high.attributes.skinWeight,j=p.high.attributes.skinIndex;
  assert.equal(p.high.index.count,p.base.index.count*4);
  for(let i=0;i<base.count*3;i++)assert.equal(hi.array[i],base.array[i]);
  for(let i=0;i<w.count;i++){let sum=0;for(let k=0;k<4;k++){sum+=w.array[i*4+k];assert(j.array[i*4+k]<p.mesh.skeleton.bones.length);}assert(Math.abs(sum-1)<1e-4);}
 }
 for(let i=0;i<60;i++){animator.update(1/60,'Walk',1,{speed:2});animator.updateFace(1/60,.35);}
 detail.update(true,11);assert.equal(count(),after);detail.update(true,13);assert.equal(count(),before);detail.update(true,2);assert.equal(count(),after);detail.update(false,2);assert.equal(count(),before);detail.dispose();
}
console.log('PASS adaptive quality, fog variants, original mesh preservation, high-poly topology/skin weights, animation and distance LOD');
