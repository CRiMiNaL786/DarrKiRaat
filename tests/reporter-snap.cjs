// Exercise the actual game-side SNAP queue rather than a second implementation.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
function region(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j);}
const code=region('    let pendingCameraAction=null;','    function updatePlayer(dt, now) {')+
region('    function triggerCameraFlashStun() {','    function performCameraFlashStun() {')+
`
let gameState='playing',cctvActive=false;
const SNAP_LIFT=.30,player={cameraMode:'3p',isHidden:false,flashCharges:3};
let locked=false,shots=0,photo=0,toasts=0;
const amaanChar={reporter:{snap(){if(locked)return false;locked=true;return true;},cancelSnap(){locked=false;}}};
const campaign={task:{kind:'original'}},q={id:'test'};
function campaignInteraction(){return {type:'campaign',obj:q};}
function interactCampaign(obj,ready){assert.equal(obj,q);assert(ready);photo++;}
function performCameraFlashStun(){shots++;player.flashCharges--;}
function showToast(){toasts++;}
triggerCameraFlashStun();triggerCameraFlashStun();assert(pendingCameraAction);assert.equal(shots,0);
tickCameraAction(.13);assert.equal(shots,0);tickCameraAction(.18);assert.equal(shots,1);assert.equal(player.flashCharges,2);
triggerCameraFlashStun();assert(!pendingCameraAction,'no double snap while returning camera');
locked=false;triggerCameraFlashStun();player.isHidden=true;tickCameraAction(.4);assert.equal(shots,1);assert(!pendingCameraAction);
player.isHidden=false;triggerCameraFlashStun();cctvActive=true;tickCameraAction(.4);assert(!pendingCameraAction);assert.equal(shots,1);
cctvActive=false;triggerCameraFlashStun();gameState='paused';tickCameraAction(.4);assert(!pendingCameraAction);assert.equal(shots,1);
gameState='playing';campaign.task={kind:'photo'};triggerCameraFlashStun();tickCameraAction(.31);assert.equal(photo,1);assert.equal(player.flashCharges,2);
locked=false;triggerCameraFlashStun();campaign.task={kind:'hold'};tickCameraAction(.31);assert.equal(photo,1,'stale objective never completed');
player.cameraMode='1p';campaign.task={kind:'original'};triggerCameraFlashStun();assert.equal(shots,2);assert.equal(player.flashCharges,1);
player.flashCharges=0;triggerCameraFlashStun();assert.equal(shots,2);assert.equal(toasts,1);
console.log('PASS third-person timed shutter, original first-person behavior, duplicate suppression, mission-photo progress and no charge consumption, pause/hide/CCTV cancellation, stale mission guard.');
`;
vm.runInNewContext(code,{assert,console});
