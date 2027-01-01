// Persistent player preferences; normalized touch layout per screen orientation.
export const PREFERENCE_KEY='mkr-preferences-v32';
export const CONTROL_IDS=['joy-zone','touch-use','touch-snap','touch-torch','touch-run'];
const bounds=(v,n,min,max)=>Number.isFinite(Number(v))&&v!==null?Math.max(min,Math.min(max,Number(v))):n;
const defaults=()=>({mode:'hard',map:{},music:62,voice:100,effects:100,brightness:125,sensitivity:100,graphics:'auto',colorGrade:true,touch:true,muted:false,layouts:{}});
export function loadPreferences(storage){
 const d=defaults();let src={};
 try{src=JSON.parse(storage?.getItem(PREFERENCE_KEY)||'{}')||{};}catch{}
 d.mode=['easy','hard','nightmare'].includes(src.mode)?src.mode:'hard';
 for(const key of ['easy','hard','nightmare'])if(typeof src.map?.[key]==='boolean')d.map[key]=src.map[key];
 for(const k of ['music','voice','effects'])d[k]=bounds(src[k],d[k],0,100);
 d.brightness=bounds(src.brightness,125,80,200);d.sensitivity=bounds(src.sensitivity,100,50,180);
 d.graphics=['auto','low','medium','high'].includes(src.graphics)?src.graphics:'auto';
 if(!src.graphicsV17&&d.graphics==='medium')d.graphics='auto';d.graphicsV17=true;
 d.colorGrade=src.colorGrade!==false;
 d.touch=src.touch!==false;d.muted=src.muted===true;
 for(const orientation of ['portrait','landscape']){
  const layout=src.layouts?.[orientation];if(!layout)continue;
  d.layouts[orientation]={};
  for(const id of CONTROL_IDS){const q=layout[id];if(q&&Number.isFinite(q.x)&&Number.isFinite(q.y))d.layouts[orientation][id]={x:bounds(q.x,.5,0,1),y:bounds(q.y,.75,0,1),size:bounds(q.size,1,.8,1.35),opacity:bounds(q.opacity,1,.4,1)};}
 }
 return d;
}
export function savePreferences(storage,prefs){try{storage?.setItem(PREFERENCE_KEY,JSON.stringify(prefs));return !!storage;}catch{return false;}}
export const orientation=(w,h)=>w>h?'landscape':'portrait';
export const pixelRatio=(quality,dpr=1)=>quality==='low'?Math.min(dpr,.85):quality==='high'?Math.min(dpr,2):Math.min(dpr,1.5);
export function controlDimensions(id,w,h,size=1){
 const phoneScale=Math.min(1,Math.max(.83,w/390));
 const scales=id==='joy-zone'?[118,118]:id==='touch-use'||id==='touch-snap'?[152,45]:[72,53];
 return {w:Math.max(44,scales[0]*phoneScale*size),h:Math.max(44,scales[1]*phoneScale*size)};
}
export function defaultLayout(w,h){
 const gap=8,edge=16,bottom=32;
 const joy=controlDimensions('joy-zone',w,h),use=controlDimensions('touch-use',w,h),small=controlDimensions('touch-run',w,h);
 const right=w-edge-use.w/2,sy=h-bottom-small.h/2,mid=sy-small.h/2-gap-use.h/2;
 const layout={
  'joy-zone':{x:(edge+joy.w/2)/w,y:(h-bottom-joy.h/2)/h},
  'touch-use':{x:right/w,y:(mid-use.h-gap)/h},
  'touch-snap':{x:right/w,y:mid/h},
  'touch-torch':{x:(w-edge-use.w+small.w/2)/w,y:sy/h},
  'touch-run':{x:(w-edge-small.w/2)/w,y:sy/h}
 };
 for(const id of CONTROL_IDS)Object.assign(layout[id],{size:1,opacity:1});
 return layout;
}
export function clampControl(id,q,w,h){
 const {w:width,h:height}=controlDimensions(id,w,h,q.size);
 return {...q,x:Math.max((width/2+7)/w,Math.min(1-(width/2+7)/w,q.x)),y:Math.max((height/2+7)/h,Math.min(1-(height/2+14)/h,q.y))};
}
export function effectiveLayout(saved,w,h){
 const fallback=defaultLayout(w,h),layout={};
 for(const id of CONTROL_IDS)layout[id]=clampControl(id,saved?.[id]||fallback[id],w,h);
 return layout;
}
export function intersects(id,q,layout,w,h){
 const d=controlDimensions(id,w,h,q.size);
 return CONTROL_IDS.some(other=>{if(other===id)return false;const b=layout[other],m=controlDimensions(other,w,h,b.size);return Math.abs((b.x-q.x)*w)<(d.w+m.w)/2+3&&Math.abs((b.y-q.y)*h)<(d.h+m.h)/2+3;});
}
