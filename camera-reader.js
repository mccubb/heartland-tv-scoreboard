'use strict';
const byId=id=>document.getElementById(id),keys=['homeScore','awayScore','seconds','period','homeFouls','awayFouls','homeTimeouts','awayTimeouts'];
let config={regions:{},reader:'segments',polarity:'auto',confidence:70,clockEnabled:false,quarterEnabled:false,foulsEnabled:false,timeoutsEnabled:false,device:''};
try{const c=JSON.parse(localStorage.getItem('htv-camera')||'{}');config={...config,...c,regions:c.regions||{}}}catch(e){}
let stream=null,worker=null,loading=null,busy=false,running=false,generation=0,selected=null,drag=null,lastTest=null,verified=false;
let candidates={},confirmed={};let wakeLock=null;
async function holdScreen(){if(!running||!navigator.wakeLock||document.visibilityState!=='visible'||wakeLock)return;try{const lock=await navigator.wakeLock.request('screen');if(!running){await lock.release();return}wakeLock=lock;lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null})}catch(e){}}
function releaseScreen(){const lock=wakeLock;wakeLock=null;if(lock)lock.release().catch(()=>{})}
document.addEventListener('visibilitychange',()=>{if(running)holdScreen()});const video=byId('video'),overlay=byId('overlay'),ctx=overlay.getContext('2d');
const palette={homeScore:'#36d0ff',awayScore:'#ffb63b',seconds:'#70ed9a',period:'#d7a9ff',homeFouls:'#ffd86d',awayFouls:'#f19edc',homeTimeouts:'#59d8bb',awayTimeouts:'#f6a6ce'};
function status(text){byId('status').textContent=text}
function store(){localStorage.setItem('htv-camera',JSON.stringify(config))}
function parseReading(key,text){const clean=String(text).replace(/\s/g,'');if(key==='period'){const ot=clean.match(/^OT([1-5])$/i);if(ot)return Number(ot[1])+4}if(key!=='seconds'){if(!/^\d{1,3}$/.test(clean))return null;const n=Number(clean);return key==='period'?(n>=1&&n<=9?n:null):key==='homeFouls'||key==='awayFouls'?(n<=99?n:null):key==='homeTimeouts'||key==='awayTimeouts'?(n<=5?n:null):(n<=199?n:null)}const m=clean.match(/^(\d{1,2}):(\d{2})$/);if(m)return Number(m[2])<60?Number(m[1])*60+Number(m[2]):null;const seconds=clean.match(/^(\d{1,2})(?:\.\d{0,2})?$/);return seconds&&Number(seconds[1])<60?Number(seconds[1]):null}
function format(key,value){return value===null?'—':key==='seconds'?Math.floor(value/60)+':'+String(value%60).padStart(2,'0'):key==='period'&&value>4?'OT'+(value-4):String(value)}
function activeKeys(){return ['homeScore','awayScore',...(config.clockEnabled?['seconds']:[]),...(config.quarterEnabled&&byId('periodCrop')?['period']:[]),...(config.foulsEnabled&&byId('homeFoulsCrop')&&byId('awayFoulsCrop')?['homeFouls','awayFouls']:[]),...(config.timeoutsEnabled&&byId('homeTimeoutsCrop')&&byId('awayTimeoutsCrop')?['homeTimeouts','awayTimeouts']:[])]}
function ready(){return stream&&video.readyState>=2&&activeKeys().every(k=>config.regions[k])}
function buttons(){byId('test').disabled=!ready()||busy||running;byId('start').disabled=!ready()||busy||running||!verified;byId('pause').disabled=!running;byId('apply').disabled=running||busy||!lastTest||!activeKeys().some(k=>lastTest[k]?.value!=null);byId('disconnect').disabled=!stream;byId('connect').disabled=busy||running}
function pause(message='Automatic updates paused.'){if(running&&config.clockEnabled)window.htvSmoothClock?.stopReader();running=false;releaseScreen();generation++;candidates={};buttons();status(message)}
function invalidate(){pause('Reading areas changed. Test the readings before starting.');verified=false;lastTest=null;buttons()}
function point(event){const b=overlay.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(event.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(event.clientY-b.top)/b.height))}}
function renderBoxes(){if(!video.videoWidth)return;overlay.width=video.videoWidth;overlay.height=video.videoHeight;ctx.clearRect(0,0,overlay.width,overlay.height);const regions={...config.regions};if(drag)regions[selected]={x:Math.min(drag.start.x,drag.end.x),y:Math.min(drag.start.y,drag.end.y),w:Math.abs(drag.end.x-drag.start.x),h:Math.abs(drag.end.y-drag.start.y)};for(const [key,r] of Object.entries(regions)){if(!keys.includes(key))continue;ctx.strokeStyle=palette[key];ctx.lineWidth=3;ctx.strokeRect(r.x*overlay.width,r.y*overlay.height,r.w*overlay.width,r.h*overlay.height);ctx.fillStyle=palette[key];ctx.font='bold 18px Arial';ctx.fillText(key==='seconds'?'Clock':key==='period'?'Quarter':key==='homeScore'?'Left score':key==='awayScore'?'Right score':key==='homeFouls'?'Left fouls':key==='awayFouls'?'Right fouls':key==='homeTimeouts'?'Left timeouts':'Right timeouts',r.x*overlay.width+4,Math.max(20,r.y*overlay.height-6))}}
overlay.addEventListener('pointerdown',event=>{if(!selected||!stream)return;invalidate();overlay.setPointerCapture(event.pointerId);drag={start:point(event),end:point(event)};renderBoxes()});
overlay.addEventListener('pointermove',event=>{if(drag){drag.end=point(event);renderBoxes()}});
overlay.addEventListener('pointerup',event=>{if(!drag)return;drag.end=point(event);const r={x:Math.min(drag.start.x,drag.end.x),y:Math.min(drag.start.y,drag.end.y),w:Math.abs(drag.end.x-drag.start.x),h:Math.abs(drag.end.y-drag.start.y)};if(r.w>.008&&r.h>.008){config.regions[selected]=r;store();status('Area saved. Select the next area or click Test reading.')}drag=null;renderBoxes();buttons()});
overlay.addEventListener('pointercancel',()=>{drag=null;renderBoxes()});
for(const button of document.querySelectorAll('[data-region]'))button.onclick=()=>{selected=button.dataset.region;for(const b of document.querySelectorAll('[data-region]'))b.classList.toggle('active',b===button);status('Drag a box around '+button.textContent.toLowerCase()+'.')};
async function connect(){pause();verified=false;lastTest=null;buttons();try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera access is unavailable. Open this page in Chrome using the HTTPS link.');if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;const requested=byId('device').value;stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(requested?{deviceId:{exact:requested}}:{}),width:{ideal:1920},height:{ideal:1080}}});video.srcObject=stream;await video.play();const devices=await navigator.mediaDevices.enumerateDevices();byId('device').replaceChildren();for(const d of devices.filter(d=>d.kind==='videoinput')){const o=document.createElement('option');o.value=d.deviceId;o.textContent=d.label||'Camera '+(byId('device').options.length+1);byId('device').appendChild(o)}const actual=stream.getVideoTracks()[0].getSettings().deviceId;byId('device').value=actual||requested;config.device=byId('device').value;store();renderBoxes();status('Camera connected. Mark the two scores, then test.');stream.getVideoTracks()[0].addEventListener('ended',()=>disconnect('Camera disconnected. Updates paused.'))}catch(e){status(e.name==='NotAllowedError'?'Camera permission denied. Allow camera access in your browser and try again.':e.message);stream=null}buttons()}
function disconnect(message='Camera disconnected.'){pause(message);if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;verified=false;lastTest=null;ctx.clearRect(0,0,overlay.width,overlay.height);buttons()}
async function engine(){if(worker)return worker;if(!window.Tesseract)throw Error('The reading engine did not load. Check your internet connection and reload this page.');if(!loading)loading=(async()=>{status('Loading reading engine for first use…');const w=await Tesseract.createWorker('eng',1,{logger:m=>{if(m.status?.includes('loading')||m.status?.includes('initializing'))status('Loading reading engine… '+Math.round((m.progress||0)*100)+'%')}});await w.setParameters({tessedit_char_whitelist:'0123456789:.',tessedit_pageseg_mode:Tesseract.PSM.SINGLE_LINE,user_defined_dpi:'150'});worker=w;return w})().catch(e=>{loading=null;throw e});return loading}
function crop(frame,r){const sw=Math.max(1,Math.round(r.w*(frame.videoWidth||frame.width))),sh=Math.max(1,Math.round(r.h*(frame.videoHeight||frame.height))),scale=Math.min(6,Math.max(2,100/sh),640/sw,240/sh),pad=15;const c=document.createElement('canvas');c.width=Math.round(sw*scale)+pad*2;c.height=Math.round(sh*scale)+pad*2;const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.drawImage(frame,r.x*(frame.videoWidth||frame.width),r.y*(frame.videoHeight||frame.height),sw,sh,pad,pad,c.width-pad*2,c.height-pad*2);if(config.polarity!=='original'){const image=x.getImageData(pad,pad,c.width-pad*2,c.height-pad*2),p=image.data;let lo=255,hi=0;for(let i=0;i<p.length;i+=4){const v=Math.max(p[i],p[i+1],p[i+2]);lo=Math.min(lo,v);hi=Math.max(hi,v)}let autoLight=false;if(config.polarity==='auto'){let dark=0,light=0;const mid=(lo+hi)/2;for(let i=0;i<p.length;i+=4){if(Math.max(p[i],p[i+1],p[i+2])<mid)dark++;else light++}autoLight=dark>light}for(let i=0;i<p.length;i+=4){let v=255*(Math.max(p[i],p[i+1],p[i+2])-lo)/Math.max(1,hi-lo);if(config.polarity==='light'||(config.polarity==='auto'&&autoLight))v=255-v;p[i]=p[i+1]=p[i+2]=v}x.putImageData(image,pad,pad)}return c}
// Read the seven lit bars directly instead of asking a text model to guess a font.
function readSevenSegment(image,key,legacyOnly=false){
 // Universal decoder recognizes separate LED bars and lamp clusters before
 // the connected-shape reader. Preserve legacy mode for familiar gyms.
 if(!legacyOnly&&typeof readScoreboardUniversal==='function'){
  const universal=readScoreboardUniversal(image,key);
  if(universal){
   // A connected zero has one tall enclosed interior, whereas eight has
   // two short ones. Use topology only to resolve a genuine 0/8 conflict.
   if((key==='homeFouls'||key==='awayFouls')&&universal.value===8&&typeof readSevenSegmentFast==='function'){
    const checked=readSevenSegmentFast(image,key);
    if(checked?.value===0){
     const {gray}=segmentPixels(image),w=image.width,h=image.height;
     let zeroVotes=0;
     for(const limit of [65,85,105,125]){
      let top=h,bottom=-1,left=w,right=-1;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(gray[y*w+x]<limit){top=Math.min(top,y);bottom=Math.max(bottom,y);left=Math.min(left,x);right=Math.max(right,x)}
      const H=bottom-top+1,W=right-left+1;if(H<9||W<4||W/H>1)continue;
      const seen=new Uint8Array(W*H),holes=[];
      for(let i=0;i<seen.length;i++){
       const x=i%W,y=Math.floor(i/W);
       if(seen[i]||gray[(y+top)*w+x+left]<limit)continue;
       let stack=[i],area=0,t=H,b=-1,edge=false;seen[i]=1;
       while(stack.length){
        const n=stack.pop(),xx=n%W,yy=Math.floor(n/W);area++;t=Math.min(t,yy);b=Math.max(b,yy);
        if(!xx||xx===W-1||!yy||yy===H-1)edge=true;
        for(const j of [xx>0?n-1:-1,xx<W-1?n+1:-1,yy>0?n-W:-1,yy<H-1?n+W:-1]){
         if(j<0||seen[j]||gray[(Math.floor(j/W)+top)*w+j%W+left]<limit)continue;
         seen[j]=1;stack.push(j);
        }
       }
       if(!edge&&area>=W*H*.035)holes.push({area,height:b-t+1});
      }
      if(holes.length===1&&holes[0].height>=H*.48)zeroVotes++;
     }
     if(zeroVotes>=2)return checked;
    }
   }
   return universal;
  }
  // A weak universal result must not turn into a confident legacy guess.
  const connected=typeof readSevenSegmentFast==='function'?readSevenSegmentFast(image,key):null;
  if(!connected)return null;
  const prepared=segmentPixels(image);
  const corroborating=[80,110,145,185,220].map(limit=>readSevenSegmentPass(image,key,limit,prepared)).filter(r=>r&&r.value===connected.value&&!r.alternatives);
  if(corroborating.length>=(key==='period'?5:3))return {...connected,method:'Corroborated legacy LED digits'};
  return null;
 }
 // First try the photographed-digit-tested multi-exposure reader. Keep the
 // original OCR as fallback for fonts/exposures it cannot classify confidently.
 const verified=typeof readSevenSegmentFast==='function'?readSevenSegmentFast(image,key):null;
 if(verified)return verified;
 // A split-stroke fallback can turn 3 or 2 into 1. Keep the last
 // confirmed score/clock instead of broadcasting an unsupported guess.
 if(typeof readSevenSegmentFast==='function'&&key!=='period')return null;
 // Check more than one exposure cutoff. A faint bar should not disappear
 // solely because a bright reflection changed the crop's contrast.
 const prepared=segmentPixels(image);
 const readings=[80,110,145,185,220].map(limit=>readSevenSegmentPass(image,key,limit,prepared)).filter(Boolean);
 if(!readings.length)return null;
 const groups=new Map();for(const r of readings){const g=groups.get(r.text)||[];g.push(r);groups.set(r.text,g)}
 const ranked=[...groups.values()].sort((a,b)=>b.length-a.length);
 if(ranked.length>1&&ranked[0].length<=ranked[1].length)return null;
 const votes=ranked[0];if(ranked.length>1&&votes.length<3)return null;
 return votes.sort((a,b)=>b.confidence-a.confidence)[0];
}
function segmentPixels(image){
 const w=image.width,h=image.height,p=image.getContext('2d').getImageData(0,0,w,h).data;
 const hist=new Array(256).fill(0),gray=new Uint8Array(w*h);
 for(let i=0;i<gray.length;i++){gray[i]=Math.round((p[i*4]+p[i*4+1]+p[i*4+2])/3);hist[gray[i]]++}
 let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];let count=0,left=0,best=-1,threshold=128;
 for(let i=0;i<255;i++){count+=hist[i];left+=i*hist[i];if(!count||count===gray.length)continue;const delta=left/count-(sum-left)/(gray.length-count),variance=count*(gray.length-count)*delta*delta;if(variance>best){best=variance;threshold=i}}
 // Crops are contrast-normalized. Do not count mid-gray screen shadows as bars.
 return {gray,threshold};
}
function readSevenSegmentPass(image,key,limit,prepared=segmentPixels(image)){
 const w=image.width,h=image.height,gray=prepared.gray,threshold=Math.min(prepared.threshold,limit);
 const ink=new Uint8Array(w*h),cols=new Array(w).fill(0);let top=h,bottom=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(gray[y*w+x]<=threshold){ink[y*w+x]=1;cols[x]++;top=Math.min(top,y);bottom=Math.max(bottom,y)}
 let height=bottom-top+1;if(height<12)return null;
 // Remove isolated noise and separate the two colon dots even when their
 // columns overlap a slanted digit. Segment bars may remain disconnected.
 const seen=new Uint8Array(w*h),components=[];
 for(let i=0;i<ink.length;i++)if(ink[i]&&!seen[i]){const stack=[i],points=[];seen[i]=1;let l=w,r=0,t=h,b=0;
  while(stack.length){const n=stack.pop(),x=n%w,y=Math.floor(n/w);points.push(n);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);for(const next of [x>0?n-1:-1,x<w-1?n+1:-1,y>0?n-w:-1,y<h-1?n+w:-1])if(next>=0&&ink[next]&&!seen[next]){seen[next]=1;stack.push(next)}}
  components.push({l,r,t,b,points});
 }
 // A flat frame edge must not stretch the glyph height or bridge two digits.
 for(const c of components)if((c.t<=16||c.b>=h-17)&&c.r-c.l+1>height*.55&&c.b-c.t+1<height*.15)for(const n of c.points)ink[n]=0;
 top=h;bottom=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ink[y*w+x]){top=Math.min(top,y);bottom=Math.max(bottom,y)}height=bottom-top+1;if(height<12)return null;
 let colonX=null,decimalX=null,decimalY=null;
 if(key==='seconds'){const dots=components.filter(c=>c.b-c.t+1<height*.24&&c.r-c.l+1<height*.25&&c.points.length>=height*.3);
  for(const a of dots)for(const b of dots)if(a!==b&&Math.abs((a.l+a.r-b.l-b.r)/2)<height*.18&&b.t-a.b>height*.15&&b.t-a.b<height*.65){colonX=(a.l+a.r+b.l+b.r)/4;for(const n of [...a.points,...b.points])ink[n]=0}
 }
 if(key==='seconds'&&colonX===null){
  // The gym clock uses SS.t during the final minute. Its dot may split into
  // multiple exposure islands, so requiring exactly one component loses it.
  const dots=components.filter(c=>c.t>=top+height*.65&&c.b-c.t+1<height*.24&&c.r-c.l+1<height*.22&&c.points.length>=height*height*.0007);
  const tallShapes=components.filter(c=>c.b-c.t+1>=height*.55);
  const between=dots.filter(d=>{
   const x=(d.l+d.r)/2;
   return tallShapes.some(c=>c.r<x-height*.07)&&tallShapes.some(c=>c.l>x+height*.07);
  });
  if(between.length){
   // Choose the rightmost plausible dot between whole seconds and tenths.
   const dot=between.sort((a,b)=>b.l-a.l)[0];
   decimalX=(dot.l+dot.r)/2;decimalY=(dot.t+dot.b)/2;
   for(const d of dots)if(Math.abs((d.l+d.r)/2-decimalX)<height*.2)for(const n of d.points)ink[n]=0;
  }
 }
 // Tenths are outside the whole-seconds number. Remove them before grouping,
 // so their bars cannot change its height, lean, or digit boundaries.
 if(decimalX!==null){
  const slopes=[];
  for(const c of components){const dh=c.b-c.t+1,dw=c.r-c.l+1;if(dh<height*.2||dh>height*.65||dw/dh>.85)continue;
   let sx=0,sy=0;for(const n of c.points){sx+=n%w;sy+=Math.floor(n/w)}const mx=sx/c.points.length,my=sy/c.points.length;let cov=0,variance=0;
   for(const n of c.points){const dy=Math.floor(n/w)-my;cov+=dy*(n%w-mx);variance+=dy*dy}const slope=cov/Math.max(1,variance);if(Math.abs(slope)<.4)slopes.push(slope);
  }
  slopes.sort((a,b)=>a-b);const lean=slopes.length>=2?slopes[Math.floor(slopes.length/2)]:0,tolerance=slopes.length>=2?0:height*.12;
  // Remove tenths by their complete shapes in the digit plane. A vertical
  // cut through the decimal point clips the upper bars of slanted seconds.
  for(const c of components){let center=0;for(const n of c.points)center+=n%w-lean*(Math.floor(n/w)-decimalY);
   if(center/c.points.length>decimalX+tolerance)for(const n of c.points)ink[n]=0;
  }
 }
 for(const c of components)if(c.points.length<height*height*.012)for(const n of c.points)ink[n]=0;
 cols.fill(0);top=h;bottom=-1;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ink[y*w+x]){cols[x]++;top=Math.min(top,y);bottom=Math.max(bottom,y)}height=bottom-top+1;if(height<12)return null;
 let runs=[];let start=-1,gap=0;const maxGap=key==='seconds'?1:Math.max(1,Math.round(height*.035));
 for(let x=0;x<=w+maxGap;x++){if(x<w&&cols[x]>0){if(start<0)start=x;gap=0}else if(start>=0&&++gap>maxGap){runs.push({left:start,right:x-gap});start=-1}}
 // Tight, leaning digits can overlap in the column projection. Keep their
 // separate connected shapes instead of merging "20" or "10" into one digit.
 const tall=components.filter(c=>c.b-c.t+1>=height*.72&&c.points.some(n=>ink[n]));
 const total=cols.reduce((a,v)=>a+v,0),covered=tall.reduce((a,c)=>a+c.points.filter(n=>ink[n]).length,0);
 if(tall.length&&tall.length<=4&&covered>=total*.98)runs=tall.sort((a,b)=>a.l-b.l).map(c=>({left:c.l,right:c.r,points:new Set(c.points.filter(n=>ink[n]))}));
 else{
  // LED bars can be separate islands. Estimate their common lean before
  // grouping columns, so the bottom of one digit cannot overlap the next.
  const slopes=[];
  for(const c of components){const dh=c.b-c.t+1,dw=c.r-c.l+1;if(dh<height*.2||dw/dh>(key==='seconds'?.85:.55))continue;const points=c.points.filter(n=>ink[n]);if(points.length<height*.3)continue;let sx=0,sy=0;for(const n of points){sx+=n%w;sy+=Math.floor(n/w)}const mx=sx/points.length,my=sy/points.length;let cov=0,variance=0;for(const n of points){const dy=Math.floor(n/w)-my;cov+=dy*(n%w-mx);variance+=dy*dy}const slope=cov/Math.max(1,variance);if(Math.abs(slope)<.4)slopes.push(slope)}
  if(slopes.length>=2){slopes.sort((a,b)=>a-b);const lean=slopes[Math.floor(slopes.length/2)],margin=Math.ceil(Math.abs(lean)*height)+3,projection=new Array(w+margin*2).fill(0),points=[];
   for(let y=top;y<=bottom;y++)for(let x=0;x<w;x++)if(ink[y*w+x]){const column=Math.round(x-lean*(y-top)+margin);projection[column]++;points.push({n:y*w+x,column})}
   // Clear tiny valleys and their antialias fringe together. This keeps
   // a real two-pixel digit gap from shrinking into a one-pixel bridge.
   if(key==='seconds'){
    const peak=Math.max(...projection);let a=0;
    while(a<projection.length){if(projection[a]>peak*.32){a++;continue}let b=a,min=Infinity;
     while(b<projection.length&&projection[b]<=peak*.32){min=Math.min(min,projection[b]);b++}
     if(b-a<=Math.max(2,height*.08)&&min<=peak*.04)for(let i=a;i<b;i++)projection[i]=0;
     a=b;
    }
   }
   const groups=[];let start=-1,gap=0;for(let x=0;x<=projection.length+maxGap;x++){if(x<projection.length&&projection[x]){if(start<0)start=x;gap=0}else if(start>=0&&++gap>maxGap){groups.push([start,x-gap]);start=-1}}
   runs=groups.map(([a,b])=>{const ns=points.filter(p=>p.column>=a&&p.column<=b).map(p=>p.n);let left=w,right=0;for(const n of ns){left=Math.min(left,n%w);right=Math.max(right,n%w)}return {left,right,points:new Set(ns)}});
  }
 }
 const patterns=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];
 // Order: top, upper right, lower right, bottom, lower left, upper left, middle.
 const regions=[[.22,0,.78,.17],[.7,.16,1,.43],[.7,.57,1,.86],[.22,.84,.78,1],[0,.57,.3,.86],[0,.16,.3,.43],[.22,.42,.78,.59]];
 let text='',confidence=100,digits=0,colons=0;
 for(const run of runs){if(decimalX!==null&&run.left>decimalX)break;const pixel=(x,y)=>run.points?run.points.has(y*w+x):ink[y*w+x];if(colonX!==null&&run.left>colonX&&!colons){text+=':';colons++}let yt=h,yb=-1,area=0;for(let y=top;y<=bottom;y++)for(let x=run.left;x<=run.right;x++)if(pixel(x,y)){yt=Math.min(yt,y);yb=Math.max(yb,y);area++}
  const dh=yb-yt+1,dw=run.right-run.left+1;if(area<height*.04)continue;
  if(dh<height*.72){if(key==='seconds'&&dh>height*.18&&dw<height*.3){text+=':';colons++;continue}return null}
  if(dw/dh<.24){text+='1';digits++;confidence=Math.min(confidence,92);continue}
  if(dw/dh>1.05)return null;
  let match=null;const glyphX=[],glyphY=[],rows=regions.map(()=>[]);
  for(let y=yt;y<=yb;y++)for(let x=run.left;x<=run.right;x++)if(pixel(x,y)){
   const n=glyphX.length;glyphX.push(x);glyphY.push(y-yt);
   for(let j=0;j<regions.length;j++)if(y>=yt+regions[j][1]*dh&&y<yt+regions[j][3]*dh)rows[j].push(n);
  }
  const transformed=new Float64Array(glyphX.length);
  // Test modest lean angles; seven-segment fonts and camera perspective can
  // shift the lower bars sideways without changing the digit.
  for(let shear=-.32;shear<=.161;shear+=.04){let left=w,right=-w;
   for(let n=0;n<glyphX.length;n++){const xx=glyphX[n]-shear*glyphY[n];transformed[n]=xx;left=Math.min(left,xx);right=Math.max(right,xx)}
   const width=right-left+1;
   if(width/dh<.24){const upper=glyphY.some(y=>y<dh*.35),lower=glyphY.some(y=>y>dh*.65);if(upper&&lower)match={digit:1,quality:1,certainty:.9};continue}
   const coverage=regions.map(([x0,y0,x1,y1],j)=>{let on=0;const lo=left+x0*width,hi=left+x1*width;for(const n of rows[j])if(transformed[n]>=lo&&transformed[n]<hi)on++;return Math.min(1,on/Math.max(1,(x1-x0)*width*(y1-y0)*dh))});
   const peak=Math.max(...coverage);if(peak<.2)continue;const bits=coverage.map(v=>v>Math.max(.14,peak*.37)?'1':'0').join('');
   let digit=patterns.indexOf(bits);if(bits==='1011110')digit=6;if(bits==='1110010')digit=7;if(bits==='1110011')digit=9;if(digit<0)continue;
   const certainty=Math.min(...coverage.map((v,i)=>bits[i]==='1'?Math.min(1,v/(peak*.65)):Math.min(1,1-v/(peak*.37))));
   const on=coverage.filter((v,i)=>bits[i]==='1'),off=coverage.filter((v,i)=>bits[i]==='0');
   const quality=on.reduce((a,v)=>a+v,0)/on.length/peak-(off.reduce((a,v)=>a+v,0)/Math.max(1,off.length)/peak)*.8-.04*Math.abs(shear);
   if(!match||quality>match.quality)match={digit,quality,certainty};
  }
  if(!match)return null;
  confidence=Math.min(confidence,80+Math.max(0,match.certainty)*18);text+=match.digit;digits++;
 }
 // The final minute is shown by our gym scoreboard as SS.t. Sometimes
 // the tiny decimal dot disappears under exposure or blends with a digit.
 // Three unseparated digits cannot represent a valid M:SS clock, so treat
 // the final digit as tenths rather than dropping this clear frame entirely.
 let ambiguousClock=null;
 if(key==='seconds'&&colons===0&&digits===3&&decimalX===null){
  // A missing separator may mean M:SS (1:39) or SS.t (21.0).
  // Send both interpretations to the main reader instead of guessing.
  const raw=text;
  const tenths=Number(raw.slice(0,2));
  const lastTwo=Number(raw.slice(1));
  const minutes=lastTwo<60?Number(raw[0])*60+lastTwo:null;
  ambiguousClock=minutes===null?[tenths]:[tenths,minutes];
  text=minutes===null?raw.slice(0,2):raw[0]+':'+raw.slice(1);
  digits=2;confidence=Math.min(confidence,82);
 }
 if(key==='seconds'?(colons===1?(digits<3||digits>4):(colons!==0||digits<1||digits>2)):(colons||digits<1||digits>3))return null;
 // A single-number score often consists of disconnected LED strokes.
 // Two skinny vertical slices are not reliable evidence of an 11.
 if(key==='homeScore'||key==='awayScore'||key==='homeFouls'||key==='awayFouls'){
  if(digits>1&&runs.length===digits){
   const skinny=runs.filter(r=>{
    let minY=h,maxY=-1;for(let y=top;y<=bottom;y++)for(let x=r.left;x<=r.right;x++)if(ink[y*w+x]){minY=Math.min(minY,y);maxY=Math.max(maxY,y)}
    return (r.right-r.left+1)/Math.max(1,maxY-minY+1)<.24;
   });
   if(skinny.length>=2&&skinny.length===runs.length)return null;
  }
 }
 const value=parseReading(key,text);return value===null?null:{value,text,confidence,method:decimalX!==null?'Seven-segment · whole seconds':'Seven-segment',...(ambiguousClock?{alternatives:ambiguousClock}: {})};
}

