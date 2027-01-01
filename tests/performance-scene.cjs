const fs=require('fs'),vm=require('vm'),assert=require('assert');
// Use real native canvas when installed; a no-pixel stub still permits actual
// Three.js geometry and raycasting checks without a browser or GPU.
let createCanvas;
try{({createCanvas}=require('@napi-rs/canvas'));}catch{const ctx=new Proxy({},{get:(t,k)=>k==='measureText'?()=>({width:12}):k==='createLinearGradient'||k==='createRadialGradient'?()=>({addColorStop(){}}):t[k]??(()=>{}),set:(t,k,v)=>(t[k]=v,true)});createCanvas=(width,height)=>({width,height,getContext:()=>ctx});}
(async()=>{
const THREE=await import(process.env.THREE_MODULE||'three');
const src=fs.readFileSync(require('path').join(__dirname,'../js/game.js'),'utf8');
const region=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i!==-1&&j>i,a);return src.slice(i,j)};
const scene=new THREE.Scene(),els=new Map();
const {partitionStaticScene}=await import('../js/render-performance.js');
const {PalaceNPCs}=await import('../js/palace-npcs.js');
const document={createElement:type=>type==='canvas'?createCanvas(1,1):{addEventListener(){},appendChild(){}},getElementById:id=>{if(!els.has(id))els.set(id,{value:'',textContent:'',addEventListener(){},appendChild(){}});return els.get(id)}};
const {Campaign,CHAPTERS}=await import('../js/campaign.js');
const env={THREE,scene,assert,console,document,partitionStaticScene,PalaceNPCs,Campaign,CHAPTERS};
const stationSrc=fs.readFileSync(require('path').join(__dirname,'../js/campaign.js'),'utf8');const stationCode=stationSrc.slice(stationSrc.indexOf('export const STATIONS='),stationSrc.indexOf('export const MODES')).replace('export const','const');
vm.createContext(env);
const code=stationCode+'\nconst campaignStations=new Map();\n'+region('    function stationPlacement(', '    function activeCampaignTargets(')+region('    function makeHorrorWallTex()','    // 4. 41x41')+
region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    // Furniture-aware route field.', '    // =========================================================================\n    // 5. IN-GAME SMARTPHONE')+
region('    function activeCampaignTargets()', '    function refreshCampaignWorld()')+
region('    function campaignInteraction()', '    function resetGame()')+
region('    function getInteractable()', '    function handleUseAction()')+
region('    const player =','    // DOM Cache')+
region('    function buildCCTV(){','    // RAAZ MAHAL — palace restoration pass.')+
region('    const palaceObstacles =','    // 9. SCULPTED')+
`
let recLedMesh=null,clockPendulum=null;const pressGearWheels=[];const camera=new THREE.PerspectiveCamera(72,1,.1,56);let cctvCamera,cctvIndex=0;const sound={playClick(){}};
buildInstancedMansion();buildDetailedRooms();dressPalace();buildCupboards();buildRoomDoors();buildCCTV();sanitizeHideSpots();
const atlas=buildImmersionLightMap(),data=atlas.image.data,sz=atlas.image.width;
assert.equal(sz,256);assert.equal(data.byteLength,256*256*4);
const lightAt=(x,z)=>data[(Math.floor((z+ROWS*TILE/2)/(ROWS*TILE)*sz)*sz+Math.floor((x+COLS*TILE/2)/(COLS*TILE)*sz))*4];
let bright=0,dark=0,central=0;
for(let r=1;r<ROWS-1;r++)for(let c=1;c<COLS-1;c++){
 if(isWall(r,c)||getRoomByCell(r,c).id!=='central')continue;
 const p=gridToWorld(r,c,{}),v=lightAt(p.x,p.z);central++;if(v>120)bright++;if(v<25)dark++;
}
assert(bright>20&&dark>central*.16,'gallery lacks contrast: '+bright+'/'+dark+'/'+central);
assert.equal(palaceLights.length,2);
const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
palacePBRMaterials[0].mat.onBeforeCompile(shader,{});
assert(shader.vertexShader.includes('vPalaceBakeXZ')&&shader.fragmentShader.includes('reflectedLight.indirectDiffuse+='));
assert.strictEqual(shader.uniforms.palaceBakedMap.value,atlas);
console.log('PASS baked light atlas:',bright,'bright and',dark,'dark gallery tile centers out of',central,'; 2 live lamps');

scene.updateMatrixWorld(true);
// Check the exact rendered footprint, including counter overhang and press gears.
const solids=[];scene.traverse(o=>{if(o.name.startsWith('Solid furniture: '))solids.push(o);});assert.equal(solids.length,15);
for(const o of solids){
 const b=new THREE.Box3().setFromObject(o);
 for(const fx of [.04,.5,.96])for(const fz of [.04,.5,.96]){
   const x=b.min.x+(b.max.x-b.min.x)*fx,z=b.min.z+(b.max.z-b.min.z)*fz;
   assert(collidesWall(x,z,.5),o.name+' player penetration');assert(collidesWall(x,z,.45,true),o.name+' enemy penetration');
 }
}
function workload(){
 const samples=[];
 for(let i=0;i<CCTV_FEEDS.length;i++){
  selectCCTV(i);cctvCamera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cctvCamera.projectionMatrix,cctvCamera.matrixWorldInverse));
  let draws=0,tri=0;scene.traverseVisible(o=>{if(o.isMesh&&frustum.intersectsObject(o)){draws++;tri+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3*(o.isInstancedMesh?o.count:1);}});samples.push({draws,tri});
 }
 return {draws:samples.reduce((s,x)=>s+x.draws,0),tri:samples.reduce((s,x)=>s+x.tri,0)};
}
const before=workload(),stats=partitionStaticScene(THREE,scene,[exitGate.door.parent,...missionItems.flatMap(t=>[t.mesh,t.support]),...roomDoors.flatMap(d=>d.leaves.map(l=>l.hinge)),recLedMesh,clockPendulum,...pressGearWheels]),after=workload();
console.log('Batched scene',stats,'CCTV workload',before,after);assert(stats.split>0&&stats.batchMeshes>100);assert(after.tri<before.tri*.82);assert(after.draws<before.draws*1.25);
buildCampaignStations();scene.updateMatrixWorld(true);buildEnemyNavigation();const npcs=new PalaceNPCs({scene,roomBounds:ROOM_BOUNDS,gridToWorld,collidesWall,hasLOS});assert.equal(npcs.actors.length,3);
for(const a of npcs.actors){assert(a.route.length>=2,a.id+' lacks a walking route');for(const q of a.route){assert(!collidesWall(q.x,q.z,.65,false));}}
await npcs.load(staffLoader,()=>{});
for(const a of npcs.actors){
 assert(a.mixer&&a.actions.Walking_A&&a.actions.Block&&a.actions.Interact);
 assert.equal(a.body.children.length,1);
 assert.notEqual(npcs.speak(a,false),npcs.speak(a,false));
}
npcs.setActive(true);
for(let i=0;i<500;i++)for(const a of npcs.actors){const p=a.body.position;npcs.update(.05,{x:999,z:999},{x:999,z:999},{x:p.x,z:p.z});assert(!collidesWall(p.x,p.z,.65,false),a.id+' collision');}
const npc=npcs.actors[0],p=npc.body.position;assert.equal(npcs.interaction({x:p.x,z:p.z},{x:999,z:999}).type,'npc');assert.equal(npcs.interaction({x:p.x,z:p.z},{x:p.x,z:p.z}),null);npcs.setActive(false);
console.log('PASS 3 NPC routes, collision, interaction and danger response');
assert.equal(campaignStations.size,24);
for(const [id,q] of campaignStations){const bounds=new THREE.Box3().setFromObject(q.root);assert(Math.abs(bounds.min.y)<1e-5,id+" floating");assert(!collidesWall(q.approach.x,q.approach.z,.5,false),id+" approach blocked");assert(hasLOS(q.approach.x,q.approach.z,q.x,q.z),id+" approach sight blocked");}
assert.equal(roomDoors.length,26);assert.equal(missionItems.length,4);assert.equal(hideSpots.length,25);
let meshes=0,inst=0;scene.traverse(o=>{if(o.isMesh){meshes++;assert(o.matrixWorld.elements.every(Number.isFinite));if(o.isInstancedMesh){inst+=o.count;o.computeBoundingSphere();assert(Number.isFinite(o.boundingSphere.radius));}}});
for(const d of roomDoors){
 for(const angle of [0,.33,.8,Math.PI/2]){
  setDoorAngle(d,angle);scene.updateMatrixWorld(true);
  for(const leaf of d.leaves){
   const m=leaf.hinge.children[0];
   const center=m.getWorldPosition(new THREE.Vector3());
   assert(doorLeafHits(d,center.x,center.z,.05),'actual rendered leaf center did not match collision');
  }
 }
}
// Real player routes, with all doors opened as they can be in gameplay.
// Sample 0.5m lattice and intermediate edges using standing radius.
const spawn=gridToWorld(2,20,{}),visited=new Set(),frontier=[spawn],key=(x,z)=>x+','+z;
visited.add(key(spawn.x,spawn.z));assert(!collidesWall(spawn.x,spawn.z,.5));
for(let i=0;i<frontier.length;i++){
 const a=frontier[i];
 for(const [dx,dz] of [[.5,0],[-.5,0],[0,.5],[0,-.5]]){
   const x=a.x+dx,z=a.z+dz,k=key(x,z);
   if(visited.has(k)||collidesWall(x,z,.5)||collidesWall(a.x+dx*.5,a.z+dz*.5,.5))continue;
   visited.add(k);frontier.push({x,z});
 }
}
let campaign=new Campaign(0),palaceNPCs=npcs;
function getNearestHideSpot(){return null;}
function reachable(t,predicate){
 return frontier.find(p=>Math.hypot(p.x-t.x,p.z-t.z)<2.6&&hasLOS(p.x,p.z,t.x,t.z)&&(!predicate||predicate(p)));
}
for(const t of missionItems){
 const spot=reachable(t,p=>{Object.assign(player,p);return getInteractable()?.obj===t;});
 assert(spot,t.id+' no reachable pickup point');Object.assign(player,spot);
 assert.equal(getInteractable().obj,t);t.collected=true;assert(campaign.finishId(t.id));
 console.log('Reachable objective',t.id,'at',spot.x,spot.z);
}
assert.equal(campaign.task.kind,'hold');assert.equal(campaign.pending[0],'stove');
for(const [id,q] of campaignStations){
 const p=reachable(q);assert(p,id+' unreachable from North Gate');Object.assign(player,p);assert(nearStation(q));
}
const stove=campaignStations.get('stove');Object.assign(player,reachable(stove));
assert.equal(getInteractable().obj,stove);assert(campaign.begin('stove'));
assert(!campaign.hold(7.99,nearStation(stove)));assert(campaign.hold(.01,nearStation(stove)));assert(campaign.complete);
campaign.start(8);
for(const id of ['backup_file','backup_tape']){
 const q=campaignStations.get(id);Object.assign(player,reachable(q));assert.equal(getInteractable().obj,q);assert(campaign.finishId(id));
}
const upload=campaignStations.get('annex_upload');Object.assign(player,reachable(upload));assert.equal(getInteractable().obj,upload);assert(campaign.begin('annex_upload'));assert(campaign.hold(8,nearStation(upload)));assert(campaign.complete);
// Simulate real axis-by-axis enemy motion, including doors opening on request.
enemy={state:'patrol',...gridToWorld(18,20,{})};
Object.assign(player,{x:999,z:999});resetRoomDoors();
const patrol=[...PATROL_POINTS,[12,27]];let navTime=0;
for(const [r,c] of patrol){
 const original=gridToWorld(r,c,{}),goal=enemyNav.target(original.x,original.z);
 assert(!collidesWall(goal.x,goal.z,.45,true,true));
 let distance=Math.hypot(enemy.x-goal.x,enemy.z-goal.z);
 for(let i=0;i<2500&&distance>.78;i++){
   const step=enemyNav.step(enemy.x,enemy.z,goal.x,goal.z,navTime+=50);
   if(!requestEnemyDoor(step.x,step.z)){
     const d=Math.hypot(step.x-enemy.x,step.z-enemy.z),travel=Math.min(.1375,d),dx=(step.x-enemy.x)*travel/(d||1),dz=(step.z-enemy.z)*travel/(d||1);
     if(!collidesWall(enemy.x+dx,enemy.z+dz,.45,true)){enemy.x+=dx;enemy.z+=dz;}
     else{if(!collidesWall(enemy.x+dx,enemy.z,.45,true))enemy.x+=dx;if(!collidesWall(enemy.x,enemy.z+dz,.45,true))enemy.z+=dz;}
   }
   updateRoomDoors(.05);distance=Math.hypot(enemy.x-goal.x,enemy.z-goal.z);
 }
 if(distance>=.79)console.log('STUCK',enemy,goal,enemyNav.step(enemy.x,enemy.z,goal.x,goal.z,navTime+=50),collidesWall(enemy.x,enemy.z,.51,true,true),roomDoors.filter(d=>Math.hypot(d.x-enemy.x,d.z-enemy.z)<4).map(d=>[d.room,d.x,d.z,d.angle,d.target]));
 assert(distance<.79,'Dostman cannot reach patrol/record point '+r+','+c+' distance '+distance+' at '+enemy.x+','+enemy.z);
}
assert.equal(getRoomByCell(worldToGrid(enemy.x,enemy.z,{}).r,worldToGrid(enemy.x,enemy.z,{}).c).id,'press');
assert(Math.hypot(enemy.x-campaignStations.get('press_recorder').x,enemy.z-campaignStations.get('press_recorder').z)<15);
assert(hasLOS(enemy.x,enemy.z,campaignStations.get('press_recorder').x,campaignStations.get('press_recorder').z));
for(const d of roomDoors)setDoorAngle(d,Math.PI/2);
console.log('PASS 15 solid furniture footprints; 4 pickup prompts, 24 station routes, 8s chai, chapter 9 backup/transmission, all 20 patrol points and chapter 6 recorder approach');
for(const t of missionItems){const item=new THREE.Box3().setFromObject(t.mesh),support=new THREE.Box3().setFromObject(t.support);assert(Math.abs(item.min.y-support.max.y-.001)<1e-5);}
for(let i=0;i<CCTV_FEEDS.length;i++){
 selectCCTV(i);scene.updateMatrixWorld(true);cctvCamera.updateMatrixWorld(true);
 const [name,r,c,tr,tc]=CCTV_FEEDS[i],o=cctvCamera.position,dir=new THREE.Vector3();
 cctvCamera.getWorldDirection(dir);
 const ray=new THREE.Raycaster(o,dir,.08,18);
 const intersections=ray.intersectObjects(scene.children,true).filter(v=>v.distance>.17);
 console.log('CCTV',i+1,name,'first hit',intersections[0]?.distance.toFixed(2)||'none');
 assert(cctvCamera.matrixWorld.elements.every(Number.isFinite),name);
 assert(intersections[0]===undefined||intersections[0].distance>1.8,name+' camera blocked: '+intersections[0]?.distance);
}
for(const [r,c] of CCTV_CONSOLES){Object.assign(player,gridToWorld(r,c,{}));assert(canUseCCTV());assert(!collidesWall(player.x,player.z,.5,false));}
console.log('PASS actual Three.js r'+THREE.REVISION+' scene: '+meshes+' meshes, '+inst+' instanced parts, 26 doors, 25 hiding spots, 4 grounded items and 24 new stations; rendered leaf transforms match collision at four animation angles.');
`
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
globalThis.ProgressEvent??=class{};
const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
env.staffLoader={loadAsync(path){
 const b=fs.readFileSync(require('path').join(__dirname,'..',path));
 return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
}};
await vm.runInContext('(async()=>{'+code+'})()',env);
})().catch(e=>{console.error(e);process.exit(1)});
