// Real-time cinematics: reuse the original game actors and animation rigs.
// The exterior is a small, separate set, never part of the navigation map.
import * as THREE from 'three';
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
const mix=(a,b,t)=>a+(b-a)*t;
const pi=Math.PI;

export const INTRO_DURATION=26.6, OUTRO_DURATION=25;
const SHOTS={
 intro:[
  {from:0,to:4.4,key:'arrival',caption:'NORTH GATE · 11:47 PM',speaker:'',line:'',scene:'exterior'},
  {from:4.4,to:9,key:'approach',caption:'',speaker:'EDITOR · INCOMING CALL',line:'Amaan, that’s the North Gate. Get the exclusive report. Stay sharp.',scene:'exterior'},
  {from:9,to:13.5,key:'reply',caption:'',speaker:'AMAAN',line:'Bas ek interview, phir garma garam chai.',scene:'exterior'},
  {from:13.5,to:18.8,key:'enter',caption:'',speaker:'',line:'',scene:'exterior'},
  {from:18.8,to:21.8,key:'door',caption:'',speaker:'AMAAN',line:'Ye darwaza kisne band kiya?',scene:'exterior'},
  {from:21.8,to:INTRO_DURATION,key:'corridor',caption:'MISSION 01 · CHAI PE CHARCHA',speaker:'',line:'The palace is listening.',scene:'interior'}
 ],
 outro:[
  {from:0,to:4.2,key:'escape',caption:'NORTH EXIT · FINAL REPORT SECURED',speaker:'AMAAN',line:'Bas, ab ghar!',scene:'interior'},
  {from:4.2,to:8.5,key:'sprint',caption:'',speaker:'',line:'',scene:'exterior'},
  {from:8.5,to:12.9,key:'call',caption:'',speaker:'MUMMY · INCOMING CALL',line:'Beta, sab theek hai? Jaldi ghar aa, chai thandi ho rahi hai!',scene:'exterior'},
  {from:12.9,to:17.2,key:'report',caption:'',speaker:'EDITOR · LIVE',line:'We got it, Amaan. The exclusive report is on air. You did it!',scene:'exterior'},
  {from:17.2,to:21.2,key:'wave',caption:'',speaker:'DOSTMAN',line:'Dost kahan ho?',scene:'exterior'},
  {from:21.2,to:25,key:'credits',caption:'',speaker:'',line:'',scene:'exterior'}
 ]
};
export function cinematicShot(kind,time){
 const shots=SHOTS[kind]||SHOTS.intro;
 const t=clamp(Number(time)||0,0,shots.at(-1).to);
 const shot=shots.find(s=>t<s.to)||shots.at(-1);
 return {...shot,t,local:t-shot.from,progress:clamp((t-shot.from)/(shot.to-shot.from))};
}

