"use client";

import { BookVaultPanel, PhysicalMockPanel, useAutoLogMockToSheet } from "@/components/CatLabExtensions";
import VarcStudio from "../components/VarcStudio";
import CustomMockManager from "@/components/CustomMockManager";
import VaultChapterViewer, { type VaultQuestion } from "@/components/VaultChapterViewer";
import MockBookStudio from "@/components/MockBookStudio";
import type { SavedCustomMock } from "@/app/api/custom-mocks/route";

import { useEffect, useMemo, useState } from "react";

type Question = {
  id: number | string;
  category: string;
  topic: string;
  questionType?: "MCQ" | "TITA";
  question: string;
  options: string[];
  answer: number;
  titaAnswer?: string;
  explanation: string;
};

type TopicStat = {
  topic: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  accuracy: number;
  avgSeconds: number;
  status: "Strong" | "Needs Speed" | "Weak Area" | "Unattempted";
};

type TestAttempt = {
  id: string;
  date: string;
  practiceName: string;
  isFullMock?: boolean;
  score: number;
  maxScore: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  accuracy: number;
  avgTimePerQuestion?: number;
  predictedPercentile?: string;
};

type BankStats = {
  total: number;
  counts: Record<string, number>;
  readyForMock?: boolean;
};

const categories = [
  { name: "Arithmetic", topics: "Percentages, Profit & Loss, Time & Work", icon: "➕" },
  { name: "Algebra", topics: "Equations, Inequalities, Functions", icon: "📐" },
  { name: "Number System", topics: "Divisibility, Remainders, Factors", icon: "🔢" },
  { name: "Modern Mathematics", topics: "P&C, Probability, Set Theory", icon: "🧮" },
  { name: "Geometry", topics: "Triangles, Circles, Mensuration", icon: "📏" },
  { name: "Full Quant", topics: "Practice from all Quant topics", icon: "🎯" },
];

const chaptersByCategory: Record<string, string[]> = {
  Arithmetic: [
    "Percentages",
    "Profit & Loss",
    "Simple & Compound Interest",
    "Ratio & Proportion",
    "Averages",
    "Mixtures & Alligation",
    "Time, Speed & Distance",
    "Time & Work",
    "Pipes & Cisterns",
    "Partnership",
  ],
  Algebra: [
    "Linear & Quadratic Equations",
    "Inequalities",
    "Functions & Graphs",
    "Logarithms",
    "Sequences & Series",
  ],
  "Number System": [
    "Divisibility Rules",
    "Remainders",
    "Factors & Multiples",
    "Unit Digit & Last Two Digits",
    "HCF & LCM",
  ],
  "Modern Mathematics": [
    "Permutations & Combinations",
    "Probability",
    "Set Theory & Venn Diagrams",
  ],
  Geometry: [
    "Lines & Angles",
    "Triangles",
    "Circles",
    "Quadrilaterals & Polygons",
    "Mensuration (2D & 3D)",
  ],
};

const questionBank: Question[] = [
  {
    id: 1,
    category: "Algebra",
    topic: "Logarithms & Domain Constraints",
    questionType: "TITA",
    question: "Find the sum of all real values of x satisfying log_{x - 3}(x^2 - 9) = log_{x - 3}(x - 1) + 2.",
    options: ["0", "4", "5", "9"],
    answer: 2,
    titaAnswer: "5",
    explanation: "Domain requires x - 3 > 0 and x - 3 != 1, so x > 3 and x != 4. Equating arguments gives x^2 - 9 = (x - 1)(x - 3)^2. Dividing by (x - 3) != 0 yields x + 3 = x^2 - 4x + 3 => x^2 - 5x = 0, so x = 0 or x = 5. Rejecting x = 0 leaves x = 5."
  },
  {
    id: 2,
    category: "Number System",
    topic: "Digit Sum & Large Powers",
    questionType: "TITA",
    question: "What is the sum of all the digits of the integer (10^50 + 10^25 - 123)?",
    options: ["220", "221", "229", "230"],
    answer: 1,
    titaAnswer: "221",
    explanation: "10^25 - 123 has 25 digits: twenty-two 9s followed by 877 (since 1000 - 123 = 877). Adding 10^50 prepends a 1 followed by twenty-four 0s. Sum of all digits = 1 + (22 * 9) + 8 + 7 + 7 = 1 + 198 + 22 = 221."
  },
  {
    id: 3,
    category: "Geometry",
    topic: "Triangles & Similarity",
    questionType: "TITA",
    question: "In triangle ABC, AB = AC = 12 cm and D is a point on side BC such that AD = 8 cm. If AD is extended to a point E such that angle ACB = angle AEB, what is the length (in cm) of AE?",
    options: ["15", "16", "18", "20"],
    answer: 2,
    titaAnswer: "18",
    explanation: "Since AB = AC, angle ABC = angle ACB = angle AEB. Thus triangle ABD is similar to triangle AEB (common angle BAD and angle ABD = angle AEB). Therefore AB / AE = AD / AB => AE = 144 / 8 = 18 cm."
  },
  {
    id: 4,
    category: "Arithmetic",
    topic: "Mixtures & Replacement",
    questionType: "MCQ",
    question: "A vessel contains 60 litres of a milk-water mixture in the ratio 3 : 2. First, 15 litres of the mixture is drawn off and replaced with pure water. Next, 12 litres of the new mixture is drawn off and replaced with pure milk. What is the final ratio of milk to water?",
    options: ["11 : 14", "13 : 12", "14 : 11", "27 : 23"],
    answer: 2,
    explanation: "Initial milk = 36 L, water = 24 L. After removing 15 L (1/4) and adding 15 L water: milk = 27 L, water = 33 L. After removing 12 L (1/5) and adding 12 L milk: milk = 21.6 + 12 = 33.6 L, water = 26.4 L. Ratio = 33.6 : 26.4 = 14 : 11."
  },
  {
    id: 5,
    category: "Arithmetic",
    topic: "Profit, Loss & Discount",
    questionType: "TITA",
    question: "A merchant marks goods 40% above cost price and allows a 15% discount, while using a faulty balance that delivers 800 g instead of 1 kg. What is his actual percentage profit?",
    options: ["42", "45", "48.75", "52"],
    answer: 2,
    titaAnswer: "48.75",
    explanation: "Cost of 800 g = Rs. 800. Selling price for 1 kg = 1400 * 0.85 = Rs. 1190. Profit = 390 on 800, which is (390 / 800) * 100 = 48.75%."
  },
  {
    id: 6,
    category: "Algebra",
    topic: "Inequalities & Modulus",
    questionType: "TITA",
    question: "How many integer values of x satisfy |x - 2| + |x - 7| <= 7?",
    options: ["6", "7", "8", "9"],
    answer: 2,
    titaAnswer: "8",
    explanation: "For x in [2, 7], the sum is 5 <= 7. For x > 7, 2x - 9 <= 7 => x <= 8. By symmetry, x >= 1. The integers in [1, 8] are 1 through 8, giving 8 values."
  },
  {
    id: 7,
    category: "Geometry",
    topic: "Circles & Secants",
    questionType: "TITA",
    question: "From an external point P, a tangent PT of length 12 cm and a secant PAB intersecting the circle at A and B are drawn. If the chord AB is 10 cm long and PA < PB, find the length (in cm) of PA.",
    options: ["6", "8", "9", "10"],
    answer: 1,
    titaAnswer: "8",
    explanation: "Let PA = x, so PB = x + 10. By Tangent-Secant Theorem, PT^2 = PA * PB => 144 = x(x + 10) => x^2 + 10x - 144 = 0 => (x + 18)(x - 8) = 0. Since x > 0, PA = 8 cm."
  },
  {
    id: 8,
    category: "Arithmetic",
    topic: "Averages & Weighted Mean",
    questionType: "MCQ",
    question: "The average score of 40 students in a test is 64. When the top 5 and bottom 5 scores are excluded, the average of the remaining 30 students becomes 65. If the average of the bottom 5 scores is 44, what is the average of the top 5 scores?",
    options: ["76", "78", "80", "82"],
    answer: 1,
    explanation: "Total of 40 students = 2560; middle 30 = 1950, so top 5 + bottom 5 = 610. Since bottom 5 = 220, top 5 = 390, giving average 390 / 5 = 78."
  },
  {
    id: 9,
    category: "Algebra",
    topic: "Algebraic Identities",
    questionType: "TITA",
    question: "If x^2 + 1/x^2 = 7 and x > 0, what is the value of (x^5 + 1/x^5)?",
    options: ["117", "123", "126", "129"],
    answer: 1,
    titaAnswer: "123",
    explanation: "Since (x + 1/x)^2 = 9 and x > 0, x + 1/x = 3 and x^3 + 1/x^3 = 18. Using (x^2 + 1/x^2)(x^3 + 1/x^3) = (x^5 + 1/x^5) + (x + 1/x) => 7 * 18 = (x^5 + 1/x^5) + 3 => x^5 + 1/x^5 = 123."
  },
  {
    id: 10,
    category: "Algebra",
    topic: "Indices & Number Constraints",
    questionType: "TITA",
    question: "If 12^(12x) * 4^(24x + 12) * 5^(2y) = 8^(4z) * 20^(12x) * 243^(3x - 6), where x, y, and z are natural numbers, what is the value of (x + y + z)?",
    options: ["102", "108", "112", "118"],
    answer: 2,
    titaAnswer: "112",
    explanation: "Prime-factorizing both sides gives LHS = 2^(72x + 24) * 3^(12x) * 5^(2y) and RHS = 2^(12z + 24x) * 3^(15x - 30) * 5^(12x). Equating powers of 3: 12x = 15x - 30 => x = 10. Equating powers of 5: 2y = 120 => y = 60. Equating powers of 2: 744 = 12z + 240 => z = 42. Thus x + y + z = 10 + 60 + 42 = 112."
  },
  {
    id: 11,
    category: "Arithmetic",
    topic: "Installments & Compound Interest",
    questionType: "TITA",
    question: "A loan of Rs. 25,500 is to be repaid in two equal annual installments at 4% per annum compounded annually. What is the amount (in Rs.) of each annual installment?",
    options: ["13260", "13520", "13780", "14040"],
    answer: 1,
    titaAnswer: "13520",
    explanation: "Here 4% = 1/25, so 1 + r = 26/25. Present value equation: X / (26/25) + X / (26/25)^2 = 25500 => X * (25/26) * (1 + 25/26) = 25500 => X * (25 * 51) / 676 = 25500 => X = (25500 * 676) / 1275 = 20 * 676 = Rs. 13,520."
  },
  {
    id: 12,
    category: "Number System",
    topic: "Factorials & Highest Power",
    questionType: "TITA",
    question: "What is the highest power of 12 that divides 100! completely?",
    options: ["44", "46", "48", "50"],
    answer: 2,
    titaAnswer: "48",
    explanation: "12 = 2^2 * 3. Power of 3 in 100! is 33 + 11 + 3 + 1 = 48. Power of 2 in 100! is 50 + 25 + 12 + 6 + 3 + 1 = 97, giving floor(97/2) = 48 pairs of 2^2. Highest power of 12 is 48."
  },
  {
    id: 13,
    category: "Modern Mathematics",
    topic: "Permutations & Combinations",
    questionType: "MCQ",
    question: "How many 4-digit even numbers greater than 4,000 can be formed using the digits 1, 2, 3, 4, 5, 6 without repetition?",
    options: ["72", "84", "96", "108"],
    answer: 1,
    explanation: "If thousands digit is 4 or 6 (2 choices), units digit has 2 even choices and middle two have 4*3 = 12 choices (48 numbers). If thousands digit is 5 (1 choice), units digit has 3 even choices and middle two have 12 choices (36 numbers). Total = 48 + 36 = 84."
  },
  {
    id: 14,
    category: "Geometry",
    topic: "Mensuration 3D",
    questionType: "MCQ",
    question: "A solid metallic sphere of radius 6 cm is melted and drawn into a uniform cylindrical wire of diameter 4 mm. What is the length (in metres) of the wire?",
    options: ["36", "54", "72", "90"],
    answer: 2,
    explanation: "Volume = (4/3)*pi*216 = 288*pi cm^3. Wire radius = 0.2 cm, area = 0.04*pi cm^2. Length = 288 / 0.04 = 7200 cm = 72 m."
  },
  {
    id: 15,
    category: "Algebra",
    topic: "Polynomials & Radicals",
    questionType: "TITA",
    question: "If f(x) = (x^2 + 3x)(x^2 + 3x + 2), what is the sum of all real roots of the equation sqrt(f(x) + 1) = 9701?",
    options: ["-6", "-3", "0", "3"],
    answer: 1,
    titaAnswer: "-3",
    explanation: "Setting t = x^2 + 3x gives f(x) + 1 = t(t + 2) + 1 = (t + 1)^2, so |x^2 + 3x + 1| = 9701. For x^2 + 3x - 9700 = 0, discriminant > 0 so both roots are real with sum -3. For x^2 + 3x + 9702 = 0, discriminant < 0 so no real roots exist. Hence the sum of all real roots is -3."
  },
  {
    id: 16,
    category: "Algebra",
    topic: "Functions & Range",
    questionType: "MCQ",
    question: "For all real x where the function is defined, how many integer values are excluded from the range of f(x) = (x^2 + 2x - 3) / (x^2 - 1)?",
    options: ["1", "2", "3", "4"],
    answer: 1,
    explanation: "Factoring gives f(x) = (x + 3)(x - 1) / [(x + 1)(x - 1)] = (x + 3)/(x + 1) = 1 + 2/(x + 1) for x != 1 and x != -1. Since 2/(x + 1) != 0, y = 1 is excluded. Also at the removable discontinuity x = 1, the limiting value y = (1 + 3)/(1 + 1) = 2 is never attained. Thus 2 integer values (1 and 2) are excluded."
  },
  {
    id: 17,
    category: "Arithmetic",
    topic: "Relative Motion & Meetings",
    questionType: "TITA",
    question: "Two ferries start simultaneously from opposite banks of a 1,200 m wide river at constant speeds. They first meet 480 m from Bank A, continue to the opposite banks, turn around immediately without delay, and meet a second time. How many metres from Bank B do they meet the second time?",
    options: ["240", "360", "480", "720"],
    answer: 0,
    titaAnswer: "240",
    explanation: "At first meeting, A covers 480 m and B covers 720 m (ratio 2 : 3). By second meeting, total distance = 3600 m; B covers (3/5)*3600 = 2160 m = 1200 + 960 m, which is 1200 - 960 = 240 m from Bank B."
  },
  {
    id: 18,
    category: "Geometry",
    topic: "Triangles & Coordinate Geometry",
    questionType: "MCQ",
    question: "In right-angled triangle ABC (angle B = 90 deg), AB = 9 cm and BC = 12 cm. A square is inscribed with one vertex at B and the opposite vertex on hypotenuse AC. What is the side length (in cm) of the square?",
    options: ["36/7", "48/7", "60/7", "72/7"],
    answer: 0,
    explanation: "Placing B at (0,0), C at (12,0), and A at (0,9), hypotenuse AC satisfies x/12 + y/9 = 1. Setting x = y = s gives s/12 + s/9 = 1 => 7s/36 = 1 => s = 36/7 cm."
  },
  {
    id: 19,
    category: "Number System",
    topic: "Remainders & Congruences",
    questionType: "TITA",
    question: "What is the smallest positive integer N that leaves a remainder of 2 when divided by 5, a remainder of 3 when divided by 7, and a remainder of 4 when divided by 9?",
    options: ["157", "158", "313", "317"],
    answer: 0,
    titaAnswer: "157",
    explanation: "Notice 2N + 1 is divisible by 5, 7, and 9 simultaneously, so 2N + 1 = 315k. For k = 1, 2N + 1 = 315 => N = 157."
  },
  {
    id: 20,
    category: "Algebra",
    topic: "Functional Equations & Series",
    questionType: "TITA",
    question: "A function f satisfies f(x) + 2*f(1 - x) = 3x^2 for all real x. What is the value of f(4)?",
    options: ["2", "6", "14", "23"],
    answer: 0,
    titaAnswer: "2",
    explanation: "Setting x = 4 gives f(4) + 2*f(-3) = 48, and setting x = -3 gives f(-3) + 2*f(4) = 27. Multiplying the second equation by 2 and subtracting the first yields 3*f(4) = 54 - 48 = 6, so f(4) = 2."
  },
  {
    id: 21,
    category: "Arithmetic",
    topic: "Races & Circular Tracks",
    questionType: "MCQ",
    question: "Two runners P and Q start simultaneously from the same point on a 600 m circular track in opposite directions at 7 m/s and 5 m/s. Every time they meet, they exchange speeds and reverse directions. How many seconds after the start will they meet for the third time?",
    options: ["100", "125", "150", "175"],
    answer: 2,
    explanation: "In every interval between meetings, they move in opposite directions with combined relative speed 7 + 5 = 12 m/s, covering 600 m per meeting. Time per meeting = 600 / 12 = 50 s, so the third meeting happens at 150 seconds."
  },
  {
    id: 22,
    category: "Modern Mathematics",
    topic: "Combinatorics & Derangements",
    questionType: "MCQ",
    question: "Five distinct letters are placed at random into five addressed envelopes. What is the probability that exactly two letters are placed in their correct envelopes?",
    options: ["1/6", "1/4", "1/3", "3/8"],
    answer: 0,
    explanation: "Choose 2 correctly placed letters in C(5, 2) = 10 ways and derange the remaining 3 in D_3 = 2 ways. Favorable outcomes = 20 out of 120, so probability = 20 / 120 = 1/6."
  }
];

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function predictCatQaPercentile(score: number, maxScore: number): {
  percentile: string;
  band: string;
  cutoffStatus: string;
  nextMilestone: string;
  scaled66: number;
} {
  const scaled66 = maxScore > 0 ? Math.round((score / maxScore) * 66) : 0;

  if (scaled66 >= 45) {
    return {
      percentile: "99.8+ %ile",
      band: "IIM ABC Topper Zone",
      cutoffStatus: "Clears all IIM Sectional Cutoffs (85+ %ile)",
      nextMilestone: "Elite 99.8+ percentile tier achieved!",
      scaled66,
    };
  }
  if (scaled66 >= 38) {
    return {
      percentile: "99.3 – 99.7 %ile",
      band: "99+ Percentile Club",
      cutoffStatus: "Clears all IIM Sectional Cutoffs",
      nextMilestone: `+${45 - scaled66} scaled marks needed for 99.8+ %ile`,
      scaled66,
    };
  }
  if (scaled66 >= 33) {
    return {
      percentile: "98.5 – 99.2 %ile",
      band: "99 Percentile Contender",
      cutoffStatus: "Clears all IIM Sectional Cutoffs",
      nextMilestone: `+${38 - scaled66} scaled marks (~${Math.ceil((38 - scaled66) / 3)} Qs) for 99.3+ %ile`,
      scaled66,
    };
  }
  if (scaled66 >= 27) {
    return {
      percentile: "95.0 – 98.4 %ile",
      band: "Strong BLACKI / FMS Zone",
      cutoffStatus: "Clears all IIM Sectional Cutoffs",
      nextMilestone: `+${33 - scaled66} scaled marks (~${Math.ceil((33 - scaled66) / 3)} Qs) to break 99 %ile`,
      scaled66,
    };
  }
  if (scaled66 >= 20) {
    return {
      percentile: "90.0 – 94.9 %ile",
      band: "Safe Sectional Cutoff Zone",
      cutoffStatus: "Clears IIM General Sectional Cutoff (~80-85 %ile)",
      nextMilestone: `+${27 - scaled66} scaled marks (~${Math.ceil((27 - scaled66) / 3)} Qs) for 95+ %ile`,
      scaled66,
    };
  }
  if (scaled66 >= 14) {
    return {
      percentile: "80.0 – 89.9 %ile",
      band: "Borderline Sectional Cutoff",
      cutoffStatus: "Borderline for General Category (Target 20+)",
      nextMilestone: `+${20 - scaled66} scaled marks (~${Math.ceil((20 - scaled66) / 3)} Qs) for 90+ %ile`,
      scaled66,
    };
  }
  return {
    percentile: "< 80.0 %ile",
    band: "Foundation Building Phase",
    cutoffStatus: "Below IIM Sectional Cutoff — Focus on Accuracy & Question Selection",
    nextMilestone: `+${Math.max(1, 15 - scaled66)} scaled marks needed to clear 80+ %ile cutoff`,
    scaled66,
  };
}

