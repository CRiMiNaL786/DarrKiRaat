// Secondary garment skinning for the two shipped character rigs.
// The GLBs, original skinning, facial tracks and animation clips stay intact.
// Extra joints are inserted only into clothing primitives, in the bind pose.
import * as THREE from 'three';

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => { const t = clamp((x-a)/(b-a)); return t*t*(3-2*t); };
const norm = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const sides = ['L', 'R'];
const prefix = 'RaazCloth_';
const fields = ['getX','getY','getZ','getW'];

// Limits are in unscaled GLB metres. The tucked shirt is much stiffer
// than the loose kurta; cuffs and trousers never swing like a cape.
function makeSpecs(dostman) {
  const out = [];
  const add = (kind, parent, side, limit, stiffness, damping) => {
    out.push({name: prefix+kind+side, kind, parent:norm(parent), side:side==='L'?-1:1,
      limit, stiffness, damping});
  };
  for (const s of sides) {
    if (dostman) add('hem','hips',s,.042,105,15);
    add('torso','hips',s,dostman ? .020 : .012,175,21);
    add('sleeve','upperArm.'+s,s,.008,220,23);
    add('trouser','shin.'+s,s,.014,185,20);
  }
  return out;
}

// Return a fraction of the ORIGINAL parent's skin weight to transfer.
// Smooth left/right partitioning avoids hard seams at the garment centre.
function fraction(spec, material, x, y, dostman) {
  const sideMix = smooth(-.09,.09,x*spec.side);
  if (spec.kind==='hem' && material==='Ivory woven kurta')
    return .84*(1-smooth(.58,.78,y))*sideMix;
  if (spec.kind==='torso' && material==='Midnight indigo Nehru vest') {
    // Leave the central buttons/placket and tucked waist anchored.
    const edge = smooth(.035,.12,Math.abs(x));
    const vertical = dostman ? 1-smooth(.72,.86,y) :
      smooth(.735,.78,y)*(1-smooth(.83,.94,y));
    return .68*vertical*edge*sideMix;
  }
  if (spec.kind==='sleeve' && (material==='Ivory woven kurta'||(dostman&&material==='Pale trousers')))
    return .7*(1-smooth(.965,1.11,y));
  if (spec.kind==='trouser' && material==='Pale trousers')
    return .72*smooth(.16,.23,y)*(1-smooth(.33,.45,y));
  return 0;
}

function skinWithCloth(mesh, bindings, dostman) {
  const g=mesh.geometry, p=g.getAttribute('position'), j=g.getAttribute('skinIndex'), w=g.getAttribute('skinWeight');
  if (!p||!j||!w||j.itemSize!==4||w.itemSize!==4||Array.isArray(mesh.material)) return null;
  const material=mesh.material.name;
  if (!['Ivory woven kurta','Midnight indigo Nehru vest','Pale trousers'].includes(material)) return null;
  const ids=new Uint16Array(p.count*4), weights=new Float32Array(p.count*4);
  let changed=0;
  for(let i=0;i<p.count;i++){
    const original=fields.map(f=>w[f](i)), joints=fields.map(f=>j[f](i));
    const x=p.getX(i),y=p.getY(i), base=i*4;
    ids.set(joints,base);weights.set(original,base);
    for(const b of bindings){
      const at=joints.indexOf(b.parentIndex);
      if(at<0||original[at]<.0001)continue;
      const transfer=original[at]*fraction(b.spec,material,x,y,dostman);
      if(transfer<.0001)continue;
      // Preserve the four-influence GPU contract. No existing influence is
      // discarded, and unused slots are the only slots repurposed.
      let free=-1;
      for(let k=0;k<4;k++)if(weights[base+k]===0&&k!==at){free=k;break;}
      if(free<0)continue;
      const amount=Math.min(weights[base+at],transfer);
      if(amount<.0001)continue;
      weights[base+at]-=amount;weights[base+free]=amount;
      ids[base+free]=b.index;changed++;
    }
  }
  if(!changed)return null;
  const copy=g.clone();
  copy.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(ids,4));
  copy.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  return copy;
}

