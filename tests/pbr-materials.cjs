const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
(async()=>{
 const THREE=await import(process.env.THREE_MODULE||'three');
 const src=fs.readFileSync(path.join(__dirname,'../js/game.js'),'utf8');
 const a=src.indexOf('    const palacePBRMaps='),b=src.indexOf('    function palaceFloorTexture(',a);
 assert(a>=0&&b>a);
 const env={THREE,assert,console,prefs:{graphics:'medium'}};
 vm.createContext(env);
 vm.runInContext(src.slice(a,b)+`
 const kinds=['wall','marble','wood','check','industrial','pavers','carpet','door','walnut','cloth','metal','painted','ceramic','plaster'];
 const base=new THREE.Texture();base.colorSpace=THREE.SRGBColorSpace;
 let bytes=0;
 for(const kind of kinds){
   const m=makePalacePBR(kind,{map:base}),p=palaceSurfaceMaps(kind);
   assert(m.isMeshStandardMaterial,kind);
   assert.strictEqual(m.map,base,kind+' albedo changed');
   assert.strictEqual(m.normalMap,p.normal);
   assert.strictEqual(m.roughnessMap,p.packed);
   assert.strictEqual(p.normal.colorSpace,THREE.NoColorSpace);
   assert.strictEqual(p.packed.colorSpace,THREE.NoColorSpace);
   assert(p.normal.generateMipmaps&&p.packed.generateMipmaps);
   assert(p.normal.image.width===128||p.normal.image.width===256);
   assert(p.packed.image.data.length===p.normal.image.data.length);
   let minR=255,maxR=0,minN=255,maxN=0,minM=255,maxM=0;
   for(let i=0;i<p.packed.image.data.length;i+=4){
      const nd=p.normal.image.data,rm=p.packed.image.data;
      minR=Math.min(minR,rm[i+1]);maxR=Math.max(maxR,rm[i+1]);
      minM=Math.min(minM,rm[i+2]);maxM=Math.max(maxM,rm[i+2]);
      minN=Math.min(minN,nd[i],nd[i+1]);maxN=Math.max(maxN,nd[i],nd[i+1]);
      assert(nd[i+2]>=127&&nd[i+3]===255&&rm[i+3]===255);
   }
   assert(maxR>minR,kind+' roughness map is flat');
   assert(maxN>minN,kind+' normal map is flat');
   if(kind==='wall'||kind==='industrial'){
      assert(m.metalnessMap===p.packed&&maxM>minM&&m.metalness===1);
   }else assert(!m.metalnessMap);
   assert.strictEqual(makePalacePBR(kind).normalMap,p.normal,kind+' maps not shared');
   bytes+=p.normal.image.data.byteLength+p.packed.image.data.byteLength;
 }
 assert(bytes<4*1024*1024,'texture memory budget exceeded');
 const wall=palacePBRMaterials[0].mat,normal=wall.normalMap,strength=wall.normalScale.x;
 applyPalacePBRQuality('low');
 for(const {mat,profile} of palacePBRMaterials){
   assert(!mat.normalMap&&!mat.roughnessMap&&!mat.metalnessMap&&!mat.envMap);
   assert.equal(mat.roughness,profile.rough);assert.equal(mat.metalness,profile.metal);
 }
 applyPalacePBRQuality('high');
 assert.strictEqual(wall.normalMap,normal);assert(wall.normalScale.x>strength);
 assert.strictEqual(wall.map,base);
 const metal=palacePBRMaterials.find(e=>e.kind==='metal').mat;
 assert(metal.envMap.mapping===THREE.EquirectangularReflectionMapping);
 assert(metal.envMapIntensity>0&&metal.metalness>.5);
 assert.equal(palacePBRMaps.size,kinds.length);
 console.log('PASS '+kinds.length+' procedural PBR families, shared linear normal/roughness/metalness channels, '+Math.round(bytes/1024)+' KiB before mipmaps, local reflections and live quality switching.');
 `,env);
})().catch(e=>{console.error(e);process.exit(1)});
