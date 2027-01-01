export type QuantValidationQuestion={question:string;questionType:"MCQ"|"TITA";options?:Record<string,string>;correctAnswer?:string;titaAnswer?:string;topic?:string;chapter?:string};
export type ValidationResult={valid:boolean;reasons:string[];cat_relevance:"High"|"Medium"|"Low"};
const DRAFT_PATTERNS=[/\bwait\b/i,/\blet us simplify\b/i,/\blet us modify\b/i,/\bactually\b/i,/\bhold on\b/i,/\bwe need to\b/i,/\bfirstly,?\s+let us\b/i,/\bnow let us\b/i,/\bsolution:\s*$/i,/\banswer is\b/i];
function getBase(text:string):number|null{const m=text.match(/\bbase\s*([2-9]|1[0-6])\b/i)||text.match(/\bin base\s*([2-9]|1[0-6])\b/i);return m?Number(m[1]):null;}
export function validateBaseDigits(question:string):boolean{
 const base=getBase(question);if(!base)return true;
 const literals=[...question.matchAll(/\b([0-9A-F]+)\s*\(\s*base\s*([2-9]|1[0-6])\s*\)/gi)];
 if(literals.length){return literals.every(m=>[...m[1].toUpperCase()].every(ch=>parseInt(ch,16)<Number(m[2])));}
 const digitMention=question.match(/\b(?:digits?|number)\s+([0-9,\s]+)\s+(?:in|of)\s+base\s*([2-9]|1[0-6])/i);
 if(digitMention)return digitMention[1].split(/[,\s]+/).filter(Boolean).every(d=>Number(d)<Number(digitMention[2]));
 return true;
}
export function validateTitaConstraints(q:QuantValidationQuestion):string[]{
 const reasons:string[]=[];const answer=String(q.titaAnswer??"").trim();
 if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(answer))return ["TITA answer must be a clean numeric value"];
 const value=Number(answer),text=q.question.toLowerCase();
 if(!Number.isFinite(value))reasons.push("TITA answer must be finite");
 if(/\bpositive\b/.test(text)&&!(value>0))reasons.push("TITA answer must be positive");
 if(/\bnon-negative\b|\bnonnegative\b/.test(text)&&!(value>=0))reasons.push("TITA answer must be non-negative");
 if(/\b(?:integer|whole number)\b/.test(text)&&!Number.isInteger(value))reasons.push("TITA answer must be an integer");
 if(/\bnatural number\b/.test(text)&&!(Number.isInteger(value)&&value>0))reasons.push("TITA answer must be a natural number");
 return reasons;
}
export function classifyCatRelevance(q:QuantValidationQuestion):"High"|"Medium"|"Low"{
 const text=(q.question+" "+(q.topic??"")+" "+(q.chapter??"")).toLowerCase();
 const high=/\b(cat|ratio|percentage|average|profit|loss|interest|mixture|alligation|work|speed|distance|quadratic|logarithm|modulus|function|progression|remainder|divisib|factor|hcf|lcm|base system|triangle|circle|geometry|mensuration|probability|permutation|combination|set theory)\b/.test(text);
 if(high&&q.question.trim().length>=45)return "High";
 const medium=/\b(number|equation|area|volume|integer|sequence|series|data|graph|table|algebra|arithmetic)\b/.test(text);
 return medium?"Medium":"Low";
}
export function validateQuantQuestion(q:QuantValidationQuestion):ValidationResult{
 const reasons:string[]=[];const text=String(q.question??"").trim();
 if(!text)reasons.push("Question text is empty");
 if(DRAFT_PATTERNS.some(rx=>rx.test(text)))reasons.push("Draft or conversational leakage detected");
 if(!validateBaseDigits(text))reasons.push("A digit is not valid for the stated base");
 if(q.questionType==="TITA")reasons.push(...validateTitaConstraints(q));
 if(q.questionType==="MCQ"){
  const opts=["A","B","C","D"].map(k=>String(q.options?.[k]??"").trim());
  if(opts.some(v=>!v))reasons.push("MCQ options must all be present");
  if(new Set(opts.map(v=>v.toLowerCase())).size!==4)reasons.push("MCQ options must be unique");
  if(!["A","B","C","D"].includes(String(q.correctAnswer)))reasons.push("MCQ answer key is invalid");
  if(opts.some(v=>/^(?:option\s*[a-d]|tita)\b/i.test(v)))reasons.push("Malformed placeholder option");
 }
 return {valid:reasons.length===0,reasons,cat_relevance:classifyCatRelevance(q)};
}
