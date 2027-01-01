import * as THREE from 'three';
// Integrate a small number of samples through a floor-hugging mist field.
// No extra full-screen passes or textures; low graphics use stock depth fog.
// Color grading lives in the same material shader, immediately before fog.
// The background and distant fog therefore continue to match at the far plane.
const gradeFragment=`
if(palaceGrade>0.5){
 vec3 original=gl_FragColor.rgb;
 float lum=dot(original,vec3(0.2126,0.7152,0.0722));
 // Protect orange/skin tones, and keep a real black point (no lifted haze).
 float skin=smoothstep(0.015,0.18,original.r-original.b)
   *(1.0-smoothstep(0.13,0.30,original.r-original.g))
   *smoothstep(0.005,0.12,original.g-original.b);
 float shadows=1.0-smoothstep(0.10,0.54,lum);
 float highlights=smoothstep(0.30,0.78,lum)*(1.0-smoothstep(0.82,1.0,lum));
 vec3 graded=mix(vec3(lum),original,0.90+0.10*skin);
 graded*=mix(vec3(1.0),vec3(0.77,0.91,1.12),shadows*(1.0-0.60*skin));
 graded*=mix(vec3(1.0),vec3(1.10,1.035,0.86),highlights*(1.0-0.67*skin));
 // Preserve rich burgundy while slightly cooling orange-red surfaces.
 float red=smoothstep(0.08,0.28,original.r-original.g)*(1.0-smoothstep(0.02,0.15,original.g-original.b));
 graded=mix(graded,graded*vec3(0.98,0.79,1.02),red*0.65);
 graded*=0.94+0.06*smoothstep(0.20,0.75,lum);
 // A restrained crimson cast eases in/out on pursuit, never a flashing filter.
 graded*=mix(vec3(1.0),vec3(1.12,0.82,0.88),palaceChase*(1.0-0.45*skin));
 gl_FragColor.rgb=clamp(graded,0.0,1.0);
}
`;
export class PalaceFog {
 constructor(mobile=false){this.mobile=mobile;this.entries=new Map();this.tier='low';this.lastGradeTime=null;this.uniforms={palaceFogTime:{value:0},palaceFogActive:{value:0},palaceTorch:{value:0},palaceTorchDir:{value:new THREE.Vector3(0,0,-1)},palaceGrade:{value:0},palaceChase:{value:0}};}
 register(scene){scene.traverse(o=>{for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m?.fog&&!this.entries.has(m)){this.entries.set(m,{compile:m.onBeforeCompile,key:m.customProgramCacheKey});this.apply(m,this.entries.get(m));}});}
 setTier(tier){if(tier===this.tier)return;this.tier=tier;for(const [m,entry] of this.entries)this.apply(m,entry);}
 apply(m,entry){
  const samples=this.tier==='high'?(this.mobile?2:6):this.tier==='medium'?(this.mobile?1:3):0,uniforms=this.uniforms;
  m.onBeforeCompile=function(shader,renderer){
   entry.compile.call(this,shader,renderer);
   Object.assign(shader.uniforms,uniforms);
   shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform float palaceGrade,palaceChase;')
    .replace('#include <fog_fragment>',gradeFragment+'\n#include <fog_fragment>');
   if(!samples)return;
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
  // Keep the V0.2.1 color treatment when Classic is selected.
  if(palaceGrade<0.5){
   vec3 rgb=gl_FragColor.rgb;
   float luma=dot(rgb,vec3(0.2126,0.7152,0.0722));
   vec3 tint=mix(vec3(0.74,0.87,1.02),vec3(1.03,0.95,0.84),smoothstep(0.15,0.82,luma));
   gl_FragColor.rgb=mix(vec3(luma),rgb,0.86)*tint*(0.73+0.22*luma);
  }
  mistColor=mix(fogColor,vec3(0.18,0.23,0.31),0.34);
  mistColor=mix(mistColor,vec3(0.63,0.60,0.52),beam*0.28);
  gl_FragColor.rgb=mix(gl_FragColor.rgb,mistColor,localFog*0.49);
  mistColor=fogColor;
  fogFactor=mix(fogFactor,1.0,smoothstep(31.0,43.0,vFogDepth));
 }
 gl_FragColor.rgb=mix(gl_FragColor.rgb,mistColor,fogFactor);
#endif`);
  };
  m.customProgramCacheKey=()=>entry.key.call(m)+'|palaceGrade02|fog'+samples;
  m.needsUpdate=true;
 }
 // Grades all quality tiers using shared uniforms. No shader rebuild on chase
 // or settings toggle; cinematic and CCTV cameras can opt out independently.
 setGrade(now,enabled,chasing=false){
  const dt=this.lastGradeTime===null?0:Math.min(.20,Math.max(0,(now-this.lastGradeTime)*.001));
  this.lastGradeTime=now;this.uniforms.palaceGrade.value=enabled?1:0;
  const u=this.uniforms.palaceChase;
  if(!enabled){u.value=0;return;}
  const target=chasing?1:0;
  u.value+=(target-u.value)*(1-Math.exp(-dt*(chasing?4:2.5)));
  if(Math.abs(u.value-target)<.001)u.value=target;
 }
 update(camera,now,torch,active,grade=false,chasing=false){
  this.uniforms.palaceFogTime.value=now*.001;this.uniforms.palaceFogActive.value=active?1:0;this.uniforms.palaceTorch.value=torch?1:0;
  camera.getWorldDirection(this.uniforms.palaceTorchDir.value);this.setGrade(now,grade,chasing);
 }
}