function isQuestionCorrect(
  q: Question,
  idx: number,
  answers: Record<number, number>,
  titaAnswers: Record<number, string>
): boolean {
  if (q.questionType === "TITA") {
    const userVal = (titaAnswers[idx] ?? "").trim();
    const expectedVal = (q.titaAnswer ?? "").trim();
    if (!userVal || !expectedVal) return false;
    const uNum = Number(userVal);
    const eNum = Number(expectedVal);
    if (!isNaN(uNum) && !isNaN(eNum)) {
      return Math.abs(uNum - eNum) < 1e-6;
    }
    return userVal.toLowerCase() === expectedVal.toLowerCase();
  }
  return answers[idx] === q.answer;
}

function isQuestionAttempted(
  q: Question,
  idx: number,
  answers: Record<number, number>,
  titaAnswers: Record<number, string>
): boolean {
  if (q.questionType === "TITA") {
    return (titaAnswers[idx] ?? "").trim().length > 0;
  }
  return answers[idx] !== undefined;
}

function CatCalculator({ onClose }: { onClose: () => void }) {
  const [display, setDisplay] = useState("0");
  const [expression, setExpression] = useState("");
  const [prevValue, setPrevValue] = useState<number | null>(null);
  const [operator, setOperator] = useState<string | null>(null);
  const [waitingForOperand, setWaitingForOperand] = useState(false);
  const [memory, setMemory] = useState<number>(0);

  function inputDigit(digit: string) {
    if (waitingForOperand) {
      setDisplay(digit);
      setWaitingForOperand(false);
    } else {
      setDisplay(display === "0" ? digit : display + digit);
    }
  }

  function inputDecimal() {
    if (waitingForOperand) {
      setDisplay("0.");
      setWaitingForOperand(false);
      return;
    }
    if (!display.includes(".")) {
      setDisplay(display + ".");
    }
  }

  function clearAll() {
    setDisplay("0");
    setExpression("");
    setPrevValue(null);
    setOperator(null);
    setWaitingForOperand(false);
  }

  function backspace() {
    if (waitingForOperand) return;
    if (display.length <= 1 || (display.length === 2 && display.startsWith("-"))) {
      setDisplay("0");
    } else {
      setDisplay(display.slice(0, -1));
    }
  }

  function toggleSign() {
    const val = parseFloat(display);
    if (!isNaN(val) && val !== 0) {
      setDisplay(String(-val));
    }
  }

  function applyUnary(fn: "sqrt" | "inv" | "percent") {
    const val = parseFloat(display);
    if (isNaN(val)) return;
    let res = val;
    if (fn === "sqrt") {
      if (val < 0) {
        setDisplay("Error");
        setWaitingForOperand(true);
        return;
      }
      res = Math.sqrt(val);
    } else if (fn === "inv") {
      if (val === 0) {
        setDisplay("Error");
        setWaitingForOperand(true);
        return;
      }
      res = 1 / val;
    } else if (fn === "percent") {
      res = prevValue !== null ? (prevValue * val) / 100 : val / 100;
    }
    const formatted = String(Number(res.toFixed(8)));
    setDisplay(formatted);
    setWaitingForOperand(true);
  }

  function compute(a: number, b: number, op: string): number {
    switch (op) {
      case "+":
        return a + b;
      case "-":
        return a - b;
      case "*":
        return a * b;
      case "/":
        return b === 0 ? NaN : a / b;
      default:
        return b;
    }
  }

  function performOperation(nextOperator: string) {
    const inputValue = parseFloat(display);

    if (prevValue === null) {
      setPrevValue(inputValue);
      setExpression(`${inputValue} ${nextOperator}`);
    } else if (operator && !waitingForOperand) {
      const result = compute(prevValue, inputValue, operator);
      if (isNaN(result)) {
        setDisplay("Error");
        setPrevValue(null);
        setOperator(null);
        setExpression("");
        setWaitingForOperand(true);
        return;
      }
      const cleanResult = Number(result.toFixed(8));
      setDisplay(String(cleanResult));
      setPrevValue(cleanResult);
      setExpression(`${cleanResult} ${nextOperator}`);
    } else {
      setExpression(`${prevValue} ${nextOperator}`);
    }

    setWaitingForOperand(true);
    setOperator(nextOperator);
  }

  function handleEquals() {
    if (operator === null || prevValue === null) return;
    const inputValue = parseFloat(display);
    const result = compute(prevValue, inputValue, operator);
    if (isNaN(result)) {
      setDisplay("Error");
    } else {
      setDisplay(String(Number(result.toFixed(8))));
    }
    setExpression("");
    setPrevValue(null);
    setOperator(null);
    setWaitingForOperand(true);
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 w-72 overflow-hidden rounded-2xl border border-slate-300 bg-slate-100 shadow-2xl">
      <div className="flex items-center justify-between bg-[#101a32] px-4 py-2.5 text-white">
        <span className="text-xs font-bold tracking-wider">CAT ON-SCREEN CALCULATOR</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded bg-red-500 px-2 py-0.5 text-xs font-bold text-white hover:bg-red-600"
        >
          Close
        </button>
      </div>

      <div className="p-3">
        <div className="mb-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono">
          <div className="h-4 overflow-hidden text-xs text-slate-400">
            {memory !== 0 ? `[M: ${memory}] ` : ""}
            {expression}
          </div>
          <div className="overflow-x-auto text-xl font-black text-slate-900">
            {display}
          </div>
        </div>

        <div className="mb-1.5 grid grid-cols-5 gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMemory(0)}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MC
          </button>
          <button
            type="button"
            onClick={() => {
              setDisplay(String(memory));
              setWaitingForOperand(true);
            }}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MR
          </button>
          <button
            type="button"
            onClick={() => setMemory(parseFloat(display) || 0)}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MS
          </button>
          <button
            type="button"
            onClick={() => setMemory((m) => Number((m + (parseFloat(display) || 0)).toFixed(8)))}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            M+
          </button>
          <button
            type="button"
            onClick={() => setMemory((m) => Number((m - (parseFloat(display) || 0)).toFixed(8)))}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            M-
          </button>
        </div>

        <div className="mb-1.5 grid grid-cols-4 gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={backspace}
            className="col-span-2 rounded bg-red-100 py-2 text-red-700 hover:bg-red-200"
          >
            ← Backspace
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="rounded bg-red-500 py-2 text-white hover:bg-red-600"
          >
            C
          </button>
          <button
            type="button"
            onClick={toggleSign}
            className="rounded bg-slate-200 py-2 text-slate-800 hover:bg-slate-300"
          >
            +/−
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1 text-sm font-bold">
          {["7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => performOperation("/")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            ÷
          </button>
          <button
            type="button"
            onClick={() => applyUnary("sqrt")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            √
          </button>

          {["4", "5", "6"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => performOperation("*")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            ×
          </button>
          <button
            type="button"
            onClick={() => applyUnary("percent")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            %
          </button>

          {["1", "2", "3"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => performOperation("-")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => applyUnary("inv")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            1/x
          </button>

          <button
            type="button"
            onClick={() => inputDigit("0")}
            className="col-span-2 rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
          >
            0
          </button>
          <button
            type="button"
            onClick={inputDecimal}
            className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
          >
            .
          </button>
          <button
            type="button"
            onClick={() => performOperation("+")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleEquals}
            className="rounded bg-green-600 py-2 text-white hover:bg-green-700"
          >
            =
          </button>
        </div>
      </div>
    </div>
  );
}

type VaultQuestionRecord = Record<string, unknown>;

function asVaultRecord(value: unknown): VaultQuestionRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as VaultQuestionRecord
    : {};
}

function sortVaultQuestionsList(items: unknown[], sortBy: "id" | "topic" | "question") {
  return [...items].sort((left, right) => {
    const a = asVaultRecord(left);
    const b = asVaultRecord(right);
    if (sortBy === "topic") {
      return String(a.topic || a.section || "").localeCompare(String(b.topic || b.section || ""));
    }
    if (sortBy === "question") {
      return String(a.question || "").localeCompare(String(b.question || ""));
    }
    return String(a.id || "").localeCompare(String(b.id || ""));
  });
}

function formatVaultQuestionsText(items: unknown[]) {
  return items
    .map((item, i) => {
      const q = asVaultRecord(item);
      const topic = q.topic || q.section || "General";
      const options = q.options;
      const opts = Array.isArray(options)
        ? options.map((option, idx) => "  " + String.fromCharCode(65 + idx) + ". " + String(option)).join("\\n")
        : options && typeof options === "object"
          ? Object.entries(options).map(([key, value]) => `  ${key}. ${String(value)}`).join("\\n")
          : "";
      const ans = q.correctAnswer
        ? "Answer: " + String(q.correctAnswer)
        : q.titaAnswer
          ? "Answer: " + String(q.titaAnswer)
          : q.answer !== undefined && q.answer !== null
            ? "Answer: " + String(q.answer)
            : "";
      return "#" + (i + 1) + " [" + String(topic) + "] (" + String(q.id || "Q") + ")\\n" + String(q.question || "") + (opts ? "\\n" + opts : "") + (ans ? "\\n" + ans : "");
    })
    .join("\\n\\n----------------------------------------\\n\\n");
}

function exportVaultQuestionsPdf(items: unknown[], sortBy: string) {
  const rowsHtml = items
    .map((item, i) => {
      const q = asVaultRecord(item);
      const topic = String(q.topic || q.section || "General");
      const qText = String(q.question || "");
      const options = q.options;
      const opts = Array.isArray(options)
        ? options.map((option, idx) => "<li><strong>" + String.fromCharCode(65 + idx) + ".</strong> " + String(option) + "</li>").join("")
        : options && typeof options === "object"
          ? Object.entries(options).map(([key, value]) => `<li><strong>${key}.</strong> ${String(value)}</li>`).join("")
          : "";
      const ans = String(q.correctAnswer || q.titaAnswer || (q.answer !== undefined ? q.answer : ""));
      return (
        '<div style="margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid #cbd5e1;break-inside:avoid;">' +
        '<div style="font-size:12px;color:#475569;font-weight:700;">#' + (i + 1) + " • " + topic + " • ID: " + String(q.id || "") + "</div>" +
        '<div style="font-size:14px;color:#0f172a;margin:4px 0;font-weight:600;">' + qText + "</div>" +
        (opts ? '<ul style="margin:4px 0 6px 18px;padding:0;font-size:12.5px;color:#1e293b;">' + opts + "</ul>" : "") +
        (ans ? '<div style="font-size:12px;color:#047857;font-weight:700;">Answer: ' + ans + "</div>" : "") +
        "</div>"
      );
    })
    .join("");

  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return;
  win.document.write(
    "<html><head><title>CAT AI Lab - Saved Vault Questions (" +
      items.length +
      ")</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a;}h1{font-size:20px;margin-bottom:4px;}p.meta{font-size:12px;color:#64748b;margin-bottom:20px;}@media print{.no-print{display:none;}}</style></head><body>" +
      '<div class="no-print" style="margin-bottom:16px;"><button onclick="window.print()" style="padding:8px 14px;background:#1d4ed8;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;">Save / Print PDF</button></div>' +
      "<h1>CAT AI Lab — Saved Vault Questions (" +
      items.length +
      ")</h1>" +
      '<p class="meta">Sorted by: ' +
      sortBy.toUpperCase() +
      " • Exported on " +
      new Date().toLocaleString() +
      "</p>" +
      rowsHtml +
      "</body></html>"
  );
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

export default function Home() {
  const [activeLab, setActiveLab] = useState<"home" | "quant" | "varc" | "book-vault" | "physical-mock">("home");
  const [showModuleMenu, setShowModuleMenu] = useState(false);
  const [activeNav, setActiveNav] = useState<"dashboard" | "performance" | "mistakes">("dashboard");
  const [selected, setSelected] = useState("Arithmetic");
  const [showChapters, setShowChapters] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showTest, setShowTest] = useState(false);
  const [selectedPractice, setSelectedPractice] = useState("Full Arithmetic");
  const [isFullMockMode, setIsFullMockMode] = useState(false);

  const [questionCount, setQuestionCount] = useState("5");
  const [customQuestionCount, setCustomQuestionCount] = useState("10");
  const [difficulty, setDifficulty] = useState("CAT Level");
  const [timerMode, setTimerMode] = useState("Timed Practice");
  const [useAI, setUseAI] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [questionSource, setQuestionSource] = useState<
    "Verified Vault (Instant)" | "AI Generated" | "Built-in Bank"
  >("Verified Vault (Instant)");

  const [autoHarvest, setAutoHarvest] = useState(true);
  const [isHarvestingNow, setIsHarvestingNow] = useState(false);
  const [harvestLog, setHarvestLog] = useState<string>("Ready to harvest in background");

  const [vaultInspectorOpen, setVaultInspectorOpen] = useState(false);
  const [vaultQuestionsList, setVaultQuestionsList] = useState<VaultQuestion[]>([]);
  const [vaultSortBy, setVaultSortBy] = useState<"id" | "topic" | "question">("id");
  const [vaultCompact, setVaultCompact] = useState<boolean>(true);
  const [vaultCopiedMsg, setVaultCopiedMsg] = useState<string>("");
  const [loadingVaultList, setLoadingVaultList] = useState(false);

  const sortedVaultQuestions = useMemo(
    () => sortVaultQuestionsList(vaultQuestionsList, vaultSortBy),
    [vaultQuestionsList, vaultSortBy]
  );

  async function handleCopyVaultAll() {
    try {
      await navigator.clipboard.writeText(formatVaultQuestionsText(sortedVaultQuestions));
      setVaultCopiedMsg("Copied " + sortedVaultQuestions.length + " Qs!");
      setTimeout(() => setVaultCopiedMsg(""), 2500);
    } catch {
      setVaultCopiedMsg("Copy failed");
    }
  }

  function handleDownloadVaultPdf() {
    exportVaultQuestionsPdf(sortedVaultQuestions, vaultSortBy);
  }

  const openVaultInspector = async () => {
    setVaultInspectorOpen(true);
    setLoadingVaultList(true);
    try {
      const r = await fetch("/api/harvest?mode=fetch&count=500", { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        setVaultQuestionsList(
          Array.isArray(d.questions)
            ? d.questions.filter((item: unknown): item is VaultQuestion => {
                if (!item || typeof item !== "object" || Array.isArray(item)) return false;
                const q = item as Record<string, unknown>;
                if (typeof q.id !== "string" || typeof q.question !== "string" || !q.question.trim()) return false;
                if (q.options !== undefined && !Array.isArray(q.options) &&
                    (!q.options || typeof q.options !== "object" || Array.isArray(q.options))) return false;
                if (q.questionType === "TITA") return true;
                if (q.questionType !== undefined && q.questionType !== "MCQ") return false;
                if (Array.isArray(q.options)) return q.options.length === 4 && q.options.every((v) => typeof v === "string");
                const options = q.options as Record<string, unknown> | undefined;
                return !!options && ["A", "B", "C", "D"].every((key) => typeof options[key] === "string");
              })
            : []
        );
      } else {
        setVaultQuestionsList([]);
      }
    } catch {
      setVaultQuestionsList([]);
    } finally {
      setLoadingVaultList(false);
    }
  };

  const [bankStats, setBankStats] = useState<BankStats>({
    total: 0,
    counts: {
      Arithmetic: 0,
      Algebra: 0,
      Geometry: 0,
      "Number System": 0,
      "Modern Mathematics": 0,
    },
  });
  const [attemptedIds, setAttemptedIds] = useState<string[]>([]);
  const [savedCustomMocks, setSavedCustomMocks] = useState<SavedCustomMock[]>([]);

  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [titaAnswers, setTitaAnswers] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<number[]>([]);
  const [markedForReview, setMarkedForReview] = useState<number[]>([]);
  const [visitedQuestions, setVisitedQuestions] = useState<number[]>([0]);
  const [questionTimes, setQuestionTimes] = useState<Record<number, number>>({});
  const [showCalculator, setShowCalculator] = useState(false);
  const [showAllSolutions, setShowAllSolutions] = useState(false);
  const [copiedAllQuestions, setCopiedAllQuestions] = useState(false);

  const [submitted, setSubmitted] = useState(false);
  const [totalDurationSeconds, setTotalDurationSeconds] = useState(1200);
  const [secondsLeft, setSecondsLeft] = useState(1200);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [history, setHistory] = useState<TestAttempt[]>([]);
  const [mistakes, setMistakes] = useState<Question[]>([]);

  async function refreshBankStats() {
    try {
      const res = await fetch("/api/harvest?mode=stats", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setBankStats({ total: data.total || 0, counts: data.counts || {}, readyForMock: Boolean(data.readyForMock) });
      }
    } catch {
      // Ignore network errors
    }
  }

  async function triggerSingleHarvest() {
    if (isHarvestingNow || isGenerating) return;
    setIsHarvestingNow(true);
    setHarvestLog("Harvesting verified CAT questions...");
    try {
      const res = await fetch("/api/harvest", { method: "POST" });
      const data = await res.json();
      if (data.status === "harvested") {
        setBankStats({ total: data.total, counts: data.counts });
        setHarvestLog(`+${data.harvested} ${data.section} saved (${data.total} total)`);
      } else if (data.status === "capped") {
        setBankStats({ total: data.total, counts: data.counts });
        setHarvestLog("Vault full (500+ questions ready!)");
        setAutoHarvest(false);
      } else {
        setHarvestLog("Providers busy — retrying quietly...");
      }
    } catch {
      setHarvestLog("Waiting for next cycle...");
    } finally {
      setIsHarvestingNow(false);
    }
  }

  useEffect(() => {
    const hydrateLocalState = window.setTimeout(() => {
      try {
        const historyValue: unknown = JSON.parse(localStorage.getItem("cat_ai_history") || "[]");
        if (Array.isArray(historyValue)) {
          setHistory(historyValue.filter((item): item is TestAttempt =>
            !!item && typeof item === "object" &&
            typeof (item as Record<string, unknown>).id === "string" &&
            typeof (item as Record<string, unknown>).score === "number" &&
            typeof (item as Record<string, unknown>).date === "string"
          ));
        }
        const mistakesValue: unknown = JSON.parse(localStorage.getItem("cat_ai_mistakes") || "[]");
        if (Array.isArray(mistakesValue)) {
          setMistakes(mistakesValue.filter((item): item is Question =>
            !!item && typeof item === "object" &&
            typeof (item as Record<string, unknown>).question === "string" &&
            Array.isArray((item as Record<string, unknown>).options)
          ));
        }
        const attemptedValue: unknown = JSON.parse(localStorage.getItem("cat_ai_attempted_ids") || "[]");
        if (Array.isArray(attemptedValue)) {
          setAttemptedIds(attemptedValue.filter((item): item is string => typeof item === "string"));
        }
      } catch {
        // Ignore malformed or unavailable local storage.
      }
      refreshBankStats();
    }, 0);
    fetch("/api/custom-mocks", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.mocks)) setSavedCustomMocks(d.mocks);
      })
      .catch(() => {});
    return () => window.clearTimeout(hydrateLocalState);
  }, []);

  useEffect(() => {
    if (!autoHarvest || showTest) return;

    const initialTimer = window.setTimeout(() => {
      triggerSingleHarvest();
    }, 3000);

    const interval = window.setInterval(() => {
      triggerSingleHarvest();
    }, 50000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoHarvest, showTest]);

  const matchingQuestions = useMemo(() => {
    if (selectedPractice === "Full Quant") {
      return questionBank;
    }
    if (selectedPractice.startsWith("Full ")) {
      const categoryName = selectedPractice.replace("Full ", "");
      return questionBank.filter((q) => q.category === categoryName);
    }
    return questionBank.filter((q) => q.topic === selectedPractice);
  }, [selectedPractice]);

  const currentQuestion = activeQuestions[currentIndex];
  const sessionQuestionCount = activeQuestions.length;

  const correctCount = activeQuestions.reduce(
    (total, q, idx) =>
      total + (isQuestionCorrect(q, idx, answers, titaAnswers) ? 1 : 0),
    0
  );

  const attempted = activeQuestions.reduce(
    (total, q, idx) =>
      total + (isQuestionAttempted(q, idx, answers, titaAnswers) ? 1 : 0),
    0
  );

  const mcqWrongCount = activeQuestions.reduce((total, q, idx) => {
    if (q.questionType === "TITA") return total;
    if (answers[idx] === undefined) return total;
    return total + (answers[idx] !== q.answer ? 1 : 0);
  }, 0);

  const incorrectCount = attempted - correctCount;
  const catScore = correctCount * 3 - mcqWrongCount * 1;
  const maxScore = sessionQuestionCount * 3;

  useAutoLogMockToSheet({
    submitted: Boolean(submitted),
    mockTitle: activeLab === "varc" ? "CAT VARC Studio Mock" : "CAT Quant Mock",
    sectionsLabel: activeLab === "varc" ? "VARC" : "QA",
    score: catScore,
    maxScore,
    correctCount,
    wrongCount: mcqWrongCount,
  });

  const accuracy = attempted ? Math.round((correctCount / attempted) * 100) : 0;

  const percentileInsight = useMemo(
    () => predictCatQaPercentile(catScore, maxScore),
    [catScore, maxScore]
  );

  const topicBreakdown: TopicStat[] = useMemo(() => {
    const map = new Map<
      string,
      { total: number; attempted: number; correct: number; time: number }
    >();

    activeQuestions.forEach((q, idx) => {
      const key = q.topic || q.category || "Quantitative Aptitude";
      const entry = map.get(key) || { total: 0, attempted: 0, correct: 0, time: 0 };
      const isAtt = isQuestionAttempted(q, idx, answers, titaAnswers);
      const isCorr = isAtt && isQuestionCorrect(q, idx, answers, titaAnswers);

      entry.total += 1;
      if (isAtt) entry.attempted += 1;
      if (isCorr) entry.correct += 1;
      entry.time += questionTimes[idx] || 0;
      map.set(key, entry);
    });

    return Array.from(map.entries()).map(([topic, d]) => {
      const incorrect = d.attempted - d.correct;
      const acc = d.attempted > 0 ? Math.round((d.correct / d.attempted) * 100) : 0;
      const avgSeconds = d.total > 0 ? Math.round(d.time / d.total) : 0;

      let status: TopicStat["status"] = "Unattempted";
      if (d.attempted === 0) {
        status = "Unattempted";
      } else if (acc >= 75 && avgSeconds <= 150) {
        status = "Strong";
      } else if (acc >= 75 && avgSeconds > 150) {
        status = "Needs Speed";
      } else {
        status = "Weak Area";
      }

      return {
        topic,
        total: d.total,
        attempted: d.attempted,
        correct: d.correct,
        incorrect,
        accuracy: acc,
        avgSeconds,
        status,
      };
    });
  }, [activeQuestions, answers, titaAnswers, questionTimes]);

  useEffect(() => {
    if (!showTest || submitted) return;

    const interval = window.setInterval(() => {
      setQuestionTimes((prev) => ({
        ...prev,
        [currentIndex]: (prev[currentIndex] || 0) + 1,
      }));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [showTest, submitted, currentIndex]);

  useEffect(() => {
    if (!showTest || submitted || timerMode !== "Timed Practice") return;

    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(interval);
  }, [showTest, submitted, timerMode]);

  useEffect(() => {
    if (showTest && !submitted && timerMode === "Timed Practice" && secondsLeft === 0) {
      finalizeTest(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, showTest, submitted, timerMode]);

  useEffect(() => {
    if (!showTest || submitted || timerMode !== "Untimed Practice") return;

    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [showTest, submitted, timerMode]);

  function handleCategorySelect(categoryName: string) {
    setSelected(categoryName);
    setIsFullMockMode(false);
    if (categoryName === "Full Quant") {
      setSelectedPractice("Full Quant");
      setShowChapters(false);
      setShowSetup(true);
    }
  }

  
  function goToPracticeQuestion(index: number) {
    setCurrentIndex(index);
    setVisitedQuestions((prev) => prev.includes(index) ? prev : [...prev, index]);
  }

  function handleLaunchSavedCustomMock(mock: SavedCustomMock) {
    const formatted: Question[] = mock.questions.map((q, idx) => ({
      id: q.id || `${mock.id}_q_${idx + 1}`,
      category: q.section || "Arithmetic",
      topic: q.topic || q.section || mock.name,
      questionType: q.questionType === "TITA" ? "TITA" : "MCQ",
      question: q.question,
      options: q.options,
      answer: q.answer,
      titaAnswer: q.titaAnswer,
      explanation: q.explanation,
    }));

    const secs = (mock.durationMinutes || 40) * 60;
    setSelected("Full Quant");
    setSelectedPractice(mock.name);
    setTimerMode("Timed Practice");
    setIsFullMockMode(true);
    setQuestionSource("Built-in Bank");
    setActiveQuestions(formatted);
    setCurrentIndex(0);
    setAnswers({});
    setTitaAnswers({});
    setRevealed([]);
    setMarkedForReview([]);
    setVisitedQuestions([0]);
    setQuestionTimes({});
    setShowCalculator(false);
    setShowAllSolutions(false);
    setSubmitted(false);
    setElapsedSeconds(0);
    setTotalDurationSeconds(secs);
    setSecondsLeft(secs);
    setShowChapters(false);
    setShowSetup(false);
    setShowTest(true);
  }

  function launchSession(
    questionsList: Question[],
    source: "Verified Vault (Instant)" | "AI Generated" | "Built-in Bank",
    fullMock: boolean = false
  ) {
    const duration = fullMock ? 2400 : questionsList.length * 120;

    // A launched session may be abandoned. Only record usage after submission.
    let freshList = questionsList;
    try {
      const raw = localStorage.getItem("cat_used_question_prefixes_v1");
      const previous: string[] = raw ? JSON.parse(raw) : [];
      const seen = new Set(previous);
      const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\\s+/g, " ").trim();
      const filtered = questionsList.filter((q) => {
        const stem = normalize(String(q.question || ""));
        return !stem || !seen.has(stem);
      });
      if (filtered.length === questionsList.length) freshList = filtered;
    } catch {
      // Ignore storage errors; the session can still start.
    }

    setActiveQuestions(freshList);
    setQuestionSource(source);
    setIsFullMockMode(fullMock);
    setCurrentIndex(0);
    setAnswers({});
    setTitaAnswers({});
    setRevealed([]);
    setMarkedForReview([]);
    setVisitedQuestions([0]);
    setQuestionTimes({});
    setShowCalculator(false);
    setShowAllSolutions(false);
    setSubmitted(false);
    setElapsedSeconds(0);
    setTotalDurationSeconds(duration);
    setSecondsLeft(duration);
    setShowChapters(false);
    setShowSetup(false);
    setShowTest(true);
  }

  function buildMockExportWithAnswerKey(): string {
    const labels = ["A", "B", "C", "D"];
    const activeQs: Question[] =
      activeQuestions.length > 0 ? activeQuestions : questionBank.slice(0, sessionQuestionCount || 22);
    const lines: string[] = [];
    const keyItems: string[] = [];

    activeQs.forEach((q: Question, idx: number) => {
      const qNum = idx + 1;
      const typeTag = q.questionType === "TITA" ? "TITA" : "MCQ";
      lines.push(`Q${qNum}. [${typeTag}] ${q.question}`);

      if (q.questionType !== "TITA" && Array.isArray(q.options)) {
        q.options.forEach((opt: string, oIdx: number) => {
          lines.push(`   ${labels[oIdx] || oIdx + 1}) ${opt}`);
        });
      }
      lines.push("");

      if (q.questionType === "TITA") {
        const ansVal = (q.titaAnswer || "").trim() || String(q.options?.[q.answer] ?? "");
        keyItems.push(`Q${qNum}: ${ansVal}`);
      } else {
        const ansLetter = labels[q.answer] || "A";
        keyItems.push(`Q${qNum}: ${ansLetter}`);
      }
    });

    lines.push("----------------------------------------");
    lines.push("ANSWER KEY");
    lines.push(keyItems.join("  |  "));
    return lines.join("\n");
  }

  async function handleCopyAllQuestions() {
    const payload = buildMockExportWithAnswerKey();
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedAllQuestions(true);
      window.setTimeout(() => setCopiedAllQuestions(false), 2500);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = payload;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedAllQuestions(true);
      window.setTimeout(() => setCopiedAllQuestions(false), 2500);
    }
  }

  function handleDownloadMockPdf() {
    const payload = buildMockExportWithAnswerKey();
    const escaped = payload
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
  <title>CAT QA Practice Set & Answer Key</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 28px; color: #0f172a; line-height: 1.5; }
    pre { white-space: pre-wrap; word-break: break-word; font-family: Arial, sans-serif; font-size: 14px; }
    @media print { body { padding: 12px; } }
  </style>
</head>
<body>
  <pre>${escaped}</pre>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  }

  function formatApiQuestions(rawQuestions: unknown[], fallbackCat: string): Question[] {
    const letterToIndex: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
    const formatted: Question[] = [];
    rawQuestions.forEach((raw, idx) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const q = raw as Record<string, unknown>;
      const question = typeof q.question === "string" ? q.question.trim() : "";
      if (!question) return;
      const questionType = q.questionType === "TITA" ? "TITA" : "MCQ";
      const rawOptions = q.options && typeof q.options === "object" && !Array.isArray(q.options)
        ? q.options as Record<string, unknown>
        : {};
      const options = ["A", "B", "C", "D"].map((key) =>
        typeof rawOptions[key] === "string" ? (rawOptions[key] as string).trim() : ""
      );
      const answerLetter = typeof q.correctAnswer === "string" ? q.correctAnswer.trim().toUpperCase() : "";
      const answerIndex = letterToIndex[answerLetter];
      const titaAnswer = typeof q.titaAnswer === "string" ? q.titaAnswer.trim() : "";
      if (questionType === "MCQ" && (answerIndex === undefined || options.some((option) => !option))) return;
      if (questionType === "TITA" && !titaAnswer) return;
      formatted.push({
        id: typeof q.id === "string" || typeof q.id === "number" ? q.id : Date.now() + idx,
        category: typeof q.section === "string" && q.section ? q.section : fallbackCat,
        topic: typeof q.topic === "string" && q.topic ? q.topic : fallbackCat,
        questionType,
        question,
        options,
        answer: answerIndex ?? 0,
        titaAnswer,
        explanation: typeof q.explanation === "string" && q.explanation ? q.explanation : "No explanation provided.",
      });
    });
    return formatted;
  }

  async function tryFetchFromVault(practice: string, count: number): Promise<Question[] | null> {
    try {
      let seenPrefixes: string[] = [];
      try {
        const raw = localStorage.getItem("cat_used_question_prefixes_v1");
        if (raw) seenPrefixes = JSON.parse(raw);
      } catch {
        // Ignore storage errors
      }
      const excludeParam = [...attemptedIds.slice(-200), ...seenPrefixes.slice(-300)].join(",");
      const res = await fetch(
        `/api/harvest?mode=fetch&practice=${encodeURIComponent(practice)}&count=${count}&exclude=${encodeURIComponent(excludeParam)}`
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data.questions) && data.questions.length >= count) {
        return formatApiQuestions(data.questions, practice);
      }
      return null;
    } catch {
      return null;
    }
  }

  async function startFullCatMock() {
    setSelected("Full Quant");
    setSelectedPractice("Full Quant");
    setDifficulty("CAT Level");
    setTimerMode("Timed Practice");
    setQuestionCount("22");
    setIsFullMockMode(true);
    setGenerationError(null);

    const vaultQuestions = await tryFetchFromVault("Full Quant", 22);
    if (vaultQuestions && vaultQuestions.length >= 22) {
      const validatedVaultQuestions = vaultQuestions.slice(0, 22);
      if (validatedVaultQuestions.length === 22) {
        launchSession(validatedVaultQuestions, "Verified Vault (Instant)", true);
        return;
      }
    }

    try {
      const fallbackVaultRes = await fetch(
        `/api/harvest?mode=fetch&practice=${encodeURIComponent("Full Quant")}&count=22`
      );
      if (fallbackVaultRes.ok) {
        const fvData = await fallbackVaultRes.json();
        if (Array.isArray(fvData.questions) && fvData.questions.length >= 22) {
          const validatedVaultQuestions = formatApiQuestions(fvData.questions.slice(0, 22), "Full Quant");
          if (validatedVaultQuestions.length === 22) {
            launchSession(validatedVaultQuestions, "Verified Vault (Instant)", true);
            return;
          }
        }
      }
    } catch {
      // Continue to AI fallback
    }

    if (useAI) {
      setIsGenerating(true);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 45000);
      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            topic: "Full Quant",
            count: 22,
            difficulty: "CAT Level",
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Failed to generate 22-question CAT mock.");
        }

        const data = await res.json();
        const combined = data.questions || [];

        if (combined.length !== 22) {
          throw new Error(
            `Incomplete CAT mock: received ${combined.length}/22 verified questions. The test was not started.`
          );
        }

        setIsGenerating(false);
        const validatedQuestions = formatApiQuestions(combined, "Full Quant");
        if (validatedQuestions.length !== 22) {
          throw new Error(`CAT mock validation rejected questions: ${validatedQuestions.length}/22 passed structural checks. The test was not started.`);
        }
        launchSession(validatedQuestions, "AI Generated", true);
        return;
      } catch (error) {
        console.error("Full Mock Generation Error:", error);
        const msg =
          error instanceof Error && error.name === "AbortError"
            ? "Live AI mock generation timed out after 45s. Using local bank fallback."
            : error instanceof Error
              ? error.message
              : "Full mock generation failed.";
        setGenerationError(msg);
      } finally {
        window.clearTimeout(timeoutId);
        setIsGenerating(false);
      }
    }

    const pool = shuffleArray(questionBank);
    if (pool.length < 22) {
      setGenerationError(
        `Built-in question bank has only ${pool.length}/22 questions. Add more unique questions before starting a full mock.`
      );
      return;
    }
    launchSession(pool.slice(0, 22), "Built-in Bank", true);
  }

  async function startTest() {
    setGenerationError(null);
    const requestedCount =
      questionCount === "custom"
        ? Number(customQuestionCount)
        : Number(questionCount);

    if (!Number.isInteger(requestedCount) || requestedCount < 1) {
      alert("Please enter a valid number of questions.");
      return;
    }

    const fullMock = requestedCount === 22 && selectedPractice === "Full Quant";
    if (fullMock) {
      await startFullCatMock();
      return;
    }

    if (useAI) {
      const vaultQs = await tryFetchFromVault(selectedPractice, requestedCount);
      if (vaultQs && vaultQs.length >= requestedCount) {
        launchSession(vaultQs.slice(0, requestedCount), "Verified Vault (Instant)", false);
        return;
      }

      setIsGenerating(true);
      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: selectedPractice,
            count: requestedCount,
            difficulty,
          }),
        });

        if (!res.ok) {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(
            errorData.error || `API failed with status ${res.status}`
          );
        }

        const data = await res.json();
        if (Array.isArray(data.questions) && data.questions.length === requestedCount) {
          const validatedQuestions = formatApiQuestions(data.questions, selected);
          if (validatedQuestions.length !== requestedCount) {
            throw new Error(`AI returned ${data.questions.length} questions, but only ${validatedQuestions.length} passed validation. The test was not started.`);
          }
          setIsGenerating(false);
          launchSession(validatedQuestions, "AI Generated", false);
          return;
        }
        throw new Error(`Incomplete practice set: received ${Array.isArray(data.questions) ? data.questions.length : 0}/${requestedCount} questions. The test was not started.`);
      } catch (error) {
        console.error("AI Generation Error:", error);
        setGenerationError(
          error instanceof Error ? error.message : "AI generation failed."
        );
        return;
      } finally {
        setIsGenerating(false);
      }
    }

    const pool = matchingQuestions.length > 0 ? matchingQuestions : questionBank;
    if (pool.length < requestedCount) {
      setGenerationError(`Selected bank has only ${pool.length}/${requestedCount} questions. Choose a smaller set or add more questions; no incomplete test was started.`);
      return;
    }
    const picked = shuffleArray(pool).slice(0, requestedCount);
    launchSession(picked, "Built-in Bank", false);
  }

  function submitAnswer() {
    if (!currentQuestion) return;
    if (!isQuestionAttempted(currentQuestion, currentIndex, answers, titaAnswers)) {
      alert(
        currentQuestion.questionType === "TITA"
          ? "Please type your numerical answer first."
          : "Please select an answer first."
      );
      return;
    }

    if (!revealed.includes(currentIndex)) {
      setRevealed((prev) => [...prev, currentIndex]);
    }
  }

  function toggleMarkForReview() {
    setMarkedForReview((prev) =>
      prev.includes(currentIndex)
        ? prev.filter((i) => i !== currentIndex)
        : [...prev, currentIndex]
    );
    if (currentIndex < sessionQuestionCount - 1) {
      goToPracticeQuestion(Math.min(activeQuestions.length - 1, currentIndex + 1));
    }
  }

  function clearResponse() {
    if (revealed.includes(currentIndex) || !currentQuestion) return;
    if (currentQuestion.questionType === "TITA") {
      setTitaAnswers((prev) => {
        const copy = { ...prev };
        delete copy[currentIndex];
        return copy;
      });
    } else {
      setAnswers((prev) => {
        const copy = { ...prev };
        delete copy[currentIndex];
        return copy;
      });
    }
  }

  function appendTitaChar(ch: string) {
    if (revealed.includes(currentIndex)) return;
    setTitaAnswers((prev) => {
      const current = prev[currentIndex] || "";
      if (ch === "-" && current.length > 0) return prev;
      if (ch === "." && current.includes(".")) return prev;
      if (current.length >= 12) return prev;
      return { ...prev, [currentIndex]: current + ch };
    });
  }

  function backspaceTita() {
    if (revealed.includes(currentIndex)) return;
    setTitaAnswers((prev) => {
      const current = prev[currentIndex] || "";
      return { ...prev, [currentIndex]: current.slice(0, -1) };
    });
  }

  function finalizeTest(autoSubmit = false) {
    if (submitted) return;
    if (!autoSubmit && !window.confirm("Submit this test now? You will not be able to change your answers after submission.")) return;
    setSubmitted(true);
    setShowCalculator(false);

    const completedIds = activeQuestions.map((q) => String(q.id)).filter((id) => id.startsWith("q_"));
    if (completedIds.length > 0) {
      const mergedIds = Array.from(new Set([...attemptedIds, ...completedIds]));
      setAttemptedIds(mergedIds);
    }
    try {
      if (completedIds.length > 0) {
        localStorage.setItem("cat_ai_attempted_ids", JSON.stringify(Array.from(new Set([...attemptedIds, ...completedIds]))));
      }
      const raw = localStorage.getItem("cat_used_question_prefixes_v1");
      const previous: string[] = raw ? JSON.parse(raw) : [];
      const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\\s+/g, " ").trim();
      const next = new Set(previous);
      activeQuestions.forEach((q) => {
        const stem = normalize(String(q.question || ""));
        if (stem) next.add(stem);
      });
      localStorage.setItem("cat_used_question_prefixes_v1", JSON.stringify([...next].slice(-1500)));
    } catch {
      // Ignore storage errors; scoring remains available.
    }

    if (questionSource === "Verified Vault (Instant)" && activeQuestions.length > 0) {
      fetch("/api/harvest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "consume",
          ids: activeQuestions.map((q) => q.id).filter(Boolean),
          questions: activeQuestions.map((q) => ({ id: String(q.id), question: q.question })),
        }),
      })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Vault usage could not be saved.");
          if (typeof data.total === "number") {
            setBankStats((prev) => ({ ...prev, total: data.total, counts: data.counts || prev?.counts, readyForMock: data.total >= 22 }));
          }
        })
        .catch((error) => console.error("Vault usage persistence failed:", error));
    }

    const totalSpentSeconds = Object.values(questionTimes).reduce((a, b) => a + b, 0);
    const avgTime = sessionQuestionCount
      ? Math.round(totalSpentSeconds / sessionQuestionCount)
      : 0;

    const pred = predictCatQaPercentile(catScore, maxScore);

    const newAttempt: TestAttempt = {
      id: Date.now().toString(),
      date: new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }),
      practiceName: isFullMockMode
        ? "Full CAT QA Sectional Mock (22 Qs · 40m)"
        : selectedPractice,
      isFullMock: isFullMockMode,
      score: catScore,
      maxScore,
      correct: correctCount,
      incorrect: incorrectCount,
      unattempted: sessionQuestionCount - attempted,
      accuracy,
      avgTimePerQuestion: avgTime,
      predictedPercentile: pred.percentile,
    };

    const updatedHistory = [newAttempt, ...history];
    setHistory(updatedHistory);

    const wrongQuestions = activeQuestions.filter(
      (q, idx) =>
        isQuestionAttempted(q, idx, answers, titaAnswers) &&
        !isQuestionCorrect(q, idx, answers, titaAnswers)
    );
    const mergedMistakes = [...mistakes];
    wrongQuestions.forEach((wq) => {
      if (!mergedMistakes.some((m) => m.question === wq.question)) {
        mergedMistakes.unshift(wq);
      }
    });
    setMistakes(mergedMistakes);

    try {
      localStorage.setItem("cat_ai_history", JSON.stringify(updatedHistory));
      localStorage.setItem("cat_ai_mistakes", JSON.stringify(mergedMistakes));
    } catch {
      // Ignore storage errors
    }
  }

  function goToNextQuestion() {
    if (currentIndex === sessionQuestionCount - 1) {
      finalizeTest();
    } else {
      goToPracticeQuestion(Math.min(activeQuestions.length - 1, currentIndex + 1));
    }
  }

  function resetToDashboard() {
    setActiveNav("dashboard");
    setShowTest(false);
    setShowSetup(false);
    setShowChapters(false);
    setShowCalculator(false);
    setSubmitted(false);
    setIsFullMockMode(false);
    refreshBankStats();
  }

  function removeMistake(id: number | string) {
    const updated = mistakes.filter((m) => m.id !== id);
    setMistakes(updated);
    try {
      localStorage.setItem("cat_ai_mistakes", JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
  }

  const markedCount = markedForReview.length;
  const notVisitedCount = sessionQuestionCount - visitedQuestions.length;
  const notAnsweredVisitedCount = visitedQuestions.filter(
    (idx) =>
      activeQuestions[idx] &&
      !isQuestionAttempted(activeQuestions[idx], idx, answers, titaAnswers)
  ).length;

  return (
    <main className="catlab-shell min-h-screen bg-[#f5f7fb] text-slate-900">
      <div className="catlab-topbar sticky top-0 z-40 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur">
        <div className="catlab-topbar-inner mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span className="catlab-brand text-sm font-black tracking-wide text-slate-900">
            CAT <span className="text-blue-600">AI</span> LAB
          </span>
          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setActiveLab("home"); setShowModuleMenu(false); }}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm hover:border-indigo-200 hover:text-indigo-700"
            >
              Home
            </button>
            <button
              type="button"
              aria-label="Open all modules"
              aria-expanded={showModuleMenu}
              onClick={() => setShowModuleMenu((value) => !value)}
              className={`grid h-10 w-10 place-items-center rounded-xl border text-xl font-bold transition ${showModuleMenu ? "border-violet-300 bg-violet-100 text-violet-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              ⋯
            </button>
            {showModuleMenu && (
              <div className="absolute right-0 top-12 z-50 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
                <p className="px-3 pb-2 pt-1 text-[10px] font-extrabold uppercase tracking-[.18em] text-slate-400">CAT AI LAB modules</p>
                {([
                  ["home", "⌂", "Home"],
                  ["varc", "▤", "VARC Studio"],
                  ["quant", "∑", "Quant Lab (QA)"],
                  ["book-vault", "▱", "Book Vault (QA + LRDI)"],
                  ["physical-mock", "▣", "Physical Mock"],
                ] as const).map(([id, icon, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => { setActiveLab(id); setShowModuleMenu(false); }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${activeLab === id ? "bg-violet-100 text-violet-800" : "text-slate-700 hover:bg-slate-50"}`}
                  >
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-base">{icon}</span>
                    {label}
                  </button>
                ))}
                <button type="button" onClick={() => { setActiveLab("quant"); setActiveNav("performance"); setShowTest(false); setShowModuleMenu(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100">◷</span> My Performance
                </button>
                <button type="button" onClick={() => { setActiveLab("quant"); setActiveNav("mistakes"); setShowTest(false); setShowModuleMenu(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100">▦</span> Mistake Notebook
                </button>
                <button type="button" onClick={() => { setActiveLab("quant"); setShowSetup(true); setShowTest(false); setShowModuleMenu(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100">◎</span> Custom Mock
                </button>
                <div className="my-2 border-t border-slate-100" />
                <button type="button" onClick={() => { openVaultInspector(); setShowModuleMenu(false); }} className="w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50">
                  Inspect Saved Questions ({bankStats?.total ?? 0})
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

      {activeLab === "home" ? (
        <div className="catlab-home min-h-[calc(100vh-64px)]">
          <div className="catlab-home-inner mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
            <section className="catlab-home-hero relative overflow-hidden rounded-[28px] border border-violet-100 bg-gradient-to-r from-[#f2efff] via-[#faf9ff] to-[#f5f7fc] px-6 py-8 shadow-sm sm:px-9 sm:py-10">
              <div className="pointer-events-none absolute -right-8 -top-12 h-64 w-64 rounded-full bg-violet-200/35 blur-3xl" />
              <div className="relative max-w-3xl">
                <p className="text-xs font-extrabold uppercase tracking-[.2em] text-violet-700">Welcome to CAT AI LAB</p>
                <h1 className="mt-3 font-serif text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">A focused preparation space for CAT.</h1>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600 sm:text-base">Reading, practice, mock tests and a curated question bank — organised in one place.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button type="button" onClick={() => setActiveLab("varc")} className="rounded-xl bg-violet-800 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-violet-900/15 transition hover:bg-violet-900">Explore VARC <span className="ml-2">→</span></button>
                  <button type="button" onClick={() => setActiveLab("quant")} className="rounded-xl border border-violet-200 bg-white/80 px-5 py-3 text-sm font-bold text-slate-800 transition hover:border-violet-400 hover:bg-white">Open Quant Lab</button>
                </div>
              </div>
              <div className="pointer-events-none absolute bottom-0 right-8 hidden h-44 w-64 items-end justify-center md:flex">
                <div className="relative mb-5 w-48">
                  <div className="absolute -top-8 right-2 h-12 w-12 rounded-full bg-amber-100/80 blur-xl" />
                  <div className="relative mb-1 rounded-md border border-[#d6c8b4] bg-[#554637] px-4 py-2 text-center font-serif text-sm text-amber-50 shadow-md">CAT · THINK · SOLVE</div>
                  <div className="relative mb-1 ml-3 rounded-md border border-[#d6c8b4] bg-[#75624e] px-4 py-2 text-center font-serif text-sm text-amber-50 shadow-md">READING & REASONING</div>
                  <div className="relative ml-6 rounded-md border border-[#d6c8b4] bg-[#a18a6d] px-4 py-2 text-center font-serif text-sm text-white shadow-md">PRACTICE DAILY</div>
                </div>
              </div>
            </section>

            <div className="mb-5 mt-9 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[.18em] text-slate-400">Your workspace</p>
                <h2 className="mt-1 font-serif text-2xl font-bold text-slate-950">Preparation modules</h2>
              </div>
              <span className="rounded-full border border-violet-100 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-800">One place. Every CAT section.</span>
            </div>

            <div className="catlab-module-grid grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <button type="button" onClick={() => setActiveLab("varc")} className="catlab-module-card catlab-module-varc group relative min-h-44 overflow-hidden rounded-2xl border border-violet-200 bg-gradient-to-br from-[#f0eaff] to-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                <div className="flex items-start justify-between"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-violet-200/70 text-2xl text-violet-900">▤</span><span className="text-2xl text-violet-800 transition group-hover:translate-x-1">→</span></div>
                <h3 className="mt-5 text-lg font-extrabold text-slate-950">VARC Studio</h3><p className="mt-1 max-w-xs text-sm leading-6 text-slate-600">Long-form essays, RC practice and reading comprehension.</p>
                <span className="absolute -bottom-5 right-8 font-serif text-7xl text-violet-200/70">Aa</span>
              </button>
              <button type="button" onClick={() => setActiveLab("quant")} className="catlab-module-card catlab-module-quant group relative min-h-44 overflow-hidden rounded-2xl border border-blue-200 bg-gradient-to-br from-[#edf4ff] to-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                <div className="flex items-start justify-between"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-100 text-2xl text-blue-900">∑</span><span className="text-2xl text-blue-800 transition group-hover:translate-x-1">→</span></div>
                <h3 className="mt-5 text-lg font-extrabold text-slate-950">Quant Lab (QA)</h3><p className="mt-1 max-w-xs text-sm leading-6 text-slate-600">Topic-wise practice, concept vault and question sets.</p>
                <span className="absolute -bottom-7 right-8 font-serif text-7xl text-blue-200/70">∫</span>
              </button>
              <button type="button" onClick={() => setActiveLab("book-vault")} className="catlab-module-card catlab-module-vault group relative min-h-44 overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-[#fff5e8] to-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                <div className="flex items-start justify-between"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-2xl text-amber-900">▱</span><span className="text-2xl text-amber-800 transition group-hover:translate-x-1">→</span></div>
                <h3 className="mt-5 text-lg font-extrabold text-slate-950">Book Vault (QA + LRDI)</h3><p className="mt-1 max-w-xs text-sm leading-6 text-slate-600">Curated questions from top mocks and books.</p>
                <span className="absolute -bottom-6 right-6 font-serif text-7xl text-amber-200/70">▤</span>
              </button>
              <button type="button" onClick={() => setActiveLab("physical-mock")} className="catlab-module-card group min-h-36 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-1 hover:border-violet-200 hover:shadow-lg">
                <div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-xl text-slate-800">▣</span><span className="text-xl text-slate-500 transition group-hover:translate-x-1">→</span></div><h3 className="mt-4 font-bold text-slate-950">Physical Mock</h3><p className="mt-1 text-sm leading-6 text-slate-600">Full-length and sectional mocks with analysis.</p>
              </button>
              <button type="button" onClick={() => { setActiveLab("quant"); setActiveNav("mistakes"); }} className="catlab-module-card group min-h-36 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-1 hover:border-violet-200 hover:shadow-lg">
                <div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-violet-50 text-xl text-violet-800">▦</span><span className="text-xl text-slate-500 transition group-hover:translate-x-1">→</span></div><h3 className="mt-4 font-bold text-slate-950">Question Bank & Mistakes</h3><p className="mt-1 text-sm leading-6 text-slate-600">Review saved questions and revisit weak areas.</p>
              </button>
              <button type="button" onClick={() => { setActiveLab("quant"); setShowSetup(true); }} className="catlab-module-card group min-h-36 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-1 hover:border-violet-200 hover:shadow-lg">
                <div className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-xl text-slate-800">◎</span><span className="text-xl text-slate-500 transition group-hover:translate-x-1">→</span></div><h3 className="mt-4 font-bold text-slate-950">Custom Mock</h3><p className="mt-1 text-sm leading-6 text-slate-600">Create a practice test from selected topics and difficulty.</p>
              </button>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/80 px-5 py-4 text-sm text-slate-600 shadow-sm">
              <span><strong className="text-slate-900">Verified Question Vault</strong> · {bankStats?.total ?? 0} questions available</span>
              <button type="button" onClick={openVaultInspector} className="font-bold text-violet-800 hover:underline">Inspect saved questions →</button>
            </div>
          </div>
        </div>
      ) : activeLab === "varc" ? (
        <VarcStudio />
      ) : activeLab === "book-vault" ? (
        <BookVaultPanel />
      ) : activeLab === "physical-mock" ? (
        <PhysicalMockPanel />
      ) : (
        <div className="flex min-h-screen">
          {/* Sidebar */}
          <aside className="hidden w-64 shrink-0 flex-col bg-[#101a32] p-6 text-white md:flex">
            <div className="mb-12">
              <div className="text-2xl font-black tracking-wide">
                CAT <span className="text-blue-400">AI</span> LAB
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Your personal CAT preparation lab
              </p>
            </div>

            <p className="mb-4 text-xs font-bold uppercase tracking-widest text-slate-500">
              Workspace
            </p>

            <nav className="space-y-2">
              <button
                type="button"
                onClick={resetToDashboard}
                className={`w-full rounded-xl px-4 py-3 text-left font-semibold transition ${
                  activeNav === "dashboard" && !showTest
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                Dashboard
              </button>
              <button
                type="button"
                onClick={() => {
                  resetToDashboard();
                  setTimeout(() => {
                    document.getElementById("quant")?.scrollIntoView({ behavior: "smooth" });
                  }, 50);
                }}
                className="w-full rounded-xl px-4 py-3 text-left text-slate-300 transition hover:bg-slate-800"
              >
                Quant Practice
              </button>
              <button
                type="button"
                onClick={startFullCatMock}
                disabled={isGenerating}
                className="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3 text-left font-bold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                22Q CAT QA Mock
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTest(false);
                  setActiveNav("performance");
                }}
                className={`w-full rounded-xl px-4 py-3 text-left font-semibold transition ${
                  activeNav === "performance"
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                My Performance
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTest(false);
                  setActiveNav("mistakes");
                }}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left font-semibold transition ${
                  activeNav === "mistakes"
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <span>Mistake Notebook</span>
                {mistakes.length > 0 && (
                  <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs font-bold text-white">
                    {mistakes.length}
                  </span>
                )}
              </button>
            </nav>

            <div className="mt-auto rounded-2xl border border-slate-700 bg-slate-800/60 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-300">
                  Verified Vault
                </p>
                <span className="rounded-full bg-green-500/20 px-2 py-0.5 text-xs font-bold text-green-300">
                  {bankStats.total} Qs
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-slate-400">
                Auto-harvesting balanced questions across all 5 Quant sections in background.
              </p>
            </div>
          </aside>

          {/* Main Content */}
          <section className="min-w-0 flex-1 p-5 md:p-10">
            {/* Mobile Top Nav */}
            <div className="mb-6 flex gap-2 overflow-x-auto md:hidden">
              <button
                type="button"
                onClick={resetToDashboard}
                className={`rounded-xl px-4 py-2 text-sm font-bold ${
                  activeNav === "dashboard" ? "bg-blue-600 text-white" : "bg-white text-slate-700"
                }`}
              >
                Dashboard
              </button>
              <button
                type="button"
                onClick={startFullCatMock}
                disabled={isGenerating}
                className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950"
              >
                22Q Mock
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTest(false);
                  setActiveNav("performance");
                }}
                className={`rounded-xl px-4 py-2 text-sm font-bold ${
                  activeNav === "performance" ? "bg-blue-600 text-white" : "bg-white text-slate-700"
                }`}
              >
                Performance ({history.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTest(false);
                  setActiveNav("mistakes");
                }}
                className={`rounded-xl px-4 py-2 text-sm font-bold ${
                  activeNav === "mistakes" ? "bg-blue-600 text-white" : "bg-white text-slate-700"
                }`}
              >
                Mistakes ({mistakes.length})
              </button>
            </div>

            {/* VIEW 1: DASHBOARD */}
            {!showTest && activeNav === "dashboard" && (
              <>
                <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-500">
                      YOUR WORKSPACE
                    </p>
                    <h1 className="mt-1 text-3xl font-black tracking-tight">
                      Dashboard
                    </h1>
                    <p className="mt-2 text-sm text-slate-500">
                      Welcome to your personal CAT preparation lab.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            isHarvestingNow
                              ? "animate-ping bg-amber-500"
                              : autoHarvest
                                ? "bg-green-500"
                                : "bg-slate-400"
                          }`}
                        />
                        <span className="text-xs font-extrabold text-slate-800">
                          Vault: {bankStats.total} Verified Qs
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{harvestLog}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAutoHarvest((prev) => !prev)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        autoHarvest
                          ? "bg-green-100 text-green-800 hover:bg-green-200"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {autoHarvest ? "Auto-Harvest: ON" : "Auto-Harvest: OFF"}
                    </button>
                  </div>
                </header>

                <div className="mb-8 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="mr-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                    Saved Vault Pool:
                  </span>
                  {[
                    "Arithmetic",
                    "Algebra",
                    "Geometry",
                    "Number System",
                    "Modern Mathematics",
                  ].map((sec) => (
                    <span
                      key={sec}
                      className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700"
                    >
                      {sec}:{" "}
                      <span className="text-blue-600">
                        {bankStats.counts[sec] ?? 0}
                      </span>
                    </span>
                  ))}
                </div>

                <div className="mb-10 overflow-hidden rounded-3xl bg-gradient-to-r from-[#172b55] to-[#2856a5] p-7 text-white shadow-lg md:p-10">
                  <p className="text-sm font-semibold tracking-widest text-blue-200">
                    OFFICIAL CAT QA SECTION SIMULATOR
                  </p>
                  <h2 className="mt-3 max-w-2xl text-3xl font-black leading-tight md:text-4xl">
                    Train smarter. Think faster. Crack 99+ Percentile.
                  </h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100">
                    {bankStats.total >= 22
                      ? "Your Verified Vault has 22+ questions ready — start a full 22-question, 40-minute CAT mock instantly with zero wait!"
                      : "Background harvester is filling your Verified Vault across all 5 sections. Start a mock anytime!"}
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={startFullCatMock}
                      disabled={isGenerating}
                      className="rounded-xl bg-amber-400 px-6 py-3.5 font-black text-slate-950 shadow-md transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isGenerating && isFullMockMode
                        ? "Building 22-Question CAT Mock..."
                        : bankStats.total >= 22
                          ? "Instant Full CAT QA Mock (22 Qs · 40m)"
                          : "Start Full CAT QA Mock (22 Qs · 40m)"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById("quant")?.scrollIntoView({
                          behavior: "smooth",
                        })
                      }
                      className="rounded-xl bg-white/15 px-6 py-3.5 font-bold text-white backdrop-blur transition hover:bg-white/25"
                    >
                      Topic-Wise Practice →
                    </button>
                  </div>
                </div>

                <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {[
                    {
                      label: "Latest Predicted %ile",
                      value: history[0]?.predictedPercentile || "Take 1st Mock",
                      icon: "📈",
                    },
                    { label: "Tests Completed", value: String(history.length), icon: "🎯" },
                    { label: "Saved Mistakes", value: String(mistakes.length), icon: "📊" },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-slate-500">{stat.label}</p>
                        <span className="text-xl">{stat.icon}</span>
                      </div>
                      <p className="mt-3 text-2xl font-black">{stat.value}</p>
                    </div>
                  ))}
                </div>

                <div id="quant" className="scroll-mt-8">
                  <div className="mb-5">
                    <p className="text-xs font-bold uppercase tracking-widest text-blue-600">
                      LEARNING MODULES
                    </p>
                    <h2 className="mt-2 text-2xl font-black">
                      Quantitative Aptitude
                    </h2>
                    <p className="mt-2 text-sm text-slate-500">
                      Choose a section to begin your practice.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {categories.map((category) => (
                      <button
                        key={category.name}
                        type="button"
                        onClick={() => handleCategorySelect(category.name)}
                        className={`rounded-2xl border p-5 text-left transition hover:-translate-y-1 hover:shadow-md ${
                          selected === category.name
                            ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start gap-4">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-2xl">
                            {category.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold">{category.name}</div>
                            <p className="mt-2 text-sm leading-5 text-slate-500">
                              {category.topics}
                            </p>
                          </div>
                          <span className="ml-auto text-lg text-blue-600">→</span>
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        SELECTED MODULE
                      </p>
                      <p className="mt-1 text-lg font-bold">{selected}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (selected === "Full Quant") {
                          setSelectedPractice("Full Quant");
                          setShowSetup(true);
                        } else {
                          setShowChapters(true);
                          setShowSetup(false);
                        }
                      }}
                      className="rounded-xl bg-blue-600 px-6 py-3 font-bold text-white transition hover:bg-blue-700"
                    >
                      Start Practice →
                    </button>
                  </div>
                </div>

                {showChapters && !showSetup && selected !== "Full Quant" && (
                  <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
                    <button
                      type="button"
                      onClick={() => setShowChapters(false)}
                      className="mb-5 text-sm font-semibold text-blue-600"
                    >
                      ← Back to Modules
                    </button>

                    <h2 className="text-2xl font-black">{selected} Chapters</h2>
                    <p className="mb-6 mt-2 text-sm text-slate-500">
                      Select a chapter or practise the full section.
                    </p>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPractice(`Full ${selected}`);
                            setShowSetup(true);
                          }}
                          className="w-full rounded-2xl border-2 border-blue-300 bg-blue-50 p-5 text-left transition hover:border-blue-500 hover:shadow-md"
                        >
                          <p className="text-lg font-black text-blue-900">
                            Full {selected} Practice
                          </p>
                          <p className="mt-2 text-sm text-slate-600">
                            Practise mixed MCQ + TITA questions from {selected}.
                          </p>
                        </button>
                      </div>

                      {(chaptersByCategory[selected] || []).map((chapter, index) => (
                        <button
                          key={chapter}
                          type="button"
                          onClick={() => {
                            setSelectedPractice(chapter);
                            setShowSetup(true);
                          }}
                          className="flex items-center justify-between rounded-xl border border-slate-200 p-4 text-left font-semibold transition hover:border-blue-500 hover:bg-blue-50"
                        >
                          <div>
                            <span className="mr-3 text-blue-600">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            {chapter}
                          </div>
                          <span className="text-xs font-medium text-blue-600">
                            Practice →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showSetup && (
                  <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
                    <button
                      type="button"
                      onClick={() => {
                        setShowSetup(false);
                        if (selected !== "Full Quant") setShowChapters(true);
                      }}
                      className="mb-6 text-sm font-semibold text-blue-600"
                    >
                      ← Back
                    </button>

                    <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                      Practice Configuration
                    </p>
                    <h2 className="mt-2 text-2xl font-black">
                      {selectedPractice}
                    </h2>

                    <div className="mt-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
                      <div>
                        <label className="mb-2 block text-sm font-semibold">
                          Number of Questions
                        </label>
                        <select
                          value={questionCount}
                          onChange={(e) => setQuestionCount(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white p-3"
                        >
                          <option value="5">5 Questions</option>
                          <option value="10">10 Questions</option>
                          <option value="15">15 Questions</option>
                          <option value="22">22 Questions (Full CAT QA Section · 40m)</option>
                          <option value="custom">Custom</option>
                        </select>
                        {questionCount === "custom" && (
                          <input
                            type="number"
                            min="1"
                            max="50"
                            value={customQuestionCount}
                            onChange={(e) => setCustomQuestionCount(e.target.value)}
                            placeholder="Enter number of questions (1-50)"
                            className="mt-3 w-full rounded-xl border border-slate-300 bg-white p-3"
                          />
                        )}
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-semibold">
                          Difficulty Level
                        </label>
                        <select
                          value={difficulty}
                          onChange={(e) => setDifficulty(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white p-3"
                        >
                          <option>CAT Level</option>
                          <option>CAT Hard</option>
                          <option>CAT Advanced</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-semibold">
                          Timer Mode
                        </label>
                        <select
                          value={timerMode}
                          onChange={(e) => setTimerMode(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white p-3"
                        >
                          <option>Timed Practice</option>
                          <option>Untimed Practice</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-2 block text-sm font-semibold">
                          Question Source
                        </label>
                        <select
                          value={useAI ? "ai" : "bank"}
                          onChange={(e) => setUseAI(e.target.value === "ai")}
                          className="w-full rounded-xl border border-slate-300 bg-white p-3"
                        >
                          <option value="ai">Verified Vault + AI Generator</option>
                          <option value="bank">Offline Sample Bank</option>
                        </select>
                      </div>
                    </div>

                    {generationError && (
                      <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        <p className="font-bold">Generation Error:</p>
                        <p className="mt-1 break-words">{generationError}</p>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={startTest}
                      disabled={isGenerating}
                      className="mt-8 w-full rounded-xl bg-blue-600 px-6 py-4 font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
                    >
                      {isGenerating
                        ? "Generating & verifying CAT questions..."
                        : "Start Test →"}
                    </button>
                  </div>
                )}

                <MockBookStudio
                  savedMocks={savedCustomMocks}
                  onMocksUpdated={setSavedCustomMocks}
                  onLaunchCustomMock={handleLaunchSavedCustomMock}
                  onBookQuestionsAdded={refreshBankStats}
                />

                <CustomMockManager
                  savedMocks={savedCustomMocks}
                  onMocksUpdated={setSavedCustomMocks}
                  onLaunchCustomMock={handleLaunchSavedCustomMock}
                />
              </>
            )}

            {/* VIEW 2: MY PERFORMANCE */}
            {!showTest && activeNav === "performance" && (
              <div>
                <header className="mb-8">
                  <p className="text-sm font-medium text-slate-500">ANALYTICS</p>
                  <h1 className="mt-1 text-3xl font-black">My Performance</h1>
                  <p className="mt-2 text-sm text-slate-500">
                    Track your CAT mock scores, accuracy, and predicted percentiles.
                  </p>
                </header>

                {history.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                    <p className="text-lg font-bold">No tests attempted yet</p>
                    <p className="mt-2 text-sm text-slate-500">
                      Complete a practice test or 22-question mock to see your percentile trend here.
                    </p>
                    <button
                      type="button"
                      onClick={resetToDashboard}
                      className="mt-6 rounded-xl bg-blue-600 px-6 py-3 font-bold text-white"
                    >
                      Go to Dashboard
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {history.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                      >
                        <div>
                          <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                            {item.date}
                          </span>
                          <h3 className="mt-1 text-lg font-bold">{item.practiceName}</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            Correct: {item.correct} · Incorrect: {item.incorrect} · Unattempted: {item.unattempted}
                            {item.avgTimePerQuestion !== undefined
                              ? ` · Avg Pace: ${formatTime(item.avgTimePerQuestion)}/Q`
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-6 text-right">
                          {item.predictedPercentile && (
                            <div>
                              <p className="text-xs text-slate-400">Est. Percentile</p>
                              <p className="text-xl font-black text-amber-600">
                                {item.predictedPercentile}
                              </p>
                            </div>
                          )}
                          <div>
                            <p className="text-xs text-slate-400">CAT Score</p>
                            <p className="text-xl font-black text-blue-700">
                              {item.score}/{item.maxScore}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-400">Accuracy</p>
                            <p className="text-xl font-black">{item.accuracy}%</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW 3: MISTAKE NOTEBOOK */}
            {!showTest && activeNav === "mistakes" && (
              <div>
                <header className="mb-8">
                  <p className="text-sm font-medium text-slate-500">REVISION</p>
                  <h1 className="mt-1 text-3xl font-black">Mistake Notebook</h1>
                  <p className="mt-2 text-sm text-slate-500">
                    Questions you answered incorrectly are automatically saved here for revision.
                  </p>
                </header>

                {mistakes.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
                    <p className="text-lg font-bold">Your Mistake Notebook is empty</p>
                    <p className="mt-2 text-sm text-slate-500">
                      Any question you get wrong during practice will show up here with its solution.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {mistakes.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                              {m.category} · {m.topic}
                            </span>
                            {m.questionType === "TITA" && (
                              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                                TITA
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeMistake(m.id)}
                            className="text-xs font-semibold text-slate-400 hover:text-red-600"
                          >
                            Mark Revised
                          </button>
                        </div>
                        <p className="mt-4 font-semibold leading-relaxed">{m.question}</p>
                        <p className="mt-3 text-sm font-bold text-green-700">
                          Correct Answer:{" "}
                          {m.questionType === "TITA"
                            ? m.titaAnswer
                            : `${String.fromCharCode(65 + m.answer)}. ${m.options[m.answer]}`}
                        </p>
                        <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                          {m.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW 4: ACTIVE CAT EXAM SCREEN */}
            {showTest && !submitted && currentQuestion && (
              <div className="mx-auto mt-2 max-w-6xl">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {isFullMockMode
                          ? "OFFICIAL 40-MIN CAT QA SECTIONAL MOCK"
                          : `CAT AI LAB · ${difficulty}`}
                      </p>
                      <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-bold text-green-800">
                        {questionSource}
                      </span>
                    </div>
                    <h2 className="mt-1 text-xl font-black md:text-2xl">
                      {isFullMockMode
                        ? `Quantitative Aptitude (${sessionQuestionCount} Questions · 40 Mins)`
                        : selectedPractice}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowCalculator((prev) => !prev)}
                      className={`rounded-xl border px-4 py-3 text-sm font-bold transition ${
                        showCalculator
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                      }`}
                    >
                      {showCalculator ? "Hide Calculator" : "CAT Calculator"}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyAllQuestions}
                      className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedAllQuestions ? "Copied All + Key!" : "Copy All + Key"}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadMockPdf}
                      className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
                    >
                      Download PDF (Key)
                    </button>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-center">
                      <p className="text-[11px] font-semibold uppercase text-slate-400">
                        This Question
                      </p>
                      <p
                        className={`text-lg font-black ${
                          (questionTimes[currentIndex] || 0) > 180
                            ? "text-red-600"
                            : "text-slate-800"
                        }`}
                      >
                        {formatTime(questionTimes[currentIndex] || 0)}
                      </p>
                    </div>

                    <div
                      className={`rounded-xl px-5 py-2.5 text-center ${
                        secondsLeft <= 300 && timerMode === "Timed Practice"
                          ? "bg-red-100 text-red-700"
                          : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      <p className="text-[11px] font-semibold uppercase opacity-80">
                        {timerMode === "Timed Practice" ? "Time Left" : "Total Time"}
                      </p>
                      <p className="text-xl font-black">
                        {formatTime(
                          timerMode === "Timed Practice" ? secondsLeft : elapsedSeconds
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Two-Column CAT Layout */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                  {/* Left 2 Columns */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2 md:p-8">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
                      <div className="flex items-center gap-2.5">
                        <p className="font-bold">
                          Question {currentIndex + 1} of {sessionQuestionCount}
                        </p>
                        <span
                          className={`rounded-md px-2.5 py-0.5 text-xs font-extrabold ${
                            currentQuestion.questionType === "TITA"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-blue-100 text-blue-800"
                          }`}
                        >
                          {currentQuestion.questionType === "TITA"
                            ? "TITA (Non-MCQ)"
                            : "MCQ"}
                        </span>
                      </div>

                      <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                        {currentQuestion.questionType === "TITA"
                          ? "Marks: +3 / 0 (No Negative)"
                          : "Marks: +3 / −1"}
                      </span>
                    </div>

                    <div className="mt-6">
                      <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                        {currentQuestion.category} · {currentQuestion.topic}
                      </p>
                      <h3 className="mt-4 text-lg font-semibold leading-relaxed md:text-xl">
                        {currentQuestion.question}
                      </h3>

                      {currentQuestion.questionType === "TITA" ? (
                        <div className="mt-7 max-w-sm rounded-2xl border border-slate-200 bg-slate-50 p-5">
                          <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                            Type Your Answer
                          </label>
                          <input
                            type="text"
                            value={titaAnswers[currentIndex] ?? ""}
                            disabled={revealed.includes(currentIndex)}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (/^-?\d*\.?\d*$/.test(val)) {
                                setTitaAnswers((prev) => ({
                                  ...prev,
                                  [currentIndex]: val,
                                }));
                              }
                            }}
                            placeholder="Enter integer answer..."
                            className="w-full rounded-xl border-2 border-blue-300 bg-white px-4 py-3 font-mono text-xl font-black text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                          />

                          {!revealed.includes(currentIndex) && (
                            <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-base font-bold">
                              {["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", "."].map(
                                (key) => (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => appendTitaChar(key)}
                                    className="rounded-lg border border-slate-200 bg-white py-2.5 text-slate-800 shadow-sm hover:bg-blue-50"
                                  >
                                    {key}
                                  </button>
                                )
                              )}
                              <button
                                type="button"
                                onClick={backspaceTita}
                                className="col-span-2 rounded-lg bg-amber-100 py-2 text-xs font-bold text-amber-900 hover:bg-amber-200"
                              >
                                ← Backspace
                              </button>
                              <button
                                type="button"
                                onClick={clearResponse}
                                className="rounded-lg bg-red-100 py-2 text-xs font-bold text-red-700 hover:bg-red-200"
                              >
                                Clear
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="mt-7 space-y-3">
                          {currentQuestion.options.map((option, index) => {
                            const isCorrect = index === currentQuestion.answer;
                            const isSelected = answers[currentIndex] === index;
                            const isRevealed = revealed.includes(currentIndex);

                            return (
                              <label
                                key={`${currentIndex}-${index}`}
                                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition ${
                                  isRevealed && isCorrect
                                    ? "border-green-500 bg-green-50"
                                    : isRevealed && isSelected
                                      ? "border-red-400 bg-red-50"
                                      : isSelected
                                        ? "border-blue-500 bg-blue-50"
                                        : "border-slate-200 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`answer-${currentIndex}`}
                                  checked={isSelected}
                                  disabled={isRevealed}
                                  onChange={() =>
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [currentIndex]: index,
                                    }))
                                  }
                                />
                                <span className="font-semibold">
                                  {String.fromCharCode(65 + index)}. {option}
                                </span>
                                {isRevealed && isCorrect && (
                                  <span className="ml-auto text-sm font-bold text-green-700">
                                    Correct (+3)
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {submitted && (
                        <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-5">
                          {(() => {
                            const right = isQuestionCorrect(
                              currentQuestion,
                              currentIndex,
                              answers,
                              titaAnswers
                            );
                            const isTita = currentQuestion.questionType === "TITA";
                            return (
                              <>
                                <p
                                  className={`font-bold ${
                                    right ? "text-green-700" : "text-red-700"
                                  }`}
                                >
                                  {right
                                    ? "Correct Answer! (+3 Marks)"
                                    : isTita
                                      ? `Incorrect Answer (0 Marks — No Negative in TITA). Correct Answer: ${currentQuestion.titaAnswer}`
                                      : "Incorrect Answer (−1 Mark)"}
                                </p>
                                <p className="mt-2 text-sm leading-6 text-slate-700">
                                  {currentQuestion.explanation}
                                </p>
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>

                    <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={currentIndex === 0}
                          onClick={() => goToPracticeQuestion(Math.max(0, currentIndex - 1))}
                          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
                        >
                          ← Previous
                        </button>

                        <button
                          type="button"
                          onClick={toggleMarkForReview}
                          className="rounded-xl border border-purple-300 bg-purple-50 px-4 py-2.5 text-sm font-bold text-purple-800 hover:bg-purple-100"
                        >
                          {markedForReview.includes(currentIndex)
                            ? "Unmark Review"
                            : "Mark for Review & Next"}
                        </button>

                        {isQuestionAttempted(
                          currentQuestion,
                          currentIndex,
                          answers,
                          titaAnswers
                        ) &&
                          !revealed.includes(currentIndex) && (
                            <button
                              type="button"
                              onClick={clearResponse}
                              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              Clear Response
                            </button>
                          )}
                      </div>

                      {isFullMockMode ? (
                        <button
                          type="button"
                          onClick={goToNextQuestion}
                          className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
                        >
                          {currentIndex === sessionQuestionCount - 1
                            ? "Save & Submit Mock"
                            : "Save & Next →"}
                        </button>
                      ) : !revealed.includes(currentIndex) ? (
                        <button
                          type="button"
                          onClick={submitAnswer}
                          className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
                        >
                          Check Answer
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={goToNextQuestion}
                          className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
                        >
                          {currentIndex === sessionQuestionCount - 1
                            ? "Finish Test"
                            : "Save & Next →"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Official CAT Question Palette */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div>
                      <p className="border-b pb-3 text-sm font-black uppercase tracking-wider text-slate-700">
                        Question Palette
                      </p>

                      <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs font-semibold text-slate-600">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-green-600 font-bold text-white">
                            {attempted}
                          </span>
                          <span>Answered</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-red-500 font-bold text-white">
                            {notAnsweredVisitedCount}
                          </span>
                          <span>Not Answered</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-purple-600 font-bold text-white">
                            {markedCount}
                          </span>
                          <span>Marked</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-200 font-bold text-slate-700">
                            {notVisitedCount}
                          </span>
                          <span>Not Visited</span>
                        </div>
                      </div>

                      <div className="mt-6 border-t pt-4">
                        <p className="mb-3 text-xs font-bold uppercase text-slate-400">
                          Choose a Question
                        </p>
                        <div className="grid grid-cols-5 gap-2">
                          {activeQuestions.map((q, index) => {
                            const isCurrent = currentIndex === index;
                            const isAnswered = isQuestionAttempted(
                              q,
                              index,
                              answers,
                              titaAnswers
                            );
                            const isMarked = markedForReview.includes(index);
                            const isVisited = visitedQuestions.includes(index);

                            let paletteStyle = "bg-slate-100 text-slate-600 rounded-lg";
                            if (isMarked && isAnswered) {
                              paletteStyle =
                                "bg-purple-600 text-white rounded-full ring-2 ring-green-400";
                            } else if (isMarked) {
                              paletteStyle = "bg-purple-600 text-white rounded-full";
                            } else if (isAnswered) {
                              paletteStyle = "bg-green-600 text-white rounded-lg";
                            } else if (isVisited) {
                              paletteStyle = "bg-red-500 text-white rounded-lg";
                            }

                            return (
                              <button
                                key={index}
                                type="button"
                                onClick={() => goToPracticeQuestion(index)}
                                className={`h-10 w-10 text-sm font-bold transition ${paletteStyle} ${
                                  isCurrent ? "ring-2 ring-blue-600 ring-offset-2" : ""
                                }`}
                              >
                                {index + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => finalizeTest()}
                      className="mt-8 w-full rounded-xl bg-red-600 py-3.5 text-sm font-bold text-white transition hover:bg-red-700"
                    >
                      Submit Section &amp; Finish
                    </button>
                  </div>
                </div>
              </div>
            )}

            {showCalculator && (
              <CatCalculator onClose={() => setShowCalculator(false)} />
            )}

            {/* VIEW 5: CAT PERCENTILE PREDICTOR + TOPIC WEAK-AREA REPORT */}
            {showTest && submitted && (
              <div className="mx-auto mt-4 max-w-5xl space-y-6">
                <div className="rounded-3xl bg-gradient-to-r from-[#101a32] to-[#1e3a8a] p-8 text-white shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-blue-300">
                        CAT QA PERCENTILE PREDICTOR
                      </p>
                      <h2 className="mt-2 text-4xl font-black text-amber-300 md:text-5xl">
                        {percentileInsight.percentile}
                      </h2>
                      <p className="mt-2 text-base font-bold text-white">
                        {percentileInsight.band}
                      </p>
                      <p className="mt-1 text-xs text-blue-200">
                        {percentileInsight.cutoffStatus}
                      </p>
                    </div>

                    <div className="rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur">
                      <p className="text-xs uppercase tracking-wider text-blue-200">
                        Equivalent CAT QA Scaled Score
                      </p>
                      <p className="mt-1 text-3xl font-black">
                        {percentileInsight.scaled66} / 66
                      </p>
                      <p className="mt-2 text-xs font-semibold text-amber-300">
                        {percentileInsight.nextMilestone}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
                  <h3 className="text-xl font-black">Your CAT Scorecard</h3>
                  <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {[
                      { label: "Raw Score (+3/−1/0)", value: `${catScore}/${maxScore}` },
                      { label: "Correct / Wrong", value: `${correctCount} / ${incorrectCount}` },
                      { label: "Accuracy", value: `${accuracy}%` },
                      {
                        label: "Total Time",
                        value: formatTime(
                          timerMode === "Timed Practice"
                            ? totalDurationSeconds - secondsLeft
                            : elapsedSeconds
                        ),
                      },
                    ].map((item) => (
                      <div key={item.label} className="rounded-xl bg-slate-50 p-4 text-center">
                        <p className="text-xs text-slate-500">{item.label}</p>
                        <p className="mt-2 text-2xl font-black">{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
                  <h3 className="text-xl font-black">Topic-Wise Weak Area &amp; Speed Report</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Identifies your high-scoring chapters vs. topics draining accuracy or time.
                  </p>

                  <div className="mt-5 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b text-xs uppercase text-slate-400">
                          <th className="py-3 pr-4">Topic</th>
                          <th className="py-3 px-3">Attempted</th>
                          <th className="py-3 px-3">Correct</th>
                          <th className="py-3 px-3">Accuracy</th>
                          <th className="py-3 px-3">Avg Pace</th>
                          <th className="py-3 pl-3">Diagnosis</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {topicBreakdown.map((t) => (
                          <tr key={t.topic}>
                            <td className="py-3.5 pr-4 font-bold text-slate-800">{t.topic}</td>
                            <td className="py-3.5 px-3">
                              {t.attempted}/{t.total}
                            </td>
                            <td className="py-3.5 px-3 font-semibold text-green-700">
                              {t.correct}
                            </td>
                            <td className="py-3.5 px-3 font-bold">{t.accuracy}%</td>
                            <td className="py-3.5 px-3 font-mono text-xs">
                              {formatTime(t.avgSeconds)}
                            </td>
                            <td className="py-3.5 pl-3">
                              <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${
                                  t.status === "Strong"
                                    ? "bg-green-100 text-green-800"
                                    : t.status === "Needs Speed"
                                      ? "bg-amber-100 text-amber-800"
                                      : t.status === "Weak Area"
                                        ? "bg-red-100 text-red-700"
                                        : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xl font-black">
                        Question-by-Question Audit &amp; Solutions
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Ideal CAT target: under 02:00 per question.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAllSolutions((prev) => !prev)}
                      className="rounded-xl bg-blue-50 px-4 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                    >
                      {showAllSolutions ? "Hide Step-by-Step Solutions" : "Show All Step-by-Step Solutions"}
                    </button>
                  </div>

                  <div className="mt-5 space-y-3">
                    {activeQuestions.map((q, idx) => {
                      const isUnattempted = !isQuestionAttempted(
                        q,
                        idx,
                        answers,
                        titaAnswers
                      );
                      const isRight =
                        !isUnattempted &&
                        isQuestionCorrect(q, idx, answers, titaAnswers);
                      const spent = questionTimes[idx] || 0;
                      const isTita = q.questionType === "TITA";

                      return (
                        <div
                          key={q.id}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <span className="font-black text-slate-800">Q{idx + 1}</span>
                              <span className="text-xs font-semibold text-slate-500">
                                {q.topic}
                              </span>
                              {isTita && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  TITA
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-4">
                              <span
                                className={`font-mono text-xs font-bold ${
                                  spent > 180 ? "text-red-600" : "text-slate-600"
                                }`}
                              >
                                {formatTime(spent)}
                              </span>
                              <span
                                className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                                  isUnattempted
                                    ? "bg-slate-200 text-slate-700"
                                    : isRight
                                      ? "bg-green-100 text-green-800"
                                      : "bg-red-100 text-red-700"
                                }`}
                              >
                                {isUnattempted
                                  ? "Skipped (0)"
                                  : isRight
                                    ? "Correct (+3)"
                                    : isTita
                                      ? "Wrong TITA (0)"
                                      : "Wrong (−1)"}
                              </span>
                            </div>
                          </div>

                          {showAllSolutions && (
                            <div className="mt-4 border-t border-slate-200 pt-3">
                              <p className="font-semibold text-slate-800">{q.question}</p>
                              <p className="mt-2 text-xs font-bold text-green-700">
                                Correct Answer:{" "}
                                {isTita
                                  ? q.titaAnswer
                                  : `${String.fromCharCode(65 + q.answer)}. ${q.options[q.answer]}`}
                              </p>
                              <p className="mt-2 rounded-lg bg-white p-3 text-xs leading-5 text-slate-600">
                                {q.explanation}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Footer Navigation */}
                <div className="flex flex-wrap justify-center gap-4 pb-8">
                  <button
                    type="button"
                    onClick={resetToDashboard}
                    className="rounded-xl bg-blue-600 px-8 py-4 font-bold text-white hover:bg-blue-700"
                  >
                    Back to Dashboard
                  </button>
                  {incorrectCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowTest(false);
                        setActiveNav("mistakes");
                      }}
                      className="rounded-xl border border-slate-300 bg-white px-6 py-4 font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Review Mistakes in Notebook →
                    </button>
                  )}
                </div>
              </div>
            )}

            {!showTest && (
              <footer className="mt-12 border-t border-slate-200 pt-6 text-center text-xs text-slate-400">
                CAT AI LAB · Your preparation, your progress.
              </footer>
            )}
          </section>
        </div>
      )}

      {vaultInspectorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
          onClick={() => setVaultInspectorOpen(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
              <div>
                <h3 className="text-base font-bold text-white">Vault Inspector</h3>
                <p className="text-xs text-slate-400">
                  {loadingVaultList ? "Loading saved questions..." : `${vaultQuestionsList.length} questions stored`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openVaultInspector}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setVaultInspectorOpen(false)}
                  className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              {loadingVaultList ? (
                <p className="text-sm text-slate-400">Loading saved questions...</p>
              ) : (
                <VaultChapterViewer
                  questions={vaultQuestionsList}
                  onRefresh={openVaultInspector}
                  onClose={() => setVaultInspectorOpen(false)}
                />
              )}
            </div>
          </div>
        </div>
      )}

      <footer className="mx-auto max-w-6xl px-4 pb-6 pt-2 text-right text-xs text-slate-400">
        Built by Aakash
      </footer>
    </main>
  );
}