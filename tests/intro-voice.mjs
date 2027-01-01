// CPU-only test of the actual Three.js cinematic director and audio cue lifecycle.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CinematicDirector,cinematicShot,INTRO_DURATION,OUTRO_DURATION} from '../js/cinematics.js';
const nodes=new Map();
const stub=()=>({textContent:'',style:{},classList:{add(){},remove(){},toggle(){}}});
globalThis.document={getElementById(id){if(!nodes.has(id))nodes.set(id,stub());return nodes.get(id);},createElement(){return {getContext(){return {fillRect(){},strokeRect(){},fillText(){}}}}}};
const shots=[{at:9,cat:'amaan_reply',duration:3.61,line:'Bas ek interview, phir garma garam chai.'},{at:18.8,cat:'amaan_gate',duration:2.77,line:'Ye darwaza kisne band kiya?'},{at:21.8,cat:'intro_shlok',duration:4.35,line:'The palace is listening.'}];
for(const x of shots){const shot=cinematicShot('intro',x.at);assert.equal(shot.line,x.line);assert(shot.to-shot.from>=x.duration+.1,'audio should finish before next scene');}
assert.equal(cinematicShot('intro',INTRO_DURATION).key,'corridor');assert.equal(OUTRO_DURATION,25);
const scene=new THREE.Scene();
function actor(){const root=new THREE.Group();scene.add(root);return {root,useGLB:true,animator:{actions:new Map([['Idle',{}]]),update(){},updateFace(){},find(){return false},trigger(){},play(){}}};}
let elapsed=[],gateEvents=[],voiceEvents=[],stops=0,done=0,active=null,director;
const voiceEngine={play(cat,dist){voiceEvents.push({cat,dist,at:director.time,line:director.refs.line.textContent});active=cat;return true;},mouthAmount(){return 0},stop(){stops++;active=null}};
const sound={playGate(k){gateEvents.push(k)},stopGate(){},playWhatsAppPing(){},playClick(){},playPickupChime(){},playFootstep(){}};
const gate={x:0,z:0,door:new THREE.Group()};scene.add(gate.door);
director=new CinematicDirector({scene,actor:actor(),enemy:actor(),renderer:{render(){}},sound,voiceEngine,spawn:{x:0,z:3},gate});
function tickUntil(t){while(director.active&&director.time<t)director.draw(.1,director.time*1000,1.8);}
director.start('intro',()=>done++);
tickUntil(INTRO_DURATION+.1);
assert(!director.active);assert.equal(done,1);assert.equal(stops,2);assert.equal(active,null);
assert.deepEqual(voiceEvents.map(x=>x.cat),shots.map(x=>x.cat));
for(let i=0;i<shots.length;i++){assert(Math.abs(voiceEvents[i].at-shots[i].at)<.11);assert.equal(voiceEvents[i].line,shots[i].line);}
assert.equal(voiceEvents.at(-1).dist,10);assert.deepEqual(gateEvents,['open','open','close']);
director.start('intro',()=>done++);
tickUntil(22.1);assert.equal(active,'intro_shlok');director.finish();assert.equal(active,null);assert.equal(done,2);
assert.equal(stops,4);
console.log('PASS: actual cinematic director fires all three voice cues once, with matching text and sufficient shot duration; gate sounds preserved; skip stops narration/shlok.');
