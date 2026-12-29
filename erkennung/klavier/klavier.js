/* Transkun 2.0 (Yujia Yan, MIT) im Browser: erkennt Klaviernoten aus einer Tonaufnahme.
   Das Netz ist in drei ONNX-Dateien zerlegt (Gewichte mit 16 Bit), Vorverarbeitung und Auswahl der Noten stehen hier.
   Läuft als Worker. Eingang: {audio: Float32Array, 44,1 kHz, mono}.
   Ausgang: {step:'laden'|'vorbereiten'|'rechnen', p: Anteil 0 bis 1}, {done} oder {error}. */
import * as ort from './ort.webgpu.min.mjs';
const WASM='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.asyncify.wasm';
const WASM_SHA='ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec';
const FS=44100,HOP=1024,WIN=4096,SEG=16*FS,STEP=Math.ceil(14*FS/HOP)*HOP,PAD=2*FS,T=691,LAST=Math.round(SEG/HOP),MEL=229,SYM=90,DIM=256,CHUNK=15;
let net=null;
const say=m=>postMessage(m);
/* Grösse aller Dateien zusammen. Ändert sich eine davon, braucht der Speicher einen neuen Namen. */
const ALL=28747738+25617194+1219691+1714913+98304+7720,STORE='klaviermodell-1';
let loaded=0;
async function load(url,size,label){
  const cache=await caches.open(STORE).catch(()=>null);
  /* Die frühere Testseite hat dieselben Dateien schon gespeichert */
  const hit=cache&&(await cache.match(url)||await caches.match(url.startsWith('https:')?url:new URL('../../klaviertest/'+url,import.meta.url)));
  if(hit){loaded+=size;return new Uint8Array(await hit.arrayBuffer());}
  const r=await fetch(url);if(!r.ok)throw new Error('Laden fehlgeschlagen: '+label);
  const parts=[],rd=r.body.getReader();let n=0;
  for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);n+=value.length;say({step:'laden',p:Math.min(1,(loaded+n)/ALL)});}
  loaded+=size;
  const out=new Uint8Array(n);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}
  if(cache)await cache.put(url,new Response(out)).catch(()=>{});
  return out;
}
async function setup(forceCpu){
  loaded=0;
  const wasm=await load(WASM,28747738,'Rechenkern');
  const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',wasm))].map(b=>b.toString(16).padStart(2,'0')).join('');
  if(h!==WASM_SHA)throw new Error('Der Rechenkern ist nicht die erwartete Datei.');
  ort.env.wasm.wasmBinary=wasm.buffer;ort.env.wasm.wasmPaths=new URL('./',import.meta.url).href;ort.env.wasm.numThreads=1;ort.env.logLevel='error';
  const a=await load('noten.onnx',25617194,'Klaviermodell'),b=await load('dauer.onnx',1219691,'Klaviermodell'),s=await load('staerke.onnx',1714913,'Klaviermodell');
  const wins=new Float32Array((await load('fenster.bin',98304,'Klaviermodell')).buffer),mel=new Float32Array((await load('mel.bin',7720,'Klaviermodell')).buffer);
  say({step:'vorbereiten'});
  let gpu=false,why='';
  if(!forceCpu&&navigator.gpu){try{const ad=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});gpu=!!ad;if(!ad)why='kein Grafikadapter';}catch(e){why=String(e);}}else why=forceCpu?'abgeschaltet':'kein WebGPU';
  const make=async ep=>({A:await ort.InferenceSession.create(a,{executionProviders:[ep]}),B:await ort.InferenceSession.create(b,{executionProviders:[ep]}),H:await ort.InferenceSession.create(s,{executionProviders:['wasm']})});
  let m;
  if(gpu){try{m=await make('webgpu');}catch(e){gpu=false;why='Grafikchip: '+String(e.message||e).slice(0,200);}}
  if(!m)m=await make('wasm');
  net={...m,gpu,why,wins,mel};
}
/* FFT für zwei reelle Signale zugleich (re und im) */
const COS=new Float64Array(WIN/2),SIN=new Float64Array(WIN/2),REV=new Uint16Array(WIN);
for(let i=0;i<WIN/2;i++){COS[i]=Math.cos(2*Math.PI*i/WIN);SIN[i]=-Math.sin(2*Math.PI*i/WIN);}
for(let i=0;i<WIN;i++){let r=0;for(let b=0;b<12;b++)r|=((i>>b)&1)<<(11-b);REV[i]=r;}
const re=new Float64Array(WIN),im=new Float64Array(WIN);
function fft(){
  for(let len=2;len<=WIN;len<<=1){const half=len>>1,st=WIN/len;
    for(let i=0;i<WIN;i+=len)for(let j=0,k=0;j<half;j++,k+=st){const a=i+j,b=a+half,xr=re[b]*COS[k]-im[b]*SIN[k],xi=re[b]*SIN[k]+im[b]*COS[k];re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;}}
}
/* seg hat die Länge SEG. Ergebnis [T, MEL, 6] */
function features(seg){
  const at=i=>i<0||i>=SEG?0:seg[i],N=T*WIN;let sum=0,sq=0;
  for(let t=0;t<T;t++)for(let i=0,o=t*HOP-WIN/2;i<WIN;i++){const v=at(o+i);sum+=v;sq+=v*v;}
  const mean=sum/N,std=Math.sqrt(Math.max(0,(sq-N*mean*mean)/(N-1)))+1e-8,out=new Float32Array(T*MEL*6),pw=[new Float64Array(WIN/2+1),new Float64Array(WIN/2+1)],eps=1e-5,le=Math.log(eps);
  for(let t=0;t<T;t++)for(let w=0;w<6;w+=2){
    const o=t*HOP-WIN/2;
    for(let i=0;i<WIN;i++){const v=(at(o+i)-mean)/std,r=REV[i];re[r]=v*net.wins[w*WIN+i];im[r]=v*net.wins[(w+1)*WIN+i];}
    fft();
    for(let k=0;k<=WIN/2;k++){const n=(WIN-k)%WIN,ar=(re[k]+re[n])/2,ai=(im[k]-im[n])/2,br=(im[k]+im[n])/2,bi=(re[n]-re[k])/2;pw[0][k]=(ar*ar+ai*ai)/WIN;pw[1][k]=(br*br+bi*bi)/WIN;}
    for(let c=0;c<2;c++)for(let m=0,p=0;m<MEL;m++){const lo=net.mel[p],n=net.mel[p+1];let s=0;for(let i=0;i<n;i++)s+=pw[c][lo+i]*net.mel[p+2+i];p+=2+n;out[(t*MEL+m)*6+w+c]=(Math.log(s+eps)-le)/-le;}
  }
  return out;
}
/* Beste Folge von Tönen einer Taste: S[b*T+e] bewertet den Ton von b bis e, d einzelne Zeitpunkte */
function decode(S,so,d,dv,start){
  const q=new Float64Array(T),sel=new Int32Array(T).fill(-1),out=[];
  q[T-1]=Math.max(0,d[dv+T-1]);
  for(let b=T-2;b>=0;b--){let best=q[b+1],s=-1;const row=so+b*T;for(let e=b+1;e<T;e++){const v=q[e]+S[row+e];if(v>best){best=v;s=e;}}q[b]=best+Math.max(0,d[dv+b]);sel[b]=s;}
  let j=start;
  while(j<T-1){if(d[dv+j]>0)out.push([j,j]);if(sel[j]<0)j++;else{out.push([j,sel[j]]);j=sel[j];}}
  if(d[dv+T-1]>0)out.push([T-1,T-1]);
  return out;
}
const refine=l=>Math.max(-.5,Math.min(.5,((Math.abs(l)<1e-3?.5+l/12:1/(1-Math.exp(-l))-1/l)-.5)/.99));
async function segment(seg,start){
  const c=(await net.A.run({x:new ort.Tensor('float32',features(seg),[1,T,MEL,6])})).c,ctx=await c.getData(),found=[];
  for(let k=0;k<SYM;k+=CHUNK){
    const r=await net.B.run({c:new ort.Tensor('float32',ctx.slice(k*T*DIM,(k+CHUNK)*T*DIM),[CHUNK,T,DIM])}),S=await r.S.getData(),d=await r.d.getData();
    for(let i=0;i<CHUNK;i++)if(k+i>1)decode(S,i*T*T,d,i*T,start[k+i]).forEach((iv,n,all)=>found.push({y:k+i,b:iv[0],e:iv[1]}));
    r.S.dispose();r.d.dispose();
  }
  const last=new Array(SYM).fill(0),notes=[];
  if(found.length){
    const x=new Float32Array(found.length*3*DIM);
    found.forEach((f,n)=>{const A=(f.y*T+f.b)*DIM,B=(f.y*T+f.e)*DIM;for(let i=0;i<DIM;i++){const u=ctx[A+i],v=ctx[B+i];x[n*768+i]=u;x[n*768+DIM+i]=v;x[n*768+2*DIM+i]=u*v;}});
    const r=await net.H.run({x:new ort.Tensor('float32',x,[found.length,768])}),v=r.v.data,o=r.o.data;let prev=-1,end=0;
    found.forEach((f,n)=>{
      if(f.y!==prev){prev=f.y;end=0;}
      let vel=0;for(let i=1;i<128;i++)if(v[n*128+i]>v[n*128+vel])vel=i;
      const s=Math.max((f.b+refine(o[n*4]))*HOP/FS,end),e=Math.max((f.e+refine(o[n*4+1]))*HOP/FS,s+1e-8);end=e;
      const on=f.b>0||o[n*4+2]>0,off=f.e<LAST||o[n*4+3]>0;
      if(off)last[f.y]=f.e;
      notes.push({n:f.y+19,s,e,v:vel,on,off});
    });
    notes.sort((a,b)=>a.s-b.s||a.e-b.e||a.n-b.n);
  }
  c.dispose();
  return {notes,last};
}
async function analyse(audio){
  const total=audio.length+2*PAD,by={};let start=new Array(SYM).fill(Math.floor(PAD/HOP)),k=0;const count=Math.ceil(total/STEP),times=[];
  for(let i=0;i<total;i+=STEP,k++){
    const t0=performance.now(),seg=new Float32Array(SEG),from=i-PAD;
    for(let j=Math.max(0,-from);j<SEG&&from+j<audio.length;j++)seg[j]=audio[from+j];
    const r=await segment(seg,start),begin=i/FS-PAD/FS;
    start=r.last.map(e=>Math.max(e-STEP/HOP,0));
    r.notes.forEach(o=>{
      o.s=Math.max(o.s+begin,0);o.e=Math.max(o.e+begin,o.s);const l=by[o.n]||(by[o.n]=[]),p=l[l.length-1];
      if(p&&o.s<p.e){if(o.on)l[l.length-1]=o;else{p.off=o.off;p.e=Math.max(o.e,p.e);}}
      else if(o.on)l.push(o);
    });
    times.push(performance.now()-t0);say({step:'rechnen',p:(k+1)/count});
  }
  const all=[];
  Object.values(by).forEach(l=>{if(l.length)l[l.length-1].off=true;l=l.filter(o=>o.off);l.forEach((o,i)=>{if(i+1<l.length&&o.e>l[i+1].s)o.e=l[i+1].s;if(o.e>o.s)all.push(o);});});
  all.sort((a,b)=>a.s-b.s||a.n-b.n);
  return {notes:all.map(o=>({n:o.n,v:o.v,t:Math.round(o.s*1000),d:Math.round((o.e-o.s)*1000)})),times};
}
onmessage=async ev=>{
  try{
    const t0=performance.now();if(!net)await setup(ev.data.cpu);const loadMs=performance.now()-t0;
    say({step:'rechnen',p:0});
    let r;
    try{r=await analyse(ev.data.audio);}
    catch(e){if(!net.gpu)throw e;const w='Grafikchip: '+String(e.message||e).slice(0,200);net=null;await setup(true);net.why=w;r=await analyse(ev.data.audio);}
    say({done:{...r,gpu:net.gpu,why:net.why,loadMs}});
  }catch(e){say({error:String(e&&e.message||e).slice(0,400)});}
};
