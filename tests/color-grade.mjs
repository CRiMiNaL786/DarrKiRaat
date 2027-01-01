import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {PalaceFog} from '../js/palace-fog.js';
import {loadPreferences,savePreferences} from '../js/settings.js';

const fog=new PalaceFog(true),scene=new THREE.Scene(),mat=new THREE.MeshStandardMaterial();
let oldCompiles=0;
mat.onBeforeCompile=shader=>{oldCompiles++;shader.uniforms.existing={value:42};};
mat.customProgramCacheKey=()=> 'existing-light-bake';
scene.add(new THREE.Mesh(new THREE.BoxGeometry(),mat));
fog.register(scene);fog.register(scene);
assert.equal(fog.entries.size,1);
for(const [tier,steps] of [['low',0],['medium',1],['high',2],['low',0]]){
 fog.setTier(tier);
 const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
 mat.onBeforeCompile(shader,null);
 assert.equal(shader.uniforms.existing.value,42,'Keep the existing material hook');
 assert.equal(shader.uniforms.palaceGrade,fog.uniforms.palaceGrade);
 assert.equal(shader.uniforms.palaceChase,fog.uniforms.palaceChase);
 assert.equal((shader.fragmentShader.match(/uniform float palaceGrade,palaceChase;/g)||[]).length,1);
 assert.equal((shader.fragmentShader.match(/if\(palaceGrade>0\.5\)/g)||[]).length,1);
 assert(shader.fragmentShader.indexOf('#include <colorspace_fragment>')<shader.fragmentShader.indexOf('if(palaceGrade>0.5)'));
 assert.equal(shader.fragmentShader.includes('vPalaceWorld'),steps>0);
 if(steps)assert(shader.fragmentShader.includes('i<'+steps));
 else assert(shader.fragmentShader.includes('#include <fog_fragment>'));
 assert(mat.customProgramCacheKey().includes('existing-light-bake'));
}
assert.equal(oldCompiles,4);
const version=mat.version,key=mat.customProgramCacheKey();
const cam=new THREE.PerspectiveCamera();
fog.update(cam,0,true,true,true,true);
assert.equal(fog.uniforms.palaceGrade.value,1);
let previous=0;
for(let t=50;t<=2000;t+=50){
 fog.update(cam,t,true,true,true,true);
 assert(fog.uniforms.palaceChase.value>=previous);
 previous=fog.uniforms.palaceChase.value;
}
assert(previous>.99);
for(let t=2050;t<=5000;t+=50){
 fog.update(cam,t,true,true,true,false);
 assert(fog.uniforms.palaceChase.value<=previous);
 previous=fog.uniforms.palaceChase.value;
}
assert(previous<.01);
fog.setGrade(5100,false,true);
assert.equal(fog.uniforms.palaceGrade.value,0);
assert.equal(fog.uniforms.palaceChase.value,0);
assert.equal(mat.version,version,'Grade and chase must not recompile materials');
assert.equal(mat.customProgramCacheKey(),key);
let data='{}';const store={getItem:()=>data,setItem:(key,value)=>{data=value;}};
const prefs=loadPreferences(store);assert.equal(prefs.colorGrade,true);
prefs.colorGrade=false;savePreferences(store,prefs);
assert.equal(loadPreferences(store).colorGrade,false);
const game=fs.readFileSync(new URL('../js/game.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
for(const tag of ['menu','pause'])assert(html.includes('id="'+tag+'-grade"'));
assert(game.includes("prefs.colorGrade&&!cctv"));
assert(game.includes("palaceFog.setGrade(now,false)"));
console.log('PASS color grade: all quality tiers, old material hooks, smooth chase transitions, Classic reset, no recompilation, persistent settings and CCTV bypass.');
