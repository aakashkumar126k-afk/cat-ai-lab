import test from "node:test"; import assert from "node:assert/strict"; import { validateQuantQuestion, validateBaseDigits, validateTitaConstraints } from "../lib/quantQuestionValidator.ts";
const base={question:"A CAT-style problem asks you to calculate the required value using the given numerical conditions.",questionType:"MCQ",options:{A:"10",B:"12",C:"14",D:"16"},correctAnswer:"B"};
test("blocks draft leakage",()=>{assert.equal(validateQuantQuestion({...base,question:"Wait, let us simplify the following CAT problem using the given values."}).valid,false);});
test("validates base digits",()=>{assert.equal(validateBaseDigits("Convert 156 (base 6) to decimal."),false);assert.equal(validateBaseDigits("Convert 145 (base 6) to decimal."),true);});
test("enforces TITA numeric and stated constraints",()=>{assert.ok(validateTitaConstraints({question:"Find a positive integer.",questionType:"TITA",titaAnswer:"0"}).length);assert.equal(validateTitaConstraints({question:"Find a positive integer.",questionType:"TITA",titaAnswer:"12"}).length,0);});
test("blocks malformed and duplicate MCQ options",()=>{assert.equal(validateQuantQuestion({...base,options:{A:"1",B:"1",C:"2",D:"3"}}).valid,false);});
test("assigns low CAT relevance to unrelated content",()=>{assert.equal(validateQuantQuestion({...base,question:"What colour is the sky?"}).cat_relevance,"Low");});

test("validates variable-base digits and equivalent representations", () => {
  assert.equal(validateBaseDigits("If 53 in base b and 35 in base b+2 represent the same number, find b.", "4"), false);
  assert.equal(validateBaseDigits("If 132 in base x and 211 in base y represent the same number, find the minimum possible value of x + y.", "7"), false);
  assert.equal(validateBaseDigits("If 132 in base x and 211 in base y represent the same number, find the minimum possible value of x + y.", "11"), true);
  assert.equal(validateBaseDigits("A number is represented in base 5 as 1324 and in base 7 as 612.", "2"), false);
  assert.equal(validateBaseDigits("A number is represented in base 6 as 1324 and in base 8 as 632.", "7"), false);
  assert.equal(validateBaseDigits("A number is represented as 432 in base x and as 288 in base x+2.", "10"), false);
});
test("rejects explanations with unrelated numerical templates", () => {
  const q = {
    question: "A batsman plays 11 innings. In the 12th innings, he scores 100, increasing the average by 2. In the 13th innings, he scores 36.",
    questionType: "TITA",
    titaAnswer: "20",
    explanation: "We first determine the average after 10 innings to be 61. Adding 105 and 41 gives a new total of 756.",
  };
  assert.equal(validateQuantQuestion(q).valid, false);
});
test("rejects contradictory average group conditions", () => {
  const q = {
    question: "The average weight of a group of 30 students is 52 kg. When 5 new students join, the new average increases by 1 kg. The average weight of the 5 new students is 10 kg more than the original average.",
    questionType: "TITA",
    titaAnswer: "59",
    explanation: "The new group average and incoming average must agree.",
  };
  assert.equal(validateQuantQuestion(q).valid, false);
});