export function installClothRig(model) {
  const meshes=[];
  let dostman=false,amaan=false;
  model.traverse(o=>{
    const name=norm(o.name||'');
    if(name==='mitramancharacter')dostman=true;
    if(name==='amaancharacter')amaan=true;
    if(o.isSkinnedMesh&&o.skeleton)meshes.push(o);
  });
  // Unrelated/custom models are never modified by this model-specific pass.
  if(!dostman&&!amaan)return null;
  const specs=makeSpecs(dostman), established=new Map();
  const bySkeleton=new Map();
  for(const m of meshes){
    if(!bySkeleton.has(m.skeleton))bySkeleton.set(m.skeleton,[]);
    bySkeleton.get(m.skeleton).push(m);
  }
  for(const [original, members] of bySkeleton){
    // SkeletonUtils clones already-augmented rigs for the scare view. Reuse
    // the cloned cloth joints, rather than adding joints or reskinning twice.
    if(original.bones.some(b=>b?.name.startsWith(prefix))){
      for(const spec of specs){
        const bone=original.bones.find(b=>b?.name===spec.name);
        if(!bone||established.has(spec.name))continue;
        const parentIndex=original.bones.indexOf(bone.parent);
        if(parentIndex<0)continue;
        established.set(spec.name,{spec,bone,inverse:original.boneInverses[parentIndex]});
      }
      continue;
    }
    const bones=original.bones.slice(), inverses=original.boneInverses.slice(), bindings=[];
    for(const spec of specs){
      const parentIndex=original.bones.findIndex(b=>b&&norm(b.name)===spec.parent);
      if(parentIndex<0)continue;
      const parent=bones[parentIndex],inverse=inverses[parentIndex];
      let bone=established.get(spec.name)?.bone;
      if(!bone||bone.parent!==parent){
        bone=new THREE.Bone();bone.name=spec.name;parent.add(bone);
      }
      bindings.push({spec,bone,parentIndex,index:bones.length,inverse});
      bones.push(bone);inverses.push(inverse.clone());
    }
    const changed=[];
    for(const m of members){
      const geometry=skinWithCloth(m,bindings,dostman);
      if(geometry)changed.push({m,geometry});
    }
    if(!changed.length){
      for(const b of bindings)if(!established.has(b.spec.name))b.bone.removeFromParent();
      continue;
    }
    // Identity child + parent's bind inverse = identical deformation when
    // the simulation rests, even while the original joints are animated.
    const skeleton=new THREE.Skeleton(bones,inverses);
    for(const {m,geometry} of changed){
      m.geometry=geometry;m.bind(skeleton,m.bindMatrix.clone());
    }
    for(const b of bindings)established.set(b.spec.name,b);
  }
  if(!established.size)return null;
  return new ClothRig(model,[...established.values()]);
}

