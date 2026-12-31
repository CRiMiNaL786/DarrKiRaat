// Door geometry, sight, interaction, motion, enemy route and safe-door behavior.
const fs=require('fs'),path=require('path'),assert=require('assert'),vm=require('vm');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
function region(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j);}
const env={assert,console};vm.createContext(env);
const code=region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    // 2D Grid BFS Pathfinding','    // =========================================================================\n    // 5.')+
region('    function doorLocal(', '    function makeDoorTexture(')+
region('    function setDoorAngle(', '    function drawDoorMarkers(')+
region('    function addPalaceObstacle(', '    function updatePalaceLights(')+
region('    function canUseCCTV(', '    function clearMovement(')+
region('    function getInteractable(', '    function triggerCapture(')+
region('    const PATROL_POINTS =','    const SUBTITLES_PATROL =')+
`
let palaceObstacles=new Map(),player={},enemy={},gameState='playing',missionItems=[],exitGate=null,cctvActive=false;
const toasts=[];const sound={playCreak(){}};function showToast(s){toasts.push(s)}
function getNearestHideSpot(){return null;}
function campaignInteraction(){return null;}
for(const [room,r,c,dr,dc] of DOOR_LAYOUT){
  const q=gridToWorld(r,c,{}),yaw=Math.atan2(dc,dr),cs=Math.cos(yaw),sn=Math.sin(yaw);
  const d={room,x:q.x+dc*TILE*.5,z:q.z+dr*TILE*.5,yaw,cs,sn,angle:0,target:0,
    leaves:[-1,1].map(side=>({side,hinge:{rotation:{y:0}}}))};
  roomDoors.push(d);assert(!isWall(r,c)&&!isWall(r+dr,c+dc));
  for(const side of [-1,1]){
    const u=side*1.6,x=d.x+cs*u,z=d.z-sn*u;
    addPalaceObstacle(x,z,Math.abs(cs)*.8+Math.abs(sn)*.45,Math.abs(sn)*.8+Math.abs(cs)*.45);
  }
}
const move=(d,normal,lateral=0)=>({x:d.x+d.sn*normal+d.cs*lateral,z:d.z+d.cs*normal-d.sn*lateral});
const far={x:400,z:400};
for(const d of roomDoors){
  const a=move(d,-2),b=move(d,2),center=move(d,0);
  resetRoomDoors();
  assert(collidesWall(center.x,center.z,.5),d.room+' closed door must block player');
  assert(collidesWall(center.x,center.z,.45,true),d.room+' closed door must block enemy');
  assert(!hasLOS(a.x,a.z,b.x,b.z),d.room+' closed line of sight');
  assert(collidesWall(move(d,0,1.60).x,move(d,0,1.60).z,.5),d.room+' jamb collision');
  Object.assign(enemy,far);
  for(const side of [-1,1]){
    resetRoomDoors();Object.assign(player,move(d,side*2));player.yaw=Math.atan2(player.x-d.x,player.z-d.z);
    assert.equal(getInteractable().type,'room_door',d.room+' approach side '+side);
    assert.equal(getInteractable().obj,d);
    handleUseAction();assert.equal(d.target,Math.PI/2);
    for(let i=0;i<30;i++)updateRoomDoors(.04);
    assert(Math.abs(d.angle-Math.PI/2)<1e-6);
    assert(Math.abs(d.leaves[0].hinge.rotation.y-Math.PI/2)<1e-6);
    assert(Math.abs(d.leaves[1].hinge.rotation.y+Math.PI/2)<1e-6);
    assert(!collidesWall(center.x,center.z,.5,false),d.room+' open threshold');
    assert(hasLOS(a.x,a.z,b.x,b.z),d.room+' open sight');
    for(let t=-2;t<=2;t+=.1){
      const p=move(d,t);assert(!collidesWall(p.x,p.z,.5,false),d.room+' walk through at '+t);
    }
    // Closing is refused while a character stands inside the swing zone.
    Object.assign(player,move(d,0));
    handleUseAction();assert.equal(d.target,Math.PI/2);
    Object.assign(player,move(d,side*2));
    handleUseAction();assert.equal(d.target,0);
    for(let i=0;i<30;i++)updateRoomDoors(.04);
    assert(d.angle<1e-6);
  }
  // Mitraman should open normal doors, wait for a clear passage, but never
  // open either safe-room door. Simulate approach from both directions.
  Object.assign(player,far);enemy.state='chase';
  for(const side of [-1,1]){
    resetRoomDoors();Object.assign(enemy,move(d,side*1.7));
    const goal=move(d,-side*2);
    const wait=requestEnemyDoor(goal.x,goal.z);
    if(d.room.startsWith('safe'))assert(!wait&&d.target===0,'enemy opened safe door');
    else {
      assert(wait&&d.target===Math.PI/2,'enemy failed to request door');
      for(let i=0;i<30;i++)updateRoomDoors(.04);
      assert(d.angle>1.55&&!requestEnemyDoor(goal.x,goal.z),'AI stuck opening door');
      assert(!collidesWall(center.x,center.z,.45,true),'enemy open threshold blocked');
    }
  }
}
resetRoomDoors();
// Doors don't make patrol points unreachable: enemy path planning treats normal
// doors as traversable edges and refuses safe-room cells.
for(let i=0;i<PATROL_POINTS.length;i++){
  let [r,c]=PATROL_POINTS[i];const [tr,tc]=PATROL_POINTS[(i+1)%PATROL_POINTS.length];
  assert(!isWall(r,c)&&!isSafeCell(r,c));
  for(let n=0;n<ROWS*COLS&&(r!==tr||c!==tc);n++){
    const step=getNextStepBFS(r,c,tr,tc);assert(step,'patrol unreachable');
    assert(!isSafeCell(step.r,step.c));r=step.r;c=step.c;
  }
  assert.equal(r,tr);assert.equal(c,tc);
}
console.log('PASS 26 doors: both sides open/close, solid leaves/jambs, sight blocking, safe closing, animated hinges, enemy waits/opens, safe doors excluded, all patrol points reachable.');
`;
vm.runInContext(code,env);
