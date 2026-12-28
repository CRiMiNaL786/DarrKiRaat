// Direction tracking uses only observations that passed sight or acoustic tests.
export class EnemyTracker{
 constructor(){this.reset();}
 reset(){this.last=null;this.previous=null;this.vx=0;this.vz=0;this.seenAt=-Infinity;this.search=[];this.next=null;}
 observe(x,z,t,kind='sight'){
  if(!Number.isFinite(x+z+t))return;
  if(kind==='decoy'){this.previous=null;this.vx=0;this.vz=0;this.last={x,z,t,kind};this.search=[];return;}
  if(this.last&&t-this.last.t<.22&&kind===this.last.kind)return;
  const prev=this.last,dt=prev?t-prev.t:0;
  this.previous=prev;
  if(prev&&prev.kind!=='decoy'&&dt>=.15&&dt<=3){
   const vx=(x-prev.x)/dt,vz=(z-prev.z)/dt,mag=Math.hypot(vx,vz);
   if(mag<=9&&mag>.25){this.vx=vx;this.vz=vz;}else{this.vx=0;this.vz=0;}
  }else{this.vx=0;this.vz=0;}
  this.last={x,z,t,kind};if(kind==='sight')this.seenAt=t;this.search=[];
 }
 predict(t,valid,lead=1.15){
  if(!this.last)return null;
  const h=Math.min(2.1,Math.max(0,lead+Math.min(.75,Math.max(0,t-this.last.t)*.2)));
  let x=this.last.x,z=this.last.z;
  const m=Math.hypot(this.vx,this.vz),scale=m>0?Math.min(1,6.8/m):0;
  // Step along the observed direction, never through a wall, obstacle or safe zone.
  for(let k=.18;k<=h+.001;k+=.18){const nx=this.last.x+this.vx*k*scale,nz=this.last.z+this.vz*k*scale;if(!valid(nx,nz))break;x=nx;z=nz;}
  return {x,z};
 }
 plan(t,valid,candidates=[]){
  if(!this.last)return [];
  const p=this.predict(t,valid,1.45),last={x:this.last.x,z:this.last.z};
  const m=Math.hypot(this.vx,this.vz),dx=m?this.vx/m:0,dz=m?this.vz/m:0;
  const scored=candidates.filter(q=>valid(q.x,q.z)&&Math.hypot(q.x-last.x,q.z-last.z)<=14)
   .map(q=>({...q,score:(q.x-last.x)*dx+(q.z-last.z)*dz-Math.hypot(q.x-last.x,q.z-last.z)*.24})).sort((a,b)=>b.score-a.score);
  const out=[];
  for(const q of [p,last,...scored])if(q&&valid(q.x,q.z)&&out.every(o=>Math.hypot(o.x-q.x,o.z-q.z)>1.4)){out.push({x:q.x,z:q.z});if(out.length===4)break;}
  this.search=out;return out;
 }
}
