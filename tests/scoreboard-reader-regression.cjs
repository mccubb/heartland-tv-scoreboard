// Synthetic regression suite, not photographs of 100 physical boards.
// Run from the repository root: node tests/scoreboard-reader-regression.cjs
const fs = require('node:fs');
const assert = require('node:assert/strict');
function regression(digit,camera){
 const p=camera.slice(camera.indexOf("function parseReading"),camera.indexOf("function format"));
 const q=camera.slice(camera.indexOf("function readSevenSegment("),camera.indexOf("// A three-frame median"));
 const {old,next,full}=new Function(p+"\n"+q+"\n"+digit+"\nreturn {old:readSevenSegmentFast,next:readScoreboardUniversal,full:readSevenSegment}")();
 function synth(str,style){const h=style.h,dw=Math.round(h*style.aspect),t=Math.max(2,Math.round(h*style.thick)),g=Math.max(3,Math.round(h*style.spacing)),pad=10,w=str.split('').reduce((sum,c)=>sum+(c===':'||c==='.'?t+g:dw+g),pad*2),H=h+pad*2,gray=new Uint8Array(w*H).fill(style.bg);const pats=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];let l=pad;for(const c of str){if(c===':'||c==='.'){for(let y=0;y<h;y++)for(let x=0;x<t;x++)if((c===':'&&(Math.abs(y-h*.31)<t*.5||Math.abs(y-h*.69)<t*.5))||(c==='.'&&y>h-t*1.1))gray[(pad+y)*w+l+x]=style.ink;l+=t+g;continue}const p=pats[+c],mid=Math.floor(h/2),sep=style.gap;for(let y=0;y<h;y++)for(let x=0;x<dw;x++){let on=(p[0]==='1'&&y<t&&x>=sep&&x<dw-sep)||(p[3]==='1'&&y>=h-t&&x>=sep&&x<dw-sep)||(p[6]==='1'&&Math.abs(y-mid)<t/2&&x>=sep&&x<dw-sep)||(p[5]==='1'&&x<t&&y>=sep+t/2&&y<mid-sep)||(p[4]==='1'&&x<t&&y>=mid+sep&&y<h-sep-t/2)||(p[1]==='1'&&x>=dw-t&&y>=sep+t/2&&y<mid-sep)||(p[2]==='1'&&x>=dw-t&&y>=mid+sep&&y<h-sep-t/2);if(style.dot&&on)on=((x%style.dot-style.dot/2)**2+(y%style.dot-style.dot/2)**2)<(style.dot*.48)**2;const xx=l+x+Math.round(style.lean*(y-h/2));if(xx>=0&&xx<w){const n=((x*13+y*17+l)%13-6)*style.noise;gray[(pad+y)*w+xx]=Math.max(0,Math.min(255,(on?style.ink:style.bg)+n))}}l+=dw+g}const data=new Uint8ClampedArray(w*H*4);for(let i=0;i<gray.length;i++){data[i*4]=data[i*4+1]=data[i*4+2]=gray[i];data[i*4+3]=255}return {width:w,height:H,getContext:()=>({getImageData:()=>({data})})}}
 const stats={styles:100,cases:0,legacy:{correct:0,wrong:0,hold:0},universal:{correct:0,wrong:0,hold:0},newDefault:{correct:0,wrong:0,hold:0},regressions:0,byField:{}};
 const cases=[['0','awayFouls',0],['8','homeFouls',8],['27','homeScore',27],['63','awayScore',63],['4','period',4],['5','homeTimeouts',5],['8:38','seconds',518],['17.2','seconds',17]];
 for(let i=0;i<100;i++){const family=i%5,style={h:24+((i*17)%44),aspect:[.54,.66,.59,.71,.50][family],thick:[.10,.14,.18,.11,.15][family],spacing:[.13,.16,.12,.22,.15][family],gap:[0,2,3,1,2][family],dot:family===3?3:0,lean:[0,.09,-.10,.05][Math.floor(i/5)%4],bg:190+(i*7)%62,ink:10+(i*11)%62,noise:i%3};for(const [s,k,v] of cases){const im=synth(s,style),o=full(im,k,true)?.value,n=next(im,k)?.value,d=full(im,k,false)?.value;stats.cases++;const f=stats.byField[s]||{legacy:0,newDefault:0,wrong:0,hold:0};if(o===v)f.legacy++;if(d===v)f.newDefault++;else if(d==null)f.hold++;else f.wrong++;stats.byField[s]=f;for(const [tag,val] of [['legacy',o],['universal',n],['newDefault',d]])stats[tag][val===v?'correct':val==null?'hold':'wrong']++;if(o===v&&d!==v)stats.regressions++;}}
 return stats;
}
const stats = regression(fs.readFileSync('digit-reader-v2.js','utf8'), fs.readFileSync('camera-reader.js','utf8'));
console.log(JSON.stringify(stats,null,2));
assert.equal(stats.styles,100);
assert.equal(stats.cases,800);
assert.ok(stats.newDefault.correct > stats.legacy.correct);
assert.ok(stats.newDefault.wrong < stats.legacy.wrong);
assert.equal(stats.regressions,0);
