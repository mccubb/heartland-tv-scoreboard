// Heartland TV connected-glyph seven-segment reader.
// Treats each complete slanted digit as one shape instead of interpreting its
// separate vertical LED bars as extra 1s. No changes to the camera or smoothing.
function readSevenSegmentFast(image,key){
function readDecimalClock(image,key){
 const sw=image.width,sh=image.height;if(sw<5||sh<8)return null;
 const scale=Math.min(1,240/sw,100/sh),w=Math.max(5,Math.round(sw*scale)),h=Math.max(8,Math.round(sh*scale)),raw=segmentPixels(image).gray;
 const g=new Uint8Array(w*h),hist=new Uint32Array(256);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=raw[Math.min(sh-1,Math.floor((y+.5)*sh/h))*sw+Math.min(sw-1,Math.floor((x+.5)*sw/w))];g[y*w+x]=v;hist[v]++}
 const quantile=p=>{let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=w*h*p)return i}return 255};
 const lo=quantile(.015),hi=quantile(.95);if(hi-lo<25)return null;
 const patterns=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];
 const zones=[[.29,.01,.71,.20],[.74,.20,1,.40],[.74,.60,1,.80],[.29,.80,.71,.99],[0,.60,.26,.80],[0,.20,.26,.40],[.29,.40,.71,.60]];
 const votes=new Map();const decimalEvidence=new Set();
 for(const frac of [.28,.43,.58]){
  const cut=lo+(hi-lo)*frac;const mask=new Uint8Array(w*h),row=new Uint16Array(h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(g[y*w+x]<=cut){mask[y*w+x]=1;row[y]++}
  let top=0,bottom=h-1;while(top<h&&row[top]<2)top++;while(bottom>top&&row[bottom]<2)bottom--;const H=bottom-top+1;if(H<9)continue;
  for(const lean of [0,-.10,.10,-.20,.20]){
   const m=Math.ceil(H*.21)+2,W=w+2*m,ink=new Uint8Array(W*H),cols=new Uint16Array(W);
   for(let y=top;y<=bottom;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){const xx=x+m-Math.round(lean*(y-top));ink[(y-top)*W+xx]=1;cols[xx]++}
   const groups=[];let start=-1,gap=0;const bridge=Math.max(1,Math.floor(H*.045));
   for(let x=0;x<=W+bridge;x++){if(x<W&&cols[x]>=Math.max(1,Math.floor(H*.035))){if(start<0)start=x;gap=0}else if(start>=0&&++gap>bridge){groups.push([start,x-gap]);start=-1}}
   if(!groups.length||groups.length>6)continue;
   // Only a short, low dot between full-height digits is a decimal.
   let decimalAt=-1;
   for(let i=1;i<groups.length-1;i++){const [l,r]=groups[i];let t=H,b=-1;for(let y=0;y<H;y++)for(let x=l;x<=r;x++)if(ink[y*W+x]){t=Math.min(t,y);b=Math.max(b,y)}if(t>=H*.65&&b-t+1<=H*.30&&r-l+1<=H*.30&&b>=H*.77){if(decimalAt>=0){decimalAt=-2;break}decimalAt=i}}
   if(decimalAt<1||decimalAt!==groups.length-2||decimalAt>2)continue;
   decimalEvidence.add(frac);
   let s='',ok=true,quality=1,separator=null;
   for(let i=0;i<decimalAt;i++){
    const [l,r]=groups[i];let t=H,b=-1,area=0;
    for(let y=0;y<H;y++)for(let x=l;x<=r;x++)if(ink[y*W+x]){t=Math.min(t,y);b=Math.max(b,y);area++}
    const dh=b-t+1,dw=r-l+1;if(!area)continue;
    if(dh<H*.72){
     if(key==='seconds'&&dw<=H*.28&&i>0&&i<groups.length-1&&!separator&&dh>=H*.04){separator=b>=H*.65&&t>H*.62?'.':':';s+=separator;continue}
     ok=false;break;
    }
    if(dw/dh<.30){s+='1';continue}if(dw/dh>1.08){ok=false;break}
    const cov=zones.map(([x0,y0,x1,y1])=>{let n=0,a=0;for(let y=t+Math.floor(y0*dh);y<Math.min(H,t+Math.ceil(y1*dh));y++)for(let x=l+Math.floor(x0*dw);x<Math.min(W,l+Math.ceil(x1*dw));x++){n++;a+=ink[y*W+x]}return a/Math.max(1,n)});
    const peak=Math.max(...cov);if(peak<.15){ok=false;break}
    const ranked=patterns.map((p,d)=>{let on=0,off=0,non=0,noff=0,minOn=1,maxOff=0;for(let j=0;j<7;j++){const v=cov[j]/peak;if(p[j]==='1'){on+=v;non++;minOn=Math.min(minOn,v)}else{off+=v;noff++;maxOff=Math.max(maxOff,v)}}return {d,q:on/non-(noff?off/noff:0)*.9,minOn,maxOff}}).filter(z=>z.d!==1&&z.minOn>=.24&&z.maxOff<=.38).sort((a,b)=>b.q-a.q);
    if(!ranked.length||ranked[0].q<.45||(ranked[1]&&ranked[0].q-ranked[1].q<.10)){ok=false;break}
    s+=ranked[0].d;quality=Math.min(quality,ranked[0].q);
   }
   if(!ok||!s)continue;
   if(!/^\d{1,2}$/.test(s))continue;
   const value=parseReading(key,s);if(value===null)continue;
   const vote=votes.get(value)||{value,text:s,thresholds:new Set(),score:0};vote.thresholds.add(frac);vote.score=Math.max(vote.score,quality);votes.set(value,vote);
  }
 }
 const ranked=[...votes.values()].sort((a,b)=>b.thresholds.size-a.thresholds.size||b.score-a.score);const v=ranked[0];if(!v||v.thresholds.size<2||(ranked[1]&&ranked[1].thresholds.size>=v.thresholds.size))return decimalEvidence.size>=2?{ambiguousDecimal:true}:null;
 return {value:v.value,text:v.text,confidence:Math.min(96,84+v.thresholds.size*3),method:'Decimal clock · whole seconds'};
}


 if(!['homeScore','awayScore','seconds','period','homeFouls','awayFouls','homeTimeouts','awayTimeouts'].includes(key))return null;
 if(key==='seconds'){const decimal=readDecimalClock(image,key);if(decimal)return decimal.ambiguousDecimal?null:decimal;}
 const sourceW=image.width,sourceH=image.height;
 if(sourceW<8||sourceH<12)return null;
 // Average to a compact image for fast processing of large camera crops.
 const scale=Math.min(1,140/sourceW,90/sourceH);
 const w=Math.max(8,Math.round(sourceW*scale)),h=Math.max(12,Math.round(sourceH*scale));
 const raw=segmentPixels(image).gray,gray=new Uint8Array(w*h);
 if(w===sourceW&&h===sourceH)gray.set(raw);
 else for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const xa=Math.floor(x*sourceW/w),xb=Math.max(xa+1,Math.floor((x+1)*sourceW/w));
  const ya=Math.floor(y*sourceH/h),yb=Math.max(ya+1,Math.floor((y+1)*sourceH/h));
  let sum=0,count=0;
  for(let yy=ya;yy<yb;yy++)for(let xx=xa;xx<xb;xx++){sum+=raw[yy*sourceW+xx];count++}
  gray[y*w+x]=Math.round(sum/count);
 }
 const patterns=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];
 const regions=[[.22,0,.78,.17],[.70,.16,1,.43],[.70,.57,1,.86],[.22,.84,.78,1],[0,.57,.30,.86],[0,.16,.30,.43],[.22,.42,.78,.59]];
 const votes=new Map();
 for(const cutoff of [65,85,105,125,145]){
  const ink=new Uint8Array(w*h),seen=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++)if(gray[i]<cutoff)ink[i]=1;
  const components=[];
  for(let i=0;i<ink.length;i++){
   if(!ink[i]||seen[i])continue;
   const stack=[i],points=[];seen[i]=1;
   let left=w,right=-1,top=h,bottom=-1;
   while(stack.length){
    const n=stack.pop(),x=n%w,y=Math.floor(n/w);
    points.push(n);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    let nn=n-1;
    if(x>0&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n+1;
    if(x+1<w&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n-w;
    if(y>0&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n+w;
    if(y+1<h&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n-w-1;
    if(x>0&&y>0&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n-w+1;
    if(x+1<w&&y>0&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n+w-1;
    if(x>0&&y+1<h&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
    nn=n+w+1;
    if(x+1<w&&y+1<h&&ink[nn]&&!seen[nn]){seen[nn]=1;stack.push(nn)}
   }
   if(points.length<Math.max(5,h*.085))continue;
   const cw=right-left+1,ch=bottom-top+1;
   components.push({left,right,top,bottom,w:cw,h:ch,area:points.length,points,cx:(left+right)/2,cy:(top+bottom)/2});
  }
  const potential=components.filter(c=>c.h>=Math.max(9,h*.24)&&c.w/c.h>=.065&&c.w/c.h<=1.12&&c.area>=c.h*.7);
  if(!potential.length)continue;
  const maxH=Math.max(...potential.map(c=>c.h));
  const digits=potential.filter(c=>c.h>=maxH*.60).sort((a,b)=>a.left-b.left);
  if(!digits.length||digits.length>5)continue;
  const tops=Math.min(...digits.map(c=>c.top));
  const dots=components.filter(c=>!digits.includes(c)&&c.h<maxH*.29&&c.w<maxH*.28&&c.area>Math.max(4,maxH*.10));
  let colon=null,decimal=null;
  if(key==='seconds'){
   for(const a of dots)for(const b of dots){
    if(a===b)continue;
    if(Math.abs(a.cx-b.cx)<maxH*.20&&b.cy-a.cy>maxH*.22&&b.cy-a.cy<maxH*.72)colon=(a.cx+b.cx)/2;
   }
   if(colon===null){
    const dotsBelow=dots.filter(d=>d.cy>tops+maxH*.62&&digits.some(c=>c.cx<d.cx)&&digits.some(c=>c.cx>d.cx));
    if(dotsBelow.length)decimal=Math.max(...dotsBelow.map(d=>d.cx));
   }
  }
  const used=digits.filter(c=>decimal===null||c.cx<decimal);
  const decoded=[];
  for(const c of used){
   let d;
   if(c.w/c.h<.36)d='1';
   else{
    const cov=[];
    for(const [x0,y0,x1,y1] of regions){
     const xa=c.left+Math.floor(x0*c.w),xb=Math.max(xa+1,c.left+Math.ceil(x1*c.w));
     const ya=c.top+Math.floor(y0*c.h),yb=Math.max(ya+1,c.top+Math.ceil(y1*c.h));
     let count=0;
     for(const n of c.points){const x=n%w,y=Math.floor(n/w);if(x>=xa&&x<xb&&y>=ya&&y<yb)count++}
     cov.push(count/Math.max(1,(xb-xa)*(yb-ya)));
    }
    const peak=Math.max(...cov),bits=cov.map(x=>x>Math.max(.10,peak*.38)?'1':'0').join('');
    // In this gym's slanted 7, the long lower-right stroke touches the
    // bottom sample area, giving 1111000 instead of the ideal 1110000.
    // Its left and middle segments are still completely dark, so this
    // narrowly scoped repair distinguishes 7 from 1, 3 and 4.
    const index=bits==='1111000'&&c.w/c.h<.75?7:patterns.indexOf(bits);
    if(index<0)break;
    d=String(index);
    // Fouls only: the wide segment window can include thick side bars or
    // a shadow inside a zero. A real eight must have a horizontal bridge
    // through the narrow interior, not merely ink near its sides.
    if((key==='homeFouls'||key==='awayFouls')&&(index===0||index===8)){
     const xa=c.left+Math.floor(c.w*.36),xb=c.left+Math.ceil(c.w*.64);
     const ya=c.top+Math.floor(c.h*.34),yb=c.top+Math.ceil(c.h*.66);
     let bridge=0,longest=0,clear=0,rows=0;
     for(let y=ya;y<yb;y++){
      let dark=0;for(let x=xa;x<xb;x++)dark+=ink[y*w+x];
      const fraction=dark/Math.max(1,xb-xa);rows++;
      if(fraction>=.8){bridge++;longest=Math.max(longest,bridge)}else bridge=0;
      if(fraction<=.25)clear++;
     }
     const minBridge=Math.max(2,Math.ceil(c.h*.035));
     if(longest>=minBridge)d='8';
     else if(longest===0&&clear>=Math.ceil(rows*.70))d='0';
     else break; // Ambiguous exposure: let other cutoffs vote or hold last value.
    }
   }
   decoded.push({component:c,digit:d});
  }
  if(decoded.length!==used.length||!decoded.length)continue;
  let text='';
  if(key==='seconds'&&colon!==null){
   const before=decoded.filter(p=>p.component.cx<colon).map(p=>p.digit).join('');
   const after=decoded.filter(p=>p.component.cx>colon).map(p=>p.digit).join('');
   if(!before||after.length!==2)continue;
   text=before+':'+after;
  }else{
   text=decoded.map(p=>p.digit).join('');
   // If the tiny decimal dot is invisible, the third digit is tenths.
   if(key==='seconds'&&decimal===null&&text.length===3)text=text.slice(0,2);
   if(key==='seconds'&&text.length>2)continue;
  }
  if(!text)continue;
  const value=parseReading(key,text);
  if(value===null)continue;
  const vote=votes.get(value)||{value,text,count:0};vote.count++;votes.set(value,vote);
 }
 const ordered=[...votes.values()].sort((a,b)=>b.count-a.count);
 if(!ordered.length||ordered[0].count<3||ordered[1]?.count===ordered[0].count)return null;
 const winner=ordered[0];
 return {value:winner.value,text:winner.text,confidence:Math.min(98,85+winner.count*2),method:'Connected LED digits'};
}
