// Verify timed HUD visibility without needing a GPU or live browser.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const region=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
function element(){
 const set=new Set(),attrs={};
 return {textContent:'',dataset:{},attrs,offsetWidth:100,
  setAttribute(k,v){attrs[k]=v;},
  classList:{add(...v){v.forEach(x=>set.add(x));},remove(...v){v.forEach(x=>set.delete(x));},
   contains(k){return set.has(k);},toggle(k,v){if(v===undefined)v=!set.has(k);if(v)set.add(k);else set.delete(k);return v;}}
 };
}
const elements={};const document={getElementById(id){return elements[id]??=element();}};
const player={currentRoomId:'central',stamina:100,sprinting:false,exhausted:false,inSafeRoom:false};
const enemy={state:'patrol'},campaign={complete:false,offline:false,lowPhone:false},elSignalStatus={textContent:'CLEAR'};
const phoneState={chats:{mummy:{messages:[],unread:0}},unreadTotal:0,activeChat:'editor'};
let timer=null,clock=1000;
const env={assert,console,document,player,enemy,campaign,elSignalStatus,performance:{now:()=>clock},phoneState,phoneToastTimer:null,gameState:'playing',cctvActive:false,sound:{playWhatsAppPing(){}},updateMsgBadge(){},renderPhoneUI(){},setTimeout(cb,ms){timer={cb,ms};return 1;},clearTimeout(){}};
vm.createContext(env);
vm.runInContext(region('    let hudBriefUntil=','    function updateMissionUI(){')+region('    function pushPhoneMessage(','    function triggerPhoneEvent('),env);
const elt=id=>document.getElementById(id);
assert.equal(env.hudMissionLine({kind:'original'},0,3,4),'01 · Collect 3/4');
assert.equal(env.hudMissionLine({kind:'hold',ids:['stove']},0,0,1),'01 · Brew chai');
assert.equal(env.hudMissionLine({kind:'record'},5,0,0),'06 · Record interview');
env.updateImmersionHUD(clock);assert(elt('hud-left').classList.contains('hud-expanded'));
clock+=4199;env.updateImmersionHUD(clock);assert(elt('hud-left').classList.contains('hud-expanded'));
clock+=2;env.updateImmersionHUD(clock);assert(!elt('hud-left').classList.contains('hud-expanded'));
assert.equal(elt('hud-task').attrs['aria-expanded'],'false');
assert(elt('stamina-meter').classList.contains('stamina-rested'));
enemy.state='chase';player.stamina=62;env.updateImmersionHUD(clock);
assert(elt('hud-signal').classList.contains('hud-threat'));assert(!elt('stamina-meter').classList.contains('stamina-rested'));
player.currentRoomId='print';env.updateImmersionHUD(clock);assert(elt('hud-left').classList.contains('hud-expanded'));
clock+=5000;env.updateImmersionHUD(clock);env.revealHudBrief(clock);assert(elt('hud-left').classList.contains('hud-expanded'));
elt('phone-toast').classList.add('hidden');
env.pushPhoneMessage('mummy','Mummy','Beta, come home.');
assert.equal(phoneState.chats.mummy.messages[0].text,'Beta, come home.');assert.equal(phoneState.unreadTotal,1);
assert(!elt('phone-toast').classList.contains('hidden'));assert.equal(timer.ms,2800);timer.cb();assert(elt('phone-toast').classList.contains('hidden'));
assert.equal(phoneState.chats.mummy.messages.length,1);
for(const id of ['hud-task','hud-brief','hud-signal','minimap-wrap','btn-toggle-minimap','mission-progress','phone-toast','stamina-meter']){
 assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id+' missing/duplicated');
}
console.log('PASS compact objective lines, 4.2s HUD collapse, tap/room reveal, critical threat/stamina, 2.8s messages and retained phone history');
