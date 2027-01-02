import test from "node:test"; import assert from "node:assert/strict"; import { validateQuantQuestion, validateBaseDigits, validateTitaConstraints, classifyCatRelevance } from "../lib/quantQuestionValidator.ts";
import { rejectFakeExpression } from "../lib/quantExpressionGrounding.ts";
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
test("allows explanation intermediates without numeric whitelist", () => {
  const q = {
    question: "A batsman plays 11 innings. In the 12th innings, he scores 100, increasing the average by 2. In the 13th innings, he scores 36.",
    questionType: "TITA",
    titaAnswer: "20",
    explanation: "We first determine the average after 10 innings to be 61. Adding 105 and 41 gives a new total of 756.",
  };
  assert.equal(validateQuantQuestion(q).valid, true);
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

test("accepts legitimate derived averages intermediates",()=>{const q={question:"The average score of 30 students is 52. Five new students join and the average rises to 53. Find the average score of the five new students.",questionType:"TITA",titaAnswer:"59",explanation:"Original total is 30 * 52 = 1560. New group size is 30 + 5 = 35. New total is 35 * 53 = 1855. The five newcomers contribute 1855 - 1560 = 295, so their average is 295 / 5 = 59."};assert.equal(validateQuantQuestion(q).valid,true,JSON.stringify(validateQuantQuestion(q)));});
test("allows unrelated explanation intermediates pending independent math verification",()=>{const q={question:"A batsman plays 10 innings with an average of 50. In the 11th innings he scores 70. Find the new average.",questionType:"TITA",titaAnswer:"51",explanation:"The total is 10 * 50 = 500. Adding 70 gives 500 + 70 = 570, so the average is 570 / 11. The unrelated template used 61, 105 and 41."};assert.equal(validateQuantQuestion(q).valid,true);});
test("accepts consistent averages and rejects contradictory premises",()=>{const valid={question:"The average of 20 students is 50. Five new students join and the combined average becomes 52. Find the average of the new students.",questionType:"TITA",titaAnswer:"60",explanation:"The original total is 20 * 50 = 1000. The new group size is 20 + 5 = 25. The new total is 25 * 52 = 1300. The five new students contribute 1300 - 1000 = 300, so their average is 300 / 5 = 60."};assert.equal(validateQuantQuestion(valid).valid,true);const invalid={question:"The average weight of a group of 30 students is 52 kg. When 5 new students join, the new average increases by 1 kg. The average weight of the 5 new students is 10 kg more than the original average.",questionType:"TITA",titaAnswer:"59",explanation:"The implied newcomer average is 59, but the stated newcomer average is 62."};assert.equal(validateQuantQuestion(invalid).valid,false);});
test("accepts equal base representations and rejects unequal values",()=>{assert.equal(validateBaseDigits("A number is represented in base 5 as 132 and in base 6 as 102.", "42"),false);assert.equal(validateBaseDigits("A number is represented in base 5 as 132 and in base 6 as 110.", "42"),true);});

test("accepts legitimate averages derived decimals and intermediate totals",()=>{
 const q={question:"The average score of 18 students is 24. Three new students join and the combined average becomes 27. Find the average score of the three newcomers.",questionType:"TITA",titaAnswer:"45",explanation:"The original total is 18 * 24 = 432. The new group has 18 + 3 = 21 students and total 21 * 27 = 567. The newcomers contribute 567 - 432 = 135, so their average is 135 / 3 = 45. The intermediate product 18 * 3 = 54 and ratio 18 / 24 = 0.75 are derived from the stated inputs."};
 assert.equal(validateQuantQuestion(q).valid,true,JSON.stringify(validateQuantQuestion(q)));
});
test("accepts base positional powers and a grounded small remainder",()=>{
 const q={question:"The same integer is represented as 132 in base 6, 110 in base 7, and 062 in base 9. Find the remainder when this integer is divided by 53.",questionType:"TITA",titaAnswer:"3",explanation:"For base 6, 6^2 = 36 and 1 * 36 + 3 * 6 + 2 = 56. For base 7, 7^2 = 49 and 1 * 49 + 1 * 7 + 0 = 56. In base 9, 9^2 = 81 is the hundreds place and its coefficient is zero; 0 * 81 + 6 * 9 + 2 = 56. Finally 56 % 53 = 3."};
 assert.equal(validateQuantQuestion(q).valid,true,JSON.stringify(validateQuantQuestion(q)));
});
test("continues rejecting invalid base digits despite explanation grounding tolerance",()=>{
 assert.equal(validateBaseDigits("Convert 36 in base 6 to decimal."),false);
 assert.equal(validateBaseDigits("Convert 49 in base 7 to decimal."),false);
 assert.equal(validateBaseDigits("Convert 81 in base 8 to decimal."),false);
 assert.equal(validateBaseDigits("Convert 35 in base 6 to decimal."),true);
});

test("accepts Base Systems positional polynomial verification grounding",()=>{
 assert.equal(rejectFakeExpression("Convert 132 in base 5 to decimal.", "1 * 25 + 3 * 5 + 2"), null);
 assert.equal(rejectFakeExpression("Convert 132 in base 5 to decimal.", "1 * 5 ** 2 + 3 * 5 + 2"), null);
});
test("rejects bare constants but accepts arithmetic expressions without over-strict question-value whitelists",()=>{
 assert.match(rejectFakeExpression("Convert 132 in base 5 to decimal.", "4") || "", /constant|arithmetic/i);
 assert.equal(rejectFakeExpression("Convert 132 in base 5 to decimal.", "7 + 8 + 9"), null);
 assert.equal(rejectFakeExpression("Averages: 40 students average 68; five new students average 80; final average 70.", "2720 + 400 - 2800"), null);
});
test("accepts multi-step averages explanation intermediates without whitelist",()=>{
 const q={question:"The average score of 30 students is 52. Five new students join and the combined average becomes 53. Find the average score of the newcomers.",questionType:"TITA",titaAnswer:"59",explanation:"The original total is 30 * 52 = 1560. The new total is 35 * 53 = 1855. The newcomers total 295 and their average is 59. Additional working values 240, 46 and 78 may arise in intermediate steps."};
 assert.equal(validateQuantQuestion(q).valid,true);
});

test("checks only explicitly marked base numerals when decimal counts coexist",()=>{
 assert.equal(validateBaseDigits("A set contains 234 objects. The numeral (236)_6 is compared with 100 decimal objects.", "1"), false);
 assert.equal(validateBaseDigits("A set contains 234 objects. The numeral (145)_6 is compared with 100 decimal objects.", "1"), true);
 assert.equal(validateBaseDigits("There are 156 candidates and the decimal year is 2027; convert the explicitly marked numeral (145)_6.", "1"), true);
});
test("grounds expanded base notation and positional powers without treating ordinary decimal counts as base digits",()=>{
 assert.equal(rejectFakeExpression("There are 234 candidates. Convert (132)_5 to decimal.", "1 * 5 ** 2 + 3 * 5 + 2"), null);
 assert.equal(rejectFakeExpression("There are 234 candidates. Convert (132)_5 to decimal.", "900 + 901 + 902"), null);
});

test("accepts standard Base Systems numeral formats without relaxing digit checks",()=>{
 for (const numeral of ["121_9","(121)_9","121₉","121 (base 9)"]) {
  const question = numeral === "121 (base 9)" ? "Convert 121 (base 9) to decimal." : `Convert ${numeral} to decimal.`;
  assert.equal(validateBaseDigits(question), true, numeral);
  assert.equal(rejectFakeExpression(question,"1 * 9 ** 2 + 2 * 9 + 1"), null, numeral);
 }
 assert.equal(validateBaseDigits("Convert 129_9 to decimal."), false);
});
test("recognizes Base Systems keywords without requiring LCM or HCF",()=>{
 for (const term of ["radix","binary","octal","hexadecimal","decimal","digits","numeral","converted","subscript"]) {
  assert.notEqual(classifyCatRelevance({...base,question:`A numeral is converted using the ${term} representation in this problem.`}),"Low",term);
 }
});

test("treats symbolic Base Systems letters separately from literal numeric digits", () => {
  assert.equal(validateBaseDigits("Find the decimal value of (abc)_9.", "140"), true);
  assert.equal(validateBaseDigits("The numeral (1x)_7 equals (y2)_5; x and y are unknown digits, and x is odd.", "12"), true);
  assert.equal(validateBaseDigits("The numeral (A1) in base 4 equals (2B) in base 5; A and B are unknown digits. Find A.", "3"), true);
  assert.equal(validateBaseDigits("An integer N is represented as (31)_b and also as (100)_{b-1}. Find the base b.", "5"), true);
  assert.equal(validateBaseDigits("The integer represented as (132)_b equals (242)_5. Find b.", "7"), true);
  assert.equal(validateBaseDigits("In base 9, the numeral (a b c)_9 equals (d e f)_6; digits are distinct, a=d+1 and c=f-2. Find N.", "199"), false);
  assert.equal(validateBaseDigits("Convert (192)_9 to decimal."), false);
  assert.equal(validateBaseDigits("Convert (190)_9 to decimal."), false);
  assert.equal(validateBaseDigits("Convert (25)_5 to decimal."), false);
  assert.equal(validateBaseDigits("Convert (G1)_16 to decimal."), false);
  assert.equal(validateBaseDigits("Convert (G1)_16 to decimal, where G is an unknown digit."), true);
});
test("fails closed on symbolic base searches that exceed the deterministic work budget", () => {
  // These two equal-looking representations have no guaranteed unique proof;
  // the validator must stop at its work budget rather than enumerate 35^8 tuples.
  assert.equal(validateBaseDigits("The numeral (abcdefgh)_36 equals (abcdefgh)_35; determine the digits."), false);
});

test("retains strict literal digit validation for Base Systems operands", () => {
 assert.equal(validateBaseDigits("Convert (235)_7 to base 5."), true);
 assert.equal(validateBaseDigits("Convert (237)_7 to base 5."), false);
 assert.equal(validateBaseDigits("Convert (123)_4 + (21)_5 to decimal."), true);
});
test("recognizes positional Base Systems notation as Number System and rejects two unknown bases", () => {
 assert.equal(validateBaseDigits("Convert (123)_4 to decimal."), true);
 assert.equal(validateBaseDigits("Convert (123)_4 + (21)_5 to decimal."), true);
 assert.equal(validateBaseDigits("Convert (123)_4 + (21)_5 to decimal."), true, "valid operands must not be forced to equal each other");
 assert.equal(validateBaseDigits("Find N if (123)_p = (21)_q for integer bases p and q."), false);
 assert.equal(validateBaseDigits("The numeral (abc)_7 equals (1d2)_9 with four unknown digits; find N."), false);
});
test("accepts and rejects the requested variable-base equality examples", () => {
  assert.equal(validateBaseDigits("An integer N is represented as (31)_b and also as (100)_{b-1}. Find the base b.", "5"), true);
  assert.equal(validateBaseDigits("The integer represented as (132)_b equals (242)_5. Find b.", "7"), true);
  assert.equal(validateBaseDigits("A two-digit numeral (A1) in base 4 equals (2B) in base 5; A and B are valid unknown digits. Find A.", "3"), true);
});


test("impossible Base Systems numeral widths and non-integer unknown bases remain rejected", () => {
  assert.equal(validateBaseDigits("The numeral (321)_7 is expressed in base 5 as (AB)_5 where A and B are single-digit base-5 numbers. Find the decimal value of (AB)_5.", "12"), false);
  assert.equal(validateBaseDigits("A three-digit number in base b is written as (1b2)_b. Its value in decimal equals 5 times the decimal value of (212)_{b-1}. Find the decimal value.", "211"), false);
  assert.equal(validateBaseDigits("If (34)_x = (101)_7, where x is an integer base, what is the value of x?", "16"), false);
});
