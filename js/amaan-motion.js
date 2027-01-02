import * as THREE from 'three';
import {solveTwoBone} from './motion-rig.js?v=0.1.6';
const V=(...v)=>new THREE.Vector3(...v),Q=()=>new THREE.Quaternion(),X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=THREE.MathUtils.lerp,
ease=(a,b,dt,k)=>mix(a,b,1-Math.exp(-dt*k)),smooth=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)},wrap=x=>((x%1)+1)%1;
export function createNaturalRig(model,root,pose,equipment){
 let skeleton=null;model.traverse(n=>{if(n.isSkinnedMesh&&n.skeleton&&!skeleton)skeleton=n.skeleton});
 const B={};let canon=n=>n.toLowerCase().replace(/[^a-z]/g,'');
 for(let i=0;i<skeleton.bones.length;i++){
  let b=skeleton.bones[i],m=skeleton.boneInverses[i].clone().invert(),k=canon(b.name);
  B[k]={b,p:V().setFromMatrixPosition(m),q:Q().setFromRotationMatrix(m),local:b.quaternion.clone(),pos:b.position.clone()};
 }
 const frame=B.hips.b.parent;let phase=0,weight=0,run=0,lean=0,hipY=B.hips.pos.y,twists={l:0,r:0},lastAim=0,breath=0,fatigue=0,look=0,turnLean=0,legStats={},wristStats={},footStats={},freq=1.1;
 const legs=['l','r'].map((s,i)=>({s,sign:i?1:-1,hip:B['thigh'+s],shin:B['shin'+s],foot:B['foot'+s],anchor:null,target:V(),stance:false,previous:null}));
 let lastWorld=null;
 let arms=['l','r'].map(s=>({s,upper:B['upperarm'+s],fore:B['forearm'+s],hand:B['hand'+s]}));
 function worldQ(b,q){b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(q)).normalize();b.updateWorldMatrix(false,true)}
 function localQ(k,delta){const v=B[k];v.b.quaternion.copy(v.local).multiply(delta);v.b.updateWorldMatrix(false,true)}
 function point(v){return frame.localToWorld(v.clone())}
 // Construct segment orientations from bind geometry, not a sampled animation.
 // The old solver accumulated arbitrary upper/forearm roll from its animated
 // inputs. A deterministic bind-space swing preserves the original joint twist.
 function segment(seg,child,goal,rot){
  let from=child.p.clone().sub(seg.p).normalize().applyQuaternion(rot),to=goal.clone().sub(seg.b.getWorldPosition(V())).normalize();
  worldQ(seg.b,Q().setFromUnitVectors(from,to).multiply(rot.clone().multiply(seg.q)));
 }
 function reset(){lastWorld=null;phase=0;weight=0;run=0;lean=0;hipY=B.hips.pos.y;freq=1.1;breath=0;fatigue=0;look=0;turnLean=0;twists={l:0,r:0};for(let l of legs){l.anchor=null;l.stance=false;l.previous=null;}}
 function gait(dt,speed,prep,opts={}){
  dt=clamp(dt,.001,.08);
  frame.updateWorldMatrix(true,true);const fQ=frame.getWorldQuaternion(Q()),scale=frame.getWorldScale(V()).y;
  const v=speed/scale;
  const world=root.getWorldPosition(V());if(lastWorld&&world.distanceTo(lastWorld)>Math.max(.8,dt*12))for(const l of legs){l.anchor=null;l.stance=false;l.previous=null;}lastWorld=world;
  fatigue=ease(fatigue,opts.fatigue||0,dt,3.5);
  look=ease(look,opts.look||0,dt,6);
  turnLean=ease(turnLean,clamp((opts.turnRate||0)*.034,-.085,.085),dt,8);
  breath+=dt*mix(2.0,7.8,Math.max(fatigue,run*.75));
  run=ease(run,opts.running===undefined?smooth(1.35,2.25,speed):(opts.running?smooth(.25,1.5,speed):0),dt,7);
  weight=ease(weight,smooth(.04,.38,speed),dt,speed>.25?11:7);
  freq=ease(freq,mix(1.04+Math.min(.58,v*.13),1.78+Math.min(.56,v*.085),run),dt,8);
  if(weight>.005)phase=wrap(phase+dt*freq);
  let duty=mix(Math.max(.52,Math.min(.60,.65*freq/Math.max(.4,v))),Math.max(.24,Math.min(.34,.69*freq/Math.max(.4,v))),run),half=Math.min(mix(.29,.345,run),v*duty/(2*freq)),lift=mix(.048,.218,run),w=weight;
  let targets=[],maxHip=B.hips.pos.y+mix(.012,.050,run);
  for(let leg of legs){
   let u=wrap(phase+(leg.s==='r'?.5:0)),stance=u<duty,sw=clamp((u-duty)/(1-duty)),z=stance?half*(1-2*u/duty):mix(-half,half,smooth(0,1,sw));
   let target=leg.foot.p.clone();target.z+=z*w;
   target.y+=stance?0:lift*Math.pow(Math.sin(Math.PI*sw),1.35)*w;
   // Target a heel-first landing, flat mid-stance, then toe-off. The ankle
   // follows the sole pivot rather than letting the shoe rotate into the floor.
   const st=clamp(u/duty);
   const heel=-mix(.14,.09,run)*w, toe=mix(.28,.64,run)*w;
   let pitch=stance?heel*(1-smooth(0,.24,st))+toe*smooth(.69,1,st):
     toe*(1-smooth(0,.36,sw))+heel*smooth(.64,1,sw);
   // Ball/heel offsets measured from the original short-legged shoe shape.
   let pivotZ=pitch>0?.184:-.080,soleY=-.093;
   let offset=V(0,soleY,pivotZ).applyQuaternion(Q().setFromAxisAngle(X,pitch));
   let rollLift=Math.max(0,soleY-offset.y);
   target.y+=rollLift;
   // Planting a foot in world space limits slip while starting/braking.
   if(stance&&w>.75){
    if(!leg.stance||!leg.anchor)leg.anchor=point(target);
    let anchored=frame.worldToLocal(leg.anchor.clone());anchored.y=target.y;
    let diff=anchored.distanceTo(target);
    target.lerp(anchored,1-smooth(.035,.125,diff));
    if(diff>.19)leg.anchor=point(target);
   }else leg.anchor=null;
   leg.stance=stance&&w>.75;
   if(leg.previous&&(!stance||w<.8))target.lerp(leg.previous,Math.exp(-dt*25));
   // Filtering the swing must not undo the sole clearance from the foot roll.
   target.y=Math.max(target.y,leg.foot.p.y+rollLift);
   leg.previous=target.clone();
   let l1=leg.shin.p.distanceTo(leg.hip.p),l2=leg.foot.p.distanceTo(leg.shin.p), reach=l1+l2-.0025;
   let dx=target.x-leg.hip.p.x,dz=target.z-leg.hip.p.z;
   let allowed=target.y+Math.sqrt(Math.max(.02,reach*reach-dx*dx-dz*dz))-(leg.hip.p.y-B.hips.p.y);
   maxHip=Math.min(maxHip,allowed);
   legStats[leg.s]={phase:u,stance,target:target.clone(),drive:half>.001?clamp(-z/half,-1,1):0};
   targets.push({leg,target,l1,l2,stance,sw,pitch});
  }
  // Pelvis lifts over the planted foot instead of remaining permanently in a
  // low crouch. A small compression on contact and lift in the run flight.
  const flight=targets.every(t=>!t.stance);
  let vertical=(mix(.006,.027,run)*Math.cos(4*Math.PI*(phase-.15))+ (flight?.026*run:0))*w;
  let desiredY=Math.min(B.hips.pos.y+.003+vertical,maxHip)-.002*w*run;
  hipY=ease(hipY,desiredY,dt,22);hipY=Math.min(hipY,maxHip+.004);
  B.hips.b.position.copy(B.hips.pos);B.hips.b.position.y=hipY;B.hips.b.position.x+=.007*Math.sin(2*Math.PI*phase)*w;
  localQ('hips',Q().setFromAxisAngle(Y,.027*Math.sin(2*Math.PI*phase)*w).multiply(Q().setFromAxisAngle(Z,.012*Math.sin(2*Math.PI*phase)*w)));
  lean=ease(lean,.025*w+.30*run+.075*prep+.12*fatigue,dt,8);
  localQ('spine',Q().setFromAxisAngle(X,.68*lean+.010*Math.sin(breath)*(1+fatigue)).multiply(Q().setFromAxisAngle(Z,turnLean*.66)));
  localQ('chest',Q().setFromAxisAngle(X,.32*lean+.012*Math.sin(breath)*(1+fatigue)).multiply(Q().setFromAxisAngle(Y,-mix(.045,.085,run)*Math.sin(2*Math.PI*phase)*w+look*.17)).multiply(Q().setFromAxisAngle(Z,turnLean*.34)));
  B.chest.b.scale.copy(V(1,1,1));B.chest.b.scale.z=1+.008*Math.sin(breath)*(1+2*fatigue);
  localQ('head',Q().setFromAxisAngle(X,-.52*lean+.055*fatigue+(opts.headPitch||0)).multiply(Q().setFromAxisAngle(Y,look*.83+.020*Math.sin(2*Math.PI*phase)*w)));
  B.hips.b.updateWorldMatrix(true,true);
  for(let {leg,target,l1,l2,stance,sw,pitch} of targets){
    let hip=leg.hip.b.getWorldPosition(V()),ankle=point(target);
    let pole=V(leg.sign*.035,0,1).applyQuaternion(fQ);
    let sol=solveTwoBone(hip,ankle,l1*scale,l2*scale,pole);
    segment(leg.hip,leg.shin,sol.knee,fQ);segment(leg.shin,leg.foot,sol.ankle,fQ);
    // Use predominantly flat soles; slight lift rotation only in swing.
    
    worldQ(leg.foot.b,fQ.clone().multiply(Q().setFromAxisAngle(X,pitch)).multiply(leg.foot.q));
    const ap=leg.foot.b.getWorldPosition(V()),k=leg.shin.b.getWorldPosition(V());
    const kneeAngle=THREE.MathUtils.radToDeg(Math.PI-hip.clone().sub(k).angleTo(ap.clone().sub(k)));
    footStats[leg.s]={stance,reachError:sol.reachError,kneeAngle,worldY:ap.y,pitch};
  }
  return {phase,run,weight};
 }
 function armsPose(dt,opts){
  let rot=frame.getWorldQuaternion(Q()),scale=frame.getWorldScale(V()).y;
  let swing=Math.sin(phase*2*Math.PI)*weight,runMix=run;
  for(let limb of arms){
   let {s,upper,fore,hand}=limb,sign=s==='r'?1:-1,r=s==='r',aim=r?opts.cameraAim:opts.torchAim;
   let bob=(legStats[s]?.drive??sign*swing)*weight;
   // Arms hang near the body instead of permanently being held at shoulder
   // height. The wrists rise only for shooting/lighting.
   let carryY=.755+.03*weight+.15*runMix+.05*bob*(.6+runMix*.4)-.035*fatigue;
   let carryZ=.10+.035*runMix+mix(.08,.21,runMix)*bob;
   let goal=V(sign*(.30-.028*runMix-(r?.075:0)*aim),mix(carryY,r?1.405:1.045,aim),mix(carryZ,r?.325:.35,aim));
   if(r&&opts.pickup){
    let free=V(.302-.039*runMix,.735+.185*runMix+mix(.028,.078,runMix)*bob-.025*fatigue,.025+.025*runMix+mix(.092,.245,runMix)*bob);
    let held=opts.pickup.clone().lerp(V(.225,1.405,.325),aim);
    goal=free.lerp(held,opts.reach??0);
   }
   let shoulder=upper.b.getWorldPosition(V()),target=root.localToWorld(goal);
   let l1=upper.p.distanceTo(fore.p)*scale,l2=fore.p.distanceTo(hand.p)*scale;
   // Bend elbows toward the ground and slightly outward, not sideways or back.
   let pole=V(sign*mix(.07,.24,r?Math.max(aim,(opts.reach||0)*.5):aim),-1,-mix(.16,.46,runMix)).applyQuaternion(rot);
   const sol=solveTwoBone(shoulder,target,l1,l2,pole);
   segment(upper,fore,sol.knee,rot);
   // Forearm starts in the deterministic bend-plane orientation. Its axial
   // pronation rotates the entire wrist and prop together.
   segment(fore,hand,sol.ankle,rot);
   let axis=sol.ankle.clone().sub(sol.knee).normalize(),baseQ=fore.b.getWorldQuaternion(Q()),handBase=baseQ.clone().multiply(hand.local);
   // Modest controlled forearm pronation; equipment is fitted to the grip.
   let goalTwist=r?(.20+.18*aim):(-.23-.17*aim);
   if(r&&!opts.reach)goalTwist=mix(.20,.07,runMix);
   twists[s]=ease(twists[s],goalTwist,dt,9);
   worldQ(fore.b,Q().setFromAxisAngle(axis,twists[s]).multiply(baseQ));
   // Exact bind-space wrist relation eliminates the former independent yaw.
   hand.b.quaternion.copy(hand.local);hand.b.updateWorldMatrix(false,true);
   let f=hand.b.getWorldPosition(V()).sub(fore.b.getWorldPosition(V())).normalize(),h=Y.clone().applyQuaternion(hand.b.getWorldQuaternion(Q())).normalize();
   wristStats[s]={angle:THREE.MathUtils.radToDeg(f.angleTo(h)),twist:THREE.MathUtils.radToDeg(twists[s]),reach:sol.reachError};
  }
 }
 return {reset,gait,armsPose,stats:()=>({wrists:wristStats,legs:footStats,phase,weight,run,hipY,fatigue,look,turnLean})};
}
