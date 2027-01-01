import { GoogleGenAI } from "@google/genai";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { evaluateSafeArithmetic, verifyArithmeticPair } from "./quantIndependentVerifier";

export type QuantVerificationQuestion = {
  question: string; questionType: "MCQ" | "TITA";
  options: { A: string; B: string; C: string; D: string };
  correctAnswer: "A" | "B" | "C" | "D"; titaAnswer: string;
  verification: { expression: string; expected: string };
};
type Parsed = { primary: string; alternate?: string };
function numeric(value: string): Parsed | null {
  let s=String(value??"").trim().replace(/^(rs\\.?|inr|usd)\\s*/i,"").replace(/[₹$]/g,"").replace(/,/g,"").trim();
  const pct=s.match(/^(-?\\d+(?:\\.\\d+)?)\\s*%$/);
  if(pct)return {primary:String(Number(pct[1])/100),alternate:pct[1]};
  const fraction=s.match(/^(-?\\d+)\\s*\\/\\s*(\\d+)$/);
  if(fraction&&Number(fraction[2])!==0)return {primary:String(Number(fraction[1])/Number(fraction[2]))};
  if(!/^-?\\d+(?:\\.\\d+)?$/.test(s))return null;
  return {primary:String(Number(s))};
}
function pythonCheck(expression:string,expected:string):boolean {
 const script=path.join(process.cwd(),"scripts","verify_math.py");
 if(!fs.existsSync(script))return verifyArithmeticPair(expression,expected);
 for(const bin of ["python3","python"]){try{
  const p=spawnSync(bin,[script],{input:JSON.stringify({expression,expected}),encoding:"utf8",timeout:1800,maxBuffer:8192});
  if(!p.error&&p.status===0&&p.stdout){const out=JSON.parse(p.stdout);if(typeof out.verified==="boolean")return out.verified;}
 }catch{/* Python/SymPy unavailable: deterministic TS fallback below. */}}
 return verifyArithmeticPair(expression,expected);
}
function equalNumeric(a:string,b:string):boolean {
 try{return Math.abs(evaluateSafeArithmetic(a)-evaluateSafeArithmetic(b))<=1e-9*Math.max(1,Math.abs(evaluateSafeArithmetic(b)));}catch{return false;}
}
async function withTimeout<T>(promise:Promise<T>,ms:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([promise,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Independent verifier timed out")),ms);})]);}
 finally{if(timer)clearTimeout(timer);}
}
async function independentSolve(q:QuantVerificationQuestion,apiKey:string):Promise<string|null>{
 const ai=new GoogleGenAI({apiKey});
 const prompt=[
  "Solve this CAT Quant question independently from scratch. Do not use the proposed answer as a hint.",
  'Return only JSON: {"valid":true,"answer":"clean numeric value","reason":"brief"}.',
  "Reject ambiguity, missing data, contradictions, and questions with multiple valid answers. Enforce all stated constraints (integer, positive, real roots, domains).",
  "Question: "+q.question,
  "Question type: "+q.questionType,
  "Options: "+JSON.stringify(q.options),
  "After solving, verify the proposed answer: "+(q.questionType==="TITA"?q.titaAnswer:q.options[q.correctAnswer])
 ].join("\\n");
 const response=await withTimeout(ai.models.generateContent({model:"gemini-3.5-flash-lite",contents:prompt,config:{responseMimeType:"application/json",temperature:0.1}}),12000);
 if(!response.text)return null;
 try{const parsed=JSON.parse(response.text);return parsed?.valid===true&&typeof parsed.answer==="string"?parsed.answer:null;}catch{return null;}
}
export async function verifyGeneratedQuestion(q:QuantVerificationQuestion,apiKey:string):Promise<{verified:boolean;reason:string}>{
 const expected=numeric(q.verification.expected);
 if(!expected||!pythonCheck(q.verification.expression,expected.primary))return {verified:false,reason:"Deterministic expression check failed"};
 const solvedText=await independentSolve(q,apiKey);
 const solved=solvedText?numeric(solvedText):null;
 if(!solved)return {verified:false,reason:"Independent verifier failed or returned invalid answer"};
 if(q.questionType==="TITA"){
  if(!/^-?\\d+$/.test(q.titaAnswer.trim()))return {verified:false,reason:"TITA answer must be a clean integer"};
  const value=Number(q.titaAnswer);
  if(!Number.isSafeInteger(value))return {verified:false,reason:"TITA answer is outside safe integer range"};
  if(!equalNumeric(solved.primary,q.titaAnswer))return {verified:false,reason:"Independent answer does not match TITA"};
  return {verified:true,reason:"Independent + deterministic checks passed"};
 }
 const proposed=numeric(q.options[q.correctAnswer]);
 if(!proposed)return {verified:false,reason:"Correct MCQ option is not numeric"};
 const matching=(Object.values(q.options) as string[]).filter(option=>{
  const parsed=numeric(option);return !!parsed&&(equalNumeric(solved.primary,parsed.primary)||(!!parsed.alternate&&equalNumeric(solved.primary,parsed.alternate)));
 });
 if(matching.length!==1)return {verified:false,reason:"Calculated answer matches zero or multiple MCQ options"};
 if(!equalNumeric(solved.primary,proposed.primary)&&!(!!proposed.alternate&&equalNumeric(solved.primary,proposed.alternate)))return {verified:false,reason:"Correct option differs from independent answer"};
 return {verified:true,reason:"Unique MCQ option + independent checks passed"};
}
export async function verifyGeneratedBatch<T extends QuantVerificationQuestion>(questions:T[],apiKey:string,concurrency=2):Promise<Array<{question:T;result:{verified:boolean;reason:string}}>>{
 const output:Array<{question:T;result:{verified:boolean;reason:string}}>=[];let cursor=0;
 const workers=Array.from({length:Math.max(1,Math.min(2,concurrency,questions.length))},async()=>{
  while(true){const index=cursor++;if(index>=questions.length)return;const question=questions[index];
   try{output[index]={question,result:await verifyGeneratedQuestion(question,apiKey)};}
   catch(error){output[index]={question,result:{verified:false,reason:error instanceof Error?error.message:"Verification failed"}};}
  }
 });
 await Promise.all(workers);return output;
}
