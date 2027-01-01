import test from "node:test"; import assert from "node:assert/strict"; import { validateQuantQuestion, validateBaseDigits, validateTitaConstraints } from "../lib/quantQuestionValidator.ts";
const base={question:"A CAT-style problem asks you to calculate the required value using the given numerical conditions.",questionType:"MCQ",options:{A:"10",B:"12",C:"14",D:"16"},correctAnswer:"B"};
test("blocks draft leakage",()=>{assert.equal(validateQuantQuestion({...base,question:"Wait, let us simplify the following CAT problem using the given values."}).valid,false);});
test("validates base digits",()=>{assert.equal(validateBaseDigits("Convert 156 (base 6) to decimal."),false);assert.equal(validateBaseDigits("Convert 145 (base 6) to decimal."),true);});
test("enforces TITA numeric and stated constraints",()=>{assert.ok(validateTitaConstraints({question:"Find a positive integer.",questionType:"TITA",titaAnswer:"0"}).length);assert.equal(validateTitaConstraints({question:"Find a positive integer.",questionType:"TITA",titaAnswer:"12"}).length,0);});
test("blocks malformed and duplicate MCQ options",()=>{assert.equal(validateQuantQuestion({...base,options:{A:"1",B:"1",C:"2",D:"3"}}).valid,false);});
test("assigns low CAT relevance to unrelated content",()=>{assert.equal(validateQuantQuestion({...base,question:"What colour is the sky?"}).cat_relevance,"Low");});
