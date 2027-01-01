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
const env={THREE,scene,assert,console,document,partitionStaticScene,PalaceNPCs};
const stationSrc=fs.readFileSync(require('path').join(__dirname,'../js/campaign.js'),'utf8');const stationCode=stationSrc.slice(stationSrc.indexOf('export const STATIONS='),stationSrc.indexOf('export const MODES')).replace('export const','const');
vm.createContext(env);
const code=stationCode+'\nconst campaignStations=new Map();\n'+region('    function stationPlacement(', '    function activeCampaignTargets(')+region('    function makeHorrorWallTex()','    // 4. 41x41')+
region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    const player =','    // DOM Cache')+
region('    function buildCCTV(){','    // RAAZ MAHAL — palace restoration pass.')+
region('    const palaceObstacles =','    // 9. SCULPTED')+
`
let recLedMesh=null,clockPendulum=null;const pressGearWheels=[];const camera=new THREE.PerspectiveCamera(72,1,.1,56);let cctvCamera,cctvIndex=0;const sound={playClick(){}};
buildInstancedMansion();buildDetailedRooms();dressPalace();buildCupboards();buildRoomDoors();buildCCTV();sanitizeHideSpots();

scene.updateMatrixWorld(true);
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
buildCampaignStations();scene.updateMatrixWorld(true);const npcs=new PalaceNPCs({scene,roomBounds:ROOM_BOUNDS,gridToWorld,collidesWall,hasLOS});assert.equal(npcs.actors.length,3);
for(const a of npcs.actors){assert(a.route.length>=2,a.id+' lacks a walking route');for(const q of a.route){assert(!collidesWall(q.x,q.z,.45,false));}}
await npcs.load(staffLoader,()=>{});
for(const a of npcs.actors){
 assert(a.mixer&&a.actions.Walking_A&&a.actions.Block&&a.actions.Interact);
 assert.equal(a.body.children.length,1);
 assert.notEqual(npcs.speak(a,false),npcs.speak(a,false));
}
npcs.setActive(true);
for(let i=0;i<500;i++)for(const a of npcs.actors){const p=a.body.position;npcs.update(.05,{x:999,z:999},{x:999,z:999},{x:p.x,z:p.z});assert(!collidesWall(p.x,p.z,.45,false),a.id+' collision');}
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
