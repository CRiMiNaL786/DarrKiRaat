import * as THREE from 'three';
const cast=[
 ['canteen','Chai attendant',0x477566,'“The kettle is ready. Just keep your footsteps quiet.”'],
 ['archive','Archivist',0x695677,'“Find the files and keep the corridor doors closed.”'],
 ['workshop','Caretaker',0x77644a,'“If you hear him coming, hide. Don’t try to outrun him forever.”']
];
export class PalaceNPCs {
 constructor({scene,roomBounds,gridToWorld,collidesWall,hasLOS}){
  this.actors=[];this.clear=(x,z)=>!collidesWall(x,z,.45,false);this.hasLOS=hasLOS;this.root=new THREE.Group();scene.add(this.root);this.root.name='Raaz Mahal staff';this.root.visible=false;
  const mat=c=>new THREE.MeshStandardMaterial({color:c,roughness:.88});
  const skin=mat(0xb98665),hair=mat(0x302624),pants=mat(0x282b32),shoe=mat(0x1b1b20),white=mat(0xd7ccbd);
  const sphere=new THREE.SphereGeometry(1,10,8),box=new THREE.BoxGeometry(1,1,1),round=new THREE.CapsuleGeometry(.5,1,4,8);
  const part=(parent,g,m,x,y,z,sx,sy,sz)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.scale.set(sx,sy,sz);parent.add(o);return o;};
  for(const [id,name,color,line] of cast){
   const [,r1,c1,r2,c2]=roomBounds.find(b=>b[0]===id)||[];const candidates=[];
   for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){const p=gridToWorld(r,c,{});if(this.clear(p.x,p.z))candidates.push(p);}
   const safeLine=(a,b)=>{const steps=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.25);for(let i=0;i<=steps;i++){const t=i/Math.max(1,steps);if(!this.clear(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false;}return true;};
   let route=null,best=0;
   for(const p of candidates)for(const q of candidates){const d=Math.hypot(p.x-q.x,p.z-q.z);if(d>best&&d<10&&safeLine(p,q)){route=[p,q];best=d;}}
   if(!route&&candidates.length)route=[candidates[0]];if(!route)continue;
   const body=new THREE.Group(),shirt=mat(color);body.position.set(route[0].x,0,route[0].z);this.root.add(body);
   part(body,round,shirt,0,1.15,0,.42,.36,.25);part(body,sphere,skin,0,1.65,0,.175,.215,.17);part(body,sphere,hair,0,1.77,-.025,.18,.13,.17);
   part(body,box,white,0,1.37,.13,.14,.12,.03);part(body,sphere,skin,0,1.64,.17,.035,.042,.042);
   for(const side of [-1,1]){part(body,sphere,hair,side*.065,1.69,.15,.021,.018,.014);part(body,sphere,skin,side*.17,1.64,0,.038,.053,.031);}
   const legs=[],arms=[];
   for(const side of [-1,1]){
    const leg=new THREE.Group();leg.position.set(side*.12,.9,0);body.add(leg);legs.push(leg);part(leg,round,pants,0,-.37,0,.19,.39,.18);part(leg,box,shoe,0,-.82,.055,.20,.14,.30);
    const arm=new THREE.Group();arm.position.set(side*.25,1.4,0);body.add(arm);arms.push(arm);part(arm,round,shirt,0,-.15,0,.16,.20,.16);part(arm,round,skin,0,-.41,0,.13,.17,.13);part(arm,sphere,skin,0,-.56,0,.075,.10,.075);
   }
   this.actors.push({id,name,line,body,legs,arms,route,index:route.length>1?1:0,wait:1,phase:0});
  }
 }
 setActive(active){this.root.visible=active;}
 update(dt,player,enemy,view){
  for(const a of this.actors){
   const p=a.body.position,target=a.route[a.index];const near=Math.hypot(p.x-view.x,p.z-view.z)<32;
   a.body.visible=near;if(!near)continue;
   const threatened=Math.hypot(p.x-enemy.x,p.z-enemy.z)<7;
   const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
   let moving=false;a.wait=Math.max(0,a.wait-dt);
   if(!threatened&&a.wait===0&&d>.08&&Math.hypot(p.x-player.x,p.z-player.z)>1.35){
    const step=Math.min(d,dt*.8),x=p.x+dx/d*step,z=p.z+dz/d*step;
    if(this.clear(x,z)){p.x=x;p.z=z;a.body.rotation.y=Math.atan2(dx,dz);moving=true;}else{a.index=(a.index+1)%a.route.length;a.wait=1;}
   }else if(d<=.08&&a.wait===0){a.index=(a.index+1)%a.route.length;a.wait=2.5;}
   a.phase+=dt*5;const swing=moving?Math.sin(a.phase)*.38:0;
   a.legs.forEach((l,i)=>l.rotation.x+=(swing*(i?1:-1)-l.rotation.x)*Math.min(1,dt*10));a.arms.forEach((l,i)=>l.rotation.x+=(-swing*(i?1:-1)-l.rotation.x)*Math.min(1,dt*10));
  }
 }
 interaction(player,enemy){
  const a=this.actors.find(a=>{const p=a.body.position;return Math.hypot(p.x-player.x,p.z-player.z)<2.1&&Math.hypot(p.x-enemy.x,p.z-enemy.z)>7&&this.hasLOS(p.x,p.z,player.x,player.z);});
  return a?{type:'npc',label:'[E] Talk to '+a.name,btnLabel:'💬 TALK',obj:a}:null;
 }
}
