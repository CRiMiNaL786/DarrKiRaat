const fs=require('fs'),assert=require('assert'),vm=require('vm');
const path=require('path'); const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');

function region(a,b){return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));}
let meshCount=0,instanceCount=0,lights=0;
class Vec {constructor(){this.x=0;this.y=0;this.z=0;}set(x,y,z){assert([x,y,z].every(Number.isFinite));Object.assign(this,{x,y,z});return this;}}
class Obj {constructor(){this.position=new Vec();this.rotation=new Vec();this.scale=new Vec();this.matrix={};this.instanceMatrix={};this.instanceColor={};this.color=new Color();}add(...objs){}updateMatrix(){}setMatrixAt(i,m){}setColorAt(i,c){}computeBoundingSphere(){}}
class Color{constructor(v=0xffffff){this.v=v;}setHex(v){assert(Number.isFinite(v));this.v=v;return this;}multiplyScalar(){return this;}getHex(){return this.v;}}
class Inst extends Obj {constructor(g,m,count){super();assert(count>0);instanceCount+=count;}}
const ctx=new Proxy({}, {get(t,k){if(k==='measureText')return ()=>({width:10});if(k==='createLinearGradient'||k==='createRadialGradient')return ()=>({addColorStop(){}});return typeof t[k]==='undefined'?()=>{}:t[k];},set(t,k,v){t[k]=v;return true;}});
const document={createElement(){return {getContext(){return ctx}}}};
const scene={add(...objs){meshCount+=objs.length;}};
const THREE=new Proxy({Object3D:Obj,InstancedMesh:Inst,Color,SRGBColorSpace:'s',PointLight:class extends Obj{constructor(){super();lights++;}}},{get(t,k){return t[k]||class extends Obj{constructor(...args){super();}};}});
const env={console,THREE,document,scene,assert};
vm.createContext(env);
const code=region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    const hideSpots =','    let exitGate =')+
region('    function makeCupboardTex()', '    function makePosterTex(')+
region('    function registerTableHideSpot(', '    function createExitGate(')+
region('    function makePosterTex(', '    function makeBookshelfTex(')+
region('    const palaceObstacles =','    function buildInstancedMansion()')+
`
const makeHorrorWallTex=()=>null;
dressPalace();
const oldObstacles = new Set([...palaceObstacles.values()].flat());
buildCupboards();
const newObstacles=[...new Set([...palaceObstacles.values()].flat())].filter(x=>!oldObstacles.has(x));
for(const a of newObstacles)for(const b of oldObstacles){assert(!(a.x0<b.x1 && a.x1>b.x0 && a.z0<b.z1 && a.z1>b.z0),'cupboard overlaps existing obstacle '+JSON.stringify(a));}

buildRoomDoors();
for(const d of roomDoors){d.target=Math.PI/2;setDoorAngle(d,d.target);}
sanitizeHideSpots();
for(const k of Object.keys(palaceTheme))palaceFloorTexture(k);
const clear=[];
let edges=0;
for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
  if(isWall(r,c))continue;
  const w=gridToWorld(r,c,{});
  assert(!collidesWall(w.x,w.z,.5,false),'center blocked '+r+','+c);
  for(const [dr,dc] of [[1,0],[0,1]])if(!isWall(r+dr,c+dc)){
    for(let n=0;n<=20;n++){
      assert(!collidesWall(w.x+dc*TILE*n/20,w.z+dr*TILE*n/20,.5,false),'edge blocked '+r+','+c+' dir='+dr+','+dc+' sample='+n);
    } edges++;
  }
  clear.push([r,c]);
}
// All remaining walkable tiles must be connected, including both safe rooms.
const visited=new Set(),queue=[[29,20]];
for(let i=0;i<queue.length;i++){
  const [r,c]=queue[i],key=r*COLS+c;if(visited.has(key)||isWall(r,c))continue;
  visited.add(key);
  for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]])if(!isWall(r+dr,c+dc)&&!visited.has((r+dr)*COLS+c+dc))queue.push([r+dr,c+dc]);
}
assert.equal(visited.size,clear.length,'map has disconnected areas');
assert.equal(roomDoors.length,26);
assert.equal(new Set(roomDoors.map(d=>d.room)).size,18);
for(let r=10;r<=31;r++)if(![13,19,25].includes(r)){
  assert(!isWall(r,20));
  for(const c of [18,19,21,22])assert(isWall(r,c),'corridor too wide');
}
// Every transition between a named room and the corridors has a proper doorway.
for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
  if(isWall(r,c))continue;
  for(const [dr,dc] of [[1,0],[0,1]]){
    const rr=r+dr,cc=c+dc;if(isWall(rr,cc))continue;
    const a=getRoomByCell(r,c).id,b=getRoomByCell(rr,cc).id;
    if(a===b)continue;
    const q=gridToWorld(r,c,{}),x=q.x+dc*TILE*.5,z=q.z+dr*TILE*.5;
    assert(roomDoors.some(d=>Math.abs(d.x-x)<.001&&Math.abs(d.z-z)<.001),'missing entrance '+a+' '+b+' '+r+','+c);
  }
}
assert.equal(hideSpots.filter(x=>x.kind==='cupboard').length,8);
assert(hideSpots.filter(x=>x.kind==='table').length>=6);
for(const spot of hideSpots){
  assert(spot.exits.length>0);
  for(const e of spot.exits){
    assert(!collidesWall(e.x,e.z,.5,false),'blocked exit');
    // Verify each usable exit can actually be reached from a nearby navigation
    // center, not merely that the single exit point is collision-free.
    const g=worldToGrid(e.x,e.z,{});
    let reachable=false;
    for(let r=g.r-1;r<=g.r+1;r++)for(let c=g.c-1;c<=g.c+1;c++){
      if(isWall(r,c))continue;
      const q=gridToWorld(r,c,{});const d=Math.hypot(q.x-e.x,q.z-e.z);
      if(d>6)continue;
      let clear=true;
      for(let i=0;i<=30;i++){
        if(collidesWall(q.x+(e.x-q.x)*i/30,q.z+(e.z-q.z)*i/30,.5,false)){clear=false;break;}
      }
      if(clear)reachable=true;
    }
    assert(reachable,'unreachable furniture exit: '+JSON.stringify(spot));
  }
  console.log(spot.kind,spot.room,spot.exits.length,'usable exit(s)');
}
const roomStats={};for(const [r,c] of clear){const id=getRoomByCell(r,c).id;roomStats[id]=(roomStats[id]||0)+1;}
// The geometry pass must not change the route graph, obstacles or light pool.
assert.equal(clear.length,990,'walkable centers changed');
assert.equal(edges,1601,'navigation edges changed');
assert.equal(palaceObstacles.size,339,'furniture obstacle cells changed');
assert(palaceFixtures.length>=133&&palaceFixtures.length<=140,'unexpected gallery fixture count');
console.log('walkable centers',clear.length,'unobstructed centerline edges',edges,'room count',Object.keys(roomStats).length,'fixture count',palaceFixtures.length,'furniture collision cells',palaceObstacles.size);
`;
vm.runInContext(code,env);
assert(instanceCount<=15000,'decorative instance budget exceeded');
assert.equal(lights,2,'reused palace light pool changed');
console.log('mock scene objects:',meshCount,'instanced geometry parts:',instanceCount,'additional point lights:',lights);
