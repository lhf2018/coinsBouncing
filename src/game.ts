import R from '@dimforge/rapier2d-compat';
import {tokenRadius} from './token';
export const slots = [[75,270],[195,270],[315,270],[135,367],[255,367],[75,464],[195,464],[315,464]];
export const goals = [300n,1800n,7000n];
export const speeds = [100,120,150,180,210];
const gravity=9,drag=.18;
const speedCost = 100n;
const gearCost = 180n;
export const slotCost = [100n,180n,300n,500n,800n];
const purchasePool = [1, 2, -110, -120] as const;
const legacyMultiplier = -1;
const rewardMultiplier = -120;
const maxMultiplier = 200;
const multiplierPercent = (piece:number) => -piece;
export const label = (piece:number) => piece < 0 ? '×' + multiplierPercent(piece) / 100 : '+' + piece;
function isPiece(piece:number) {
  return [-1,0,1,2,4,8,16,32,64,128,256].includes(piece)
    || Number.isInteger(piece) && piece <= -110 && piece >= -maxMultiplier && piece % 10 === 0;
}
function mergedPiece(piece:number) {
  if (piece > 0) return piece < 256 ? piece * 2 : 0;
  const percent = multiplierPercent(piece);
  if (percent >= maxMultiplier) return 0;
  return -(Math.floor(percent / 10) * 10 + 10);
}
export function cash(n:bigint) {
 for(const [unit,suffix] of [[1000000000n,'B'],[1000000n,'M'],[1000n,'K']] as const) if(n>=unit){
  const decimals=String(n%unit*100n/unit).padStart(2,'0').replace(/0+$/,'');
  return String(n/unit)+(decimals?'.'+decimals:'')+suffix;
 }
 return String(n);
}
const initial=()=>({wallet:40n,income:0n,stage:0,speed:0,gears:0,bought:0,reward:false,guide:0,visited:false,board:[0,2,0,0,0,0,0,0],bag:[2,0,0,0,0,0],open:[true,true,true,false,false,false,false,false]});
type State=ReturnType<typeof initial>;
export type Place={area:'board'|'bag';index:number};
type Coin={body:R.RigidBody;spacing:R.Collider;value:bigint;born:number;hits:number;last:Map<number,number>;x:number;y:number;vx:number;vy:number;impactTick:number;spin:number;spinStart:number;axis:number;scaleStart:number;impact:number;flightScale:number;flightEnd:number;stuckTicks:number};
export function coinScale(coin:Coin,tick:number){
 const age=Math.max(0,tick-coin.impactTick+1);
 const peak=Math.max(coin.scaleStart,1.45+Math.min(.25,coin.impact*.02));
 if(age<6)return peak-(peak-coin.scaleStart)*(1-age/6)**2;
 const t=Math.max(0,Math.min(1,(age-12)/30));
 return 1+(peak-1)*(1-t*t*(3-2*t));
}
export function coinAngle(coin:Coin, tick:number){
 // Carry angular momentum into a smooth stop with the amount upright.
 const turn=2*Math.PI;
 const target=Math.round((coin.spinStart+coin.spin*.36)/turn)*turn;
 const duration=Math.min(1.35,.78+Math.abs(target-coin.spinStart)*.035);
 const t=Math.min(1,Math.max(0,tick-coin.impactTick+1)/(60*duration));
 return coin.spinStart+(target-coin.spinStart)*t*t*(3-2*t)+coin.spin*duration*t*(1-t)**2;
}
const keys=['mint.0','mint.1'];
function decode(raw:string|null){
 try {
  const record=JSON.parse(raw??'null');
  if(!record || ![1,2].includes(record.version) || !Number.isSafeInteger(record.rev) || record.rev<0) return;
  const s=record.state; const state={...initial(),...s} as State;
  for(const key of ['wallet','income'] as const){ if(typeof s[key]!=='string'||!/^\d{1,256}$/.test(s[key])) return; state[key]=BigInt(s[key]); }
  for(const [key,max] of [['stage',2],['speed',4],['gears',3],['bought',3300],['guide',3]] as const){ if(!Number.isInteger(state[key])||state[key]<0||state[key]>max) return; }
  for(const [items,length] of [[state.board,8],[state.bag,6]] as const) if(!Array.isArray(items)||items.length!==length||items.some(p=>!isPiece(p))) return;
  if(!Array.isArray(state.open)||state.open.length!==8||state.open.some((v,i)=>typeof v!=='boolean'||(i<3&&!v)||(!v&&state.board[i]!==0)))return;
  if(typeof state.reward!=='boolean'||typeof state.visited!=='boolean'||[...state.board,...state.bag].filter(v=>v===-1).length>1)return;
  state.board=state.board.map(piece=>piece===legacyMultiplier?rewardMultiplier:piece);
  state.bag=state.bag.map(piece=>piece===legacyMultiplier?rewardMultiplier:piece);
  return {rev:record.rev as number,state};
 } catch {return;}
}
export class Game {
 static async create(notify:(s:string)=>void,refresh:()=>void){ await R.init(); return new Game(notify,refresh); }
 s=initial(); tick=0; distance=0; private emission=7200; private seed=1729;
 track:{distance:number;previousDistance:number;value:bigint}[]=[];
 coins=new Map<number,Coin>();
 effects:{x:number;y:number;value:bigint;tick:number}[]=[];
 onPegHit?:(index:number,dx:number,dy:number)=>void;
 private world=new R.World({x:0,y:gravity});
 private events=new R.EventQueue(true);
 private pegs=new Map<number,R.Collider>();
 private revision=0; private blocked=false; private dirty=false;
 constructor(private notify:(s:string)=>void,private refresh:()=>void){
  try { const latest=keys.map(k=>decode(localStorage.getItem(k))).sort((a,b)=>(b?.rev??-1)-(a?.rev??-1))[0]; if(latest){this.s=latest.state;this.revision=latest.rev;} } catch {this.storageError();}
  addEventListener('storage',e=>{if(e.key && keys.includes(e.key) && (decode(e.newValue)?.rev??0)>this.revision){this.blocked=true;this.notify('另一标签页更新了存档，请刷新。');}});
  this.world.timestep=1/60;
  for(const x of [8,382])this.world.createCollider(R.ColliderDesc.cuboid(.13,9).setTranslation(x/30,10).setCollisionGroups(0x20001).setRestitution(.6).setFriction(.1));
  this.sync();this.emit(0);
 }
 private storageError(){this.blocked=true;this.notify('本地存储不可用，进度保留在本次会话。');}
 save(){ if(this.blocked||!this.dirty)return; try {const rev=this.revision+1; localStorage.setItem(keys[rev%2],JSON.stringify({version:2,rev,state:{...this.s,wallet:String(this.s.wallet),income:String(this.s.income)}}));this.revision=rev;this.dirty=false;}catch{this.storageError();} }
 get price(){return BigInt(Math.ceil(20*1.18**this.s.bought));}
 get unlockPrice(){return slotCost[this.s.open.filter(Boolean).length-3];}
 get speedPrice(){return this.s.speed<speeds.length-1?speedCost:undefined;}
 get gearPrice(){return this.s.gears<3?gearCost:undefined;}
 private change(){this.dirty=true;this.save();this.refresh();}
 private pay(price:bigint){if(this.s.wallet<price){this.notify('金币不足');return false;}this.s.wallet-=price;return true;}
 action(kind:string,index=0){
  const s=this.s;
  if(kind==='buy'){
   const open=s.bag.indexOf(0); if(open<0){this.notify('库存已满');return;}if(s.bought>=3300||!this.pay(this.price))return;
   const piece=purchasePool[Math.floor(Math.random()*purchasePool.length)];
   s.bag[open]=piece;s.bought++;if(!s.guide)s.guide=1;
   this.notify('获得 '+label(piece));
  }else if(kind==='speed'){
   const price=this.speedPrice;
   if(price===undefined||!this.pay(price))return;s.speed++;this.notify('传送带已提速');
  }else if(kind==='gear'){
   const price=this.gearPrice;
   if(price===undefined||!this.pay(price))return;s.gears++;this.notify('齿轮已安装');
  }else if(kind==='unlock'){
   if(s.open[index]||!this.pay(this.unlockPrice))return;s.open[index]=true;
  }else if(kind==='next'){
   if(s.stage===2||s.income<goals[s.stage])return;
   for(const id of this.coins.keys())this.settle(id);
   this.effects=[];s.stage++;s.income=0n;this.reward();
  }else if(kind==='reward'){
   if(!this.reward()){this.notify('腾出一个空格后领取');return;}
  }else if(kind==='skip'){s.guide=3;
  }else if(kind==='visit'){s.visited=true;
  }else return;
  this.change();
 }
 move(from:Place,to:Place){
  const s=this.s;
  if(from.area===to.area&&from.index===to.index||to.area==='board'&&!s.open[to.index])return;
  const p=s[from.area][from.index];const q=s[to.area][to.index];if(!p)return;
  const merge=p===q?mergedPiece(p):0;
  s[from.area][from.index]=merge?0:q;s[to.area][to.index]=merge||p;
  if(s.guide===2&&to.area==='board')s.guide=3;
  else if(s.guide===1&&merge)s.guide=to.area==='board'?3:2;
  this.sync();this.change();
 }
 private reward(){
  const s=this.s;if(!s.stage||s.reward)return false;
  const board=s.board.findIndex((p,i)=>!p&&s.open[i]);const bag=s.bag.indexOf(0);
  if(board>=0)s.board[board]=rewardMultiplier;else if(bag>=0)s.bag[bag]=rewardMultiplier;else return false;
  s.reward=true;this.sync();return true;
 }
 private circle(x:number,y:number,r:number){return this.world.createCollider(R.ColliderDesc.ball(r/30).setTranslation(x/30,y/30).setCollisionGroups(0x20001).setRestitution(.9).setFriction(.14));}
 private sync(){
  this.s.board.forEach((p,i)=>{
   const collider=this.pegs.get(i);
   if(p&&!collider){const [x,y]=slots[i];this.pegs.set(i,this.circle(x,y,22));for(const coin of this.coins.values()){const at=coin.body.translation();if(Math.hypot(at.x*30-x,at.y*30-y)<=30)coin.last.set(i,this.tick);}}
   else if(!p&&collider){this.world.removeCollider(collider,false);this.pegs.delete(i);}
  });
 }
 private emit(distance:number){this.track.push({distance,previousDistance:0,value:BigInt(1+this.s.gears)});}
 private spawn(value:bigint){
  const seed=(Math.imul(1664525,this.seed)+1013904223)>>>0;
  const x=195+(seed/4294967296-.5)*34;
  const radius=tokenRadius('$'+cash(value));
  for(const coin of this.coins.values()){
   const p=coin.body.translation();
   if(Math.hypot(p.x-x/30,p.y-118/30)<radius+coin.spacing.radius())return false;
  }
  this.seed=seed;
  const body=this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x/30,118/30).setLinvel((x-195)/52,.75).setLinearDamping(drag).setCcdEnabled(true));
  const shape=this.world.createCollider(R.ColliderDesc.ball(8/30).setCollisionGroups(0x10002).setRestitution(.84).setFriction(.1).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),body);
  // The wider collider only interacts with other labels and adds no mass.
  const spacing=this.world.createCollider(R.ColliderDesc.ball(radius).setCollisionGroups(0x40004).setDensity(0).setRestitution(.65).setFriction(0),body);
  this.coins.set(shape.handle,{body,spacing,value,born:this.tick,hits:0,last:new Map(),x,y:118,vx:0,vy:0,impactTick:-100,spin:0,spinStart:0,axis:0,scaleStart:1,impact:0,flightScale:1,flightEnd:0,stuckTicks:0});
  return true;
 }
 // Speed up only the arc between pegs, preserving its shape and exit speed.
 private endFlight(c:Coin){
  if(c.flightScale===1)return;
  const v=c.body.linvel();
  c.body.setLinvel({x:v.x/c.flightScale,y:v.y/c.flightScale},true);
  c.body.setGravityScale(1,true);
  c.body.setLinearDamping(drag);
  c.flightScale=1;
 }
 // Choose an outgoing arc only at contact. Rapier handles the entire flight.
 private chainBounce(c:Coin,source:number,velocity:{x:number;y:number}){
  if(this.pegs.size<2||c.hits>=5||this.tick-(c.last.get(source)??-100)<21)return;
  const p=c.body.translation();
  const [sx,sy]=slots[source];
  const nx=p.x-sx/30,ny=p.y-sy/30;
  if(ny>.45||c.vx*nx+c.vy*ny>-.35)return;
  let best=Infinity,flightTime=0;
  let launch: {x:number;y:number}|undefined;
  for(const i of this.pegs.keys()){
   if(i===source||this.tick-(c.last.get(i)??-100)<9)continue;
   const [x,y]=slots[i];
   const dx=x/30-p.x,dy=(y-29)/30-p.y;
   if(Math.hypot(dx,dy)>8.3)continue;
   // Solve for initial velocity under linear drag and gravity.
   for(const time of [.52,.63,.75,.9,1.04,1.15]){
    const travel=(1-Math.exp(-drag*time))/drag;
    const vx=dx/travel*.94,vy=(dy-gravity*(time-travel)/drag)/travel;
    if(vx*nx+vy*ny<.45||vy>-.15||Math.hypot(vx,vy)>10.5)continue;
    const cost=Math.hypot(vx-velocity.x,vy-velocity.y)+time*6+(c.last.has(i)?6:0);
    if(cost<best){best=cost;flightTime=time;launch={x:vx,y:vy};}
   }
  }
  if(!launch)return;
  const scale=Math.min(5.5,flightTime/.19);
  c.flightScale=scale;
  c.flightEnd=this.tick+Math.ceil(60*flightTime/scale)+2;
  c.body.setGravityScale(scale*scale,true);
  c.body.setLinearDamping(drag*scale);
  c.body.setLinvel({x:launch.x*scale,y:launch.y*scale},true);
 }
 private rebound(coin:Coin,dx:number,dy:number){
  const impact=Math.hypot(dx,dy);
  const tangent=(coin.vx*dy-coin.vy*dx)/impact;
  const residual=60*(coinAngle(coin,this.tick-1)-coinAngle(coin,this.tick-2));
  coin.scaleStart=coinScale(coin,this.tick-1);
  coin.spinStart=coinAngle(coin,this.tick-1);
  coin.impactTick=this.tick;
  coin.impact=impact;
  coin.axis=Math.atan2(dy,dx);
  const sign=Math.sign(tangent)||Math.sign(dx)||1;
  const kick=sign*Math.min(24,impact*(.82+.38*Math.abs(tangent)));
  coin.spin=Math.max(-27,Math.min(27,residual*.7+kick));
 }
 private settle(id:number){const coin=this.coins.get(id);if(!coin)return;this.coins.delete(id);this.world.removeRigidBody(coin.body);this.s.wallet+=coin.value;this.s.income+=coin.value;this.dirty=true;this.effects.push({x:Math.max(35,Math.min(355,coin.x)),y:565,value:coin.value,tick:this.tick});}
 step(){
  this.tick++;const delta=speeds[this.s.speed];this.distance+=delta;
  let trackLimit=14400;
  for(const c of this.track){
   c.previousDistance=c.distance;
   c.distance=Math.min(c.distance+delta,trackLimit);
   trackLimit=c.distance-7200;
  }
  while(this.track[0]?.distance>=14400 && this.spawn(this.track[0].value))this.track.shift();
  const tail=this.track.at(-1);
  const entrySpace=tail?tail.distance-7200:delta;
  if(this.distance>=this.emission && entrySpace>=0){
   const traveled=Math.min(delta,this.distance-this.emission,entrySpace);
   this.emit(traveled);
   this.emission=this.distance-traveled+7200;
  }
  for(const c of this.coins.values()){
   const p=c.body.translation();const v=c.body.linvel();
   c.x=p.x*30;c.y=p.y*30;c.vx=v.x/c.flightScale;c.vy=v.y/c.flightScale;
  }
  this.world.step(this.events);
  const contacts:[number,number][]=[];
  this.events.drainCollisionEvents((a,b,start)=>{
   if(!start)return;const id=this.coins.has(a)?a:b;const other=id===a?b:a;
   const coin=this.coins.get(id);
   if(!coin)return;
   this.endFlight(coin);
   let pegIndex:number|undefined;
   for(const [i,p] of this.pegs)if(p.handle===other){
    pegIndex=i;
    contacts.push([id,i]);
    this.chainBounce(coin,i,coin.body.linvel());
    break;
   }
   const velocity=coin.body.linvel();
   const dx=velocity.x/coin.flightScale-coin.vx,dy=velocity.y/coin.flightScale-coin.vy;
   const impulse=Math.hypot(dx,dy);
   if(impulse>1.2 && (coin.impactTick!==this.tick || impulse>coin.impact)){
    this.rebound(coin,dx,dy);
   }
   if(pegIndex!==undefined&&impulse>1.2)this.onPegHit?.(pegIndex,-dx,-dy);
  });
  contacts.sort((a,b)=>a[1]-b[1]);
  for(const [id,i] of contacts){
   const c=this.coins.get(id)!;if(c.hits>=12||this.tick-(c.last.get(i)??-100)<21)continue;
   const p=this.s.board[i];c.hits++;c.last.set(i,this.tick);c.value=p<0?(c.value*BigInt(multiplierPercent(p))+99n)/100n:c.value+BigInt(p);
   c.spacing.setRadius(tokenRadius('$'+cash(c.value)));

  }
  let settled=false;
  for(const [id,c] of this.coins){
   if(this.tick>=c.flightEnd)this.endFlight(c);
   const p=c.body.translation();const v=c.body.linvel();
   // Limit excess momentum passed to a falling coin by a fast chain.
   const speed=Math.hypot(v.x,v.y);
   if(c.flightScale===1&&speed>17){
    v.x*=17/speed;v.y*=17/speed;
    c.body.setLinvel(v,true);
   }
   if(p.y*30>=576){this.settle(id);settled=true;continue;}
   // Keep escaped coins visible and let them return to the collection line.
   if(p.x*30<12||p.x*30>378||p.y*30<20){
    const x=Math.max(20,Math.min(370,p.x*30));
    const y=Math.max(20,p.y*30);
    c.body.setTranslation({x:x/30,y:y/30},true);c.x=x;c.y=y;
    c.body.setLinvel({x:p.x*30<12?Math.abs(v.x):p.x*30>378?-Math.abs(v.x):v.x,y:p.y*30<20?Math.max(.6,v.y):v.y},true);
   }
   c.stuckTicks=Math.hypot(v.x,v.y)<.3?c.stuckTicks+1:0;
   if(c.stuckTicks>=120){
    c.body.setLinvel({x:p.x*30<=195?1.3:-1.3,y:-1.2},true);
    c.stuckTicks=0;
   }
  }
  if(settled)this.refresh();
  this.effects=this.effects.filter(e=>this.tick-e.tick<36);
  if(this.tick%120===0)this.save();
 }
}
