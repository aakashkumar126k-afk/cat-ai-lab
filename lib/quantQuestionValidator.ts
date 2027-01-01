export type QuantValidationQuestion={question:string;questionType:"MCQ"|"TITA";options?:Record<string,string>;correctAnswer?:string;titaAnswer?:string;topic?:string;chapter?:string;explanation?:string};
export type ValidationResult={valid:boolean;reasons:string[];cat_relevance:"High"|"Medium"|"Low"};
const DRAFT_PATTERNS=[/\bwait\b/i,/\blet us simplify\b/i,/\blet us modify\b/i,/\bactually\b/i,/\bhold on\b/i,/\bwe need to\b/i,/\bfirstly,?\s+let us\b/i,/\bnow let us\b/i,/\bsolution:\s*$/i,/\banswer is\b/i];
function parseBaseValue(digits: string, base: number): number | null {
 if (!Number.isInteger(base) || base < 2 || base > 36) return null;
 let value = 0;
 for (const char of digits.toUpperCase()) {
  const digit = parseInt(char, 36);
  if (!Number.isInteger(digit) || digit < 0 || digit >= base) return null;
  value = value * base + digit;
 }
 return value;
}
type BaseTerm = { digits: string; expression: string };
function extractBaseTerms(question: string): BaseTerm[] {
 const terms: BaseTerm[] = [];
 const add = (digits: string, expression: string) => {
  const normalized = expression.replace(/\s+/g,"");
  if (!terms.some(term => term.digits === digits && term.expression === normalized)) terms.push({digits,expression:normalized});
 };
 for (const match of question.matchAll(/\b([0-9A-F]+)\s*\(\s*base\s*([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\s*\)/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\b([0-9A-F]+)\s+in\s+base\s+([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\b/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\b([0-9A-F]+)\s+base\s+([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\b/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\bin\s+base\s*([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\s+as\s+([0-9A-F]+)/gi)) add(match[2],match[1]);
 return terms;
}
function evaluateBaseExpression(expression: string, variables: Record<string, number>): number | null {
 const match = expression.match(/^([a-z][a-z0-9]*|\d+)(?:([+-])(\d+))?$/i);
 if (!match) return null;
 const base = /^\d+$/.test(match[1]) ? Number(match[1]) : variables[match[1].toLowerCase()];
 if (!Number.isFinite(base)) return null;
 return base + (match[2] === "+" ? Number(match[3]) : match[2] === "-" ? -Number(match[3]) : 0);
}
export function validateBaseDigits(question: string, answer?: string): boolean {
 const terms = extractBaseTerms(question);
 if (!terms.length) return true;
 const vars = [...new Set(terms.flatMap(term => [...term.expression.matchAll(/[a-z][a-z0-9]*/gi)].map(m => m[0].toLowerCase())))];
 if (!vars.length) {
  const converted = terms.map(term => parseBaseValue(term.digits, Number(term.expression)));
  return !converted.some(value => value === null) && (converted.length < 2 || converted.every(value => value === converted[0]));
 }
 const assignments: Record<string, number>[] = [];
 const search = (index: number, current: Record<string, number>) => {
  if (index === vars.length) { assignments.push({...current}); return; }
  for (let value=2; value<=36; value++) { current[vars[index]]=value; search(index+1,current); }
 };
 search(0,{});
 const valid = assignments.filter(values => {
  const converted = terms.map(term => {
   const base = evaluateBaseExpression(term.expression,values);
   return base === null ? null : parseBaseValue(term.digits,base);
  });
  return !converted.some(value => value === null) && (converted.length < 2 || converted.every(value => value === converted[0]));
 });
 if (!valid.length) return false;
 const lower=question.toLowerCase();
 const sumMatch=question.match(/minimum\s+(?:possible\s+)?value\s+of\s+([a-z])\s*\+\s*([a-z])/i);
 if (sumMatch && answer !== undefined) {
  const a=sumMatch[1].toLowerCase(), b=sumMatch[2].toLowerCase();
  let minimum = Infinity;
  for (const values of valid) {
   if (values[a] !== undefined && values[b] !== undefined) minimum = Math.min(minimum, values[a] + values[b]);
  }
  return Number(answer) === minimum;
 }
 const baseVariable=vars.find(variable => new RegExp("\\b(?:value of|find|determine)\\s+(?:the\\s+)?(?:base\\s+)?" + variable + "\\b").test(lower));
 if (baseVariable && answer !== undefined) return valid.some(values => String(values[baseVariable]) === String(Number(answer)));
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
function validateExplanationGrounding(question:string,explanation:string):string[]{
 const normalize=(value:number)=>Number(value.toPrecision(12)).toPrecision(12);
 const inputs=(question.match(/\\d+(?:\\.\\d+)?/g)??[]).map(Number).filter(Number.isFinite);
 const wordNumbers:Record<string,number>={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20};
 for(const [word,value] of Object.entries(wordNumbers))if(question.toLowerCase().split(/[^a-z]+/).includes(word))inputs.push(value);
 const allowed=new Set(inputs.map(normalize));\n // Digits inside explicitly stated base numerals are legitimate explanation inputs.\n for(const term of extractBaseTerms(question))for(const char of term.digits.toUpperCase()){const digit=parseInt(char,36);if(Number.isFinite(digit))allowed.add(normalize(digit));}
 // Legitimate arithmetic intermediates: powers/squares/cubes, pairwise totals,
 // differences, products, quotients and remainders of values supplied in the question.
 for(const value of inputs){
  for(const power of [2,3]){const derived=value**power;if(Number.isFinite(derived)&&Math.abs(derived)<=1e12)allowed.add(normalize(derived));}
 }
 for(let i=0;i<inputs.length;i++)for(let j=0;j<inputs.length;j++){
  const a=inputs[i],b=inputs[j];
  for(const value of [a+b,a-b,a*b,...(b!==0?[a/b,a%b]:[])])if(Number.isFinite(value)&&Math.abs(value)<=1e12)allowed.add(normalize(value));
 }
 const equations=[...explanation.matchAll(/(\\d+(?:\\.\\d+)?)\\s*([+*/×÷%-])\\s*(\\d+(?:\\.\\d+)?)\\s*=\\s*(\\d+(?:\\.\\d+)?)/g)];
 for(let pass=0;pass<3;pass++){
  let changed=false;
  for(const match of equations){
   const left=Number(match[1]),right=Number(match[3]),result=Number(match[4]),op=match[2];
   if(!allowed.has(normalize(left))||!allowed.has(normalize(right)))continue;
   const calculated=op==="+"?left+right:op==="-"?left-right:op==="*"||op==="×"?left*right:op==="%"?left%right:left/right;
   if(Number.isFinite(calculated)&&Math.abs(calculated-result)<=1e-9*Math.max(1,Math.abs(result))&&!allowed.has(normalize(result))){allowed.add(normalize(result));changed=true;}
  }
  if(!changed)break;
 }
 const values=(explanation.match(/\\d+(?:\\.\\d+)?/g)??[]).map(Number);
 const unrelated=values.filter(value=>!allowed.has(normalize(value)));
 return unrelated.length?["Explanation contains numerical values not grounded in the question or simple derived arithmetic: "+unrelated.slice(0,5).join(", ")]:[];
}
function validateAverageConsistency(question: string): string[] {
 const group = question.match(/average(?: weight)? of (?:a group of )?(\d+)\s+\w+\s+is\s+(\d+(?:\.\d+)?)/i);
 const joined = question.match(/(\d+)\s+new\s+\w+\s+join/i);
 const increase = question.match(/new average[^.]{0,100}?increases? by\s+(\d+(?:\.\d+)?)/i);
 const statedExtra = question.match(/average[^.]{0,100}?(\d+(?:\.\d+)?)\s*(?:kg|marks|runs)?\s+more than the original average/i);
 if (!group || !joined || !increase || !statedExtra) return [];
 const n=Number(group[1]), oldAverage=Number(group[2]), k=Number(joined[1]), delta=Number(increase[1]), extra=Number(statedExtra[1]);
 if (!n || !k) return ["Average group-size conditions are invalid."];
 const impliedNewcomerAverage=oldAverage + delta*(n+k)/k;
 const statedNewcomerAverage=oldAverage + extra;
 return Math.abs(impliedNewcomerAverage-statedNewcomerAverage)>1e-9
  ? ["Contradictory averages: the new-group average change conflicts with the stated average of the incoming group."]
  : [];
}
function isIntegerCountQuestion(question: string): boolean {
 return /\b(?:number|count)\s+of\s+(?:students|men|women|people|candidates|voters|innings|employees|workers|children|persons)\b|\bhow many\s+(?:students|men|women|people|candidates|voters|innings|employees|workers|children|persons)\b|\b(?:number of|total number of)\s+(?:innings|students|men|women|candidates|voters)\b/i.test(question);
}
export function validateQuantQuestion(q:QuantValidationQuestion):ValidationResult{
 const reasons:string[]=[];const text=String(q.question??"").trim();
 if(!text)reasons.push("Question text is empty");
 if(DRAFT_PATTERNS.some(rx=>rx.test(text)))reasons.push("Draft or conversational leakage detected");
 const suppliedAnswer = q.questionType === "TITA" ? q.titaAnswer : q.options?.[String(q.correctAnswer ?? "")];
 if(!validateBaseDigits(text, suppliedAnswer))reasons.push("A digit is not valid for the stated base");
 if(q.questionType==="TITA")reasons.push(...validateTitaConstraints(q));
 if(q.explanation)reasons.push(...validateExplanationGrounding(text,q.explanation));
 reasons.push(...validateAverageConsistency(text));
 if(isIntegerCountQuestion(text)){
  const supplied=q.questionType==="TITA"?Number(q.titaAnswer):Number(q.options?.[String(q.correctAnswer??"")]);
  if(!Number.isSafeInteger(supplied))reasons.push("A people/innings/student count must be an exact safe integer.");
 }
 if(q.questionType==="MCQ"){
  const opts=["A","B","C","D"].map(k=>String(q.options?.[k]??"").trim());
  if(opts.some(v=>!v))reasons.push("MCQ options must all be present");
  if(new Set(opts.map(v=>v.toLowerCase())).size!==4)reasons.push("MCQ options must be unique");
  if(!["A","B","C","D"].includes(String(q.correctAnswer)))reasons.push("MCQ answer key is invalid");
  if(opts.some(v=>/^(?:option\s*[a-d]|tita)\b/i.test(v)))reasons.push("Malformed placeholder option");
 }
 return {valid:reasons.length===0,reasons,cat_relevance:classifyCatRelevance(q)};
}
