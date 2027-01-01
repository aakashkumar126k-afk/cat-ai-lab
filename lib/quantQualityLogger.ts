import { timingSafeEqual } from "node:crypto";
export const QUANT_REJECTED_LOG_KEY = "cat_ai_lab:quant_rejected_log_v1";
export const DEFAULT_REJECTED_LOG_LIMIT = 750;
export type QuantFailureStage = "generation" | "validation" | "verification" | "duplicate" | "persistence";
export type QuantRejectedEntry = { id:string; question:string; fingerprint:string; failureStage:QuantFailureStage; reason:string; topic:string; provider:string; model:string; timestamp:string };
export function normalizeQuantFingerprint(value:unknown):string{return String(value??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
export function createQuantRejectedEntry(input:{question?:unknown;failureStage:QuantFailureStage;reason:string;topic?:string;provider?:string;model?:string;timestamp?:string}):QuantRejectedEntry{
 const question=String(input.question??"").trim();
 return {id:`rej_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,question,fingerprint:normalizeQuantFingerprint(question),failureStage:input.failureStage,reason:String(input.reason).slice(0,2000),topic:String(input.topic??"Unknown").slice(0,160),provider:String(input.provider??"Unknown").slice(0,120),model:String(input.model??input.provider??"Unknown").slice(0,120),timestamp:input.timestamp??new Date().toISOString()};
}
export function trimRejectedEntries<T>(entries:T[],limit=DEFAULT_REJECTED_LOG_LIMIT):T[]{return entries.slice(0,Math.max(1,Math.min(1000,Math.floor(limit))));}
export function isQuantAdminAuthorized(provided:string|null|undefined,expected:string|null|undefined):boolean{if(!provided||!expected)return false;const a=Buffer.from(provided),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);}
function redisConfig(){const url=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL||"";const token=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN||"";return url&&token?{url:url.replace(/\/$/,""),token}:null;}
export async function appendQuantRejectedEntries(entries:QuantRejectedEntry[]):Promise<void>{
 if(!entries.length)return;const redis=redisConfig();if(!redis){console.error("Quant rejected log unavailable: Redis is not configured.");return;}
 const limit=Math.max(1,Math.min(1000,Number(process.env.QUANT_REJECTED_LOG_LIMIT||DEFAULT_REJECTED_LOG_LIMIT)));
 const commands=entries.map(entry=>["LPUSH",QUANT_REJECTED_LOG_KEY,JSON.stringify(entry)]);commands.push(["LTRIM",QUANT_REJECTED_LOG_KEY,"0",String(limit-1)]);
 const response=await fetch(`${redis.url}/pipeline`,{method:"POST",headers:{Authorization:`Bearer ${redis.token}`,"Content-Type":"application/json"},body:JSON.stringify(commands),cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error(`Rejected log Redis write failed (${response.status}).`);const result=await response.json();if(Array.isArray(result)&&result.some((item:{error?:unknown})=>Boolean(item?.error)))throw new Error("Rejected log Redis pipeline returned an error.");
}
export async function readQuantRejectedEntries(limit=100):Promise<QuantRejectedEntry[]>{
 const redis=redisConfig();if(!redis)throw new Error("Redis is not configured.");const safeLimit=Math.max(1,Math.min(1000,Math.floor(limit)));
 const response=await fetch(redis.url,{method:"POST",headers:{Authorization:`Bearer ${redis.token}`,"Content-Type":"application/json"},body:JSON.stringify(["LRANGE",QUANT_REJECTED_LOG_KEY,"0",String(safeLimit-1)]),cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error(`Rejected log Redis read failed (${response.status}).`);const payload=await response.json();if(payload?.error)throw new Error("Rejected log Redis read failed.");
 return (Array.isArray(payload?.result)?payload.result:[]).map((item:unknown)=>{if(typeof item==="string"){try{return JSON.parse(item);}catch{return null;}}return item;}).filter(Boolean) as QuantRejectedEntry[];
}
