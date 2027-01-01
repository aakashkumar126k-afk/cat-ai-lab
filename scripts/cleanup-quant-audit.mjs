#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const BANK=path.join(process.cwd(),"data","verified_bank.json"),ARCHIVE=path.join(process.cwd(),"data","verified_bank.audit-archive.json");
const BANK_KEY="cat_ai_lab:verified_bank_v2",HARVEST_KEY="cat_ai_lab:harvesting_pool_v1";
const requestedApply=process.argv.includes("--apply"),assumeOrder=process.argv.includes("--assume-audit-order");
const dryRun=process.argv.includes("--dry-run")||!requestedApply,apply=requestedApply&&!dryRun;
const REJECTED=new Set([16,29,46,56,60,67,73,86,88,92,103,129,137,146,149,152,154,166,167,168,178,187,192,193,198,203,221,230,235,237,245,250,254,263,270,272,273,293,295,307,310,316,326,332,339,346,360,370,371,378,383,390,403,405,413,418,424,446,450,461,478,480,487,489,499,15,21,28,58,65,77,81,96,101,108,121,134,144,148,153,157,160,164,171,173,186,199,213,224,228,246,253,256,258,266,320,322,330,331,333,353,374,387,399,406,407,426,430,444,456,464,465,473,477,481,498,3,18,48,52,59,127,130,132,162,182,195,229,288,302,305,345,362,367,376,379,402,457,460,471,6,11,20,35,89,104,120,190,208,225,243,267,276,286,301,303,327,372,408,472,38,113,183,241,262,296,343,386,435,448,459,107,111,194,209,210,308,334,368,443,24,72,140,264,265,281,309,449]);
const DUPLICATES=new Set([43,82,83,139,159,202,240,247,280,282,292,297,298,300,317,351,375,377,382,395,397,412,421,425,427,428,434,466,485,488,490,491,500]);
const CLONES=new Set([12,94,181,217,251,257,260,344,361,437,447,462]);
const LOW=new Set([5,10,40,61,79,84,128,141,189,214,215,226,291,304,349,363,388,445]);
const TOPICS=new Map([[161,"Number Properties"],[458,"Number Properties"],[244,"Remainders & Digits"],[358,"Set Theory"],[30,"Mixtures & Alligation"],[172,"Mixtures & Alligation"],[318,"Mixtures & Alligation"],[447,"Mixtures & Alligation"],[469,"Mixtures & Alligation"],[68,"Coordinate Geometry"],[69,"Coordinate Geometry"],[91,"Coordinate Geometry"],[114,"Coordinate Geometry"],[222,"Coordinate Geometry"],[116,"Time, Speed & Distance"],[354,"Time, Speed & Distance"],[126,"Set Theory"],[289,"Set Theory"],[207,"SI & CI"],[4,"Percentages"]]);
const RETAG=new Set([21,24,120,148,153,160,168,203,208,221,229,310,339,461,480]);
const NOTES=new Map([[177,"Correction: the maximum value 5 occurs at x = -3, not at x = 2."],[385,"Correction: the smallest valid N is 360; its digit sum is still 9."],[414,"Correction: initial expenses are 6545.45; the final answer is exactly 6360."],[420,"Correction: the standard CAT answer is 60; note that x ≠ 1."]]);
const fp=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");
const getNo=q=>{const m=String(q.auditQuestionNumber??q.sourceQuestionNumber??q.originalQuestionNumber??q.auditNo??"").match(/(?:Q)?\s*(\d{1,3})/i);return m?Number(m[1]):null;};
const status=n=>REJECTED.has(n)?"rejected":DUPLICATES.has(n)?"duplicate":CLONES.has(n)?"template_clone":LOW.has(n)?"warmup_hold":"verified";
const annotate=(q,n)=>{const out={...q,qualityStatus:status(n),auditQuestionNumber:n,auditFingerprint:fp(q.question),auditUpdatedAt:new Date().toISOString()};if(TOPICS.has(n)){out.topic=TOPICS.get(n);out.chapter=TOPICS.get(n);}else if(RETAG.has(n))out.auditTopicTagStatus="re-tagged-in-audit; rejected item retained in archive";if(NOTES.has(n)){const note=NOTES.get(n);if(!String(out.explanation??"").includes(note))out.explanation=String(out.explanation??"").trim()+(out.explanation?"\n\n":"")+note;out.auditExplanationCorrection=note;}return out;};
async function redis(cmd){const u=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL,t=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN;if(!u||!t)throw new Error("Redis credentials missing; no Redis change attempted.");const r=await fetch(u.replace(/\/$/,""),{method:"POST",headers:{Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify(cmd),cache:"no-store"});if(!r.ok)throw new Error("Redis HTTP "+r.status);const p=await r.json();if(p.error)throw new Error(String(p.error));return p.result;}
const parsePool=x=>{if(!x)return[];const p=typeof x==="string"?JSON.parse(x):x;if(!Array.isArray(p))throw new Error("Redis key is not an array; refusing to mutate.");return p;};
async function main(){
 if(!fs.existsSync(BANK))throw new Error("data/verified_bank.json missing; refusing to continue.");
 const bank=JSON.parse(fs.readFileSync(BANK,"utf8"));if(!Array.isArray(bank))throw new Error("Bank is not an array.");
 const mapped=bank.map((q,i)=>({q,n:getNo(q)??(assumeOrder&&bank.length===500?i+1:null)})).filter(x=>x.n);
 const unresolved=bank.length-mapped.length,counts={verified:0,rejected:0,duplicate:0,template_clone:0,warmup_hold:0};
 for(const x of mapped)counts[status(x.n)]++;
 let rb=null,rh=null,redisMatches=0;
 if(process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL){rb=parsePool(await redis(["GET",BANK_KEY]));rh=parsePool(await redis(["GET",HARVEST_KEY]));const fps=new Set(mapped.map(x=>fp(x.q.question)));redisMatches=[...rb,...rh].filter(q=>fps.has(fp(q.question))).length;}
 console.log(JSON.stringify({mode:apply?"APPLY":"DRY RUN — no writes",sourceRecords:bank.length,auditNumberMatches:mapped.length,unresolvedRecords:unresolved,statusCounts:counts,topicTagFixes:mapped.filter(x=>TOPICS.has(x.n)||RETAG.has(x.n)).length,explanationNotes:mapped.filter(x=>NOTES.has(x.n)).length,redisBankRecords:rb?.length??"not connected",redisFingerprintMatches:redisMatches,note:"Q numbers identify source records; bank and Redis updates are joined by normalized question fingerprint."},null,2));
 if(!apply){console.log("Dry run only. After checking the report, use --apply. Add --assume-audit-order only if the 500-record source array is confirmed to be the original Q1–Q500 order.");return;}
 if(unresolved||mapped.length!==500)throw new Error("All 500 audit mappings must resolve before apply; no writes performed.");
 if(!assumeOrder&&!bank.every(q=>getNo(q)!==null))throw new Error("Explicit audit number metadata required; no writes performed.");
 const byFp=new Map(mapped.map(x=>[fp(x.q.question),x.n]));
 const updated=bank.map(q=>{const n=byFp.get(fp(q.question));return n?annotate(q,n):q;});
 const archive={createdAt:new Date().toISOString(),source:"pre-cleanup snapshot",bank,redisBank:rb,redisHarvest:rh};
 fs.writeFileSync(ARCHIVE,JSON.stringify(archive,null,2),"utf8");
 fs.writeFileSync(BANK,JSON.stringify(updated,null,2),"utf8");
 if(rb&&rh){const update=pool=>pool.map(q=>{const n=byFp.get(fp(q.question));return n?annotate(q,n):q;});await redis(["SET",BANK_KEY,JSON.stringify(update(rb))]);await redis(["SET",HARVEST_KEY,JSON.stringify(update(rh))]);}
 console.log("Applied status/topic/explanation annotations; no question was hard-deleted. Backup: "+ARCHIVE);
}
main().catch(e=>{console.error(e instanceof Error?e.message:e);process.exitCode=1;});
