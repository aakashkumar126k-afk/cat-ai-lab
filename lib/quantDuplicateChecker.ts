export type DuplicateCandidate={question:string;verification?:{expression?:string;expected?:string};options?:Record<string,string>};
export type DuplicateMatch={duplicate:boolean;reason:string;matchedIndex?:number;score?:number};
function normalize(text:string):string{return String(text??"").toLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
function tokens(text:string):Set<string>{return new Set(normalize(text).split(" ").filter(x=>x.length>1));}
function similarity(a:string,b:string):number{const x=tokens(a),y=tokens(b);if(!x.size||!y.size)return 0;let common=0;for(const t of x)if(y.has(t))common++;return common/(x.size+y.size-common);}
function numericPattern(q:DuplicateCandidate):string{
 const expression=String(q.verification?.expression??"").replace(/\s+/g,"").toLowerCase();
 const nums=(q.question.match(/-?\d+(?:\.\d+)?/g)||[]).map(v=>Number(v)).sort((a,b)=>a-b).join(",");
 const opts=Object.values(q.options??{}).map(v=>String(v).replace(/,/g,"").replace(/[^0-9.+-]/g,"")).join("|");
 return expression+"#"+nums+"#"+opts;
}
export function checkQuestionDuplicate(candidate:DuplicateCandidate,pools:DuplicateCandidate[][],threshold=0.88):DuplicateMatch{
 const fp=normalize(candidate.question),pattern=numericPattern(candidate);let index=0;
 for(const pool of pools)for(const existing of pool){
  const other=normalize(existing.question);const score=similarity(fp,other);
  if(fp&&fp===other)return {duplicate:true,reason:"Exact normalized question text match",matchedIndex:index,score:1};
  if(pattern!=="##"&&pattern===numericPattern(existing))return {duplicate:true,reason:"Formula and numeric pattern match",matchedIndex:index,score:1};
  if(score>=threshold)return {duplicate:true,reason:"High text similarity ("+score.toFixed(2)+")",matchedIndex:index,score};
  index++;
 }
 return {duplicate:false,reason:"No duplicate detected"};
}
export function filterDuplicateQuestions<T extends DuplicateCandidate>(incoming:T[],existingPools:DuplicateCandidate[][]):{accepted:T[];rejected:Array<{question:T;match:DuplicateMatch}>}{
 const accepted:T[]=[],rejected:Array<{question:T;match:DuplicateMatch}>=[];
 for(const question of incoming){const match=checkQuestionDuplicate(question,[...existingPools,accepted]);if(match.duplicate)rejected.push({question,match});else accepted.push(question);}
 return {accepted,rejected};
}
