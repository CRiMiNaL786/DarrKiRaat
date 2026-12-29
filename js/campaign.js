// Original 10-chapter connected campaign. Each stage is explicitly gated.
const group=(kind,ids,text)=>({kind,ids,text});
const timed=(id,seconds,text,verb,noise=15)=>({kind:'hold',ids:[id],seconds,text,verb,noise});
export const CHAPTERS=[
 {title:'Chai Pe Charcha',difficulty:'Easy',brief:'Get the tea ingredients and Press Tape, then brew chai at the canteen stove. The north gate stays locked.',done:'Chai tayyar! Mummy: Chai banane gaya tha ya investigation karne?',stages:[group('original',['chai_patti','doodh','adrak','tape'],'Collect 4 items'),timed('stove',8,'Make chai in the Canteen','BREW CHAI',17)]},
 {title:'Breaking News',difficulty:'Easy',brief:'Photograph the two confidential files in the Archive and Private Office. Upload the pictures at the Control Annex.',done:'Editor: Files received! But someone just switched off the power…',stages:[group('photo',['archive_file','office_file'],'Photograph confidential files'),timed('annex_upload',15,'Upload evidence at Control Annex','UPLOAD',12)]},
 {title:'Andhera Mahal',difficulty:'Medium',brief:'The lights and CCTV are down. Find three fuses, then repair the generator. Keep your torch ready.',done:'Power restored! The cameras are back online.',blackout:true,stages:[group('collect',['fuse_storage','fuse_workshop','fuse_library'],'Find 3 generator fuses'),timed('generator_panel',7,'Restore the generator','REPAIR',21)]},
 {title:'Chori Ka Chakkar',difficulty:'Medium',brief:'Find the office key and unlock the evidence case in the Guest Lounge. Mitraman is checking his office.',done:'Got the case. Keep the studio updated.',stages:[group('collect',['office_key'],'Retrieve the private office key'),timed('lounge_case',4,'Unlock the Guest Lounge evidence case','UNLOCK',11)]},
 {title:'Operation Jasoos',difficulty:'Medium',brief:'Watch a live CCTV feed until you have a confirmed sighting. Then get a close-up SNAP of Mitraman.',done:'Editor: Perfect shot! Now we need an actual interview.',stages:[{kind:'observe',ids:[],seconds:1.6,text:'Spot Mitraman on CCTV'},{kind:'snap',ids:[],text:'Get a successful SNAP of Mitraman'}]},
 {title:'Ek Aakhri Sawaal',difficulty:'Hard',brief:'Collect the microphone, tripod and camera battery. Set up a recorder in the Press Hall, then move away and let it record for 15 seconds once Mitraman arrives.',done:'The interview is recorded. The network just went down!',stages:[group('collect',['microphone','tripod','cam_battery'],'Collect recording equipment'),timed('press_recorder',4,'Set up the Press Hall recorder','SET UP',14),{kind:'record',ids:['press_recorder'],seconds:15,text:'Record Mitraman in the Press Hall'}]},
 {title:'Network Gaya!',difficulty:'Hard',brief:'The phone has no signal. Retrieve the cable and radio power cell, then repair the radio in the Control Annex.',done:'Network restored. Mummy tried calling you!',offline:true,stages:[group('collect',['radio_cable','radio_cell'],'Find radio parts'),timed('radio_panel',9,'Repair the Control Annex radio','RECONNECT',16)]},
 {title:'Mummy Ka Phone',difficulty:'Medium',brief:'The phone battery is nearly empty. Find the charger in the Royal Bedroom and charge it at the Guest Lounge socket. Call Mummy.',done:'Mummy: Beta, please come home safely. Editor: One last report!',lowPhone:true,stages:[group('collect',['charger'],'Find the phone charger'),timed('lounge_charge',8,'Charge the phone','CHARGE',7),{kind:'call',ids:[],text:'Open phone and call Mummy'}]},
 {title:'Saboot Mitao',difficulty:'Hard',brief:'You have 150 seconds to secure the interview tape and duplicate records, then send them from the Control Annex before they disappear.',done:'Evidence secured. Now leave the mahal!',limit:150,stages:[group('collect',['backup_tape','backup_file'],'Recover both evidence copies'),timed('annex_upload',8,'Transmit the copies','TRANSMIT',16)]},
 {title:'Bhaag Amaan Bhaag',difficulty:'Extreme',brief:'Find the north gate key in the Generator Room, unlock the gate, and escape. Mitraman is on high alert.',done:'EXCLUSIVE REPORT SECURED. Amaan escaped!',stages:[group('collect',['gate_key'],'Find the North Gate key'),{kind:'escape',ids:[],text:'Escape through the North Gate'}]}
];
export const STATIONS={
 stove:['canteen',17,12,'Tea stove','stove'],
 archive_file:['archive',27,26,'Archive records','file'],
 office_file:['office',3,28,'Confidential report','file'],
 annex_upload:['annex',37,28,'Upload terminal','terminal'],
 fuse_storage:['storage',25,3,'Fuse • storage','fuse'],
 fuse_workshop:['workshop',28,38,'Fuse • workshop','fuse'],
 fuse_library:['library',12,13,'Fuse • library','fuse'],
 generator_panel:['generator',37,8,'Generator panel','panel'],
 office_key:['office',4,25,'Office key','key'],
 lounge_case:['lounge',28,13,'Evidence case','case'],
 microphone:['theater',4,36,'Microphone','mic'],
 tripod:['storage',28,3,'Tripod','tripod'],
 cam_battery:['courtyard',20,37,'Camera battery','cell'],
 press_recorder:['press',12,27,'Press recorder','recorder'],
 radio_cable:['workshop',26,37,'Radio cable','cable'],
 radio_cell:['security',37,18,'Radio power cell','cell'],
 radio_panel:['annex',38,29,'Radio panel','panel'],
 charger:['bedroom',3,14,'Phone charger','charger'],
 lounge_charge:['lounge',26,13,'Charging socket','charger'],
 backup_tape:['press',13,28,'Interview tape','tape'],
 backup_file:['print',18,27,'Duplicate records','file'],
 gate_key:['generator',37,3,'North Gate key','key'],
 bell:['canteen',20,13,'Counter bell','bell'],
 radio_decoy:['lounge',29,14,'Desk radio','recorder']
};
export const MODES=Object.freeze({
 easy:Object.freeze({label:'Easy',chase:4.8,finalChase:5.15,vision:.76,hearing:.72,search:.65,stun:7,charges:4,recharge:7,regen:1.28,drain:.85,battery:.7,repair:6,limit:180,minimap:true,clues:true}),
 hard:Object.freeze({label:'Hard',chase:5.65,finalChase:6,vision:1,hearing:1,search:1,stun:5,charges:3,recharge:9,regen:1,drain:1,battery:1,repair:9,limit:150,minimap:true,clues:true}),
 nightmare:Object.freeze({label:'Nightmare',chase:6.15,finalChase:6.45,vision:1.18,hearing:1.35,search:1.45,stun:3,charges:2,recharge:12,regen:.78,drain:1.15,battery:1.6,repair:11,limit:125,minimap:false,clues:false})
});
export const normalizeMode=mode=>Object.hasOwn(MODES,mode)?mode:'hard';
export const SAVE_KEY='mkr-campaign-v3';
const modeKey=mode=>mode==='hard'?SAVE_KEY:SAVE_KEY+'-'+mode;
export function loadCheckpoint(storage,mode='hard'){
 try{
  const x=JSON.parse(storage?.getItem(modeKey(normalizeMode(mode)))||'null');
  if(x&&Number.isInteger(x.unlocked)&&x.unlocked>=0&&x.unlocked<CHAPTERS.length){
   const index=Number.isInteger(x.index)&&x.index>=0&&x.index<=x.unlocked?x.index:x.unlocked;
   return {index,unlocked:x.unlocked,finished:!!x.finished};
  }
 }catch{}
 return {index:0,unlocked:0,finished:false};
}
export function saveCheckpoint(storage,state,mode='hard'){
 try{if(!storage)return false;storage.setItem(modeKey(normalizeMode(mode)),JSON.stringify(state));return true;}catch{return false;}
}
export class Campaign{
 constructor(index=0,mode='hard'){this.mode=normalizeMode(mode);this.start(index);}
 setMode(mode){this.mode=normalizeMode(mode);return this;}
 get profile(){return MODES[this.mode];}
 start(index){this.index=Math.max(0,Math.min(CHAPTERS.length-1,Math.trunc(index)||0));this.step=0;this.doneIds=new Set();this.action=null;this.observed=0;this.recorded=0;this.elapsed=0;this.complete=false;this.failed=false;this.cooldown=0;return this;}
 get chapter(){
  const chapter=CHAPTERS[this.index];
  if(this.index===6)return {...chapter,stages:chapter.stages.map(t=>t.ids.includes('radio_panel')?{...t,seconds:this.profile.repair}:t)};
  if(this.index===8)return {...chapter,limit:this.profile.limit,brief:chapter.brief.replace('150 seconds',this.profile.limit+' seconds')};
  return chapter;
 }
 get task(){return this.complete||this.failed?null:this.chapter.stages[this.step];}
 get pending(){return this.task?.ids.filter(id=>!this.doneIds.has(id))||[];}
 get remainingTime(){return this.chapter.limit?Math.max(0,this.chapter.limit-this.elapsed):null;}
 get blackout(){return !!this.chapter.blackout&&!this.complete;}
 get offline(){return !!this.chapter.offline&&!this.complete;}
 get lowPhone(){return !!this.chapter.lowPhone&&this.step<2&&!this.complete;}
 advance(){if(!this.task)return false;this.action=null;this.observed=0;this.recorded=0;this.doneIds.clear();this.step++;if(this.step>=this.chapter.stages.length)this.complete=true;return true;}
 finishId(id){if(!this.task?.ids.includes(id)||this.doneIds.has(id))return false;this.doneIds.add(id);if(!this.pending.length)this.advance();return true;}
 begin(id){if(this.task?.kind!=='hold'||!this.pending.includes(id)||this.action)return false;this.action={id,time:0,total:this.task.seconds};return true;}
 cancel(){if(!this.action)return false;this.action=null;return true;}
 hold(dt,near){if(!this.action)return false;if(!near){this.cancel();return false;}this.action.time+=dt;if(this.action.time+1e-6>=this.action.total){this.finishId(this.action.id);return true;}return false;}
 event(kind,dt=0){
  if(this.task?.kind!==kind)return false;
  if(kind==='observe'){this.observed+=Math.max(0,dt);if(this.observed+1e-6<this.task.seconds)return false;}
  if(kind==='record'){this.recorded+=Math.max(0,dt);if(this.recorded+1e-6<this.task.seconds)return false;}
  return this.advance();
 }
 tick(dt){if(!this.task)return;this.elapsed+=dt;this.cooldown=Math.max(0,this.cooldown-dt);if(this.chapter.limit&&this.elapsed>=this.chapter.limit){this.failed=true;this.action=null;}}
}
