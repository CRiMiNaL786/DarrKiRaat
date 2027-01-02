// V5 player-only equipment/locomotion. Uses the approved Amaan GLB,
// keeps all navigation and collision outside the character controller.
import * as THREE from 'three';
import {createNaturalRig} from './amaan-motion.js?v=5';
import {replaceBakedCameraAndCurlHands,installEquipment} from './amaan-props.js?v=5';
import {installNeckCarry} from './amaan-strap.js?v=5';
const V=(...v)=>new THREE.Vector3(...v),Q=()=>new THREE.Quaternion();
const X=V(1,0,0),Z=V(0,0,1),clamp=THREE.MathUtils.clamp;
const smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
export const SNAP_LIFT=.30;
export function supportsReporter(model){
 const names=new Set();let branded=false;
 model.traverse(n=>{if(n.name.toLowerCase().replace(/[^a-z]/g,'')==='amaancharacter')branded=true;if(n.isBone)names.add(n.name.toLowerCase().replace(/[^a-z]/g,''));});
 return branded&&['hips','spine','chest','head','thighl','thighr','shinl','shinr','footl','footr','upperarml','upperarmr','forearml','forearmr','handl','handr'].every(n=>names.has(n));
}
export class AmaanReporter{
 constructor(model,root,animator,stats){
  this.root=root;this.animator=animator;this.stats=stats;
  const pose={};
  model.traverse(n=>{if(n.isBone){pose[n.name]=n;let m=n.name.match(/^(upperArm|forearm|hand)[._]?([LR])$/i);if(m)pose[m[1].toLowerCase()+'.'+m[2].toUpperCase()]=n;}});
  this.equipment=installEquipment(model,pose);
  this.natural=createNaturalRig(model,root,pose,this.equipment);
  // Keep the original clip mixer for expressions and cloth, but do not run
  // two different IK solvers over the same limbs.
  animator.motion?.reset();animator.motion=null;animator.play('Idle');
  this.natural.gait(.08,0,0);
  this.natural.armsPose(.08,{cameraAim:1,torchAim:.95});
  root.updateWorldMatrix(true,true);
  const rq=root.getWorldQuaternion(Q());
  this.equipment.camera.g.quaternion.copy(pose['hand.R'].getWorldQuaternion(Q()).invert().multiply(rq));
  this.equipment.torch.g.quaternion.copy(pose['hand.L'].getWorldQuaternion(Q()).invert().multiply(rq.clone().multiply(Q().setFromUnitVectors(X,V(0,-.10,1).normalize()))));
  this.strap=installNeckCarry(root,pose,this.equipment,stats);
  this.reset();
 }
 reset(){
  this.natural.reset();this.strap.reset();this.snapTime=-1;this.torchAim=0;this.lastYaw=null;this.visualSpeed=0;
  this.prep=0;this.lastSpeed=0;this.breath=0;this.lastPhase=0;this.torchOn=false;
 }
 snap(){if(this.snapTime<0){this.snapTime=0;return true;}return false;}
 cancelSnap(){this.snapTime=-1;}
 tick(dt,state,speed,opts={}){
  dt=clamp(dt,.001,.08);const sprint=state==='Run',fatigue=opts.tired?1:0;
  const heading=Z.clone().applyQuaternion(this.root.getWorldQuaternion(Q()));const yaw=Math.atan2(heading.x,heading.z);
  const turn=this.lastYaw===null?0:Math.atan2(Math.sin(yaw-this.lastYaw),Math.cos(yaw-this.lastYaw))/dt;this.lastYaw=yaw;
  this.visualSpeed+=(speed-this.visualSpeed)*(1-Math.exp(-dt*(speed>this.visualSpeed?7:9)));
  this.prep+=(clamp((speed-this.lastSpeed)*.25,0,1)-this.prep)*(1-Math.exp(-dt*9));this.lastSpeed=speed;
  if(this.snapTime>=0){this.snapTime+=dt;if(this.snapTime>1.02)this.snapTime=-1;}
  const t=this.snapTime,reach=t<0?0:smooth(0,.15,t)*(1-smooth(.77,1.02,t)),
    lift=t<0?0:smooth(.10,SNAP_LIFT,t)*(1-smooth(.48,.78,t));
  this.torchOn=!!opts.torch;
  const aim=this.torchOn?(sprint?.68:.95):.035;
  this.torchAim+=(aim-this.torchAim)*(1-Math.exp(-dt*9));
  // Actual state, not raw speed, selects gait. The original walking speed
  // (3.9 world units/sec) is higher than the studio demo's sprint speed.
  this.animator.update(dt,state,1,{speed,expression:opts.expression});
  this.natural.gait(dt,this.visualSpeed,this.prep,{running:sprint,fatigue,turnRate:turn,look:opts.look||0,headPitch:(opts.pitch||0)-.035*lift});
  const gait=this.natural.stats();
  const carry=this.strap.prepare(dt,{speed:this.visualSpeed,phase:gait.phase,weight:gait.weight,run:gait.run,turnRate:turn},reach,lift);
  const grip={cameraAim:lift,torchAim:this.torchAim,pickup:carry.pickup,reach};
  this.natural.armsPose(dt,grip);
  if(reach>.72&&lift<.85){
   grip.pickup=carry.pickup.clone().lerp(this.strap.refine(),smooth(.72,1,reach)*(1-lift));this.natural.armsPose(dt,grip);
  }
  this.strap.finish(lift);
  this.breath+=dt*(2.3+fatigue*6+(sprint?1.8:0));
  this.animator.updateFace(dt,Math.max(opts.speech||0,fatigue*(.11+.11*Math.max(0,Math.sin(this.breath)))));
  this.equipment.setLit(this.torchOn);
  this.equipment.setFlash(t<0?0:Math.max(0,1-Math.abs(t-SNAP_LIFT)/.075));
 }
 get lens(){return this.equipment.torch.lens;}
}
