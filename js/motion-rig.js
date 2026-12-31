// Runtime locomotion for the two shipped rigs. All positions are model-space
// metres; navigation, collision, original animation assets and speed stay intact.
import * as THREE from 'three';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=THREE.MathUtils.lerp;
const smooth=t=>t*t*(3-2*t);
const norm=n=>(n||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const wrap=x=>((x%1)+1)%1;
export const gaitKind=n=>{n=norm(n);return n.endsWith('run')||n.endsWith('sprint')||n.endsWith('chase')?'run':n.endsWith('recoverwalk')?'tired':n.endsWith('walk')||n.endsWith('walking')||n.endsWith('patrol')?'walk':null;};
const V=()=>new THREE.Vector3(), Q=()=>new THREE.Quaternion();
const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);

// Analytic two-bone position solve. No stretching and no unstable iterative
// loops. The pole vector keeps both knees bending toward the actor's front.
export function solveTwoBone(hip,target,l1,l2,pole,knee=new THREE.Vector3(),ankle=new THREE.Vector3(),scratch={d:V(),p:V()}){
  const d=scratch.d.copy(target).sub(hip), distance=d.length();
  if(distance<1e-8)d.set(0,-1,0);else d.multiplyScalar(1/distance);
  const reach=clamp(distance,Math.abs(l1-l2)+.003,l1+l2-.003);
  const along=(l1*l1-l2*l2+reach*reach)/(2*reach);
  const p=scratch.p.copy(pole).addScaledVector(d,-pole.dot(d));
  if(p.lengthSq()<1e-7){p.set(1,0,0).addScaledVector(d,-d.x);if(p.lengthSq()<1e-7)p.set(0,0,1).addScaledVector(d,-d.z);}
  p.normalize();
  knee.copy(hip).addScaledVector(d,along).addScaledVector(p,Math.sqrt(Math.max(0,l1*l1-along*along)));
  ankle.copy(hip).addScaledVector(d,reach);
  return {knee,ankle,reachError:Math.abs(distance-reach)};
}

export function installMotionRig(model){
  const bones=new Map();let supported=false,skin=null;
  model.traverse(o=>{
    if(o.isBone)bones.set(norm(o.name),o);
    if(['amaancharacter','mitramancharacter'].includes(norm(o.name)))supported=true;
    if(o.isSkinnedMesh&&o.skeleton&&!skin)skin=o.skeleton;
  });
  if(!supported||!skin)return null;
  const hips=bones.get('hips'), frame=hips?.parent;
  if(!frame)return null;
  const legs=['L','R'].map((s,i)=>{
    const thigh=bones.get('thigh'+s.toLowerCase()),shin=bones.get('shin'+s.toLowerCase()),foot=bones.get('foot'+s.toLowerCase());
    if(!thigh||!shin||!foot||shin.parent!==thigh||foot.parent!==shin)return null;
    const footBind=skin.boneInverses[skin.bones.indexOf(foot)];
    if(!footBind)return null;
    const bind=new THREE.Matrix4().copy(footBind).invert();
    const rest=V().setFromMatrixPosition(bind), flat=Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(bind));
    return {thigh,shin,foot,rest,flat,l1:shin.position.length(),l2:foot.position.length(),side:i?1:-1,phaseOffset:i*.5,
      contact:false,anchor:V(),target:V(),lastTarget:V(),initialized:false,reachError:0,ankleError:0,phase:0};
  });
  if(legs.some(x=>!x))return null;
  return new MotionRig(frame,hips,bones,legs);
}

