export type QuantValidationQuestion={question:string;questionType:"MCQ"|"TITA";options?:Record<string,string>;correctAnswer?:string;titaAnswer?:string;topic?:string;chapter?:string;explanation?:string};
export type ValidationResult={valid:boolean;reasons:string[];cat_relevance:"High"|"Medium"|"Low"};
const DRAFT_PATTERNS=[/\bwait\b/i,/\blet us simplify\b/i,/\blet us modify\b/i,/\bactually\b/i,/\bhold on\b/i,/\bwe need to\b/i,/\bfirstly,?\s+let us\b/i,/\bnow let us\b/i,/\bsolution:\s*$/i,/\banswer is\b/i];
function isSymbolicDigit(char: string, base: number, question: string): boolean {
 if (/^[a-z]$/.test(char) || (base <= 10 && /^[A-Z]$/.test(char))) return true;
 if (base > 10 && /^[A-Z]$/.test(char)) {
  const letter=char.toLowerCase();
  return new RegExp("\\b(?:unknown|variable)\\s+(?:base\\s+)?(?:digit\\s+)?"+letter+"\\b|\\b"+letter+"\\s+(?:is|denotes|represents)\\s+(?:an?\\s+)?(?:unknown|variable|digit)\\b|\\b(?:unknown|variable)\\s+digit\\s+"+letter+"\\b","i").test(question);
 }
 return false;
}
function parseBaseValue(digits: string, base: number, question = ""): number | null {
 if (!Number.isInteger(base) || base < 2 || base > 36) return null;
 let value = 0;
 let hasSymbolicPlaceholder = false;
 for (const rawChar of digits) {
  // Decimal digits are always literal and must be strictly smaller than the base.
  if (/^[0-9]$/.test(rawChar)) {
   const digit = Number(rawChar);
   if (digit >= base) return null;
   value = value * base + digit;
   continue;
  }
  // Lowercase letters denote algebraic placeholders. In bases <= 10,
  // uppercase A-Z are also treated as symbolic unknown digits (e.g. (A1)_4).
  // For bases > 10, uppercase A-F retain their conventional literal values.
  if (isSymbolicDigit(rawChar,base,question)) {
   hasSymbolicPlaceholder = true;
   continue;
  }
  const digit = parseInt(rawChar, 36);
  if (!Number.isInteger(digit) || digit < 0 || digit >= base) return null;
  value = value * base + digit;
 }
 // A symbolic numeral is validated for its literal numeric digits here;
 // its unknown-digit/equality proof is handled by the independent verifier.
 return hasSymbolicPlaceholder ? -1 : value;
}
type BaseTerm = { digits: string; expression: string };
function extractBaseTerms(question: string): BaseTerm[] {
 const terms: BaseTerm[] = [];
 const add = (digits: string, expression: string) => {
  const cleanDigits = digits.replace(/\s+/g,"");
  const normalized = expression.replace(/\s+/g,"");
  if (!terms.some(term => term.digits === cleanDigits && term.expression === normalized)) terms.push({digits:cleanDigits,expression:normalized});
 };
 for (const match of question.matchAll(/\b([0-9A-Z]*\d[0-9A-Z]*)\s*\(\s*base\s*([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\s*\)/gi)) add(match[1],match[2]);
 // Standard positional notation: (234)_6. Only the numeral immediately
 // followed by an explicit subscript base is interpreted as base-b digits.
 for (const match of question.matchAll(/\(\s*([0-9A-Z\s]+)\s*\)\s*_\s*([a-z][a-z0-9]*|\d+)/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\b([0-9A-Z\s]+)\s*_\s*([a-z][a-z0-9]*|\d+)\b/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\b([0-9A-Z\s]+)\s*([₀-₉]+)(?=\s|[.,;:!?)]|$)/gu)) add(match[1],match[2].replace(/[₀-₉]/g,c=>String("₀₁₂₃₄₅₆₇₈₉".indexOf(c))));
 for (const match of question.matchAll(/\b([0-9A-Z]*\d[0-9A-Z]*)\s+in\s+base\s+([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\b/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\b([0-9A-Z]*\d[0-9A-Z]*)\s+base\s+([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\b/gi)) add(match[1],match[2]);
 for (const match of question.matchAll(/\bin\s+base\s*([a-z][a-z0-9]*(?:\s*[+-]\s*\d+)?|\d+)\s+as\s+([0-9A-Z]*\d[0-9A-Z]*)/gi)) add(match[2],match[1]);
 return terms;
}
function evaluateBaseExpression(expression: string, variables: Record<string, number>): number | null {
 const match = expression.match(/^([a-z][a-z0-9]*|\d+)(?:([+-])(\d+))?$/i);
 if (!match) return null;
 const base = /^\d+$/.test(match[1]) ? Number(match[1]) : variables[match[1].toLowerCase()];
 if (!Number.isFinite(base)) return null;
 return base + (match[2] === "+" ? Number(match[3]) : match[2] === "-" ? -Number(match[3]) : 0);
}
function hasUniqueSymbolicBaseEquality(question: string, terms: BaseTerm[]): boolean | null {
 if (terms.length < 2 || terms.some(term => !/^\d+$/.test(term.expression))) return null;
 const bases = terms.map(term => Number(term.expression));
 const variableBases = new Map<string, number>();
 for (let i=0;i<terms.length;i++) {
  for (const char of terms[i].digits) {
   if (isSymbolicDigit(char,bases[i],question)) {
    const key=char.toLowerCase();
    variableBases.set(key,Math.min(variableBases.get(key) ?? 36,bases[i]));
   }
  }
 }
 if (!variableBases.size) return null;
 const names=[...variableBases.keys()];
 const relations=[...question.matchAll(/\b([a-z])\s*=\s*([a-z])\s*([+-])\s*(\d+)\b/gi)].map(m=>({left:m[1].toLowerCase(),right:m[2].toLowerCase(),op:m[3],amount:Number(m[4])}));
 const odd=[...question.matchAll(/\b([a-z])\s+is\s+odd\b/gi)].map(m=>m[1].toLowerCase());
 const distinct=/\bdistinct\s+digits\b/i.test(question);
 let solutions=0;
 // Bound exhaustive symbolic solving. If a proof cannot be completed within
 // this deterministic budget, fail closed instead of stalling CI/API requests.
 let visitedNodes=0;
 let exhausted=false;
 const MAX_SYMBOLIC_SEARCH_NODES=100000;
 const values:Record<string,number>={};
 const evaluate=(term:BaseTerm,base:number):number|null=>{
  let total=0;
  for(let i=0;i<term.digits.length;i++){
   const ch=term.digits[i];
   let digit:number;
   if(/^[0-9]$/.test(ch)) digit=Number(ch);
   else if(isSymbolicDigit(ch,base,question)) {
    const found=values[ch.toLowerCase()]; if(found===undefined)return null; digit=found;
   } else digit=parseInt(ch,36);
   if(!Number.isInteger(digit)||digit<0||digit>=base||(i===0&&digit===0))return null;
   total=total*base+digit;
  }
  return total;
 };
 const visit=(index:number)=>{
  if(solutions>1||exhausted)return;
  visitedNodes++;
  if(visitedNodes>MAX_SYMBOLIC_SEARCH_NODES){exhausted=true;return;}
  if(index<names.length){
   const name=names[index],limit=variableBases.get(name) ?? 36;
   for(let digit=0;digit<limit&&!exhausted&&solutions<=1;digit++){
    values[name]=digit;
    // Reject a partial assignment as soon as a fully assigned relation fails.
    if(relations.some(r=>(values[r.left]!==undefined&&values[r.right]!==undefined&&values[r.left]!==values[r.right]+(r.op==="+"?r.amount:-r.amount)))){
     continue;
    }
    if(odd.includes(name)&&digit%2!==1)continue;
    visit(index+1);
   }
   return;
  }
  if(odd.some(name=>values[name]===undefined||values[name]%2!==1))return;
  if(relations.some(r=>values[r.left]===undefined||values[r.right]===undefined||values[r.left]!==values[r.right]+(r.op==="+"?r.amount:-r.amount)))return;
  if(distinct){
   const first=terms[0].digits.split("").map(ch=>values[ch.toLowerCase()] ?? (/^[0-9]$/.test(ch)?Number(ch):parseInt(ch,36)));
   if(new Set(first).size!==first.length)return;
  }
  const converted=terms.map((term,i)=>evaluate(term,bases[i]));
  if(converted.some(value=>value===null))return;
  if(converted.every(value=>value===converted[0]))solutions++;
 };
 visit(0);
 return !exhausted && solutions===1;
}

export function validateBaseDigits(question: string, answer?: string): boolean {
 const terms = extractBaseTerms(question);
 if (!terms.length) return true;
 const symbolicEquality = hasUniqueSymbolicBaseEquality(question,terms);
 if (symbolicEquality !== null) return symbolicEquality;
 const vars = [...new Set(terms.flatMap(term => [...term.expression.matchAll(/[a-z][a-z0-9]*/gi)].map(m => m[0].toLowerCase())))];
 // A symbol used as both the base and a literal digit in that same numeral
 // is invalid unless the question explicitly defines it as a separate unknown digit.
 for (const term of terms) {
  const baseName = term.expression.toLowerCase();
  if (vars.includes(baseName) && term.digits.toLowerCase().includes(baseName) && !isSymbolicDigit(baseName, 36, question)) return false;
 }
 // Open-ended equalities with two unknown bases are underdetermined by design.
 // Keep these out of the bank even if one sampled assignment happens to fit.
 if (vars.length > 1 && terms.some(term => /[a-z]/i.test(term.expression)) && !/\b(?:minimum|maximum|least|greatest)\b/i.test(question)) return false;
 if (!vars.length) {
  const converted = terms.map(term => parseBaseValue(term.digits, Number(term.expression), question));
  if (converted.some(value => value === null)) return false;
  // Distinct base numerals joined by addition are operands, not equivalent
  // representations; validate every digit but do not require equal values.
  if (/\)\s*_\s*\d+\s*\+/.test(question) || /\b(?:add|sum)\b/i.test(question)) return true;
  const literal = converted.filter((value): value is number => value !== -1);
  return literal.length < 2 || literal.every(value => value === literal[0]);
 }
 const assignments: Record<string, number>[] = [];
 let assignmentNodes=0;
 let assignmentBudgetExceeded=false;
 const MAX_BASE_ASSIGNMENT_NODES=100000;
 const search = (index: number, current: Record<string, number>) => {
  if(assignmentBudgetExceeded)return;
  assignmentNodes++;
  if(assignmentNodes>MAX_BASE_ASSIGNMENT_NODES){assignmentBudgetExceeded=true;return;}
  if (index === vars.length) { assignments.push({...current}); return; }
  for (let value=2; value<=36&&!assignmentBudgetExceeded; value++) {
   current[vars[index]]=value;
   search(index+1,current);
  }
 };
 search(0,{});
 // Incomplete enumeration must never be treated as a valid proof.
 if(assignmentBudgetExceeded)return false;
 const valid = assignments.filter(values => {
  const converted = terms.map(term => {
   const base = evaluateBaseExpression(term.expression,values);
   return base === null ? null : parseBaseValue(term.digits,base,question);
  });
  return !converted.some(value => value === null) && (() => { const literal = converted.filter((value): value is number => value !== -1); return literal.length < 2 || literal.every(value => value === literal[0]); })();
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
 const high=/\b(cat|ratio|percentage|average|profit|loss|interest|mixture|alligation|work|speed|distance|quadratic|logarithm|modulus|function|progression|remainder|divisib|factor|hcf|lcm|base|radix|binary|octal|hexadecimal|decimal|digits|numeral|converted|subscript|triangle|circle|geometry|mensuration|probability|permutation|combination|set theory)\b/.test(text);
 if(high&&q.question.trim().length>=45)return "High";
 const medium=/\b(number|equation|area|volume|integer|sequence|series|data|graph|table|algebra|arithmetic)\b/.test(text);
 return medium?"Medium":"Low";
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
 const explanation = q.explanation;
 if(typeof explanation === "string" && DRAFT_PATTERNS.some(rx=>rx.test(explanation)))reasons.push("Draft or conversational leakage detected in explanation");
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
