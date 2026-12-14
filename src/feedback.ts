import type {Game} from './game';

export function installFeedback(game:Game,board:HTMLElement){
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const pegs=board.querySelectorAll('.peg');
 const button=document.createElement('button');
 button.id='sound';
 button.setAttribute('aria-label','碰撞音效');
 button.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 9h4l6-5v16l-6-5H3z"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"><path class="waves" d="M16 9q3 3 0 6m3-9q6 6 0 12"/><path class="cross" d="m16 10 5 5m0-5-5 5"/></g></svg>';
 board.append(button);
 let audio:AudioContext|undefined;
 let enabled=true;
 function unlock(){
  if(!enabled)return;
  audio??=new AudioContext();
  if(audio.state==='suspended')void audio.resume();
 }
 button.hidden=!window.AudioContext;
 button.setAttribute('aria-pressed','true');
 if(!button.hidden){
  board.addEventListener('pointerdown',unlock);
  board.addEventListener('keydown',unlock);
 }
 button.onclick=()=>{
  enabled=!enabled;
  button.setAttribute('aria-pressed',String(enabled));
  if(enabled)unlock();
 };
 let last=-1;
 game.onPegHit=(index,dx,dy)=>{
  if(board.inert)return;
  const force=Math.hypot(dx,dy);
  const strength=Math.min(1,force/13);
  const piece=pegs[index].querySelector('.piece');
  if(piece&&!reduce.matches){
   const pose=(amount:number)=>{
    const offset=amount*strength*6/force;
    return 'translate('+dx*offset+'px,'+dy*offset+'px) rotate('+(-dx*offset)+'deg) scale('+(1-amount*strength*.13)+')';
   };
   const start=getComputedStyle(piece).transform;
   piece.getAnimations().forEach(a=>a.cancel());
   piece.animate([start,pose(1),pose(-.46),pose(.17),pose(0)].map((transform,i)=>({
    transform,offset:[0,.15,.44,.7,1][i],easing:'ease-out'
   })),320);
  }
  if(!enabled||audio?.state!=='running'||audio.currentTime-last<.048)return;
  const t=last=audio.currentTime;
  const tone=audio.createOscillator(),gain=audio.createGain();
  const pitch=320+index*24+strength*95;
  tone.frequency.setValueAtTime(pitch*1.5,t);
  tone.frequency.exponentialRampToValueAtTime(pitch,t+.055);
  gain.gain.setValueAtTime(0,t);
  gain.gain.linearRampToValueAtTime(.055*strength,t+.004);
  gain.gain.exponentialRampToValueAtTime(.0001,t+.18);
  tone.connect(gain).connect(audio.destination);
  tone.start(t);tone.stop(t+.19);
 };
}
