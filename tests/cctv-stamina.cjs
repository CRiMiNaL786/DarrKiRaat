const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
const region=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i!==-1&&j>i,a);return src.slice(i,j)};
const context={console,assert};
vm.createContext(context);
vm.runInContext(region('    const TILE =','    // 2D Grid BFS Pathfinding')+
region('    function canUseCCTV(', '    function clearMovement(')+
region('    const RUN_RECOVER=35;', '    function updateRunUI()')+
`
const player={x:0,z:0,isHidden:false};
for(const [name,r,c,tr,tc] of CCTV_FEEDS){
 assert(!isWall(r,c)&&!isWall(tr,tc),name);
 assert(!isSafeCell(r,c)&&!isSafeCell(tr,tc),name);
 const q=gridToWorld(r,c,{}),t=gridToWorld(tr,tc,{});
 assert(hasLOS(q.x,q.z,t.x,t.z),name+' line of sight');
}
assert.equal(CCTV_FEEDS.length,23);
assert(!canUseCCTV());
for(const [r,c] of CCTV_CONSOLES){
 Object.assign(player,gridToWorld(r,c,{}));assert(canUseCCTV());
 player.isHidden=true;assert(!canUseCCTV());player.isHidden=false;
}
const p={stamina:100,sprinting:false,exhausted:false,releasedRun:true};
let count=0;
for(let i=0;i<260;i++){const run=canSprint(p,true,true);if(run)count++;settleStamina(p,.05,18,run);}
assert.equal(count,84);
assert(p.exhausted&&!p.sprinting&&p.stamina===100,'held run never pulses above zero');
assert(!canSprint(p,false,true));assert(canSprint(p,true,true),'release after 35% permits fresh run');
p.stamina=0;p.exhausted=true;p.releasedRun=false;
assert(!canSprint(p,false,true));
for(let i=0;i<28;i++){assert(!canSprint(p,true,true));settleStamina(p,.05,18,false);}
assert(p.stamina<35);
for(let i=0;i<15;i++){const run=canSprint(p,false,true);assert(!run);settleStamina(p,.05,18,false);}
assert(p.stamina>35);assert(canSprint(p,true,true));
assert(!canSprint(p,true,false),'holding run while stationary never drains stamina');
console.log('PASS 23 CCTV positions & sight lines; console access restricted to Security and Control Annex; no stamina oscillation while held, recovery threshold and reactivation verified.');
`,context);
