/**
 * Distributed per-model Gemini pacing. Shared Redis slot reservation caps
 * each model/API-key pair at 12 RPM; local serialized pacing is the fallback.
 */
let localQueue: Promise<void> = Promise.resolve();
let localNextAt = 0;
const sleep = (ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
async function reserveLocalSlot():Promise<void>{
 let release!:()=>void; const previous=localQueue; localQueue=new Promise<void>(resolve=>{release=resolve;}); await previous;
 try { const delay=Math.max(0,localNextAt-Date.now()); if(delay) await sleep(delay+Math.floor(Math.random()*350)); localNextAt=Date.now()+5000; } finally { release(); }
}
export async function runPacedGeminiRequest<T>(model:string,apiKey:string,request:()=>Promise<T>):Promise<T>{
 const url=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL||"";
 const token=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN||"";
 let distributed=false;
 if(url&&token){
  try{
   const key="cat_ai_lab:gemini_pace_v1:"+model+":"+apiKey.slice(-8);
   const script="local now=tonumber(ARGV[1]); local step=tonumber(ARGV[2]); local next=tonumber(redis.call('GET',KEYS[1]) or '0'); local slot=math.max(now,next); redis.call('SET',KEYS[1],slot+step,'PX',120000); return math.max(0,slot-now)";
   const res=await fetch(url.replace(/\/$/,""),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(["EVAL",script,"1",key,String(Date.now()),"5000"]),cache:"no-store",signal:AbortSignal.timeout(5000)});
   if(!res.ok) throw new Error("Redis pacing HTTP "+res.status);
   const data=await res.json(); if(data?.error) throw new Error("Redis pacing command failed");
   const delay=Number(data?.result); if(!Number.isFinite(delay)||delay<0) throw new Error("Invalid Redis pacing delay");
   await sleep(Math.min(delay,65000)+Math.floor(Math.random()*350)); distributed=true;
  }catch(error){console.warn("Distributed Gemini limiter unavailable; using local pacing.",error instanceof Error?error.message:error);}
 }
 if(!distributed) await reserveLocalSlot();
 return request();
}
export function isTransientProviderError(error:unknown):boolean{
 const m=error instanceof Error?error.message:String(error);
 return /\b(429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|rate.?limit|quota exceeded)\b/i.test(m);
}