// A three-frame median suppresses compression noise and single-frame LED
// flicker without blending old and new digit bars into a different number.
function medianCrop(images){const c=images[1],x=c.getContext('2d'),data=images.map(im=>im.getContext('2d').getImageData(0,0,im.width,im.height));for(let i=0;i<data[1].data.length;i+=4)for(let channel=0;channel<3;channel++){const n=i+channel,a=data[0].data[n],b=data[1].data[n],d=data[2].data[n];data[1].data[n]=a+b+d-Math.min(a,b,d)-Math.max(a,b,d)}x.putImageData(data[1],0,0);return c}
// Separate clock and score workers keep expensive score recognition from
// blocking clock samples or browser painting. Unsupported browsers use the
// same decoder locally.
const decoderWorkers=new Map();let decoderRequest=0;
async function decodeSegments(image,key){
 const legacyOnly=config.reader==='legacy';
 if(typeof Worker==='undefined')return readSevenSegment(image,key,legacyOnly);
 const lane=key==='seconds'?'clock':'scores';let entry=decoderWorkers.get(lane);
 if(!entry){
  try{
   const code=[parseReading,segmentPixels,readSevenSegmentPass,...(typeof readSevenSegmentFast==='function'?[readSevenSegmentFast]:[]),...(typeof readScoreboardUniversal==='function'?[readScoreboardUniversal]:[]),readSevenSegment].map(fn=>fn.toString()).join('\n')+`\nonmessage=event=>{const {id,key,width,height,pixels,legacyOnly}=event.data;try{const image={width,height,getContext:()=>({getImageData:()=>({data:pixels})})};postMessage({id,reading:readSevenSegment(image,key,legacyOnly)})}catch(e){postMessage({id,error:e.message})}}`;
   const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),worker=new Worker(url);URL.revokeObjectURL(url);
   entry={worker,pending:new Map()};worker.onmessage=event=>{const pending=entry.pending.get(event.data.id);if(!pending)return;entry.pending.delete(event.data.id);clearTimeout(pending.timer);event.data.error?pending.reject(Error(event.data.error)):pending.resolve(event.data.reading)};
   worker.onerror=()=>{for(const pending of entry.pending.values()){clearTimeout(pending.timer);pending.reject(Error('Digit reader worker failed; restarting.'))}entry.pending.clear();worker.terminate();if(decoderWorkers.get(lane)===entry)decoderWorkers.delete(lane)};
   decoderWorkers.set(lane,entry);
  }catch(e){return readSevenSegment(image,key,legacyOnly)}
 }
 const pixels=image.getContext('2d').getImageData(0,0,image.width,image.height).data,id=++decoderRequest;
 return new Promise((resolve,reject)=>{
  const fail=error=>{for(const pending of entry.pending.values()){clearTimeout(pending.timer);pending.reject(error)}entry.pending.clear();entry.worker.terminate();if(decoderWorkers.get(lane)===entry)decoderWorkers.delete(lane)};
  const timer=setTimeout(()=>fail(Error('Digit worker timed out; restarting.')),2000);
  entry.pending.set(id,{resolve,reject,timer});
  try{entry.worker.postMessage({id,key,width:image.width,height:image.height,pixels,legacyOnly},[pixels.buffer])}catch(e){fail(e)}
 });
}
const previewAt={};
async function scan(onField,fields=activeKeys()){
 const token=generation;
 if(!ready())throw Error('Connect a camera and mark both score areas first.');
 const w=config.reader==='text'?await engine():null,frames=[];
 const order=[...fields].sort((a,b)=>(b==='seconds')-(a==='seconds'));
 // Capture only the marked rectangles. Repeated full-HD canvases produced
 // large temporary allocations that can cause periodic collection stalls.
 for(let i=0;i<(config.reader!=='text'?3:1);i++){
  if(i)await new Promise(resolve=>setTimeout(resolve,50));
  if(!ready())throw Error('Camera disconnected.');
  const images={};for(const key of order)images[key]=crop(video,config.regions[key]);
  frames.push({images,time:Date.now()});
 }
 const sampledAt=frames[Math.floor(frames.length/2)].time;
 const result={};for(const key of order){
  const crops=frames.map(frame=>frame.images[key]),image=crops.length===3?medianCrop(crops):crops[0];
  const preview=byId(key+'Crop');if(!onField||Date.now()-(previewAt[key]||0)>=1000){preview.src=image.toDataURL('image/jpeg',.86);preview.hidden=false;previewAt[key]=Date.now()}let reading;
  if(config.reader!=='text'){
   reading=await decodeSegments(image,key);
   // A three-frame median can erase a faint LED segment when the scoreboard
   // flickers between frames. Only when it fails, inspect original frames.
   if((!reading||reading.confidence<config.confidence)&&crops.length===3){
    const trials=[];
    for(const raw of [crops[0],crops[2]]){
     const option=await decodeSegments(raw,key);
     if(option&&option.confidence>=config.confidence)trials.push(option);
    }
    if(trials.length){
     const agreed=trials.length>=2&&trials[0].value===trials[1].value;
     const strongest=trials.sort((a,b)=>b.confidence-a.confidence)[0];
     if(agreed||strongest.confidence>=92)
      reading={...strongest,method:(strongest.method||'Seven-segment')+' · clear-frame recovery'};
    }
   }
  }else{const {data}=await w.recognize(image);reading={value:parseReading(key,data.text),text:data.text.trim(),confidence:Number(data.confidence)||0,method:'Text OCR'}}
  if(key==='seconds'&&reading?.alternatives?.length>1){
   // Decide M:SS vs SS.t from the most recent reliable clock state.
   const state=readState(),now=Date.now(),age=Math.max(0,now-(state.stamp||now));
   const expected=state.running?Math.max(0,state.seconds-Math.floor(age/1000)):state.seconds;
   const ref=confirmed.seconds?.value??expected;
   reading.value=reading.alternatives.reduce((a,b)=>Math.abs(a-ref)<=Math.abs(b-ref)?a:b);
   reading.text=format('seconds',reading.value);
   reading.method+=' · separator inferred';
  }
  const confidence=reading?.confidence||0;result[key]={sampledAt,value:reading&&confidence>=config.confidence?reading.value:null,text:reading?.text||'',confidence};
  if(key==='seconds'&&result[key].value!==null)window.htvSmoothClock?.noteClearRead();
  const accepted=confirmed[key],observed=result[key].value;
  if(observed!==null)byId(key+'Value').textContent=format(key,observed);
  else if(accepted)byId(key+'Value').textContent=format(key,accepted.value);
  byId(key+'Note').textContent=observed===null?
   (accepted?'Camera image unclear · overlay holding '+format(key,accepted.value)+' ('+Math.floor((Date.now()-accepted.time)/1000)+'s since last confirmed)':'Camera image unclear — check number boxes and focus'):
   (reading.method+' · '+Math.round(confidence)+'% · '+(accepted&&accepted.value!==observed?
    'Camera sees '+format(key,observed)+'; verifying change from '+format(key,accepted.value):
    running?'checking / synchronizing overlay':'ready for verification'));
  if(onField&&token===generation&&running)onField(key,result[key]);
  // Let the overlay receive the clock write before processing other fields.
  if(onField)await new Promise(resolve=>setTimeout(resolve,0));
 }return result;
}
function stable(key,value,time,confidence=0){
 const previous=candidates[key];
 if(value===null){if(previous&&time-previous.time>4000)delete candidates[key];return false}
 // Never count an old frame as new confirmation.
 if(previous&&time<=previous.time)return false;
 if(key==='seconds'){
  const accepted=confirmed[key],elapsed=previous?(time-previous.time)/1000:0;
  const same=previous&&previous.value===value&&elapsed<=2;
  const observedAt=same?(previous.observedAt??previous.time):time;
  const count=same?previous.count+1:1;
  candidates[key]={value,time,observedAt,count};
  if(!accepted){
   // Start as soon as two consecutive camera frames support the same time.
   return count>=2&&time-observedAt>=100;
  }
  const age=(time-(accepted.changedAt??accepted.time))/1000,drop=accepted.value-value;
  const budget=Math.min(Math.max(0,Math.floor(age+.4)),Math.max(0,Math.ceil((time-accepted.time)/1000)));
  if(drop===0||(drop>0&&drop<=budget))return true;
  // A reset/correction is valid even if it moves time upward. Distinguish
  // it from a single erroneous frame using corroborating camera samples.
  const need=confidence>=85?2:3;
  const hold=confidence>=85?160:420;
  return count>=need&&time-observedAt>=hold;
 }
 // Ordinary 1–3 point changes are quick. A large jump/reset is not impossible:
 // e.g. testing 4 -> 22. Accept it if the physical display stays consistent.
 // Alternating false readings like 0 -> 11 -> 13 never accumulate confirmations.
 const history=(previous?.history||[]).filter(r=>time-r.time<=3000);
 history.push({value,time});
 while(history.length>6)history.shift();
 let count=0;
 for(let i=history.length-1;i>=0&&history[i].value===value;i--)count++;
 const streakStart=history[history.length-count]?.time??time;
 const old=confirmed[key]?.value;
 const large=old!==undefined&&(value<old||value>old+3);
 const suspicious=old===0&&(value===11||value===13);
 const minCount=suspicious?5:large?3:2;
 const minDuration=suspicious?1500:large?650:0;
 candidates[key]={value,time,count,history,observedAt:streakStart};
 return count>=minCount&&time-streakStart>=minDuration;
}
function readState(){try{return {homeScore:0,awayScore:0,seconds:480,period:1,running:false,...JSON.parse(localStorage.getItem('htv-score')||'{}')}}catch(e){return {homeScore:0,awayScore:0,seconds:480,period:1,running:false}}}
// Live timeout counters are independent from the camera-driven score/clock object.
function readTimeoutState(){
 let t={};try{t=JSON.parse(localStorage.getItem('htv-timeouts')||'{}')||{}}catch(e){}
 const clamp=side=>{
  const n=Number(t[side]);
  return t[side]!==undefined&&Number.isFinite(n)?Math.max(0,Math.min(5,Math.trunc(n))):5;
 };
 return {home:clamp('home'),away:clamp('away')};
}
function drawLiveTimeouts(){
 const t=readTimeoutState();
 const home=byId('homeTimeoutsLive'),away=byId('awayTimeoutsLive');
 if(home)home.textContent=t.home;
 if(away)away.textContent=t.away;
}
window.addEventListener('storage',e=>{if(e.key==='htv-timeouts')drawLiveTimeouts()});
window.addEventListener('htv-sync-updated',e=>{if(e.detail?.kind==='timeouts')drawLiveTimeouts()});
drawLiveTimeouts();
function apply(result,automatic){
 const state=readState(),timeoutState=readTimeoutState(),time=Date.now();
 // Do not rewrite the running clock's timestamp for each camera frame.
 let changed=false,timeoutChanged=false;
 for(const key of activeKeys()){
  const reading=result[key],value=reading?.value??null;if(value===null)continue;
  const sampleTime=reading.sampledAt??time;
  // A completed old frame must never masquerade as the current clock.
  if(automatic&&key==='seconds'&&(time-sampleTime>700||sampleTime<(confirmed[key]?.time??0)))continue;
  if(automatic&&!stable(key,value,sampleTime,reading.confidence??0))continue;
  const prior=confirmed[key],transition=!prior||prior.value!==value;
  const changedAt=transition?(automatic?candidates[key]?.observedAt??sampleTime:sampleTime):prior.changedAt??prior.time;
  confirmed[key]={value,time:sampleTime,changedAt};
  // Camera decoding and confirmation above are unchanged. The smoother
  // translates confirmed clock readings into a steady running/stopped timer.
  if(key==='homeTimeouts'||key==='awayTimeouts'){
    // This is an opt-in NUMBER reader only (0–5); physical timeout lamps
    // require their own detector and cannot be read as a digit.
    const side=key==='homeTimeouts'?'home':'away';
    if(value>=0&&value<=5&&timeoutState[side]!==value){timeoutState[side]=value;timeoutChanged=true}
  }else if(key==='seconds'&&window.htvSmoothClock){
   if(window.htvSmoothClock.observe(state,value,sampleTime,time,automatic))changed=true;
  }else if(state[key]!==value){state[key]=value;changed=true}
 }
 // Unchanged samples need no storage write or overlay redraw.
 if(changed){if(!Number.isFinite(state.stamp))state.stamp=time;localStorage.setItem('htv-score',JSON.stringify(state));window.htvSync?.publishScore();status('Updated overlay at '+new Date().toLocaleTimeString())}
 if(timeoutChanged){
  localStorage.setItem('htv-timeouts',JSON.stringify(timeoutState));
  window.htvSync?.publishTimeouts();
  drawLiveTimeouts();
  status('Updated timeout counts at '+new Date().toLocaleTimeString());
 }
 for(const key of activeKeys())if(confirmed[key]&&result[key]?.value!=null&&confirmed[key].value===result[key].value)byId(key+'Note').textContent='Confirmed on overlay · '+format(key,confirmed[key].value);
 return changed||timeoutChanged;
}
async function test(){if(busy)return;busy=true;buttons();const token=generation;try{const result=await scan();if(token!==generation)return;lastTest=result;verified=activeKeys().some(k=>result[k].value!==null);const complete=activeKeys().every(k=>result[k].value!==null);status(verified?(complete?'Check these numbers against the gym scoreboard. If correct, start automatic updates.':'Clear fields are ready. Start automatic updates to update those fields while retrying the others.'):'No clear fields yet. Check the crop previews and test again.')}catch(e){verified=false;status(e.message)}finally{busy=false;buttons()}}
async function start(){
 if(!verified||!ready()||busy)return;
 running=true;void holdScreen();candidates={};if(config.clockEnabled)window.htvSmoothClock?.startReader();const seedTime=Date.now();
 for(const key of activeKeys())if(lastTest?.[key]?.value!=null)stable(key,lastTest[key].value,seedTime);
 const token=++generation;busy=true;buttons();status('Automatic updates on. Confirming readings…');
 const consume=(key,reading)=>{if(running&&token===generation)apply({[key]:reading},true)};
 async function loop(fields){let failures=0;while(running&&token===generation){
  try{await scan(consume,fields);failures=0}catch(e){
   if(!running||token!==generation)break;
   if(!stream||stream.getVideoTracks().every(t=>t.readyState==='ended'))throw e;
   failures++;status('Reader recovering '+fields.join(', ')+' — '+e.message+' (retry '+failures+')');
   await new Promise(resolve=>setTimeout(resolve,Math.min(1500,200*failures)));continue;
  }
  if(!running||token!==generation)break;
  await new Promise(resolve=>setTimeout(resolve,fields.includes('seconds')?60:120));
 }}
 try{
  const fields=activeKeys();
  // Text OCR shares one engine. The default segment reader has independent
  // clock sampling, so scores and quarter can never hold up its next frame.
  if(config.reader!=='text'&&fields.includes('seconds'))await Promise.all([loop(['seconds']),loop(fields.filter(k=>k!=='seconds'))]);
  else await loop(fields.sort((a,b)=>(b==='seconds')-(a==='seconds')));
 }catch(e){if(token===generation)pause('Updates paused: '+e.message)}
 finally{busy=false;buttons()}
}
byId('connect').onclick=connect;byId('disconnect').onclick=()=>disconnect();byId('test').onclick=test;byId('start').onclick=start;byId('pause').onclick=()=>pause();byId('apply').onclick=()=>{if(lastTest&&!running)apply(lastTest,false)};
byId('clear').onclick=()=>{invalidate();config.regions={};store();renderBoxes();buttons()};
for(const key of ['reader','polarity','confidence','clockEnabled','quarterEnabled','foulsEnabled','timeoutsEnabled']){const input=byId(key);if(!input)continue;if(key==='clockEnabled'||key==='quarterEnabled'||key==='foulsEnabled'||key==='timeoutsEnabled')input.checked=config[key];else input.value=config[key];input.onchange=()=>{invalidate();config[key]=(key==='clockEnabled'||key==='quarterEnabled'||key==='foulsEnabled'||key==='timeoutsEnabled')?input.checked:key==='confidence'?Number(input.value):input.value;store();buttons()}}
byId('device').onchange=()=>{config.regions={};invalidate();if(stream)disconnect('Camera changed. Click Start camera and mark the new picture.');store()};
window.addEventListener('beforeunload',()=>{running=false;if(stream)stream.getTracks().forEach(t=>t.stop());if(worker)worker.terminate();for(const entry of decoderWorkers.values())entry.worker.terminate()});
const versionLabel=byId('readerVersion');if(versionLabel)versionLabel.textContent='Reader v15 · universal digits · automatic recovery';
buttons();






