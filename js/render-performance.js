// Keep the phone's pixel workload bounded; Auto prioritizes stable gameplay.
export const effectiveTier=(choice,touch)=>choice==='auto'?(touch?'low':'medium'):choice;
export class AdaptiveResolution {
 constructor(choice,touch,dpr){this.touch=touch;this.dpr=dpr;this.select(choice);}
 select(choice){this.choice=choice;this.tier=effectiveTier(choice,this.touch);this.max=Math.min(this.dpr,this.tier==='low'?.85:this.tier==='medium'?(this.touch?1.05:1.5):(this.touch?1.25:2));this.ratio=this.max;this.min=Math.min(this.max,this.touch?(choice==='high'?.7:.5):.7);this.reset();}
 reset(){this.elapsed=0;this.frames=0;this.fast=0;}
 sample(dt){
  if((this.choice!=='auto'&&!this.touch)||dt<=0||dt>1){this.reset();return false;}
  this.elapsed+=Math.min(dt,.5);this.frames++;
  if(this.elapsed<2)return false;
  const fps=this.frames/this.elapsed;this.elapsed=0;this.frames=0;
  let next=this.ratio;
  if(fps<29){next=Math.max(this.min,this.ratio-.1);this.fast=0;}
  else if(fps>50){if(++this.fast>=3){next=Math.min(this.max,this.ratio+.05);this.fast=0;}}
  else this.fast=0;
  if(Math.abs(next-this.ratio)<.001)return false;
  this.ratio=next;return true;
 }
}
// Per-sector bounds allow Three's frustum to discard offscreen geometry rather
// than drawing every instance of a wall/floor across the entire mansion.
export function partitionStaticScene(THREE,scene,excluded=[],sectorSize=20){
 const skip=new Set(excluded.filter(Boolean)),m=new THREE.Matrix4(),color=new THREE.Color(),p=new THREE.Vector3();
 const stats={split:0,instances:0,batchMeshes:0,batches:0};
 scene.updateMatrixWorld(true);
 const fixed=o=>{for(let q=o;q&&q!==scene;q=q.parent)if(skip.has(q)||!q.visible)return false;return true;};
 for(const o of [...scene.children]){
  if(!o.isInstancedMesh||o.count<100||!fixed(o)||o.geometry.morphAttributes.position||o.material.transparent)continue;
  const cells=new Map();
  for(let i=0;i<o.count;i++){o.getMatrixAt(i,m);p.setFromMatrixPosition(m);p.applyMatrix4(o.matrixWorld);const key=Math.floor(p.x/sectorSize)+','+Math.floor(p.z/sectorSize);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);}
  if(cells.size<4)continue;
  for(const indices of cells.values()){
   const b=new THREE.InstancedMesh(o.geometry,o.material,indices.length);
   b.name=o.name+' sector';b.position.copy(o.position);b.quaternion.copy(o.quaternion);b.scale.copy(o.scale);b.castShadow=o.castShadow;b.receiveShadow=o.receiveShadow;b.renderOrder=o.renderOrder;b.layers.mask=o.layers.mask;
   indices.forEach((i,j)=>{o.getMatrixAt(i,m);b.setMatrixAt(j,m);if(o.instanceColor){o.getColorAt(i,color);b.setColorAt(j,color);}});
   b.computeBoundingSphere();scene.add(b);
  }
  scene.remove(o);o.dispose();stats.split++;stats.instances+=o.count;
 }
 // All these static boxes have the same UV topology. Combine only opaque,
 // non-animated geometry; leave interactive leaves, supports and props alone.
 scene.updateMatrixWorld(true);
 const groups=new Map();
 scene.traverse(o=>{
  if(!o.isMesh||o.isInstancedMesh||o.isSkinnedMesh||!fixed(o)||Array.isArray(o.material)||o.material.transparent||o.material.alphaTest||o.geometry.type!=='BoxGeometry'||o.geometry.morphAttributes.position||o.matrixWorld.determinant()<=0)return;
  const q=o.geometry.parameters;if(q.widthSegments!==1||q.heightSegments!==1||q.depthSegments!==1)return;
  p.setFromMatrixPosition(o.matrixWorld);
  const key=[o.material.uuid,Math.floor(p.x/sectorSize),Math.floor(p.z/sectorSize),o.castShadow,o.receiveShadow,o.renderOrder,o.layers.mask].join('|');
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(o);
 });
 const unit=new THREE.BoxGeometry(1,1,1);
 for(const objects of groups.values()){
  if(objects.length<3)continue;
  const first=objects[0],b=new THREE.InstancedMesh(unit,first.material,objects.length);
  b.name='Static furnishing batch';b.castShadow=first.castShadow;b.receiveShadow=first.receiveShadow;b.renderOrder=first.renderOrder;b.layers.mask=first.layers.mask;
  objects.forEach((o,i)=>{const q=o.geometry.parameters;b.setMatrixAt(i,m.copy(o.matrixWorld).multiply(new THREE.Matrix4().makeScale(q.width,q.height,q.depth)));});
  b.computeBoundingSphere();scene.add(b);objects.forEach(o=>o.removeFromParent());stats.batchMeshes+=objects.length;stats.batches++;
 }
 return stats;
}
