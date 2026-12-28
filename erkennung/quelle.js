/* Tonerkennung für Tastenweg: Ton (mono, 22050 Hz) hinein, Töne mit Zeiten heraus.
   Grundlage ist das Modell Basic Pitch von Spotify (Apache-2.0, siehe LICENSE-basic-pitch).
   Bauen: npm i && npm run build in diesem Ordner. Ergebnis ist erkennung.js. */
import * as tf from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-webgl';
import '@tensorflow/tfjs-backend-cpu';
import {loadGraphModel} from '@tensorflow/tfjs-converter';
import {outputToNotesPoly,noteFramesToTime} from '@spotify/basic-pitch/esm/toMidi';

const RATE=22050,HOP=256,WINDOW=RATE*2-HOP,EDGE=15,STEP=WINDOW-2*EDGE*HOP,FPS=Math.floor(RATE/HOP);
let model=null;
function load(url){
  if(!model)model=tf.ready().then(()=>loadGraphModel(url)).catch(e=>{model=null;throw e;});
  return model;
}
/* Wie BasicPitch.evaluateModel, aber jedes Fenster gibt seinen Speicher wieder frei.
   Das Original behält ihn, was bei langen Aufnahmen auf dem Handy zum Abbruch führt. */
async function run(audio,url,progress,stopped){
  const m=await load(url),pad=EDGE*HOP,total=Math.floor(audio.length*FPS/RATE),count=Math.ceil((audio.length+pad)/STEP);
  const frames=[],onsets=[];
  for(let i=0;i<count&&frames.length<total;i++){
    if(stopped&&stopped())return null;
    const win=new Float32Array(WINDOW),from=i*STEP-pad;
    win.set(audio.subarray(Math.max(0,from),Math.min(audio.length,from+WINDOW)),Math.max(0,-from));
    const out=tf.tidy(()=>m.execute(tf.tensor3d(win,[1,WINDOW,1]),['Identity_1','Identity_2']).map(t=>tf.squeeze(tf.slice(t,[0,EDGE,0],[1,t.shape[1]-2*EDGE,t.shape[2]]),[0])));
    try{
      const [f,o]=await Promise.all(out.map(t=>t.array()));
      if(f[0][0]!==f[0][0])throw new Error('nan');
      for(let k=0;k<f.length&&frames.length<total;k++){frames.push(f[k]);onsets.push(o[k]);}
    }finally{out.forEach(t=>t.dispose());}
    if(progress)progress(Math.min(1,(i+1)/count));
    await new Promise(ok=>setTimeout(ok,0));
  }
  return {frames,onsets};
}
/* Manche Handy-Grafikchips rechnen zu ungenau und liefern keine Zahlen. Dann rechnet der Prozessor, langsamer. */
async function analyse(audio,url,progress,stopped){
  try{return await run(audio,url,progress,stopped);}
  catch(e){
    if(!model||tf.getBackend()==='cpu')throw e;
    model=null;await tf.setBackend('cpu');
    return run(audio,url,progress,stopped);
  }
}
/* Schwellen an Klavierklängen abgestimmt. Die Zusatzsuchen des Originals (inferOnsets, melodiaTrick)
   sind aus: Sie fanden bei Klavier kaum weitere richtige, aber viele falsche Töne. */
function notes(raw){
  const copy=a=>a.map(r=>r.slice());
  return noteFramesToTime(outputToNotesPoly(copy(raw.frames),copy(raw.onsets),.5,.4,8,false,null,null,false))
    .filter(x=>x.pitchMidi>=21&&x.pitchMidi<=108)
    .map(x=>({n:x.pitchMidi,v:Math.round(Math.min(110,Math.max(35,30+x.amplitude*90))),t:Math.round(x.startTimeSeconds*1000),d:Math.max(60,Math.round(x.durationSeconds*1000))}))
    .sort((a,b)=>a.t-b.t||a.n-b.n);
}
window.Tonerkennung={RATE,load,analyse,notes,backend:()=>tf.getBackend()};