function makeExterior(){
 const scene=new THREE.Scene();
 scene.background=new THREE.Color(0x111b30);
 scene.fog=new THREE.FogExp2(0x111b30,.026);
 const mat=(color,shininess=12)=>new THREE.MeshPhongMaterial({color,shininess,specular:0x28242a});
 const stone=mat(0xa79a80),stoneDark=mat(0x706653),cap=mat(0xc4b390),rust=mat(0x544137),wood=mat(0x503221,20),
  trim=mat(0x2b2625),brass=mat(0xad8b4e,42),iron=mat(0x282b30,40),paver=mat(0x595857),garden=mat(0x233b2e),leaf=mat(0x3b5137),
  red=mat(0x702e36),glass=new THREE.MeshBasicMaterial({color:0x91734d}),darkGlass=new THREE.MeshBasicMaterial({color:0x131d28}),
  lightMat=new THREE.MeshBasicMaterial({color:0xffd189});
 const baseGeo=new THREE.BoxGeometry(1,1,1);
 function box(parent,x,y,z,w,h,d,material=stone){const m=new THREE.Mesh(baseGeo,material);m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m;}
 function cyl(parent,x,y,z,r1,r2,h,material=stone,segments=12){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,segments),material);m.position.set(x,y,z);parent.add(m);return m;}
 function ball(parent,x,y,z,r,material,sx=1,sy=1,sz=1){const m=new THREE.Mesh(new THREE.SphereGeometry(r,10,8),material);m.position.set(x,y,z);m.scale.set(sx,sy,sz);parent.add(m);return m;}
 function arch(parent,x,base,z,w,h,depth,fillMat,borderMat,fill=true){
  // Original Indo-colonial pointed arch geometry, cut from an actual mesh ring.
  const shape=new THREE.Shape(),r=w/2,spring=h-r;
  shape.moveTo(-r,0);shape.lineTo(r,0);shape.lineTo(r,spring);
  shape.quadraticCurveTo(r*.82,spring+r*.60,0,h);shape.quadraticCurveTo(-r*.82,spring+r*.60,-r,spring);shape.closePath();
  if(!fill){
   const inner=new THREE.Path(),ri=r-.20,si=spring;
   inner.moveTo(-ri,.05);inner.lineTo(-ri,si);
   inner.quadraticCurveTo(-ri*.82,si+ri*.60,0,h-.23);inner.quadraticCurveTo(ri*.82,si+ri*.60,ri,si);inner.lineTo(ri,.05);inner.closePath();shape.holes.push(inner);
  }
  const m=new THREE.Mesh(new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:12}),fill?fillMat:borderMat);m.position.set(x,base,z);parent.add(m);return m;
 }
 function lantern(x,y,z,addLight=true){
  box(scene,x,y+.20,z,.16,.12,.16,iron);box(scene,x,y,z,.18,.30,.18,lightMat);box(scene,x,y-.20,z,.25,.08,.25,iron);
  for(const dx of [-.11,.11])for(const dz of [-.11,.11])box(scene,x+dx,y,z+dz,.025,.40,.025,iron);
  if(addLight){const l=new THREE.PointLight(0xffbe77,11,12,1.45);l.position.set(x,y,z+.13);scene.add(l);}
 }
 // Night sky, one moon and a low horizon. Mesh materials are shared.
 const moon=ball(scene,-14,17,-28,1.8,new THREE.MeshBasicMaterial({color:0xe2e6eb}));
 const ambient=new THREE.HemisphereLight(0xa5b8df,0x55453b,1.35);scene.add(ambient);
 const key=new THREE.DirectionalLight(0xb6c7ef,2.0);key.position.set(-7,12,10);scene.add(key);
 const warm=new THREE.DirectionalLight(0xffc187,.75);warm.position.set(5,5,4);scene.add(warm);
 box(scene,0,-.22,3,67,.40,69,mat(0x313c35));box(scene,0,-.065,10.5,7.5,.12,32,paver);
 // Individual pavers: a single instanced mesh avoids hundreds of draw calls.
 const paving=new THREE.InstancedMesh(baseGeo,mat(0x69655f),19*8);
 const tmp=new THREE.Object3D(),colors=[0x887c70,0x756c62,0x8c8173,0x6b625c];
 let idx=0;for(let rz=0;rz<19;rz++)for(let cx=0;cx<8;cx++){tmp.position.set((cx-3.5)*.9,-.015,rz*1.33-1.3);tmp.scale.set(.87,.07,1.28);tmp.updateMatrix();paving.setMatrixAt(idx,tmp.matrix);paving.setColorAt(idx,new THREE.Color(colors[(rz*7+cx*3)%4]));idx++;}
 scene.add(paving);
 // Pavilion and symmetrical stone facade. Entrance is a real open central passage.
 for(const side of [-1,1]){
  box(scene,side*7.7,3.7,-2.5,10.8,7.4,5.2,stone);
  box(scene,side*7.7,.36,.19,10.9,.72,.4,stoneDark);
  box(scene,side*7.7,3.65,.24,10.9,.22,.45,cap);
  box(scene,side*7.7,7.44,.22,11.3,.33,.64,cap);box(scene,side*7.7,7.81,-2.4,11.3,.38,5.55,stoneDark);
  for(const j of [3.8,7.7,11.5]){
   const x=side*j;
   for(const y of [1.06,4.21]){
    arch(scene,x,y,.32,1.44,2.18,.10,y>4?darkGlass:glass,cap,true);
    arch(scene,x,y-.05,.48,1.83,2.51,.21,stoneDark,cap,false);
    box(scene,x,y+.83,.57,.055,1.65,.08,iron);box(scene,x,y+.85,.58,1.39,.07,.08,iron);
    box(scene,x,y-.09,.59,1.87,.15,.35,cap);
   }
  }
  for(const x of [side*2.45,side*5.7,side*9.6,side*13.0]){
   box(scene,x,3.81,.38,.25,7.43,.52,cap);box(scene,x,3.72,.46,.5,.16,.68,cap);
  }
  // Roof parapet and traditional small rooftop chhatri.
  for(let i=0;i<9;i++)box(scene,side*(3.0+i*1.2),8.12,.02,.35,.44,.40,cap);
  const x=side*10.8;cyl(scene,x,8.25,-2.2,1.12,1.23,.27,cap,16);
  for(let j=0;j<6;j++){const a=j*pi/3;cyl(scene,x+Math.cos(a)*.9,8.9,-2.2+Math.sin(a)*.9,.085,.11,1.15,cap);}
  cyl(scene,x,9.55,-2.2,1.20,1.35,.28,cap,16);ball(scene,x,9.71,-2.2,1.08,stoneDark,1,.73,1);cyl(scene,x,10.54,-2.2,.055,.1,.35,brass);
 }
 // Central entrance, cornice, balcony, crest and illuminated doorway.
 box(scene,0,6.46,-.38,4.6,2.9,1.1,stone);
 arch(scene,0,.03,.18,4.52,5.25,.3,stoneDark,cap,false);
 for(const x of [-2.28,2.28]){cyl(scene,x,2.15,.47,.20,.28,4.25,cap,14);box(scene,x,.18,.50,.77,.35,.76,stoneDark);box(scene,x,4.33,.47,.75,.35,.76,cap);}
 box(scene,0,5.56,.55,5.28,.25,.90,cap);box(scene,0,6.16,.48,3.68,.82,.24,trim);
 const plaqueCanvas=document.createElement('canvas');plaqueCanvas.width=840;plaqueCanvas.height=190;
 const g=plaqueCanvas.getContext('2d');g.fillStyle='#211a16';g.fillRect(0,0,840,190);g.strokeStyle='#b28d58';g.lineWidth=12;g.strokeRect(10,10,820,170);g.font='bold 58px Georgia';g.fillStyle='#e8c98c';g.textAlign='center';g.textBaseline='middle';g.fillText('RAAZ MAHAL',420,91);
 const plaque=new THREE.CanvasTexture(plaqueCanvas);plaque.colorSpace=THREE.SRGBColorSpace;
 const sign=new THREE.Mesh(new THREE.PlaneGeometry(3.5,.78),new THREE.MeshBasicMaterial({map:plaque}));sign.position.set(0,6.16,.62);scene.add(sign);
 box(scene,0,7.78,-.70,5.42,.35,3.0,cap);ball(scene,0,8.15,-.70,1.56,stoneDark,1,.64,.82);cyl(scene,0,9.26,-.70,.07,.12,.40,brass);
 lantern(-2.9,2.65,.68);lantern(2.9,2.65,.68);
 // Ground-level foyer, matching the mansion's cream-and-teak palette.
 for(const x of [-2.03,2.03]){
  box(scene,x,2.0,-3.25,.22,4.2,6.5,stone);box(scene,x,.68,-3.25,.25,1.36,6.5,wood);
  box(scene,x,1.4,-3.25,.28,.09,6.5,brass);
  for(let k=1;k<=5;k++)box(scene,x,.68,-k-.3,.28,1.0,.035,trim);
 }
 box(scene,0,4.25,-3.25,4.1,.2,6.5,stoneDark);box(scene,0,.0,-3.0,4.1,.08,6,stoneDark);
 box(scene,0,.052,-3.0,1.85,.025,6,red);for(const x of [-.83,.83])box(scene,x,.069,-3.0,.035,.008,6,brass);
 const foyerLight=new THREE.PointLight(0xffd29a,9,16,1.35);foyerLight.position.set(0,3.35,-2.5);scene.add(foyerLight);
 box(scene,0,3.74,-2.5,.65,.12,.65,lightMat);
 box(scene,0,2,-6.25,4.1,4.2,.25,trim);
 // Wooden threshold leaves open inward on actual hinges.
 const doors=[];for(const side of [-1,1]){
  const pivot=new THREE.Group();pivot.position.set(side*1.87,0,.06);scene.add(pivot);doors.push({pivot,side});
  const cx=-side*.92;
  for(let j=0;j<8;j++){const xx=-side*(.10+j*.23);box(pivot,xx,1.73,0,.055,3.40,.075,iron);}
  for(const y of [.12,.48,1.25,2.84,3.39])box(pivot,cx,y,0,1.80,.10,.13,iron);
  for(const off of [-.86,.86])box(pivot,cx+off,1.72,0,.10,3.44,.16,iron);
  cyl(pivot,cx-side*.66,1.45,.20,.075,.075,.09,brass);
 }
 // Perimeter garden walls and wrought-iron gate (clear center when opened).
 const gates=[];for(const side of [-1,1]){
  const x=side*3.25,z=9.2;
  box(scene,x,1.43,z,.75,2.86,.73,stoneDark);box(scene,x,2.91,z,.94,.19,.94,cap);ball(scene,x,3.12,z,.24,brass);lantern(x,2.38,z+.43,false);
  box(scene,side*9.0,.83,z,10.9,1.66,.38,stoneDark);box(scene,side*9.0,1.72,z,11.0,.16,.55,cap);
  const pivot=new THREE.Group();pivot.position.set(side*2.86,0,z);scene.add(pivot);gates.push({pivot,side});
  const cx=-side*1.42;for(const y of [.20,.44,2.24])box(pivot,cx,y,0,2.83,.09,.11,iron);
  for(let j=0;j<10;j++){const xx=-side*(.12+j*.278),h=2.05+Math.sin(j/9*pi)*.30;box(pivot,xx,h*.5+.37,0,.045,h,.045,iron);const fin=cyl(pivot,xx,h+.45,0,0,.065,.19,brass,6);}
  // Low clipped hedges, trees and planted urns; no heavy transparency or shadows.
  for(let i=0;i<5;i++){const zz=2.2+i*4.75,xx=side*(5.02+(i%2)*1.2);cyl(scene,xx,.20,zz,.36,.27,.40,rust);cyl(scene,xx,.45,zz,.40,.40,.11,cap);
   ball(scene,xx,.85,zz,.62,leaf,1,1.22,1);ball(scene,xx+.10,1.48,zz,.44,garden,1,1.18,1);}
  for(let i=0;i<2;i++){const xx=side*(11.5+i*4),zz=13+i*9;cyl(scene,xx,2,zz,.13,.25,4,rust);ball(scene,xx,4.2,zz,2.0,garden,.92,1.25,.92);ball(scene,xx-.8,4.9,zz,1.3,leaf);}
 }
 const shadowGeo=new THREE.CircleGeometry(.44,18),shadowMat=new THREE.MeshBasicMaterial({color:0x201c1b,transparent:true,opacity:.35,depthWrite:false});
 const shadows=[0,1].map(()=>{const m=new THREE.Mesh(shadowGeo,shadowMat);m.rotation.x=-pi/2;m.position.y=.036;scene.add(m);return m;});
 function update(kind,t){
  const intro=kind==='intro',dawn=intro?0:smooth((t-11)/8);
  scene.background.set(0x111b30).lerp(new THREE.Color(0x7a8595),dawn*.7);
  scene.fog.color.copy(scene.background);scene.fog.density=mix(.026,.019,dawn);
  ambient.color.set(0xa5b8df).lerp(new THREE.Color(0xdbddd0),dawn);ambient.intensity=mix(.98,1.65,dawn);
  key.color.set(0xb6c7ef).lerp(new THREE.Color(0xffd3a1),dawn);key.intensity=mix(1.35,2.6,dawn);
  warm.intensity=mix(.55,1.1,dawn);moon.visible=dawn<.7;
  const gateAngle=intro?smooth((t-4.4)/2.8)*1.40:smooth((t-4.2)/.9)*1.40;
  // Gates swing toward the courtyard, well clear of the central actor path.
  gates.forEach(({pivot,side})=>{pivot.rotation.y=-side*gateAngle;});
  const doorAngle=intro?smooth((t-13.5)/2.8)*(1-smooth((t-18.15)/.58))*1.50:1.50;
  doors.forEach(({pivot,side})=>{pivot.rotation.y=-side*doorAngle;});
 }
 return {scene,update,shadow:shadows};
}

