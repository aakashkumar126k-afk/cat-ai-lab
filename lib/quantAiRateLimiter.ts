/**
 * Distributed Gemini pacing and quota circuit breaker.
 * Per-model cooldowns are shared through Redis when available and always
 * enforced in-process as a serverless-instance safety net.
 */
let localQueue: Promise<void> = Promise.resolve();
let localNextAt = 0;
const localCooldowns = new Map<string, number>();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const redisConfig = () => ({url:process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL||"",token:process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN||""});
function quotaCooldownMs(error: unknown): number {
 const message=error instanceof Error?error.message:String(error);
 if(/GenerateRequestsPerDay|requests per day|daily quota|per.?day quota/i.test(message))return 24*60*60*1000;
 const retry=message.match(/retry(?:Delay| in)?[\s:="]*([0-9]+)s/i)||message.match(/retry in ([0-9]+)h/i);
 if(retry){const seconds=/h/i.test(retry[0])?Number(retry[1])*3600:Number(retry[1]);if(seconds>60)return Math.min(seconds*1000,24*60*60*1000);}
 if(/429|RESOURCE_EXHAUSTED/i.test(message))return 15*60*1000;
 return 0;
}
async function redisCommand(command:unknown[]):Promise<any>{
 const {url,token}=redisConfig();if(!url||!token)return null;
 const response=await fetch(url.replace(/\/$/,""),{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(command),cache:"no-store",signal:AbortSignal.timeout(3500)});
 if(!response.ok)throw new Error("Redis quota circuit HTTP "+response.status);
 const payload=await response.json();if(payload?.error)throw new Error("Redis quota circuit command failed");return payload?.result;
}
async function cooldownRemaining(model:string,apiKey:string):Promise<number>{
 const key="cat_ai_lab:gemini_cooldown_v1:"+model+":"+apiKey.slice(-8),local=Math.max(0,(localCooldowns.get(key)||0)-Date.now());
 try{const remote=Number(await redisCommand(["GET",key]));if(Number.isFinite(remote)&&remote>0)return Math.max(local,remote-Date.now());}catch{}
 return local;
}
async function tripCooldown(model:string,apiKey:string,duration:number):Promise<void>{
 const key="cat_ai_lab:gemini_cooldown_v1:"+model+":"+apiKey.slice(-8),until=Date.now()+duration;localCooldowns.set(key,until);
 try{await redisCommand(["SET",key,String(until),"PX",String(duration)]);}catch{}
}
async function reserveLocalSlot():Promise<void>{
 let release!:()=>void;const previous=localQueue;localQueue=new Promise<void>(resolve=>{release=resolve;});await previous;
 try{const delay=Math.max(0,localNextAt-Date.now());if(delay)await sleep(delay+Math.floor(Math.random()*350));localNextAt=Date.now()+5000;}finally{release();}
}
export async function runPacedGeminiRequest<T>(model:string,apiKey:string,request:()=>Promise<T>):Promise<T>{
 const cooldown=await cooldownRemaining(model,apiKey);if(cooldown>0)throw new Error("Gemini model "+model+" is circuit-open for "+Math.ceil(cooldown/1000)+"s after quota/rate-limit failure.");
 const {url,token}=redisConfig();let distributed=false;
 if(url&&token){try{const key="cat_ai_lab:gemini_pace_v1:"+model+":"+apiKey.slice(-8);const script="local now=tonumber(ARGV[1]); local step=tonumber(ARGV[2]); local next=tonumber(redis.call('GET',KEYS[1]) or '0'); local slot=math.max(now,next); redis.call('SET',KEYS[1],slot+step,'PX',120000); return math.max(0,slot-now)";const delay=Number(await redisCommand(["EVAL",script,"1",key,String(Date.now()),"5000"]));if(!Number.isFinite(delay)||delay<0)throw new Error("Invalid Redis pacing delay");await sleep(Math.min(delay,15000)+Math.floor(Math.random()*350));distributed=true;}catch(error){console.warn("Distributed Gemini limiter unavailable; using local pacing.",error instanceof Error?error.message:error);}}
 if(!distributed)await reserveLocalSlot();
 try{return await request();}catch(error){const message=error instanceof Error?error.message:String(error);const cooldownMs=quotaCooldownMs(error)||(/\b503\b|UNAVAILABLE/i.test(message)?20000:0);if(cooldownMs>0){await tripCooldown(model,apiKey,cooldownMs);console.warn("Gemini circuit opened",model,Math.ceil(cooldownMs/1000));}throw error;}
}
export function isTransientProviderError(error:unknown):boolean{const m=error instanceof Error?error.message:String(error);return /\b(429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|rate.?limit|quota exceeded)\b/i.test(m);}
export function getGeminiQuotaCooldownMs(error:unknown):number{return quotaCooldownMs(error);}


// Shared short-lived provider circuit breaker. Redis is used when configured;
// local state remains a safe fallback for serverless instances.
const providerCooldowns = new Map<string, number>();
export function providerCooldownRemaining(provider: string, model: string): number {
  return Math.max(0, (providerCooldowns.get(provider + ":" + model) || 0) - Date.now());
}
export function openProviderCircuit(provider: string, model: string, durationMs: number): void {
  providerCooldowns.set(provider + ":" + model, Date.now() + Math.max(1000, durationMs));
}
export function parseRetryAfterMs(headers: Headers, now = Date.now()): number {
  const retry = headers.get("retry-after");
  if (retry) {
    const seconds = Number(retry);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(retry);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  for (const name of ["x-ratelimit-reset", "x-ratelimit-reset-requests", "x-ratelimit-reset-tokens", "ratelimit-reset"]) {
    const value = headers.get(name);
    if (!value) continue;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return seconds > 1e9 ? Math.max(0, seconds * 1000 - now) : Math.max(0, seconds * 1000);
    const match = value.match(/(\d+(?:\.\d+)?)s/);
    if (match) return Number(match[1]) * 1000;
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  return 0;
}
export function providerCooldownForFailure(provider: string, status: number, retryAfterMs = 0): number {
  if (provider === "Groq" && status === 429) return retryAfterMs > 0 ? Math.min(retryAfterMs, 60000) : 30000;
  if (provider === "Gemini" && (status === 429 || status === 503)) return retryAfterMs > 0 ? Math.min(retryAfterMs, 60000) : 20000;
  if (provider === "OpenRouter" && (status === 429 || status === 503 || status === 504)) return 20000;
  if (provider === "OpenRouter" && status === 0) return 15000;
  return 0;
}

/** Return a bounded same-model Groq retry delay for short 429 reset windows. */
export function getGroq429RetryDelayMs(retryAfterMs: number): number | null {
  if (!Number.isFinite(retryAfterMs) || retryAfterMs <= 0 || retryAfterMs > 12_000) return null;
  return Math.ceil(retryAfterMs) + 500;
}