class ClothRig {
  constructor(model, bindings){
    this.model=model;
    this.joints=bindings.map(({spec,bone,inverse})=>({
      ...spec,bone,offset:new THREE.Vector3(),velocity:new THREE.Vector3(),
      previous:bone.parent.quaternion.clone(),
      toParent:new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(inverse))
    }));
    this.position=new THREE.Vector3();this.previousPosition=new THREE.Vector3();
    this.worldRotation=new THREE.Quaternion();this.inverseWorld=new THREE.Quaternion();this.scale=new THREE.Vector3();
    this.forward=new THREE.Vector3();this.localVelocity=new THREE.Vector3();this.lastVelocity=new THREE.Vector3();
    this.acceleration=new THREE.Vector3();this.target=new THREE.Vector3();this.angular=new THREE.Quaternion();
    this.initialized=false;this.yaw=0;
  }
  update(dt,clipName='',clipTime=0,clipDuration=1){
    if(!Number.isFinite(dt)||dt<=0)return;
    // Resuming a tab, spawning, or jumping between cinematic shots should
    // not produce an enormous impulse. Simulation work is frame-bounded.
    const h=Math.min(dt,.06);
    this.model.updateWorldMatrix(true,false);
    this.model.matrixWorld.decompose(this.position,this.worldRotation,this.scale);
    this.inverseWorld.copy(this.worldRotation).invert();
    this.forward.set(0,0,1).applyQuaternion(this.worldRotation);
    const yaw=Math.atan2(this.forward.x,this.forward.z);
    const travel=this.localVelocity.copy(this.position).sub(this.previousPosition);
    const discontinuity=!this.initialized||dt>.12||travel.length()>Math.max(.85,dt*12);
    let turn=0;
    if(discontinuity){travel.set(0,0,0);this.lastVelocity.set(0,0,0);this.acceleration.set(0,0,0);}
    else{
      travel.multiplyScalar(1/dt).applyQuaternion(this.inverseWorld).clampLength(0,7);
      const turnDelta=Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw));
      turn=clamp(turnDelta/dt/6,-1,1);
      this.acceleration.copy(travel).sub(this.lastVelocity).multiplyScalar(1/dt).clampLength(0,22);
    }
    this.previousPosition.copy(this.position);this.lastVelocity.copy(travel);this.yaw=yaw;this.initialized=true;
    const name=norm(clipName);
    const run=name.endsWith('run')||name.endsWith('sprint')||name.endsWith('chase');
    const walk=name.endsWith('walk')||name.endsWith('walking')||name.endsWith('patrol');
    const gait=run ? 1 : walk ? .57 : 0;
    const phase=2*Math.PI*clipTime/Math.max(.1,clipDuration);
    const steps=Math.max(1,Math.ceil(h*120)),step=h/steps;
    for(const j of this.joints){
      const {bone,side,limit}=j;
      const q=bone.parent.quaternion;
      this.angular.copy(j.previous).invert().multiply(q);
      const sign=this.angular.w<0?-1:1;
      const swing=discontinuity?0:clamp(this.angular.x*sign/dt*2,-4,4)/4;
      const sway=discontinuity?0:clamp(this.angular.z*sign/dt*2,-4,4)/4;
      j.previous.copy(q);
      const wave=Math.sin(phase+(side<0?0:Math.PI));
      const bounce=Math.cos(2*phase);
      // Relative airflow/acceleration, turn inertia, and cadence from the
      // currently playing skeletal animation, with small limb-pose follow.
      this.target.set(
        -.24*travel.x/7-.26*this.acceleration.x/22+.31*turn+.13*gait*wave,
        .12*gait*bounce,
        -.23*travel.z/7-.36*this.acceleration.z/22+.46*gait*wave
      );
      if(j.kind==='hem')this.target.y+=.12*gait;
      this.target.multiplyScalar(limit).applyQuaternion(j.toParent);
      if(j.kind==='sleeve'||j.kind==='trouser'){
        this.target.x+=limit*.33*sway;
        this.target.z-=limit*.48*swing;
      }
      this.target.clampLength(0,limit);
      // Damped spring, substepped for stability on low frame-rate phones.
      for(let i=0;i<steps;i++){
        j.velocity.addScaledVector(this.target, j.stiffness*step)
          .addScaledVector(j.offset,-j.stiffness*step)
          .multiplyScalar(Math.exp(-j.damping*step));
        j.offset.addScaledVector(j.velocity,step).clampLength(0,limit);
      }
      if(j.offset.lengthSq()<1e-10&&j.velocity.lengthSq()<1e-8){j.offset.set(0,0,0);j.velocity.set(0,0,0);}
      bone.position.copy(j.offset);
    }
  }
  reset(){
    this.initialized=false;
    for(const j of this.joints){j.offset.set(0,0,0);j.velocity.set(0,0,0);j.bone.position.set(0,0,0);j.previous.copy(j.bone.parent.quaternion);}
  }
}
