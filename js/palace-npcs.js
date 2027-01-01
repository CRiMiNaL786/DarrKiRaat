import * as THREE from 'three';
const cast=[
 ['canteen','Noor','Rogue',1.72, ['Chai meri, risk tumhara. Adrak library mein hai.','Doodh aur patti yahin milenge. Phir kettle pe aana.','Raat ki shift mein meri chai bhi thandi reh jaati hai.']],
 ['archive','Iqbal','Mage',1.96, ['Is mahal mein har raaz ki do copies hain.','Press tape chahiye? Print room dekho.','Maine bhi uski tasveer li thi. Pose dene laga!']],
 ['workshop','Bheema','Barbarian',1.84, ['Maine hi woh cameras lagaaye the. Security mein dekho.','Daudoge toh woh sun lega. Aaram se.','Torch band kar do, battery khud charge ho jayegi.']]
];
export class PalaceNPCs {
 constructor({scene,roomBounds,gridToWorld,collidesWall,hasLOS}){
  this.actors=[];this.clear=(x,z)=>!collidesWall(x,z,.45,false);this.hasLOS=hasLOS;this.root=new THREE.Group();scene.add(this.root);this.root.name='Raaz Mahal staff';this.root.visible=false;
  for(const [id,name,model,height,lines] of cast){
   const [,r1,c1,r2,c2]=roomBounds.find(b=>b[0]===id)||[];const candidates=[];
   for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){const p=gridToWorld(r,c,{});if(this.clear(p.x,p.z))candidates.push(p);}
   const safeLine=(a,b)=>{const steps=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/.25);for(let i=0;i<=steps;i++){const t=i/Math.max(1,steps);if(!this.clear(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t))return false;}return true;};
   let route=null,best=0;
   for(const p of candidates)for(const q of candidates){const d=Math.hypot(p.x-q.x,p.z-q.z);if(d>best&&d<10&&safeLine(p,q)){route=[p,q];best=d;}}
   if(!route&&candidates.length)route=[candidates[0]];if(!route)continue;
   const body=new THREE.Group();body.position.set(route[0].x,0,route[0].z);this.root.add(body);
   this.actors.push({id,name,model,height,lines,body,route,index:route.length>1?1:0,wait:1,talk:0,turn:0});
  }
 }
 async load(loader,register){
  for(const a of this.actors){
   try{
    const {scene,animations}=await loader.loadAsync('./models/staff/'+a.model+'.glb');
    const mixer=new THREE.AnimationMixer(scene);
    const actions=Object.fromEntries(animations.map(c=>[c.name,mixer.clipAction(c)]));
    actions.Idle.play();mixer.update(0);scene.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(scene,true),scale=a.height/(box.max.y-box.min.y);
    scene.scale.multiplyScalar(scale);scene.position.y-=box.min.y*scale;
    register(scene);a.body.add(scene);
    Object.assign(a,{mixer,actions,current:actions.Idle});
   }catch(error){console.warn('Staff unavailable',a.name,error);}
  }
 }
 speak(a,blackout){
  a.talk=2.5;a.wait=3;
  return a.name+' · '+(blackout?'Bijli gayi! Torch sambhaal ke.':a.lines[a.turn++%a.lines.length]);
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
   a.talk=Math.max(0,a.talk-dt);
   if(!a.mixer)continue;
   const face=threatened?enemy:a.talk?player:null;
   if(face)a.body.rotation.y=Math.atan2(face.x-p.x,face.z-p.z);
   const action=a.actions[threatened?'Block':a.talk?'Interact':moving?'Walking_A':'Idle'];
   if(action!==a.current){
    a.current.fadeOut(.18);action.reset().fadeIn(.18).play();a.current=action;
   }
   a.mixer.update(dt);
  }
 }
 interaction(player,enemy){
  const a=this.actors.find(a=>{const p=a.body.position;return a.mixer&&Math.hypot(p.x-player.x,p.z-player.z)<2.1&&Math.hypot(p.x-enemy.x,p.z-enemy.z)>7&&this.hasLOS(p.x,p.z,player.x,player.z);});
  return a?{type:'npc',label:'[E] Talk to '+a.name,btnLabel:'💬 TALK',obj:a}:null;
 }
}