function sample(kind,shot,spawn,gate,aspect){
 const u=shot.progress,e=smooth(u),t=shot.t,portrait=aspect<.85;
 const a={x:0,y:0,z:15,yaw:pi,anim:'Idle',visible:true,speed:0};
 const m={x:0,y:0,z:0,yaw:0,anim:'Idle',visible:false,speed:0};
 let cp=[0,2,12],look=[0,1,0],fov=portrait?78:53;
 const moving=(actor,z0,z1,sec,anim='Walk')=>{actor.z=mix(z0,z1,u);actor.yaw=z1<z0?pi:0;actor.anim=anim;actor.speed=Math.abs(z1-z0)/sec;};
 const cam=(pos,target,zoom)=>{cp=pos;look=target;if(zoom)fov=zoom;};
 switch(shot.key){
 case 'arrival':
  moving(a,19.3,14.4,4.4);a.x=-.18;
  cam([mix(-2.0,-1.1,e),mix(5.2,4.0,e),mix(29.0,24.6,e)],[0,portrait?3.6:3.2,2.5],portrait?78:58);break;
 case 'approach':
  moving(a,14.4,5.6,4.6);a.x=-.18;
  cam([1.65,1.85,a.z+3.9],[a.x,1.10,a.z-2],portrait?70:54);break;
 case 'reply':
  a.z=5.6;a.x=-.18;a.yaw=pi-.40;a.anim= u<.05?'LookAround':'Speak';
  cam([mix(-2.65,-2.38,e),1.57,4.25],[a.x,1.22,a.z],portrait?65:43);break;
 case 'enter':
  moving(a,5.6,-2.6,5.3);a.x=-.18;
  cam([.62,1.88,a.z+3.5],[a.x,1.05,a.z-2.0],portrait?73:58);break;
 case 'door':
  a.z=-2.6;a.x=-.18;a.yaw=mix(pi,0,e);a.anim='LookAround';
  cam([-1.12,1.62,-3.95],[.30,1.60,.0],portrait?78:61);break;
 case 'corridor':
  a.x=spawn.x;a.z=mix(spawn.z-2.5,spawn.z,u);a.yaw=0;a.anim='Walk';a.speed=2.5/(shot.to-shot.from);
  cam([spawn.x+.48,1.95,a.z-2.10],[spawn.x,1.05,a.z+3],portrait?73:63);break;
 case 'escape':
  a.x=gate.x;a.z=mix(gate.z+4.1,gate.z-0.7,e);a.yaw=pi;a.anim='Run';a.speed=2.8;
  cam([gate.x+.45,1.75,Math.max(gate.z+2.7,a.z+2.45)],[gate.x,1.1,a.z-1.3],portrait?74:61);break;
 case 'sprint':
  moving(a,.8,13.2,4.3,'Run');a.x=.12;
  m.visible=true;m.z=mix(-2.3,2.0,u);m.yaw=0;m.anim='Run';m.speed=1.1;
  cam([mix(-1.65,-1.35,e),1.7,a.z+3.4],[a.x,1.12,a.z-.7],portrait?75:56);break;
 case 'call':
  a.z=13.2;a.x=.12;a.yaw=.35;a.anim='Recover';
  m.visible=true;m.z=2;m.yaw=0;m.anim='Idle';
  cam([mix(2.35,2.0,e),1.50,15.35],[a.x,1.15,a.z],portrait?64:43);break;
 case 'report':
  moving(a,13.2,19.4,4.3);a.x=.12;
  m.visible=true;m.z=2;m.anim='LookAround';
  cam([-2.45,1.95,a.z+3],[a.x,1.20,a.z],portrait?72:54);break;
 case 'wave':
  a.visible=false;m.visible=true;m.z=2;m.yaw=0;m.anim=u<.25?'Speak':'PoseWave';
  cam([mix(2.35,1.95,e),1.85,5.65],[0,1.30,2.0],portrait?64:43);break;
 case 'credits':
  a.visible=false;m.visible=true;m.z=2;m.anim='Idle';
  cam([mix(2.1,5.2,e),mix(2.8,6.8,e),mix(8.5,22,e)],[0,4.7,.0],portrait?84:55);break;
 }
 return {a,m,cp,look,fov};
}

