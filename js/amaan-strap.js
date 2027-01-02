import * as THREE from 'three';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z), Q=()=>new THREE.Quaternion();
const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1);
const clamp=THREE.MathUtils.clamp,mix=THREE.MathUtils.lerp;
const smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
/** Cloth-like double-sided woven webbing; no expensive physics or new textures. */
function ribbon(root,width,segments,color,edge){
 const shape=new THREE.BufferGeometry();
 const arr=new Float32Array((segments+1)*4*3);
 const colors=new Float32Array((segments+1)*4*3);
 const col=new THREE.Color(color),e=new THREE.Color(edge);
 const ix=[];
 for(let i=0;i<=segments;i++){
  for(let j=0;j<4;j++){const c=j===0||j===3?e:col;colors.set([c.r,c.g,c.b],(i*4+j)*3);}
  if(i<segments)for(let j=0;j<3;j++){let a=i*4+j,b=a+4;ix.push(a,b,a+1,a+1,b,b+1);}
 }
 shape.setIndex(ix);shape.setAttribute('position',new THREE.BufferAttribute(arr,3).setUsage(THREE.DynamicDrawUsage));shape.setAttribute('color',new THREE.BufferAttribute(colors,3));
 const mesh=new THREE.Mesh(shape,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.94,metalness:0}));
 mesh.name='Woven camera neck strap';mesh.frustumCulled=false;root.add(mesh);
 const offsets=[-.5,-.39,.39,.5];
 function set(points,normal=Z){
  const c=new THREE.CatmullRomCurve3(points,false,'centripetal');
  for(let i=0;i<=segments;i++){
   let t=i/segments,mid=c.getPoint(t),tan=c.getTangent(t),w=tan.clone().cross(normal).normalize();
   if(w.lengthSq()<1e-5)w=X.clone();
   for(let j=0;j<4;j++){
    let v=mid.clone().addScaledVector(w,width*offsets[j]);arr.set([v.x,v.y,v.z],(i*4+j)*3);
   }
  }
  shape.attributes.position.needsUpdate=true;shape.computeVertexNormals();
 }
 return {mesh,set};
}
export function installNeckCarry(root,pose,equipment,stats){
 const camera=equipment.camera.g,hand=pose['hand.R'],chest=pose.chest;
 // A grip anchor retains the fitted transform used for V3's eye-level pose.
 const gripMount=new THREE.Object3D();gripMount.name='Right-hand camera grip socket';
 gripMount.position.copy(camera.position);gripMount.quaternion.copy(camera.quaternion);gripMount.scale.copy(camera.scale);hand.add(gripMount);
 root.attach(camera);
 const hangPos=V(),hangQ=Q(),hangScale=camera.scale.clone(),heldPos=V(),heldQ=Q();
 const emptyWrist=V(),swing=V(),vel=V();
 let roll=0,rollV=0,prevSpeed=0,held=0,reach=0,pickup=V();
 const left=ribbon(root,.023,12,0x20242b,0x747071),right=ribbon(root,.023,12,0x20242b,0x747071),back=ribbon(root,.026,12,0x20242b,0x747071);
 function chestPoint(x,y,z){return root.worldToLocal(chest.localToWorld(V(x,y,z)));}
 function reset(){swing.set(0,0,0);vel.set(0,0,0);roll=0;rollV=0;prevSpeed=0;held=0;reach=0;}
 function prepare(dt,move,reachAmount,lift){
  dt=clamp(dt,.001,.08);reach=reachAmount;
  const speed=move.speed,phase=move.phase,run=move.run,weight=move.weight;
  // Damped pendulum driven by stride, speed changes and direction changes.
  let accel=clamp((speed-prevSpeed)/Math.max(dt,.001),-8,8);prevSpeed=speed;
  let drive=V(.011*Math.sin(2*Math.PI*phase)*weight*(1+run)+clamp(-move.turnRate*.005,-.022,.022),
     .006*(1-Math.cos(4*Math.PI*phase))*weight*(1+run),.015*Math.sin(4*Math.PI*phase)*weight*(.6+run)-.003*accel);
  for(let i=0,n=Math.max(1,Math.ceil(dt/.012));i<n;i++){
   const h=dt/n;vel.addScaledVector(drive.clone().sub(swing).multiplyScalar(96).addScaledVector(vel,-13),h);swing.addScaledVector(vel,h);
  }
  swing.x=clamp(swing.x,-.038,.038);swing.y=clamp(swing.y,-.018,.035);swing.z=clamp(swing.z,-.008,.043);
  let rollGoal=-swing.x*3.5;rollV+=(rollGoal-roll)*dt*65-rollV*dt*10;roll+=rollV*dt;
  const cQ=root.getWorldQuaternion(Q()).invert().multiply(chest.getWorldQuaternion(Q()));
  // Lens faces outward and the camera rests at the upper abdomen, clear of shirt.
  hangPos.copy(chestPoint(.048+swing.x,-.14+swing.y,.169+swing.z));
  hangQ.copy(cQ).multiply(Q().setFromEuler(new THREE.Euler(-.045+swing.z*2,0,roll)));
  held=smooth(.79,1,reach);
  // Right-side grip location: camera origin corresponds to the right grip.
  pickup.copy(hangPos).add(V(.032,-.045,.006).applyQuaternion(hangQ));
  return {pickup:pickup.clone(),reach,held};
 }
 function refine(){
  // When the grasp reaches its endpoint, correct the wrist target by the
  // position error of the actual grip socket. No teleport or wrist twisting.
  gripMount.getWorldPosition(heldPos);root.worldToLocal(heldPos);
  return pickup.clone().add(hangPos.clone().sub(heldPos).multiplyScalar(.85));
 }
 function finish(lift){
  root.updateWorldMatrix(true,true);
  root.worldToLocal(gripMount.getWorldPosition(heldPos));heldQ.copy(root.getWorldQuaternion(Q()).invert().multiply(gripMount.getWorldQuaternion(Q())));
  camera.position.copy(hangPos).lerp(heldPos,held);camera.quaternion.copy(hangQ).slerp(heldQ,held);camera.scale.copy(hangScale);
  camera.updateWorldMatrix(false,true);stats.setGrip(held);
  const anchors=equipment.camera.lugs.map(lug=>root.worldToLocal(lug.getWorldPosition(V())));
  const shoulder=[chestPoint(-.094,.231,.092),chestPoint(.094,.231,.092)];
  // Around the collar and behind the neck, continuous with both hanging ends.
  back.set([shoulder[0],chestPoint(-.101,.252,.026),chestPoint(-.086,.250,-.048),chestPoint(0,.247,-.097),chestPoint(.086,.250,-.048),chestPoint(.101,.252,.026),shoulder[1]],Y);
  for(let i=0;i<2;i++){
   const s=i===0?-1:1,p=shoulder[i],lug=anchors[i],top=chestPoint(s*.117,.149,.146);
   const stowed=[p,top,top.clone().lerp(lug,.40),top.clone().lerp(lug,.75),lug];
   if(lift<.001){(i===0?left:right).set(stowed,Z);continue;}
   // Estimate the loose webbing length at rest. Lifted, the ribbon follows a
   // short hanging curve, rather than stretching into a loop down to waist.
   const hangLug=hangPos.clone().add(V(i===0?-.127:.052,.073,.023).applyQuaternion(hangQ));
   const fixedLen=p.distanceTo(top)+top.distanceTo(hangLug)+.035;
   const chord=p.distanceTo(lug);
   const sag=clamp(.5*Math.sqrt(Math.max(0,fixedLen*fixedLen-chord*chord)),0,.105);
   const points=[p];
   for(let j=1;j<=3;j++){
    let t=j/4,raised=p.clone().lerp(lug,t);raised.y-=sag*Math.sin(Math.PI*t);raised.x+=s*.016*Math.sin(Math.PI*t);raised.z+=.03*Math.sin(Math.PI*t);
    points.push(stowed[j].clone().lerp(raised,smooth(.04,.87,lift)));
   }
   points.push(lug);(i===0?left:right).set(points,Z);
  }
 }
 return {reset,prepare,refine,finish,stats:()=>({held,reach,hang:hangPos.toArray(),camera:camera.position.toArray(),grip:heldPos.toArray(),sway:swing.toArray()})};
}
