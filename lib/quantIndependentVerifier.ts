/** Safe, bounded evaluator for numeric expressions. Never executes arbitrary JavaScript. */
type Token={type:"number"|"identifier"|"operator"|"eof";value:string};
const FUNCTIONS:Record<string,(x:number)=>number>={sqrt:Math.sqrt,abs:Math.abs,log:Math.log,log10:Math.log10,floor:Math.floor,ceil:Math.ceil};
function tokenize(input:string):Token[]{
 if(input.length>500)throw Error("Expression too long");
 const out:Token[]=[];let i=0;
 while(i<input.length){const c=input[i];if(/\s/.test(c)){i++;continue;}
 const n=input.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
 if(n){if(!Number.isFinite(Number(n[0])))throw Error("Invalid number");out.push({type:"number",value:n[0]});i+=n[0].length;continue;}
 const id=input.slice(i).match(/^[a-zA-Z][a-zA-Z0-9]*/);if(id){out.push({type:"identifier",value:id[0].toLowerCase()});i+=id[0].length;continue;}
 if(input.startsWith("**",i)){out.push({type:"operator",value:"**"});i+=2;continue;}
 if("+-*/%^()".includes(c)){out.push({type:"operator",value:c==="^"?"**":c});i++;continue;}
 throw Error("Unsupported token");
 }
 out.push({type:"eof",value:""});return out;
}
function normalizeVerifierExpression(input: string): string {
 if (typeof input !== "string" || input.length > 600) throw Error("Expression too long or invalid");
 // Only harmless outer whitespace and matching Markdown backtick fences are trimmed.
 // Equality suffixes, LaTeX delimiters, prose and all other symbols remain invalid.
 let value = input.trim().replace(/×/g, "*").replace(/[−–]/g, "-").replace(/÷/g, "/");
 const fence = value.match(/^`{1,3}([\s\S]*?)`{1,3}$/);
 if (fence) value = fence[1].trim();
 return value;
}
export function evaluateSafeArithmetic(input:string):number{
 input = normalizeVerifierExpression(input);
 const ts=tokenize(input);let i=0;const peek=()=>ts[i];const take=()=>ts[i++];
 const check=(n:number)=>{if(!Number.isFinite(n)||Math.abs(n)>1e15)throw Error("Invalid/overflow result");return n;};
 const add=():number=>{let x=mul();while(peek().value==="+"||peek().value==="-"){const op=take().value,y=mul();x=check(op==="+"?x+y:x-y);}return x;};
 const mul=():number=>{let x=unary();while(["*","/","%"].includes(peek().value)){const op=take().value,y=unary();if((op==="/"||op==="%")&&y===0)throw Error("Division by zero");x=check(op==="*"?x*y:op==="/"?x/y:x%y);}return x;};
 const unary=():number=>{if(peek().value==="+"){take();return unary();}if(peek().value==="-"){take();return -unary();}return power();};
 const power=():number=>{let x=primary();if(peek().value==="**"){take();x=check(x**unary());}return x;};
 const primary=():number=>{const t=take();if(t.value==="("){const x=add();if(take().value!==")")throw Error("Missing )");return x;}if(t.type==="number")return Number(t.value);
 if(t.type==="identifier"&&FUNCTIONS[t.value]&&take().value==="("){const x=add();if(take().value!==")")throw Error("Missing function )");const y=FUNCTIONS[t.value](x);if(!Number.isFinite(y))throw Error("Invalid function domain");return check(y);}
 throw Error("Expected number or supported function");};
 const value=add();if(peek().type!=="eof")throw Error("Trailing tokens");return check(value);
}
export function verifyArithmeticPair(expression:string,expected:string):boolean{try{const a=evaluateSafeArithmetic(expression),b=evaluateSafeArithmetic(expected);return Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(b));}catch{return false;}}

/** Evaluate the verifier's safe arithmetic as the source of truth; keep its text answer only for diagnostics. */
export function resolveVerifierExpression(expression: string, reportedAnswer: unknown): { answer: string; reportedAnswer: string; evaluatedValue: number } {
  const evaluatedValue = evaluateSafeArithmetic(expression);
  return { answer: String(evaluatedValue), reportedAnswer: String(reportedAnswer ?? ""), evaluatedValue };
}
