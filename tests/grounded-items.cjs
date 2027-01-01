const fs=require('fs'),path=require('path'),assert=require('assert'),vm=require('vm');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
function region(a,b){let i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j);}
class V{constructor(x=0,y=0,z=0){Object.assign(this,{x,y,z})}set(x,y,z){Object.assign(this,{x,y,z});return this}}
class O{constructor(){this.position=new V();this.scale=new V(1,1,1);this.rotation=new V();this.children=[];this.parent=null;this.visible=true}add(...o){o.forEach(x=>{x.parent=this;this.children.push(x)});return this}updateWorldMatrix(){}updateMatrixWorld(){}clone(){let x=new this.constructor(this.geometry,this.material);x.position.set(this.position.x,this.position.y,this.position.z);x.rotation.set(this.rotation.x,this.rotation.y,this.rotation.z);x.scale.set(this.scale.x,this.scale.y,this.scale.z);return x}}
class Mesh extends O{constructor(geometry,material){super();this.geometry=geometry;this.material=material;}}
class Geo{constructor(w,h,d){this.w=w;this.h=h;this.d=d;}}
class Box extends Geo{constructor(w,h,d){super(w,h,d)}}
class Cylinder extends Geo{constructor(a,b,h){let w=Math.max(a,b)*2;super(w,h,w)}}
class Sphere extends Geo{constructor(a){super(a*2,a*2,a*2)}}
class Torus extends Geo{constructor(a,b){super((a+b)*2,(a+b)*2,b*2)}}
class Plane extends Geo{constructor(w,h){super(w,h,0)}}
class Circle extends Geo{constructor(a){super(a*2,a*2,0)}}
class Mat{constructor(options){this.options=options;this.kind='phong'}}
class Basic extends Mat{constructor(options){super(options);this.kind='basic'}}
function transform(x,y,z,o){
 x*=o.scale.x;y*=o.scale.y;z*=o.scale.z;
 let c=Math.cos(o.rotation.x),s=Math.sin(o.rotation.x);[y,z]=[c*y-s*z,s*y+c*z];
 c=Math.cos(o.rotation.y);s=Math.sin(o.rotation.y);[x,z]=[c*x+s*z,-s*x+c*z];
 c=Math.cos(o.rotation.z);s=Math.sin(o.rotation.z);[x,y]=[c*x-s*y,s*x+c*y];
 x+=o.position.x;y+=o.position.y;z+=o.position.z;
 return o.parent?transform(x,y,z,o.parent):[x,y,z];
}
class Box3{
 constructor(){this.min=new V(Infinity,Infinity,Infinity);this.max=new V(-Infinity,-Infinity,-Infinity)}
 setFromObject(o){
   this.min.set(Infinity,Infinity,Infinity);this.max.set(-Infinity,-Infinity,-Infinity);
   const visit=n=>{
     if(n.geometry){
       const {w,h,d}=n.geometry;
       for(const a of [-w/2,w/2])for(const b of [-h/2,h/2])for(const c of [-d/2,d/2]){
         const [x,y,z]=transform(a,b,c,n);
         this.min.set(Math.min(x,this.min.x),Math.min(y,this.min.y),Math.min(z,this.min.z));
         this.max.set(Math.max(x,this.max.x),Math.max(y,this.max.y),Math.max(z,this.max.z));
       }
     }
     n.children.forEach(visit);
   };visit(o);return this;
 }
 getCenter(v){return v.set((this.min.x+this.max.x)/2,(this.min.y+this.max.y)/2,(this.min.z+this.max.z)/2)}
}
const context={fillRect(){},fillText(){}};const THREE={Group:O,Mesh,BoxGeometry:Box,CylinderGeometry:Cylinder,SphereGeometry:Sphere,TorusGeometry:Torus,PlaneGeometry:Plane,CircleGeometry:Circle,MeshPhongMaterial:Mat,MeshStandardMaterial:Mat,MeshBasicMaterial:Basic,Box3,Vector3:V,Vector2:V,CanvasTexture:class{constructor(c){this.canvas=c}}};
const scene=new O();
const env={console,assert,THREE,scene,prefs:{graphics:'low'},document:{createElement(){return{getContext(){return context}}}}};
vm.createContext(env);
const code=region('    const TILE =','    function isWall(')+
region('    const palacePBRMaps=','    function palaceFloorTexture(')+
region('    function buildDetailedRooms()','    function makeProductLabel(')+
region('    function makeProductLabel(','    function registerTableHideSpot(')+
`
const missionItems=[],pressGearWheels=[];
const obstacles=[];function addPalaceObstacle(x,z,w,d){obstacles.push({x,z,w,d});}
function isWall(r,c){return MAP[r][c]==='1';}
let recLedMesh,clockPendulum;
const makePlaqueTex=()=>null,makePosterTex=()=>null,makeBookshelfTex=()=>null,makeNewspaperBundleTex=()=>null;

buildDetailedRooms();
assert.equal(missionItems.length,4);assert.equal(obstacles.length,15);
const expected={chai_patti:'canteen',doodh:'canteen',tape:'print',adrak:'library'};
for(const item of missionItems){
 const b=new THREE.Box3().setFromObject(item.mesh),s=new THREE.Box3().setFromObject(item.support);
 assert(Math.abs(b.min.y-s.max.y-.001)<1e-7,item.id+' floats or intersects support');
 assert(b.min.x>=s.min.x+.034&&b.max.x<=s.max.x-.034&&b.min.z>=s.min.z+.034&&b.max.z<=s.max.z-.034,item.id+' overhangs support');
 const g=worldToGrid(item.x,item.z,{});
 assert.equal(getRoomByCell(g.r,g.c).id,expected[item.id]);
 assert(item.mesh.children.every(m=>m.material.kind==='phong'),item.id+' contains unlit or marker geometry');
 assert(Math.abs(item.x-item.mesh.position.x)<1e-9&&Math.abs(item.z-item.mesh.position.z)<1e-9);
 console.log(item.id,'resting at surface height',s.max.y.toFixed(3),'in',expected[item.id]);
}
`;
// Additional checks can be performed without executing the browser main loop.
vm.runInContext(code,env);
assert(!src.includes('const beam = new THREE.Mesh'));
assert(!src.includes('t.mesh.position.y = t.baseY +'));
assert(!src.includes('elFloatTag'));
console.log('PASS all four objectives rest on actual furniture, remain in original rooms, have no glowing cones or hovering animation');
