import * as THREE from 'three';
// Integrate a small number of samples through a floor-hugging mist field.
// No extra full-screen passes or textures; low graphics use stock depth fog.
export class PalaceFog {
 constructor(mobile=false){this.mobile=mobile;this.entries=new Map();this.tier='low';this.uniforms={palaceFogTime:{value:0},palaceFogActive:{value:0},palaceTorch:{value:0},palaceTorchDir:{value:new THREE.Vector3(0,0,-1)}};}
 register(scene){scene.traverse(o=>{for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m?.fog&&!this.entries.has(m)){this.entries.set(m,{compile:m.onBeforeCompile,key:m.customProgramCacheKey});this.apply(m,this.entries.get(m));}});}
 setTier(tier){if(tier===this.tier)return;this.tier=tier;for(const [m,entry] of this.entries)this.apply(m,entry);}
 apply(m,entry){
  const samples=this.tier==='high'?(this.mobile?2:6):this.tier==='medium'?(this.mobile?1:3):0,uniforms=this.uniforms;
  if(!samples){m.onBeforeCompile=entry.compile;m.customProgramCacheKey=entry.key;m.needsUpdate=true;return;}
  m.onBeforeCompile=function(shader,renderer){
   entry.compile.call(this,shader,renderer);
   Object.assign(shader.uniforms,uniforms);
   shader.vertexShader=shader.vertexShader.replace('#include <fog_pars_vertex>','#include <fog_pars_vertex>\n#ifdef USE_FOG\nvarying vec3 vPalaceWorld;\n#endif')
    .replace('#include <fog_vertex>',`#include <fog_vertex>
#ifdef USE_FOG
 vec4 palacePosition=vec4(transformed,1.0);
 #ifdef USE_INSTANCING
 palacePosition=instanceMatrix*palacePosition;
 #endif
 vPalaceWorld=(modelMatrix*palacePosition).xyz;
#endif`);
   shader.fragmentShader=shader.fragmentShader.replace('#include <fog_pars_fragment>',`#include <fog_pars_fragment>
#ifdef USE_FOG
 varying vec3 vPalaceWorld;
 uniform float palaceFogTime,palaceFogActive,palaceTorch;
 uniform vec3 palaceTorchDir;
#endif`).replace('#include <fog_fragment>',`#ifdef USE_FOG
 #ifdef FOG_EXP2
 float fogFactor=1.0-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
 #else
 float fogFactor=smoothstep(fogNear,fogFar,vFogDepth);
 #endif
 vec3 mistColor=fogColor;
 if(palaceFogActive>0.5){
  vec3 delta=vPalaceWorld-cameraPosition;
  float rayLength=length(delta);
  vec3 ray=delta/max(rayLength,0.0001);
  float span=min(rayLength,38.0);
  float optical=0.0;
  for(int i=0;i<${samples};i++){
   vec3 samplePos=cameraPosition+ray*(float(i)+0.5)*span/${samples}.0;
   float wisps=0.72+0.28*sin(samplePos.x*0.44+samplePos.z*0.31+palaceFogTime*0.19);
   optical+=exp(-max(samplePos.y-0.15,0.0)*1.05)*wisps;
  }
  float localFog=(1.0-exp(-0.075*optical*span/${samples}.0));
  float beam=smoothstep(0.83,0.98,dot(ray,palaceTorchDir))*palaceTorch*exp(-rayLength*0.045);
  // Grade display-space color before the fog so distant pixels match the clear color.
  vec3 rgb=gl_FragColor.rgb;
  float luma=dot(rgb,vec3(0.2126,0.7152,0.0722));
  vec3 tint=mix(vec3(0.74,0.87,1.02),vec3(1.03,0.95,0.84),smoothstep(0.15,0.82,luma));
  gl_FragColor.rgb=mix(vec3(luma),rgb,0.86)*tint*(0.73+0.22*luma);
  mistColor=mix(fogColor,vec3(0.18,0.23,0.31),0.34);
  mistColor=mix(mistColor,vec3(0.63,0.60,0.52),beam*0.28);
  gl_FragColor.rgb=mix(gl_FragColor.rgb,mistColor,localFog*0.49);
  mistColor=fogColor;
  fogFactor=mix(fogFactor,1.0,smoothstep(31.0,43.0,vFogDepth));
 }
 gl_FragColor.rgb=mix(gl_FragColor.rgb,mistColor,fogFactor);
#endif`);
  };
  m.customProgramCacheKey=()=>entry.key.call(m)+'|palaceFog'+samples;
  m.needsUpdate=true;
 }
 update(camera,now,torch,active){this.uniforms.palaceFogTime.value=now*.001;this.uniforms.palaceFogActive.value=active?1:0;this.uniforms.palaceTorch.value=torch?1:0;camera.getWorldDirection(this.uniforms.palaceTorchDir.value);}
}