class MotionRig{
  constructor(frame,hips,bones,legs){
    Object.assign(this,{frame,hips,legs});
    this.spine=bones.get('spine');this.chest=bones.get('chest');this.head=bones.get('head');
    this.arms=['l','r'].map((side,i)=>({upper:bones.get('upperarm'+side),lower:bones.get('forearm'+side),side:i?1:-1}));
    this.controlled=[hips,this.spine,this.chest,this.head,...this.arms.flatMap(a=>[a.upper,a.lower]),...legs.flatMap(l=>[l.thigh,l.shin,l.foot])].filter(Boolean)
      .map(b=>({b,p:V(),q:Q()}));
    this.hasPose=false;this.ready=false;this.phase=0;this.cycles=1;this.gaitWeight=0;this.speed=0;this.turn=0;this.accel=0;
    this.position=V();this.previous=V();this.velocity=V();this.direction=V().set(0,0,1);this.worldDirection=V();
    this.rotation=Q();this.inverseRotation=Q();this.scale=V();this.inverse=new THREE.Matrix4();
    this.tmp={hip:V(),knee:V(),ankle:V(),world:V(),dir:V(),current:V(),pole:V(),parent:Q(),delta:Q(),desired:Q(),d:V(),p:V(),animated:V()};
    this.yaw=0;this.stride=0;this.duty=.58;this.preview=false;this.discontinuous=true;this.look=0;this.lookPitch=0;this.lean=0;
  }
  // Restore the untouched sampled pose before the mixer advances, including
  // constant tracks which Three.js may otherwise skip updating.
  restore(){
    if(!this.hasPose)return;
    for(const {b,p,q} of this.controlled){b.position.copy(p);b.quaternion.copy(q);}
    this.hasPose=false;
  }
  prepare(dt,kind,input={}){
    this.frame.updateWorldMatrix(true,false);
    this.frame.matrixWorld.decompose(this.position,this.rotation,this.scale);
    this.inverse.copy(this.frame.matrixWorld).invert();this.inverseRotation.copy(this.rotation).invert();
    this.worldDirection.copy(Z).applyQuaternion(this.rotation);
    const yaw=Math.atan2(this.worldDirection.x,this.worldDirection.z),distance=this.velocity.copy(this.position).sub(this.previous).length();
    const scale=Math.max(.1,this.scale.y);
    this.preview=!!input.preview;
    this.discontinuous=!this.ready||dt>.12||distance>Math.max(.8,dt*12);
    if(this.discontinuous){this.velocity.set(0,0,0);for(const l of this.legs){l.contact=false;l.initialized=false;}}
    else this.velocity.multiplyScalar(1/Math.max(dt,.001)).applyQuaternion(this.inverseRotation).setY(0);
    const rawSpeed=kind ? (Number.isFinite(input.speed)?Math.max(0,input.speed)/scale:this.preview?(kind==='run'?3.7:kind==='tired'?1.1:1.7):this.velocity.length()/scale):0;
    const prior=this.speed;
    this.speed=lerp(this.speed,clamp(rawSpeed,0,8),1-Math.exp(-dt*13));
    this.accel=lerp(this.accel,clamp((this.speed-prior)/Math.max(.001,dt)/16,-1,1),1-Math.exp(-dt*9));
    const turn=this.discontinuous?0:clamp(Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw))/Math.max(.001,dt)/5,-1,1);
    this.turn=lerp(this.turn,turn,1-Math.exp(-dt*12));
    this.previous.copy(this.position);this.yaw=yaw;this.ready=true;
    if(this.velocity.lengthSq()>.04&&!this.preview){
      this.velocity.normalize();
      // Do not cross knees during turn-in-place. Root yaw follows velocity;
      // small lateral corrections are sufficient while the heading catches up.
      this.velocity.x=clamp(this.velocity.x,-.4,.4);this.velocity.z=Math.max(.35,this.velocity.z);
      this.direction.lerp(this.velocity.normalize(),1-Math.exp(-dt*15)).normalize();
    }else this.direction.lerp(Z,1-Math.exp(-dt*10)).normalize();
    const run=kind==='run',tired=kind==='tired';
    const targetCycles=kind?clamp(run ? .75+this.speed*.28 : tired ? .78+this.speed*.34 : .72+this.speed*.48,run?1.35:.72,run?2.35:tired?1.50:2.05):1;
    this.cycles=lerp(this.cycles,targetCycles,1-Math.exp(-dt*10));
    this.gaitWeight=lerp(this.gaitWeight,kind?clamp(this.speed/.75,0,1):0,1-Math.exp(-dt*(kind?12:10)));
    // At game sprint speeds a full human-length stance cannot be held for
    // half a cycle. Shorten contact time rather than overextend limbs.
    const desiredDuty=kind?clamp(Math.min(run ? .43 : .60, (run ? .70 : .59)*this.cycles/Math.max(.4,this.speed)),run ? .22 : .28,.60):.60;
    this.duty=lerp(this.duty,desiredDuty,1-Math.exp(-dt*12));
    const half=kind?clamp(this.speed*this.duty/(2*Math.max(.65,this.cycles)),.07,run ? .35 : .30):0;
    this.stride=lerp(this.stride,half,1-Math.exp(-dt*13));
    if(!kind||this.preview)this.legs.forEach(l=>l.contact=false);
    return this.cycles;
  }
  // shortest rotation from the currently animated bone to its IK goal,
  // in parent coordinates. Preserves local twist rather than replacing the
  // complete bone orientation with a generic look-at transform.
  align(bone,child,goal){
    const t=this.tmp;
    t.world.copy(goal).applyMatrix4(this.frame.matrixWorld);
    bone.getWorldPosition(t.dir);t.dir.subVectors(t.world,t.dir).normalize();
    bone.parent.getWorldQuaternion(t.parent).invert();t.dir.applyQuaternion(t.parent);
    t.current.copy(child.position).normalize().applyQuaternion(bone.quaternion);
    t.delta.setFromUnitVectors(t.current,t.dir);bone.quaternion.premultiply(t.delta).normalize();
  }
  apply(dt,kind,phase,input={}){
    for(const {b,p,q} of this.controlled){p.copy(b.position);q.copy(b.quaternion);}this.hasPose=true;
    this.phase=wrap(phase);const run=kind==='run',tired=kind==='tired',w=clamp(this.gaitWeight,0,1);
    // Pelvis follows the stride length, allowing the ankles to stay planted
    // without hyperextended knees. Slow walk remains upright; run lowers and
    // drives the body with controlled weight transfer.
    const reach=this.legs[0].l1+this.legs[0].l2-.009;
    const drop=reach-Math.sqrt(Math.max(.12,reach*reach-(this.stride+.035)**2));
    const wave=Math.sin(2*Math.PI*this.phase),stepWave=Math.cos(4*Math.PI*this.phase);
    const hipY=.65-Math.max(.018,drop+.018)-(run ? .012 : .008)*stepWave;
    this.hips.position.y=lerp(this.hips.position.y,hipY,w);
    this.hips.position.x=lerp(this.hips.position.x,.017*wave,w);
    const t=this.tmp;
    // A modest hip roll and contralateral shoulder swing express body weight
    // transfer. The IK solution below protects the planted feet from the tilt.
    const pelvisRoll=.027*wave*w,pelvisTwist=.044*Math.cos(2*Math.PI*this.phase)*w;
    this.hips.quaternion.multiply(t.delta.setFromAxisAngle(Z,pelvisRoll)).multiply(t.delta.setFromAxisAngle(Y,pelvisTwist));
    // Extra torso anticipation/settling is small; preserve the expressive
    // authored arm poses, body clips and one-shot gestures.
    this.lean=lerp(this.lean,(this.accel*.055+this.turn*.025)*w,1-Math.exp(-dt*11));
    if(this.spine)this.spine.quaternion.multiply(t.delta.setFromAxisAngle(X,this.lean)).multiply(t.delta.setFromAxisAngle(Y,-pelvisTwist*.65));
    if(this.chest)this.chest.quaternion.multiply(t.delta.setFromAxisAngle(Z,-this.turn*.075*w-pelvisRoll*.85)).multiply(t.delta.setFromAxisAngle(Y,-pelvisTwist*.35));
    for(const arm of this.arms){
      const drive=arm.side*Math.sin(2*Math.PI*this.phase-.20)*w;
      if(arm.upper)arm.upper.quaternion.multiply(t.delta.setFromAxisAngle(X,drive*(run ? .10 : .06)));
      if(arm.lower)arm.lower.quaternion.multiply(t.delta.setFromAxisAngle(X,-w*(run ? .085 : .035)+drive*.04));
    }
    const lookTarget=Number.isFinite(input.lookYaw)?clamp(input.lookYaw,-.45,.45):this.turn*.14;
    this.look=lerp(this.look,lookTarget,1-Math.exp(-dt*9));
    this.lookPitch=lerp(this.lookPitch,Number.isFinite(input.lookPitch)?clamp(input.lookPitch,-.25,.25):0,1-Math.exp(-dt*9));
    if(this.head)this.head.quaternion.multiply(t.delta.setFromAxisAngle(Y,this.look)).multiply(t.delta.setFromAxisAngle(X,this.lookPitch));
    this.hips.updateWorldMatrix(true,true);
    for(const leg of this.legs){
      const u=wrap(this.phase+leg.phaseOffset),stance=!!kind&&u<this.duty,sw=clamp((u-this.duty)/Math.max(.15,1-this.duty),0,1);
      const stride=stance?this.stride*(1-2*u/this.duty):lerp(-this.stride,this.stride,smooth(sw));
      const lift=stance?0:(run ? .185 : tired ? .050 : .092)*Math.pow(Math.sin(Math.PI*sw),1.15);
      leg.target.copy(leg.rest).addScaledVector(this.direction,stride*w);
      leg.target.y=leg.rest.y+lift*w;
      if(!kind){leg.target.copy(leg.rest);leg.contact=false;}
      // A planted ankle stays at its touchdown world coordinate. Release the
      // lock smoothly if a sudden direction change makes it unreachable.
      if(stance&&!this.preview&&w>.45){
        if(!leg.contact||this.discontinuous)leg.anchor.copy(leg.target).applyMatrix4(this.frame.matrixWorld);
        leg.contact=true;
        t.world.copy(leg.anchor).applyMatrix4(this.inverse);t.world.y=leg.rest.y;
        t.dir.copy(t.world).sub(leg.target).setY(0);
        const error=t.dir.length(),release=clamp((error-.065)/.15,0,1);
        leg.target.lerp(t.world,1-release);
        // When turning sharply, re-establish a nearby anchor rather than
        // pulling the old plant point across the other leg.
        if(error>.22)leg.anchor.copy(leg.target).applyMatrix4(this.frame.matrixWorld);
      }else leg.contact=false;
      // Smooth transition out of a step or a teleport. Stance positions
      // themselves are not filtered because that would reintroduce sliding.
      if(!leg.initialized||this.discontinuous){leg.lastTarget.copy(leg.target);leg.initialized=true;}
      else if(!kind||!stance)leg.target.lerp(leg.lastTarget,Math.exp(-dt*(kind?27:14)));
      leg.lastTarget.copy(leg.target);leg.phase=u;
      leg.thigh.getWorldPosition(t.hip).applyMatrix4(this.inverse);
      // Keep the feet on their own side of the body during sharp turns.
      leg.target.x=leg.side*Math.max(.065,leg.side*leg.target.x);
      t.pole.set(leg.side*.10,0,1);
      const solution=solveTwoBone(t.hip,leg.target,leg.l1,leg.l2,t.pole,t.knee,t.ankle,t);
      leg.reachError=solution.reachError;
      this.align(leg.thigh,leg.shin,t.knee);this.align(leg.shin,leg.foot,t.ankle);
      // Flat soles in contact; swing adds a restrained heel-toe roll.
      const pitch=kind&&!stance?-.20*Math.sin(2*Math.PI*sw)*w:0;
      t.desired.copy(this.rotation).multiply(t.delta.setFromAxisAngle(X,pitch)).multiply(leg.flat);
      leg.foot.parent.getWorldQuaternion(t.parent).invert();
      leg.foot.quaternion.copy(t.parent.multiply(t.desired)).normalize();
      leg.foot.getWorldPosition(t.world).applyMatrix4(this.inverse);
      leg.ankleError=t.world.distanceTo(t.ankle);
    }
  }
  reset(){this.restore();this.ready=false;this.speed=0;this.stride=0;this.gaitWeight=0;this.turn=0;this.accel=0;this.lean=0;this.look=0;this.lookPitch=0;this.legs.forEach(l=>{l.initialized=false;l.contact=false;});}
}
