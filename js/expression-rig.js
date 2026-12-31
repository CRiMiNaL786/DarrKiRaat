// Small, original-model facial extension. Only the separate eyebrow meshes
// are reweighted; skin, scalp, eyes and the original GLBs are not replaced.
import * as THREE from 'three';
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const norm=n=>(n||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const fields=['getX','getY','getZ','getW'];
const PREFIX='RaazBrow_';
const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0);

// The exported hair primitive contains the two eyebrow components, the
// moustache and scalp. Identify connected components by position as well as
// triangle edges (UV seams duplicate vertices), not by a brittle vertex ID.
function eyebrowComponents(mesh,eyeY){
  const g=mesh.geometry,p=g.getAttribute('position'),ix=g.index;
  if(!p||!ix)return [];
  const parents=new Int32Array(p.count),seen=new Map();
  for(let i=0;i<p.count;i++)parents[i]=i;
  function find(i){while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
  function join(a,b){parents[find(b)]=find(a);}
  for(let i=0;i<p.count;i++){
    const key=[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x*1e5)).join(':');
    if(seen.has(key))join(i,seen.get(key));else seen.set(key,i);
  }
  for(let i=0;i<ix.count;i+=3){join(ix.getX(i),ix.getX(i+1));join(ix.getX(i),ix.getX(i+2));}
  const groups=new Map();
  for(let i=0;i<p.count;i++){const id=find(i);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(i);}
  const found=[];
  for(const vertices of groups.values()){
    const min=new THREE.Vector3(Infinity,Infinity,Infinity),max=new THREE.Vector3(-Infinity,-Infinity,-Infinity),v=new THREE.Vector3();
    for(const i of vertices){v.fromBufferAttribute(p,i);min.min(v);max.max(v);}
    const size=max.clone().sub(min),middle=max.clone().add(min).multiplyScalar(.5);
    if(vertices.length>=80&&vertices.length<=500&&size.x>.055&&size.x<.14&&size.y<.06&&size.z<.08&&middle.y>eyeY+.025&&middle.y<eyeY+.105&&middle.z>.10&&Math.abs(middle.x)>.04)
      found.push({vertices,side:middle.x<0?'L':'R'});
  }
  return found.length===2&&found[0].side!==found[1].side?found:[];
}
function bindWorld(skeleton,bone){
  const i=skeleton.bones.indexOf(bone);return i<0?null:skeleton.boneInverses[i].clone().invert();
}
function restQuaternion(skeleton,bone){
  const b=bindWorld(skeleton,bone),parent=bindWorld(skeleton,bone.parent);
  return b&&parent?new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(parent.invert().multiply(b))):bone.quaternion.clone();
}
export function installExpressionRig(model){
  let supported=false,hair=null,skin=null;const bones=new Map();
  model.traverse(o=>{
    if(['amaancharacter','mitramancharacter'].includes(norm(o.name)))supported=true;
    if(o.isBone)bones.set(norm(o.name),o);
    if(o.isSkinnedMesh&&o.skeleton){skin??=o.skeleton;if(['Silver hair','Dark espresso hair'].includes(o.material?.name))hair=o;}
  });
  if(!supported||!skin)return null;
  const head=bones.get('head'),jaw=bones.get('jaw'),eyes=['L','R'].map(s=>bones.get('eye'+s.toLowerCase()));
  if(!head||!jaw||eyes.some(e=>!e))return null;
  let brows=['L','R'].map(s=>model.getObjectByName(PREFIX+s)).filter(Boolean);
  if(brows.length!==2&&hair){
    const original=hair.skeleton,headIndex=original.bones.indexOf(head),eyeBind=bindWorld(skin,eyes[0]);
    const components=eyeBind?eyebrowComponents(hair,new THREE.Vector3().setFromMatrixPosition(eyeBind).y):[];
    if(headIndex>=0&&components.length===2){
      const g=hair.geometry.clone(),j=g.getAttribute('skinIndex'),w=g.getAttribute('skinWeight');
      if(j&&w&&components.every(c=>c.vertices.every(i=>fields.some(f=>j[f](i)===headIndex&&w[f](i)>.999)))){
        const newBones=original.bones.slice(),inverse=original.boneInverses.slice();brows=[];
        for(const c of components){
          const bone=new THREE.Bone();bone.name=PREFIX+c.side;head.add(bone);
          const index=newBones.length;newBones.push(bone);inverse.push(inverse[headIndex].clone());brows.push(bone);
          for(const i of c.vertices){j.setXYZW(i,index,0,0,0);w.setXYZW(i,1,0,0,0);}
        }
        j.needsUpdate=true;w.needsUpdate=true;hair.geometry=g;
        hair.bind(new THREE.Skeleton(newBones,inverse),hair.bindMatrix.clone());
      }else g.dispose();
    }
  }
  return new ExpressionRig(jaw,eyes,brows,skin);
}

