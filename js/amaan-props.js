import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
const std=(c,r=.52,m=.04)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});
const rubber=std(0x121718,.9),housing=std(0x292b2e,.55,.35),metal=std(0x717b80,.32,.8),
black=std(0x080b0d,.65,.25),red=std(0xc24830,.45,.3),ring=std(0x353f45,.35,.75);
const glass=new THREE.MeshPhysicalMaterial({color:0x152c39,roughness:.14,metalness:.45,clearcoat:.75,clearcoatRoughness:.13});
const lightGlass=new THREE.MeshStandardMaterial({color:0xd5e4ec,emissive:0xc8eaff,emissiveIntensity:0,metalness:.12,roughness:.22});
const flashGlass=new THREE.MeshStandardMaterial({color:0xe4e8d7,emissive:0xcdeaff,emissiveIntensity:0,roughness:.25});
const mesh=(g,geo,mat,x,y,z)=>{let o=new THREE.Mesh(geo,mat);o.position.set(x,y,z);g.add(o);return o};
const box=(g,w,h,d,mat,x=0,y=0,z=0)=>mesh(g,new THREE.BoxGeometry(w,h,d),mat,x,y,z);
function rounded(g,w,h,d,r,mat,x,y,z){
 const s=new THREE.Shape(),a=w/2,b=h/2;r=Math.min(r,a*.95,b*.95);
 s.moveTo(-a+r,-b);s.lineTo(a-r,-b);s.quadraticCurveTo(a,-b,a,-b+r);s.lineTo(a,b-r);s.quadraticCurveTo(a,b,a-r,b);s.lineTo(-a+r,b);s.quadraticCurveTo(-a,b,-a,b-r);s.lineTo(-a,-b+r);s.quadraticCurveTo(-a,-b,-a+r,-b);
 let geo=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:r*.18,bevelThickness:r*.18,curveSegments:4});
 geo.translate(0,0,-d/2);return mesh(g,geo,mat,x,y,z);
}
function cyl(g,r1,r2,len,mat,x,y,z,axis='z',segments=24){
 let o=mesh(g,new THREE.CylinderGeometry(r1,r2,len,segments,1),mat,x,y,z);
 if(axis==='z')o.rotation.x=Math.PI/2;else if(axis==='x')o.rotation.z=-Math.PI/2;return o;
}
function tor(g,r,t,mat,x,y,z,axis='z'){
 let o=mesh(g,new THREE.TorusGeometry(r,t,8,30),mat,x,y,z);if(axis==='x')o.rotation.y=Math.PI/2;else if(axis==='y')o.rotation.x=Math.PI/2;return o;
}
function labelTexture(draw,w=256,h=128){
 let c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);let tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;return tex;
}
function lcd(g){
 const tex=labelTexture((c,w,h)=>{c.fillStyle='#11282d';c.fillRect(0,0,w,h);let grad=c.createLinearGradient(0,0,0,h);grad.addColorStop(0,'#1c3545');grad.addColorStop(1,'#121c20');c.fillStyle=grad;c.fillRect(4,4,w-8,h-8);c.fillStyle='#746953';c.fillRect(85,31,85,67);c.fillStyle='#352c20';c.fillRect(102,43,51,55);c.strokeStyle='#caf4d7';c.lineWidth=1.6;c.strokeRect(99,42,58,46);c.fillStyle='#e5fff2';c.font='bold 14px monospace';c.fillText('● REC',10,19);c.fillText('03:18',183,19);c.font='12px monospace';c.fillText('ISO 800',10,117);c.fillText('1080p',190,117);});
 return new THREE.MeshBasicMaterial({map:tex});
}
// Batch static meshes by material. Dozens of small ring/grip details become
// a handful of draw calls rather than burdening Android GPUs.
function batch(g){
 const groups=new Map();g.updateMatrixWorld(true);
 for(const child of [...g.children])if(child.isMesh){
  const list=groups.get(child.material)||[];list.push(child);groups.set(child.material,list);
 }
 for(const [mat,parts] of groups){
  if(parts.length<2)continue;
  const geometries=parts.map(m=>{m.updateMatrix();let geo=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();geo.applyMatrix4(m.matrix);return geo;});
  const merged=mergeGeometries(geometries);geometries.forEach(x=>x.dispose());
  if(!merged)continue;
  const out=new THREE.Mesh(merged,mat);g.add(out);parts.forEach(m=>{m.removeFromParent();m.geometry.dispose()});
 }
}
function cameraModel(){
 const g=new THREE.Group();g.name='Reporter mirrorless camera';
 // A grippy right shoulder; body extends toward the centre of the reporter.
 rounded(g,.155,.095,.061,.012,housing,-.045,.026,.036);
 rounded(g,.052,.103,.067,.012,rubber,.020,.010,.043);
 for(let j=0;j<8;j++)rounded(g,.030,.003,.005,.001,rubber,.028,-.026+j*.009,.080);
 rounded(g,.055,.027,.042,.005,housing,-.042,.082,.028);rounded(g,.038,.018,.008,.004,black,-.042,.080,-.001);
 // Multi-ring optics, focus grip, recessed tinted lens.
 let lx=-.058,ly=.026;
 cyl(g,.039,.039,.021,ring,lx,ly,.076);cyl(g,.036,.041,.034,housing,lx,ly,.101);
 cyl(g,.040,.040,.027,rubber,lx,ly,.122);
 for(let i=0;i<28;i++){let a=i*Math.PI/14;let o=box(g,.005,.008,.024,ring,lx+Math.cos(a)*.039,ly+Math.sin(a)*.039,.121);o.rotation.z=a;}
 cyl(g,.043,.043,.012,metal,lx,ly,.142);cyl(g,.038,.038,.006,black,lx,ly,.150);
 cyl(g,.030,.030,.004,glass,lx,ly,.155);tor(g,.035,.0023,ring,lx,ly,.154);
 rounded(g,.018,.009,.005,.002,glass,lx+.008,ly+.012,.159);
 rounded(g,.035,.018,.009,.004,flashGlass,-.044,.084,.056);
 const eye=rounded(g,.008,.006,.005,.002,red,.014,.075,.071);
 // Rear screen and recording indicator, top shutter and dial.
 rounded(g,.098,.065,.006,.005,black,-.053,.022,.002);
 let screen=mesh(g,new THREE.PlaneGeometry(.087,.053),lcd(g),-.053,.022,-.0025);screen.rotation.y=Math.PI;
 cyl(g,.013,.013,.005,metal,.018,.069,.042,'y');cyl(g,.009,.009,.004,black,.018,.073,.042,'y');
 cyl(g,.012,.012,.006,ring,-.093,.075,.020,'y');
 for(let j=0;j<3;j++)cyl(g,.0038,.0038,.003,metal,.009,.005+j*.013,.003);
 const lugs=[];
 for(const x of [-.127,.052]){
  const side=Math.sign(x);
  rounded(g,.012,.023,.017,.003,metal,x-side*.003,.063,.023);
  tor(g,.009,.0025,metal,x,.070,.023,'z');
  const lug=new THREE.Object3D();lug.position.set(x,.073,.023);g.add(lug);lugs.push(lug);
 }
 const lens=new THREE.Object3D();lens.position.set(lx,ly,.164);g.add(lens);
 const flash=new THREE.Object3D();flash.position.set(-.044,.084,.064);g.add(flash);
 batch(g);return {g,lens,flash,lugs};
}
function torchModel(){
 const g=new THREE.Group();g.name='Handheld LED torch';
 // Cylinder lies across the curled fingers. +X is the light direction.
 cyl(g,.023,.023,.163,rubber,-.014,0,0,'x');
 for(let j=0;j<10;j++)tor(g,.022,.0021,ring,-.087+j*.015,0,0,'x');
 cyl(g,.023,.025,.012,metal,-.103,0,0,'x');cyl(g,.022,.022,.014,housing,-.113,0,0,'x');
 cyl(g,.034,.023,.032,housing,.084,0,0,'x');cyl(g,.033,.033,.039,ring,.114,0,0,'x');
 for(let j=0;j<16;j++){let a=j*Math.PI/8;let o=box(g,.022,.008,.005,black,.111,.030*Math.cos(a),.030*Math.sin(a));o.rotation.x=a;}
 cyl(g,.036,.036,.009,metal,.137,0,0,'x');
 cyl(g,.030,.030,.005,black,.143,0,0,'x');
 // A concentric reflector and LED emitter stay visible when switched off.
 cyl(g,.026,.026,.004,metal,.146,0,0,'x');cyl(g,.021,.021,.003,lightGlass,.149,0,0,'x');
 cyl(g,.010,.010,.004,black,.151,0,0,'x');cyl(g,.005,.005,.003,lightGlass,.153,0,0,'x');
 tor(g,.031,.002,black,.148,0,0,'x');
 rounded(g,.018,.010,.012,.003,ring,.041,.023,0);
 box(g,.011,.006,.009,red,.041,.029,0);
 const lens=new THREE.Object3D();lens.position.set(.155,0,0);g.add(lens);
 batch(g);return {g,lens};
}
function isRigid(j,w,i,joint){for(let k=0;k<4;k++)if(j.array[i*4+k]===joint&&w.array[i*4+k]>.99)return true;return false}
export function replaceBakedCameraAndCurlHands(model){
 // Only original camera primitives are discarded. Shoes and wrist straps
 // share materials but are weighted to different bones.
 let removed=0,curled=0,gripMeshes=[];
 model.traverse(n=>{
  if(!n.isSkinnedMesh||!n.geometry.index)return;
  const geo=n.geometry, a=geo.attributes;
  const right=n.skeleton.bones.findIndex(b=>b.name.toLowerCase().replace(/[^a-z]/g,'')==='handr'),left=n.skeleton.bones.findIndex(b=>b.name.toLowerCase().replace(/[^a-z]/g,'')==='handl');
  if(right<0||left<0)return;
  const skin=n.material?.name==='Warm terracotta skin';
  if(!skin){
    let ix=geo.index.array,out=[];
    for(let i=0;i<ix.length;i+=3){
      if([ix[i],ix[i+1],ix[i+2]].every(j=>isRigid(a.skinIndex,a.skinWeight,j,right)))removed++;
      else out.push(ix[i],ix[i+1],ix[i+2]);
    }
    if(out.length!==ix.length){const g=geo.clone();g.setIndex(out);n.geometry=g;}
    return;
  }
  // Recover disconnected original finger surfaces; preserve the palm, thumbs,
  // arm and face. Bend each finger around the physical handle in bind space.
  const ps=a.position,ix=geo.index.array,parents=new Int32Array(ps.count).fill(-1),seen=new Map();
  const get=(i)=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i]}return i};
  const join=(i,j)=>{i=get(i);j=get(j);if(i!==j)parents[j]=i};
  for(let i=0;i<ps.count;i++){
   if(!isRigid(a.skinIndex,a.skinWeight,i,right)&&!isRigid(a.skinIndex,a.skinWeight,i,left))continue;
   parents[i]=i;let key=[ps.getX(i),ps.getY(i),ps.getZ(i)].map(v=>Math.round(v*1e5)).join(':');if(seen.has(key))join(i,seen.get(key));else seen.set(key,i);
  }
  for(let i=0;i<ix.length;i+=3)if([ix[i],ix[i+1],ix[i+2]].every(j=>parents[j]>=0)){join(ix[i],ix[i+1]);join(ix[i],ix[i+2]);}
  const groups=new Map();for(let i=0;i<ps.count;i++)if(parents[i]>=0){let p=get(i);if(!groups.has(p))groups.set(p,[]);groups.get(p).push(i);}
  let g=geo.clone(),p=g.attributes.position,rightVertices=[];
  for(const group of groups.values()){
   let ymin=1,ymax=-1,zmin=1,zmax=-1,xmin=1,xmax=-1;
   for(const i of group){ymin=Math.min(ymin,p.getY(i));ymax=Math.max(ymax,p.getY(i));zmin=Math.min(zmin,p.getZ(i));zmax=Math.max(zmax,p.getZ(i));xmin=Math.min(xmin,p.getX(i));xmax=Math.max(xmax,p.getX(i));}
   if(group.length<100||group.length>220||ymax-ymin<.05||xmax-xmin>.029||zmax-zmin>.037)continue;
   let base=ymax-.004,zc=(zmin+zmax)/2,R=.032;
   if(isRigid(a.skinIndex,a.skinWeight,group[0],right))rightVertices.push(...group);
   for(const i of group){let u=base-p.getY(i);if(u<0)continue;let theta=Math.min(2.0,u/R),dz=p.getZ(i)-zc;p.setY(i,base-R*Math.sin(theta)+dz*Math.sin(theta));p.setZ(i,zc+R*(1-Math.cos(theta))+dz*Math.cos(theta));}
   curled++;
  }
  p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();n.geometry=g;
  if(rightVertices.length){
   n.userData.dynamicGrip=true;
   const pos0=geo.attributes.position,normal0=geo.attributes.normal,normal1=g.attributes.normal;
   const vertices=rightVertices.map(i=>({i,from:[pos0.getX(i),pos0.getY(i),pos0.getZ(i)],to:[p.getX(i),p.getY(i),p.getZ(i)],n0:[normal0.getX(i),normal0.getY(i),normal0.getZ(i)],n1:[normal1.getX(i),normal1.getY(i),normal1.getZ(i)]}));
   gripMeshes.push({p,n:normal1,vertices});
  }
 });
 let last=-1;
 return {removed,curled,releaseVertices:gripMeshes.reduce((n,g)=>n+g.vertices.length,0),setGrip(grip){
   grip=.20+.80*THREE.MathUtils.clamp(grip,0,1);
   if(Math.abs(grip-last)<.008)return;last=grip;
   for(const {p,n,vertices} of gripMeshes){
    for(const v of vertices){const f=(a,b)=>a+(b-a)*grip;p.setXYZ(v.i,...v.from.map((a,j)=>f(a,v.to[j])));n.setXYZ(v.i,...v.n0.map((a,j)=>f(a,v.n1[j])));}
    p.needsUpdate=true;n.needsUpdate=true;
   }
 }};
}
export function installEquipment(model,pose){
 const skin=[];model.traverse(n=>{if(n.isSkinnedMesh&&n.skeleton)skin.push(n.skeleton)});
 let skeleton=skin[0];
 const camera=cameraModel(),torch=torchModel();
 function mount(prop,side,position,rotation){
   let hand=pose['hand.'+side],index=skeleton.bones.findIndex(b=>b.name.toLowerCase().replace(/[^a-z]/g,'')==='hand'+side.toLowerCase());
   let bind=new THREE.Matrix4().copy(skeleton.boneInverses[index]).invert();
   prop.g.matrix.copy(bind.invert().multiply(new THREE.Matrix4().makeTranslation(...position)).multiply(rotation));
   prop.g.matrix.decompose(prop.g.position,prop.g.quaternion,prop.g.scale);hand.add(prop.g);
   return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().copy(skeleton.boneInverses[index]).invert());
 }
 // Both devices now sit diagonally across the palm instead of requiring the wrist to turn 90 degrees.
 const binds={R:mount(camera,'R',[.347,.674,.048],new THREE.Matrix4().makeRotationX(.94)),L:mount(torch,'L',[-.347,.665,.048],new THREE.Matrix4().makeRotationZ(-1.03))};
 return {camera,torch,binds,setLit(on){lightGlass.emissiveIntensity=on?2.6:0;},setFlash(v){flashGlass.emissiveIntensity=v*5;}};
}
