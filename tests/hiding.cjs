const fs=require('fs'),path=require('path'),assert=require('assert'),vm=require('vm');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
function region(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j);}
function el(){return {style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},textContent:'',removeAttribute(k){if(k==='data-kind')delete this.dataset.kind;}};}
const env={assert,console,el};
vm.createContext(env);
const code=region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    const hideSpots =','    let exitGate =')+
region('    function addPalaceObstacle(', '    function updatePalaceLights(')+
region('    function registerTableHideSpot(', '    function buildCupboards(')+
region('    function sanitizeHideSpots(', '    function createExitGate(')+
region('    function canUseCCTV(', '    function clearMovement(')+
region('    function toggleFlashlight()', '    function handleUseAction()')+
region('    function handleUseAction()', '    function triggerCapture()')+
region('    function doorLocal(', '    function buildInstancedMansion()')+
region('    const RUN_RECOVER=35;', '    function updateEnemy(dt, now)')+
`
const palaceObstacles=new Map(),missionItems=[],exitGate=null;
let gameState='playing',cctvActive=false;
function campaignInteraction(){return null;}
const profile={charges:3,recharge:9,battery:1,drain:1,regen:1};
const player={x:0,z:0,y:1.65,yaw:0,pitch:0,stamina:75,battery:80,flashCharges:3,
flashRechargeTimer:0,flashlightOn:true,isHidden:false,hiddenSpot:null,hiddenExit:null,
inSafeRoom:false,currentRoomId:'central',cameraMode:'3p',bobTime:0,stepTimer:0};
const enemy={state:'patrol',x:200,z:200,sawPlayerHide:false};
const torchSpot={intensity:95},torchCore={intensity:14},toasts=[];
const sound={playClick(){},playCreak(){},playSafeChime(){},playPickupChime(){}};
const elHiddenBadge=el(),elHideOverlay=el(),elRoomName=el(),elRoomDesc=el(),elSafeBanner=el(),elSafeVignette=el(),elStaminaBar=el(),elStaminaLabel=el();
const camPos={x:0,y:0,z:0,set(x,y,z){Object.assign(this,{x,y,z})}};
const camera={position:camPos,up:{set(){}},rotation:{set(){}}},amaanChar={root:{visible:true}};
const _tmpG1={};const keys={};let joyX=0,joyY=0,touchRunning=false;
function updateTorchUI(){}function updateFlashPipsUI(){}function showToast(s){toasts.push(s)}
function triggerPhoneEvent(){}function updateMissionUI(){}
const center=gridToWorld(18.5,11.5,{});
addPalaceObstacle(center.x,center.z,1.86,1.48);
registerTableHideSpot(center.x,center.z,'canteen',1.86);
const table=hideSpots[0],left=table.exits[0],right=table.exits[1];
sanitizeHideSpots();assert.equal(table.exits.length,2);
assert(collidesWall(center.x,center.z,.5,false),'table must block standing player');
assert(collidesWall(center.x,center.z,.45,true),'table must block enemy');
assert(!canApproachHideExit(right,left.x,left.z),'cannot reach through tabletop');
Object.assign(player,{x:left.x,z:left.z});
assert.equal(getInteractable().type,'hide');
assert.equal(getInteractable().obj.spot.kind,'table');
handleUseAction();assert(player.isHidden);assert.equal(player.hiddenSpot,table);
assert(!player.flashlightOn);assert.equal(torchSpot.intensity,0);assert.equal(elHideOverlay.dataset.kind,'table');
assert.equal(getInteractable().type,'exit_hide');
toggleFlashlight();assert(!player.flashlightOn);assert.equal(torchCore.intensity,0);
const oldX=player.x,oldZ=player.z;keys.KeyW=true;touchRunning=true;
updatePlayer(.04,100);assert.equal(camPos.y,.48);assert.equal(player.x,oldX);assert.equal(player.z,oldZ);assert(!amaanChar.root.visible);
handleUseAction();assert(!player.isHidden);assert.equal(player.x,left.x);assert.equal(player.z,left.z);assert(!collidesWall(player.x,player.z,.5,false));assert(!player.hiddenSpot);
assert.equal(elHideOverlay.style.opacity,'0');assert(!elHideOverlay.dataset.kind);
Object.assign(player,{x:right.x,z:right.z,flashlightOn:true});
enemy.state='chase';enemy.x=player.x+1;enemy.z=player.z;
handleUseAction();assert(!player.isHidden);assert(player.flashlightOn);assert(toasts.at(-1).includes('Break sight'));
// A stunned Mitraman may not prevent hiding.
enemy.state='posing';handleUseAction();assert(player.isHidden);assert.equal(player.hiddenExit,right);
handleUseAction();assert(!player.isHidden);assert.equal(player.x,right.x);
// A separate wall cupboard uses the same state machine and higher camera.
const q=gridToWorld(2,10,{});
const w={kind:'cupboard',room:'bedroom',x:q.x-1.46,z:q.z,viewY:1.515,exits:[{x:q.x-.36,z:q.z,yaw:-Math.PI/2}]};
hideSpots.push(w);addPalaceObstacle(w.x,w.z,.9,1.75);sanitizeHideSpots();
Object.assign(player,{x:w.exits[0].x,z:w.exits[0].z,flashlightOn:true});
enemy.state='patrol';enemy.x=200;enemy.z=200;
assert.equal(getInteractable().obj.spot,w);handleUseAction();assert(player.isHidden);assert.equal(player.hiddenSpot,w);assert.equal(elHideOverlay.dataset.kind,'cupboard');
player.yaw=w.exits[0].yaw+2;player.pitch=1;
updatePlayer(.04,100);assert.equal(camPos.y,1.515);assert(Math.abs(player.yaw-w.exits[0].yaw)<=.621);assert(player.pitch<=.28);
handleUseAction();assert(!player.isHidden);assert(!collidesWall(player.x,player.z,.5,false));
console.log('PASS table entry/exit from either side, solid collision, no through-furniture prompt, blocked pursuit, stun hiding, torch lock, immobile hidden player, low table camera, cupboard peek and safe exit');
`;
vm.runInContext(code,env);