// brow lift (L/R), eye openness, jaw baseline, gaze yaw, gaze pitch.
const EXPRESSIONS={
  neutral:[0,0,1,0,0,0],
  fear:[.85,.68,1.12,.23,0,.06],
  pursuit:[-.68,-.68,.77,.07,0,-.04],
  suspicious:[-.48,.64,.84,.025,.10,-.045],
  tired:[-.32,-.44,.75,.35,0,-.10],
  effort:[-.38,-.28,.85,.16,0,-.03],
  surprised:[1,.92,1.14,.46,0,.04],
  pose:[.44,.54,.94,.12,.015,0],
  speaking:[.22,.36,1,.035,.03,0],
};
export function expressionForState(state){
  const n=norm(state);
  if(n.includes('recover'))return 'tired';
  if(n==='run')return 'effort';
  if(n==='attack')return 'pursuit';
  if(n==='flash')return 'surprised';
  if(n.includes('pose'))return 'pose';
  if(n==='lookaround')return 'suspicious';
  if(n==='speak')return 'speaking';
  return 'neutral';
}
class ExpressionRig{
  constructor(jaw,eyes,brows,skin){
    this.jaw=jaw;this.jawRest=restQuaternion(skin,jaw);
    this.eyes=eyes.map(b=>({b,q:restQuaternion(skin,b),scale:new THREE.Vector3(1,1,1)}));
    this.brows=brows;this.values=[...EXPRESSIONS.neutral];this.amount=0;this.time=0;this.blinkTime=2.2;this.blink=0;
    this.q=new THREE.Quaternion();this.q2=new THREE.Quaternion();
  }
  update(dt,speech=0,state='neutral',lookYaw=0){
    dt=clamp(dt,0,.08);this.time+=dt;
    const goal=EXPRESSIONS[state]||EXPRESSIONS.neutral;
    speech=clamp(speech);this.amount=THREE.MathUtils.lerp(this.amount,speech,1-Math.exp(-dt*(speech>this.amount?26:16)));
    for(let i=0;i<this.values.length;i++)this.values[i]=THREE.MathUtils.lerp(this.values[i],goal[i],1-Math.exp(-dt*11));
    const [left,right,open,jaw,gaze,pitch]=this.values;
    const talkPulse=this.amount*(.65+.35*Math.sin(this.time*11));
    for(const b of this.brows){
      const l=b.name.endsWith('L'),lift=(l?left:right)+talkPulse*.26;
      b.position.set((state==='pursuit'?(l ? .0015 : -.0015):0),clamp(lift,-1,1.2)*.0105,-Math.max(0,lift)*.0015);
    }
    this.jaw.quaternion.copy(this.jawRest).multiply(this.q.setFromAxisAngle(X,clamp(.25*this.amount+.11*jaw,0,.31)));
    this.blinkTime-=dt;
    if(this.blinkTime<=0){this.blink=.155;this.blinkTime=(state==='tired'?1.7:2.5)+Math.random()*1.7;}
    let blink=0;
    if(this.blink>0){this.blink=Math.max(0,this.blink-dt);blink=Math.sin(Math.PI*(1-this.blink/.155));}
    const eyeYaw=clamp(gaze+lookYaw*.26+(state==='suspicious'?Math.sin(this.time*1.8)*.075:.012*Math.sin(this.time*2.4)),-.19,.19);
    for(const {b,q,scale} of this.eyes){
      b.quaternion.copy(q).multiply(this.q.setFromAxisAngle(Y,eyeYaw)).multiply(this.q2.setFromAxisAngle(X,pitch));
      b.scale.copy(scale);b.scale.y=clamp(open*(1-.92*blink),.07,1.15);
    }
  }
}