export class CinematicDirector{
 constructor({scene:interior,actor,enemy,sound,voiceEngine,renderer,spawn,gate}){
  this.interior=interior;this.actor=actor;this.enemy=enemy;this.sound=sound;this.voiceEngine=voiceEngine;this.renderer=renderer;
  this.spawn=spawn;this.gate=gate;this.outside=null;this.camera=new THREE.PerspectiveCamera(65,1,.07,80);
  this.interiorLight=new THREE.PointLight(0xffe5c4,16,19,1.45);this.active=false;this.lastShot='';this.time=0;
  this.refs={panel:document.getElementById('screen-cinematic'),chapter:document.getElementById('cine-chapter'),caption:document.getElementById('cine-caption'),speaker:document.getElementById('cine-speaker'),line:document.getElementById('cine-line'),sub:document.getElementById('cine-subtitles'),bar:document.getElementById('cine-progress'),fade:document.getElementById('cine-fade'),credits:document.getElementById('cine-credits')};
 }
 prepare(){if(!this.outside)this.outside=makeExterior();return this;}
 start(kind,onDone){
  if(this.active)return false;
  this.prepare();
  this.active=true;this.kind=kind;this.onDone=onDone;this.time=0;this.lastShot='';this.lastStep=-10;this.stageScene=null;this.gateCues=new Set();
  this.savedGatePosition=this.gate.door?.position.clone();
  this.saved=[this.actor.root,this.enemy.root].map(root=>({root,parent:root.parent,position:root.position.clone(),rotation:root.rotation.clone(),visible:root.visible}));
  this.refs.chapter.textContent=kind==='intro'?'THE ARRIVAL':'THE ESCAPE';this.refs.credits.classList.add('hidden');
  this.refs.panel.classList.remove('hidden');this.refs.fade.style.opacity='1';this.refs.bar.style.width='0%';
  this.actor.reporter?.reset();if(this.actor.animator)this.actor.animator.oneShot=0;if(this.enemy.animator)this.enemy.animator.oneShot=0;
  this.voiceEngine.stop();return true;
 }
 placeActor(who,s,dt,now,isEnemy){
  const root=who.root;root.position.set(s.x,s.y,s.z);root.rotation.set(0,s.yaw,0);root.visible=s.visible;
  if(!s.visible)return;
  if(!isEnemy&&who.reporter){
   who.reporter.tick(dt,s.anim,s.speed||0,{torch:false,expression:s.anim==='Run'?'fear':s.anim==='Speak'?'speaking':s.anim==='LookAround'?'suspicious':undefined,look:s.anim==='LookAround'?Math.sin(now*.003)*.22:0,speech:Math.max(this.voiceEngine.mouthAmount(now,'Amaan'),s.anim==='Speak'?.20+Math.sin(now*.012)*.15:0)});
  }else if(who.useGLB&&who.animator&&who.animator.actions.size){
   who.animator.update(dt,s.anim,s.speed>0?clamp(s.speed/(s.anim==='Run'?4.9:2.4),.65,1.55):1,{speed:s.speed||0,expression:s.anim==='Run'?(isEnemy?'pursuit':'fear'):undefined});
   who.animator.updateFace(dt,Math.max(this.voiceEngine.mouthAmount(now,isEnemy?'Dostman':'Amaan'),s.anim==='Speak'?.20+Math.sin(now*.012)*.15:0));
  } else if(!isEnemy){
   who.updateAnim(dt,s.speed>0,s.anim==='Run',now,s.speed);
   if(who.parts&&s.anim==='LookAround')who.parts.headGroup.rotation.y=Math.sin(now*.003)*.35;
  } else {
   const walk=s.speed>0?Math.sin(now*.012)*.58:0;
   who.legL.rotation.x=walk;who.legR.rotation.x=-walk;
   who.armL.sh.rotation.x=-walk*.8;who.armR.sh.rotation.x=s.anim==='PoseWave'?-2.0+Math.sin(now*.012)*.35:walk*.8;
   who.body.rotation.x=s.anim==='Run'?.12:0;
  }
 }
 draw(dt,now,aspect){
  if(!this.active)return false;
  this.time+=Math.max(0,Math.min(.35,dt));
  dt=Math.min(.10,Math.max(0,dt));
  const end=this.kind==='intro'?INTRO_DURATION:OUTRO_DURATION;
  // Cues fire once on crossing the corresponding animation event; skipping stops the sound.
  const cues=this.kind==='intro'?[[4.4,'open'],[13.5,'open'],[18.15,'close']]:[[0,'open'],[4.2,'open']];
  for(const [at,kind] of cues)if(this.time>=at&&!this.gateCues.has(at)){this.gateCues.add(at);if(this.sound.playGate)this.sound.playGate(kind);else this.sound.playCreak();}
  const shot=cinematicShot(this.kind,this.time),params=sample(this.kind,shot,this.spawn,this.gate,aspect);
  const exterior=shot.scene==='exterior',stage=exterior?this.outside.scene:this.interior;
  if(stage!==this.stageScene){stage.add(this.actor.root);stage.add(this.enemy.root);if(exterior)this.interiorLight.removeFromParent();else stage.add(this.interiorLight);this.stageScene=stage;}
  if(shot.key==='escape'&&this.gate.door&&this.savedGatePosition){this.gate.door.position.y=this.savedGatePosition.y+smooth(shot.local/1.0)*3.85;}
  if(exterior){this.outside.update(this.kind,this.time);[params.a,params.m].forEach((s,i)=>{s.y=s.z<0?.075:.024;const sh=this.outside.shadow[i];sh.visible=s.visible;sh.position.set(s.x,s.y+.008,s.z);});}
  if(this.lastShot!==shot.key){
   this.lastShot=shot.key;this.refs.caption.textContent=shot.caption;this.refs.caption.classList.toggle('hidden',!shot.caption);
   this.refs.speaker.textContent=shot.speaker;this.refs.line.textContent=shot.line;this.refs.sub.classList.toggle('hidden',!shot.line);
   this.refs.credits.classList.toggle('hidden',shot.key!=='credits');
   if(['approach','call','report'].includes(shot.key))this.sound.playWhatsAppPing();
   if(shot.key==='door')this.voiceEngine.play('amaan_gate',0);
   if(shot.key==='corridor')this.voiceEngine.play('intro_shlok',10);
   if(shot.key==='wave')this.voiceEngine.play('patrol2',6);
   if(shot.key==='report')this.sound.playPickupChime();
   if(shot.key==='reply'){this.voiceEngine.play('amaan_reply',0);this.sound.playClick?.();if(!this.actor.reporter&&this.actor.animator?.find('Flash'))this.actor.animator.trigger('Flash');}
  }
  this.placeActor(this.actor,params.a,dt,now,false);this.placeActor(this.enemy,params.m,dt,now,true);
  if(params.a.speed>0&&this.time-this.lastStep>(params.a.anim==='Run'?.28:.48)){
   this.lastStep=this.time;this.sound.playFootstep(params.a.anim==='Run',params.a.anim==='Run'?.30:.17,'player','central',0);
  }
  this.camera.aspect=aspect;this.camera.fov=params.fov;this.camera.updateProjectionMatrix();this.camera.position.set(...params.cp);this.camera.lookAt(...params.look);
  this.interiorLight.position.copy(this.camera.position);
  // Brief dissolves at the exterior/interior cut and final fade; no fast flashes.
  const fade=Math.max(1-smooth(this.time/.65),smooth((this.time-(end-.62))/.62),
   this.kind==='intro'?Math.max(0,1-Math.abs(this.time-21.8)/.30):Math.max(0,1-Math.abs(this.time-4.2)/.30));
  this.refs.fade.style.opacity=String(fade);this.refs.bar.style.width=(this.time/end*100).toFixed(2)+'%';
  this.renderer.render(stage,this.camera);
  if(this.time>=end)this.finish();
  return true;
 }
 finish(){
  if(!this.active)return;
  this.active=false;this.interiorLight.removeFromParent();
  if(this.gate.door&&this.savedGatePosition)this.gate.door.position.copy(this.savedGatePosition);
  for(const s of this.saved){s.parent?.add(s.root);s.root.position.copy(s.position);s.root.rotation.copy(s.rotation);s.root.visible=s.visible;}
  for(const who of [this.actor,this.enemy])if(who.animator){who.animator.oneShot=0;who.animator.play('Idle',false,true);}
  this.actor.reporter?.reset();if(this.actor.parts)this.actor.parts.headGroup.rotation.y=0;
  this.sound.stopGate?.();this.voiceEngine.stop();this.refs.panel.classList.add('hidden');this.refs.credits.classList.add('hidden');this.refs.fade.style.opacity='0';
  const cb=this.onDone;this.onDone=null;cb?.();
 }
}
