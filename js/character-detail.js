import * as THREE from 'three';
// One topology subdivision, with restrained tangent-plane smoothing. UV seams
// and original rig weights survive; cloth/brow joints are interpolated too.
export function subdivideSkinnedGeometry(g){
 const a=g.attributes,ix=g.index;if(!ix||!a.position||!a.normal||!a.skinIndex||!a.skinWeight||Object.keys(g.morphAttributes).length||g.groups.length>1)return null;
 const n=a.position.count,attrs={};for(const [k,v] of Object.entries(a)){if(v.isInterleavedBufferAttribute||!['position','normal','uv','uv1','skinIndex','skinWeight','color'].includes(k))return null;attrs[k]={src:v,out:Array.from(v.array)};}
 const edges=new Map(),tri=[];
 const p=new THREE.Vector3(),q=p.clone(),np=p.clone(),nq=p.clone(),mid=p.clone(),pa=p.clone(),pb=p.clone();
 function edge(i,j){
  const key=Math.min(i,j)*n+Math.max(i,j);if(edges.has(key))return edges.get(key);
  const out=attrs.position.out,idx=out.length/3;edges.set(key,idx);
  p.fromBufferAttribute(a.position,i);q.fromBufferAttribute(a.position,j);np.fromBufferAttribute(a.normal,i);nq.fromBufferAttribute(a.normal,j);
  mid.copy(p).add(q).multiplyScalar(.5);
  const dp=pa.copy(mid).sub(p).dot(np),dq=pb.copy(mid).sub(q).dot(nq);pa.copy(mid).addScaledVector(np,-dp);pb.copy(mid).addScaledVector(nq,-dq);
  pa.add(pb).multiplyScalar(.5).sub(mid);
  if(np.dot(nq)>.55){if(pa.length()>.008)pa.setLength(.008);mid.addScaledVector(pa,.65);}
  out.push(mid.x,mid.y,mid.z);np.add(nq);if(np.lengthSq()<1e-10)np.fromBufferAttribute(a.normal,i);np.normalize();attrs.normal.out.push(np.x,np.y,np.z);
  const weights=new Map();for(const v of [i,j])for(let k=0;k<4;k++){const z=a.skinIndex.array[v*4+k],w=a.skinWeight.array[v*4+k]*.5;weights.set(z,(weights.get(z)||0)+w);}
  const top=[...weights].sort((x,y)=>y[1]-x[1]).slice(0,4),sum=top.reduce((s,x)=>s+x[1],0)||1;
  for(let k=0;k<4;k++){attrs.skinIndex.out.push(top[k]?.[0]||0);attrs.skinWeight.out.push((top[k]?.[1]||0)/sum);}
  for(const [key,{src,out}] of Object.entries(attrs))if(!['position','normal','skinIndex','skinWeight'].includes(key))for(let k=0;k<src.itemSize;k++)out.push((src.array[i*src.itemSize+k]+src.array[j*src.itemSize+k])*.5);
  return idx;
 }
 for(let i=0;i<ix.count;i+=3){const x=ix.getX(i),y=ix.getX(i+1),z=ix.getX(i+2),xy=edge(x,y),yz=edge(y,z),zx=edge(z,x);tri.push(x,xy,zx,xy,y,yz,zx,yz,z,xy,yz,zx);}
 const detail=new THREE.BufferGeometry();
 for(const [k,{src,out}] of Object.entries(attrs))detail.setAttribute(k,new THREE.BufferAttribute(new src.array.constructor(out),src.itemSize,src.normalized));
 detail.setIndex(tri);detail.computeBoundingBox();detail.computeBoundingSphere();return detail;
}
export class CharacterDetail {
 constructor(root){this.parts=[];this.active=false;root.traverse(m=>{if(m.isSkinnedMesh&&!m.userData.dynamicGrip&&m.geometry.index?.count>=900)this.parts.push({mesh:m,base:m.geometry,high:undefined});});}
 update(enabled,distance){
  const want=enabled&&distance<(this.active?12:9);this.active=want;
  if(!want){for(const p of this.parts)p.mesh.geometry=p.base;return;}
  // Build at most one new part per rendered frame, no large startup stall.
  const next=this.parts.find(p=>p.high===undefined);
  if(next)next.high=subdivideSkinnedGeometry(next.base);
  for(const p of this.parts)if(p.high)p.mesh.geometry=p.high;
 }
 dispose(){for(const p of this.parts){p.mesh.geometry=p.base;p.high?.dispose();}}
}
