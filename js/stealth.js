// Sound travels through open tiles and around corners, not through solid walls.
// A closed door adds loss. A bounded Dijkstra search runs only for actual steps.
export function acousticDistance(map, doors, tile, sx, sz, ex, ez, maxRange) {
  const rows=map.length,cols=map[0].length;
  const cell=(x,z)=>[Math.floor(z/tile+rows/2),Math.floor(x/tile+cols/2)];
  const center=(r,c)=>[(c-cols/2+.5)*tile,(r-rows/2+.5)*tile];
  const open=(r,c)=>r>=0&&r<rows&&c>=0&&c<cols&&map[r][c]!=='1';
  const [sr,sc]=cell(sx,sz),[tr,tc]=cell(ex,ez);
  const direct=Math.hypot(sx-ex,sz-ez);
  if(direct>maxRange||!open(sr,sc)||!open(tr,tc))return Infinity;
  if(sr===tr&&sc===tc)return direct;
  const doorCost=new Map();
  for(const d of doors){
    const [ar,ac]=cell(d.x-d.sn*.1,d.z-d.cs*.1),[br,bc]=cell(d.x+d.sn*.1,d.z+d.cs*.1);
    const a=ar*cols+ac,b=br*cols+bc;
    if(a===b)continue;
    doorCost.set(Math.min(a,b)*rows*cols+Math.max(a,b),Math.max(0,1-Math.abs(d.angle)/(Math.PI/2))*8);
  }
  const start=sr*cols+sc,target=tr*cols+tc,dist=new Map([[start,0]]),queue=[[start,0]];
  const [startX,startZ]=center(sr,sc),[endX,endZ]=center(tr,tc);
  // Center routes approximate sound around corners; endpoint offsets avoid an
  // unnatural hard boundary when a player or enemy is beside a doorway.
  const correction=Math.min(tile*.9,Math.hypot(sx-startX,sz-startZ)+Math.hypot(ex-endX,ez-endZ));
  while(queue.length){
    let k=0;for(let i=1;i<queue.length;i++)if(queue[i][1]<queue[k][1])k=i;
    const [id,cost]=queue.splice(k,1)[0];if(cost!==dist.get(id))continue;
    if(cost>maxRange+correction)return Infinity;
    if(id===target)return Math.max(direct,cost-correction);
    const r=Math.floor(id/cols),c=id%cols;
    for(const [dr,dc] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nr=r+dr,nc=c+dc;if(!open(nr,nc))continue;
      const next=nr*cols+nc,edge=Math.min(id,next)*rows*cols+Math.max(id,next);
      const v=cost+tile+(doorCost.get(edge)||0);
      if(v<=maxRange+correction&&v<(dist.get(next)??Infinity)){dist.set(next,v);queue.push([next,v]);}
    }
  }
  return Infinity;
}
export function stepRadius(sprinting,room) {
  const multiplier=['lounge','bedroom','theater'].includes(room) ? 0.77 : ['workshop','generator'].includes(room) ? 1.12 : 1;
  return (sprinting?26:9)*multiplier;
}
