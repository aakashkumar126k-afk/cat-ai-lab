"use client";

import VarcStudio from "../components/VarcStudio";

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
    category: "Arithmetic",
    topic: "Mixtures & Replacement",
    questionType: "MCQ",
    question: "A vessel contains 18 L of 30% acid solution mixed with 12 L of 55% acid solution. Next, 6 L of this mixture is drawn off and replaced with 6 L of pure acid. What is the final percentage of acid in the mixture?",
    options: ["48%", "50%", "52%", "54%"],
    answer: 2,
    explanation: "Initial acid = 0.30*18 + 0.55*12 = 5.4 + 6.6 = 12 L in 30 L. Removing 6 L (one-fifth) leaves 12*(4/5) = 9.6 L acid; adding 6 L pure acid gives 15.6 L in 30 L, which is 52%.",
  },
  {
    id: 2,
    category: "Arithmetic",
    topic: "Time, Speed & Distance",
    questionType: "TITA",
    question: "Train X leaves station A toward B at 54 km/h at 7:00 AM, and Train Y leaves station B toward A at 72 km/h at 8:00 AM. If A and B are 432 km apart, how many hours after 7:00 AM do the two trains meet?",
    options: ["3", "4", "5", "6"],
    answer: 1,
    titaAnswer: "4",
    explanation: "By 8:00 AM (1 hour), Train X covers 54 km, leaving 432 - 54 = 378 km. Relative speed is 54 + 72 = 126 km/h, so they meet in 378/126 = 3 more hours, i.e., 4 hours after 7:00 AM.",
  },
  {
    id: 3,
    category: "Arithmetic",
    topic: "Percentages & Successive Change",
    questionType: "MCQ",
    question: "A salary is first raised by 25%, then reduced by x%, and finally raised by 20%. If the net overall increase over the original salary is 20%, what is the value of x?",
    options: ["15", "18", "20", "24"],
    answer: 2,
    explanation: "Net multiplier = 1.25 * (1 - x/100) * 1.20 = 1.5 * (1 - x/100) = 1.20. Solving gives 1 - x/100 = 0.8, so x = 20.",
  },
  {
    id: 4,
    category: "Arithmetic",
    topic: "Time & Work",
    questionType: "TITA",
    question: "A, B, and C can complete a job alone in 15, 20, and 30 days respectively. All three start together; A leaves after 4 days, and B leaves 2 days before completion. In how many total days is the work finished?",
    options: ["8", "9", "10", "12"],
    answer: 2,
    titaAnswer: "10",
    explanation: "Taking total work as 60 units, daily efficiencies are A = 4, B = 3, C = 2. In the first 4 days all three do 4*9 = 36 units, and in the last 2 days C alone does 2*2 = 4 units. The remaining 20 units are done by B and C together in 20/5 = 4 days, giving 4 + 4 + 2 = 10 days total.",
  },
  {
    id: 5,
    category: "Arithmetic",
    topic: "Profit, Loss & Discount",
    questionType: "MCQ",
    question: "A merchant marks an article 50% above its cost price and gives two successive discounts of 20% and 10%. If the net profit earned is Rs. 120, what is the cost price (in Rs.) of the article?",
    options: ["1200", "1500", "1600", "1800"],
    answer: 1,
    explanation: "Let CP = 100k, so MP = 150k. After a 20% discount (120k) and a 10% discount, SP = 108k. Profit = 8k = 120 => k = 15, so CP = 1500.",
  },
  {
    id: 6,
    category: "Arithmetic",
    topic: "Averages",
    questionType: "MCQ",
    question: "The average weight of 20 students in a group is 50 kg. Two students weighing 58 kg and 64 kg leave, and one new student joins, making the average weight of the remaining 19 students 49 kg. What is the weight (in kg) of the new student?",
    options: ["49", "53", "57", "61"],
    answer: 1,
    explanation: "Initial total weight = 20 * 50 = 1000 kg. After two students (total 122 kg) leave, weight is 878 kg. New total for 19 students = 19 * 49 = 931 kg, so the new student weighs 931 - 878 = 53 kg.",
  },
  {
    id: 7,
    category: "Arithmetic",
    topic: "Boats & Streams",
    questionType: "MCQ",
    question: "A boat travels 24 km upstream and 24 km downstream in 5 hours. On another day with the same stream speed, it travels 40 km upstream and 36 km downstream in 8 hours. What is the speed (in km/h) of the boat in still water?",
    options: ["8", "10", "12", "14"],
    answer: 1,
    explanation: "Let upstream speed be u and downstream speed be d. Then 24/u + 24/d = 5 and 40/u + 36/d = 8. Dividing the second by 2 gives 20/u + 18/d = 4; solving with the first yields u = 8 km/h and d = 12 km/h, so still-water speed = (8 + 12)/2 = 10 km/h.",
  },
  {
    id: 8,
    category: "Algebra",
    topic: "Quadratic Equations",
    questionType: "TITA",
    question: "If a and b are the roots of x^2 - 5x + 3 = 0, what is the value of (a^3 + b^3 - 15)?",
    options: ["55", "65", "75", "85"],
    answer: 1,
    titaAnswer: "65",
    explanation: "Here a + b = 5 and ab = 3. Using a^3 + b^3 = (a + b)^3 - 3ab(a + b), we get 125 - 3*3*5 = 80. Subtracting 15 gives 65.",
  },
  {
    id: 9,
    category: "Algebra",
    topic: "Progressions & Series",
    questionType: "MCQ",
    question: "In an arithmetic progression, the 4th term is 11 and the 10th term is 29. What is the sum of the first 12 terms of this progression?",
    options: ["198", "210", "222", "234"],
    answer: 2,
    explanation: "Subtracting a + 3d = 11 from a + 9d = 29 gives 6d = 18 => d = 3 and a = 2. Sum of first 12 terms = (12/2)*(2*2 + 11*3) = 6 * 37 = 222.",
  },
  {
    id: 10,
    category: "Algebra",
    topic: "Inequalities & Modulus",
    questionType: "MCQ",
    question: "How many integer values of x satisfy the inequality |2x - 5| < 9?",
    options: ["7", "8", "9", "10"],
    answer: 1,
    explanation: "|2x - 5| < 9 means -9 < 2x - 5 < 9 => -4 < 2x < 14 => -2 < x < 7. The integers in this range are -1, 0, 1, 2, 3, 4, 5, 6, which is 8 values.",
  },
  {
    id: 11,
    category: "Algebra",
    topic: "Logarithms",
    questionType: "TITA",
    question: "If log_2(x) + log_4(x) + log_8(x) = 11 for x > 0, find the value of x.",
    options: ["32", "64", "128", "256"],
    answer: 1,
    titaAnswer: "64",
    explanation: "Converting to base 2: log_2(x) + (1/2)log_2(x) + (1/3)log_2(x) = (11/6)log_2(x) = 11. Thus log_2(x) = 6, giving x = 2^6 = 64.",
  },
  {
    id: 12,
    category: "Algebra",
    topic: "Functions",
    questionType: "MCQ",
    question: "A function f satisfies f(2x + 1) = 4x^2 + 8x + 7 for all real x. What is the value of f(5)?",
    options: ["27", "33", "39", "45"],
    answer: 2,
    explanation: "Setting 2x + 1 = 5 gives x = 2. Substituting x = 2 into 4x^2 + 8x + 7 gives 4(4) + 8(2) + 7 = 16 + 16 + 7 = 39.",
  },
  {
    id: 13,
    category: "Number System",
    topic: "Remainders",
    questionType: "TITA",
    question: "What is the remainder when 3^40 is divided by 11?",
    options: ["1", "3", "4", "9"],
    answer: 0,
    titaAnswer: "1",
    explanation: "By Fermat's Little Theorem, since 11 is prime and gcd(3, 11) = 1, 3^10 leaves remainder 1 when divided by 11. Hence 3^40 = (3^10)^4 leaves remainder 1.",
  },
  {
    id: 14,
    category: "Number System",
    topic: "Factors & Divisibility",
    questionType: "MCQ",
    question: "How many distinct positive factors does the number 720 have?",
    options: ["24", "28", "30", "36"],
    answer: 2,
    explanation: "Prime factorization of 720 is 2^4 * 3^2 * 5^1. Total positive factors = (4 + 1)(2 + 1)(1 + 1) = 5 * 3 * 2 = 30.",
  },
  {
    id: 15,
    category: "Number System",
    topic: "LCM & HCF",
    questionType: "MCQ",
    question: "The LCM of two positive integers is 180 and their HCF is 6. If one of the numbers is 36, what is the other number?",
    options: ["24", "30", "36", "45"],
    answer: 1,
    explanation: "Using the property that LCM * HCF equals the product of the two numbers: 180 * 6 = 36 * other => other = 1080 / 36 = 30.",
  },
  {
    id: 16,
    category: "Number System",
    topic: "Unit Digit",
    questionType: "TITA",
    question: "What is the unit digit of (7^83 + 3^57)?",
    options: ["0", "2", "6", "8"],
    answer: 2,
    titaAnswer: "6",
    explanation: "Powers of 7 cycle every 4 terms (7, 9, 3, 1); 83 mod 4 = 3 gives unit digit 3. Powers of 3 cycle every 4 terms (3, 9, 7, 1); 57 mod 4 = 1 gives unit digit 3. Sum has unit digit 3 + 3 = 6.",
  },
  {
    id: 17,
    category: "Geometry",
    topic: "Triangles & Similarity",
    questionType: "MCQ",
    question: "In triangle ABC, line segment DE is parallel to BC with D on AB and E on AC. If AD : DB = 3 : 2 and the area of triangle ADE is 27 sq cm, what is the area (in sq cm) of quadrilateral DBCE?",
    options: ["36", "45", "48", "75"],
    answer: 2,
    explanation: "Since DE is parallel to BC, triangle ADE is similar to triangle ABC with side ratio AD/AB = 3/5. Area ratio is (3/5)^2 = 9/25, so Area(ABC) = 27 * (25/9) = 75 sq cm, and Area(DBCE) = 75 - 27 = 48 sq cm.",
  },
  {
    id: 18,
    category: "Geometry",
    topic: "Circles & Chords",
    questionType: "TITA",
    question: "In a circle of radius 13 cm, two parallel chords on opposite sides of the center have lengths 10 cm and 24 cm. What is the distance (in cm) between the two chords?",
    options: ["7", "12", "17", "19"],
    answer: 2,
    titaAnswer: "17",
    explanation: "Perpendicular distance from center to chord of length 10 cm is sqrt(13^2 - 5^2) = 12 cm, and to chord of length 24 cm is sqrt(13^2 - 12^2) = 5 cm. Since they lie on opposite sides of the center, distance between them = 12 + 5 = 17 cm.",
  },
  {
    id: 19,
    category: "Geometry",
    topic: "Mensuration 3D",
    questionType: "MCQ",
    question: "A solid metallic cone of base radius 6 cm and height 12 cm is melted and recast into solid spheres each of radius 3 cm. How many complete spheres can be formed?",
    options: ["2", "3", "4", "6"],
    answer: 2,
    explanation: "Volume of the cone = (1/3) * pi * 6^2 * 12 = 144*pi cubic cm. Volume of each sphere = (4/3) * pi * 3^3 = 36*pi cubic cm. Number of spheres = 144*pi / 36*pi = 4.",
  },
  {
    id: 20,
    category: "Geometry",
    topic: "Polygons",
    questionType: "TITA",
    question: "Each interior angle of a regular polygon measures 150 degrees. How many sides does the polygon have?",
    options: ["8", "10", "12", "15"],
    answer: 2,
    titaAnswer: "12",
    explanation: "Each exterior angle of the regular polygon is 180 - 150 = 30 degrees. Since the sum of exterior angles is always 360 degrees, the number of sides is 360 / 30 = 12.",
  },
  {
    id: 21,
    category: "Modern Mathematics",
    topic: "Permutations & Combinations",
    questionType: "MCQ",
    question: "In how many ways can a committee of 4 members be selected from 6 men and 5 women so that it includes at least 2 women?",
    options: ["165", "210", "215", "230"],
    answer: 2,
    explanation: "Valid combinations of (women, men) are (2, 2), (3, 1), and (4, 0): C(5,2)*C(6,2) + C(5,3)*C(6,1) + C(5,4)*C(6,0) = 10*15 + 10*6 + 5*1 = 150 + 60 + 5 = 215.",
  },
  {
    id: 22,
    category: "Modern Mathematics",
    topic: "Set Theory",
    questionType: "MCQ",
    question: "In a group of 120 students, 70 like Tea, 60 like Coffee, and 25 like neither. How many students like both Tea and Coffee?",
    options: ["25", "30", "35", "40"],
    answer: 2,
    explanation: "Students liking at least one drink = 120 - 25 = 95. Using n(T union C) = n(T) + n(C) - n(T intersection C), both = 70 + 60 - 95 = 35.",
  },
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
          onClick={onClose}
          className="rounded bg-red-500 px-2 py-0.5 text-xs font-bold text-white hover:bg-red-600"
        >
          ◉•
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
            onClick={() => setMemory(0)}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MC
          </button>
          <button
            onClick={() => {
              setDisplay(String(memory));
              setWaitingForOperand(true);
            }}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MR
          </button>
          <button
            onClick={() => setMemory(parseFloat(display) || 0)}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            MS
          </button>
          <button
            onClick={() => setMemory((m) => Number((m + (parseFloat(display) || 0)).toFixed(8)))}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            M+
          </button>
          <button
            onClick={() => setMemory((m) => Number((m - (parseFloat(display) || 0)).toFixed(8)))}
            className="rounded bg-slate-200 py-1.5 text-slate-700 hover:bg-slate-300"
          >
            M-
          </button>
        </div>

        <div className="mb-1.5 grid grid-cols-4 gap-1 text-xs font-bold">
          <button
            onClick={backspace}
            className="col-span-2 rounded bg-red-100 py-2 text-red-700 hover:bg-red-200"
          >
            ← Backspace
          </button>
          <button
            onClick={clearAll}
            className="rounded bg-red-500 py-2 text-white hover:bg-red-600"
          >
            C
          </button>
          <button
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
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            onClick={() => performOperation("/")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            Ã·
          </button>
          <button
            onClick={() => applyUnary("sqrt")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            âˆš
          </button>

          {["4", "5", "6"].map((d) => (
            <button
              key={d}
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            onClick={() => performOperation("*")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            Ã—
          </button>
          <button
            onClick={() => applyUnary("percent")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            %
          </button>

          {["1", "2", "3"].map((d) => (
            <button
              key={d}
              onClick={() => inputDigit(d)}
              className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
            >
              {d}
            </button>
          ))}
          <button
            onClick={() => performOperation("-")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            −
          </button>
          <button
            onClick={() => applyUnary("inv")}
            className="rounded bg-slate-200 py-2 text-xs text-slate-800 hover:bg-slate-300"
          >
            1/x
          </button>

          <button
            onClick={() => inputDigit("0")}
            className="col-span-2 rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
          >
            0
          </button>
          <button
            onClick={inputDecimal}
            className="rounded bg-white py-2 text-slate-900 shadow-sm hover:bg-blue-50"
          >
            .
          </button>
          <button
            onClick={() => performOperation("+")}
            className="rounded bg-blue-100 py-2 text-blue-800 hover:bg-blue-200"
          >
            +
          </button>
          <button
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

export default function Home() {
  const [activeLab, setActiveLab] = useState<"quant" | "varc">("quant");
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

  // Background Harvester State
  const [autoHarvest, setAutoHarvest] = useState(true);
  const [isHarvestingNow, setIsHarvestingNow] = useState(false);
  const [harvestLog, setHarvestLog] = useState<string>("Ready to harvest in background");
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
      const res = await fetch("/api/harvest?mode=stats");
      if (res.ok) {
        const data = await res.json();
        setBankStats({ total: data.total || 0, counts: data.counts || {} });
      }
    } catch {
      // Ignore network errors
    }
  }

  async function triggerSingleHarvest() {
    if (isHarvestingNow || isGenerating) return;
    setIsHarvestingNow(true);
    setHarvestLog("Harvesting 3 verified CAT questions...");
    try {
      const res = await fetch("/api/harvest", { method: "POST" });
      const data = await res.json();
      if (data.status === "harvested") {
        setBankStats({ total: data.total, counts: data.counts });
        setHarvestLog(
          `+${data.added} ${data.section} saved (${data.provider})`
        );
      } else if (data.status === "capped") {
        setBankStats({ total: data.total, counts: data.counts });
        setHarvestLog("Vault full (500+ questions ready!)");
        setAutoHarvest(false);
      } else {
        setHarvestLog("Providers busy — retrying quietly in 25s");
      }
    } catch {
      setHarvestLog("Waiting for next cycle...");
    } finally {
      setIsHarvestingNow(false);
    }
  }

  useEffect(() => {
    try {
      const savedHistory = localStorage.getItem("cat_ai_history");
      const savedMistakes = localStorage.getItem("cat_ai_mistakes");
      const savedAttempted = localStorage.getItem("cat_ai_attempted_ids");
      if (savedHistory) setHistory(JSON.parse(savedHistory));
      if (savedMistakes) setMistakes(JSON.parse(savedMistakes));
      if (savedAttempted) setAttemptedIds(JSON.parse(savedAttempted));
    } catch {
      // Ignore storage errors
    }
    refreshBankStats();
  }, []);

  // Quiet Background Harvester Loop (runs every 25 seconds while on Dashboard)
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
    if (showTest && !visitedQuestions.includes(currentIndex)) {
      setVisitedQuestions((prev) => [...prev, currentIndex]);
    }
  }, [currentIndex, showTest, visitedQuestions]);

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
      finalizeTest();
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

  function launchSession(
    questionsList: Question[],
    source: "Verified Vault (Instant)" | "AI Generated" | "Built-in Bank",
    fullMock: boolean = false
  ) {
    const duration = fullMock ? 2400 : questionsList.length * 120;

    // Record IDs so future sessions prefer fresh unseen questions
    const newIds = questionsList
      .map((q) => String(q.id))
      .filter((id) => id.startsWith("q_"));
    if (newIds.length > 0) {
      const mergedIds = Array.from(new Set([...attemptedIds, ...newIds]));
      setAttemptedIds(mergedIds);
      try {
        localStorage.setItem("cat_ai_attempted_ids", JSON.stringify(mergedIds));
      } catch {
        // Ignore storage errors
      }
    }

    setActiveQuestions(questionsList);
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
    const activeQs: Question[] = activeQuestions.length > 0 ? activeQuestions : questionBank.slice(0, sessionQuestionCount || 22);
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

  function formatApiQuestions(rawQuestions: any[], fallbackCat: string): Question[] {
    const letterToIndex: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
    return rawQuestions.map((q, idx) => ({
      id: q.id || Date.now() + idx,
      category: q.section || fallbackCat,
      topic: q.topic || fallbackCat,
      questionType: q.questionType === "TITA" ? "TITA" : "MCQ",
      question: q.question,
      options: [
        q.options?.A || "Option A",
        q.options?.B || "Option B",
        q.options?.C || "Option C",
        q.options?.D || "Option D",
      ],
      answer: letterToIndex[q.correctAnswer?.toUpperCase()] ?? 0,
      titaAnswer: q.titaAnswer || "",
      explanation: q.explanation || "No explanation provided.",
    }));
  }

  async function tryFetchFromVault(practice: string, count: number): Promise<Question[] | null> {
    try {
      const excludeParam = attemptedIds.slice(-200).join(",");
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

    // 1. Check Verified Vault FIRST for instant start (excluding attempted first, then allowing vault reuse)
    const vaultQuestions = await tryFetchFromVault("Full Quant", 22);
    if (vaultQuestions && vaultQuestions.length >= 22) {
      launchSession(vaultQuestions.slice(0, 22), "Verified Vault (Instant)", true);
      return;
    }

    // Check vault without excluding attemptedIds so checking rounds can still start mock fast
    try {
      const fallbackVaultRes = await fetch(
        `/api/harvest?mode=fetch&practice=${encodeURIComponent("Full Quant")}&count=22`
      );
      if (fallbackVaultRes.ok) {
        const fvData = await fallbackVaultRes.json();
        if (Array.isArray(fvData.questions) && fvData.questions.length >= 22) {
          launchSession(
            formatApiQuestions(fvData.questions.slice(0, 22), "Full Quant"),
            "Verified Vault (Instant)",
            true
          );
          return;
        }
      }
    } catch {
      // Ignore and continue to bounded AI fallback
    }

    // 2. Bounded Live AI fallback (45s timeout so it never hangs for minutes)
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

        if (combined.length === 0) {
          throw new Error("No verified questions returned for Full CAT Mock.");
        }

        setIsGenerating(false);
        launchSession(
          formatApiQuestions(combined, "Full Quant"),
          "AI Generated",
          true
        );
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

    let pool = shuffleArray(questionBank);
    while (pool.length < 22) {
      pool = [...pool, ...shuffleArray(questionBank)];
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

    // 1. Check Verified Vault FIRST for instant start
    if (useAI) {
      const vaultQs = await tryFetchFromVault(selectedPractice, requestedCount);
      if (vaultQs && vaultQs.length >= requestedCount) {
        launchSession(vaultQs.slice(0, requestedCount), "Verified Vault (Instant)", false);
        return;
      }

      // 2. Fallback to Live AI if Vault needs more questions for this chapter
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
        if (Array.isArray(data.questions) && data.questions.length > 0) {
          setIsGenerating(false);
          launchSession(
            formatApiQuestions(data.questions, selected),
            "AI Generated",
            false
          );
          return;
        }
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
      setCurrentIndex((prev) => prev + 1);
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

  function finalizeTest() {
    if (submitted) return;
    setSubmitted(true);
    setShowCalculator(false);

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
        ? "📊 Full CAT QA Sectional Mock (22 Qs · 40m)"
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
      setCurrentIndex((prev) => prev + 1);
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
    <main className="min-h-screen bg-[#f5f7fb] text-slate-900">

      <div className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <span className="text-sm font-black tracking-wide text-slate-900">
            CAT <span className="text-blue-600">AI</span> LAB
          </span>
          <div className="flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveLab("quant")}
              className={
                activeLab === "quant"
                  ? "rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-extrabold text-white"
                  : "rounded-lg px-4 py-1.5 text-xs font-extrabold text-slate-600"
              }
            >
              Quant Lab (QA)
            </button>
            <button
              type="button"
              onClick={() => setActiveLab("varc")}
              className={
                activeLab === "varc"
                  ? "rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-extrabold text-white"
                  : "rounded-lg px-4 py-1.5 text-xs font-extrabold text-slate-600"
              }
            >
              VARC Reading &amp; RC Studio
            </button>
          </div>
        </div>
      </div>
      {activeLab === "varc" ? (
        <VarcStudio />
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
              onClick={resetToDashboard}
              className={`w-full rounded-xl px-4 py-3 text-left font-semibold transition ${
                activeNav === "dashboard" && !showTest
                  ? "bg-blue-600 text-white"
                  : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              ○ &nbsp; Dashboard
            </button>
            <button
              onClick={() => {
                resetToDashboard();
                setTimeout(() => {
                  document.getElementById("quant")?.scrollIntoView({ behavior: "smooth" });
                }, 50);
              }}
              className="w-full rounded-xl px-4 py-3 text-left text-slate-300 transition hover:bg-slate-800"
            >
              ◉ &nbsp; Quant Practice
            </button>
            <button
              onClick={startFullCatMock}
              disabled={isGenerating}
              className="w-full rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-3 text-left font-bold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-50"
            >
              📊 &nbsp; 22Q CAT QA Mock
            </button>
            <button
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
              ◉ &nbsp; My Performance
            </button>
            <button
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
              <span>☆ &nbsp; Mistake Notebook</span>
              {mistakes.length > 0 && (
                <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs font-bold text-white">
                  {mistakes.length}
                </span>
              )}
            </button>
          </nav>

          {/* Verified Vault Mini Status in Sidebar */}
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
              onClick={resetToDashboard}
              className={`rounded-xl px-4 py-2 text-sm font-bold ${
                activeNav === "dashboard" ? "bg-blue-600 text-white" : "bg-white text-slate-700"
              }`}
            >
              Dashboard
            </button>
            <button
              onClick={startFullCatMock}
              disabled={isGenerating}
              className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950"
            >
              📊 22Q Mock
            </button>
            <button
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

                {/* Background Auto-Harvester Control Bar */}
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
                    onClick={() => setAutoHarvest((prev) => !prev)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      autoHarvest
                        ? "bg-green-100 text-green-800 hover:bg-green-200"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {autoHarvest ? "⚡ Auto-Harvest: ON" : "â¸ Auto-Harvest: OFF"}
                  </button>
                </div>
              </header>

              {/* Live Section-Wise Vault Breakdown Pill Bar */}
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

              {/* Hero Banner with 1-Click Full 22-Question CAT Mock */}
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
                    onClick={startFullCatMock}
                    disabled={isGenerating}
                    className="rounded-xl bg-amber-400 px-6 py-3.5 font-black text-slate-950 shadow-md transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isGenerating && isFullMockMode
                      ? "â³ Building 22-Question CAT Mock..."
                      : bankStats.total >= 22
                        ? "⚡ Instant Full CAT QA Mock (22 Qs · 40m)"
                        : "📊 Start Full CAT QA Mock (22 Qs · 40m)"}
                  </button>
                  <button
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

              {/* Chapters List */}
              {showChapters && !showSetup && selected !== "Full Quant" && (
                <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
                  <button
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
                        onClick={() => {
                          setSelectedPractice(`Full ${selected}`);
                          setShowSetup(true);
                        }}
                        className="w-full rounded-2xl border-2 border-blue-300 bg-blue-50 p-5 text-left transition hover:border-blue-500 hover:shadow-md"
                      >
                        <p className="text-lg font-black text-blue-900">
                          🎯 Full {selected} Practice
                        </p>
                        <p className="mt-2 text-sm text-slate-600">
                          Practise mixed MCQ + TITA questions from {selected}.
                        </p>
                      </button>
                    </div>

                    {(chaptersByCategory[selected] || []).map((chapter, index) => (
                      <button
                        key={chapter}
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

              {/* Practice Configuration */}
              {showSetup && (
                <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
                  <button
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
                        <option value="ai">⚡ Verified Vault + AI Generator</option>
                        <option value="bank">📊 Offline Sample Bank</option>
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
                    onClick={startTest}
                    disabled={isGenerating}
                    className="mt-8 w-full rounded-xl bg-blue-600 px-6 py-4 font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
                  >
                    {isGenerating
                      ? "◉ Generating & verifying CAT questions..."
                      : "Start Test →"}
                  </button>
                </div>
              )}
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
                          onClick={() => removeMistake(m.id)}
                          className="text-xs font-semibold text-slate-400 hover:text-red-600"
                        >
                          Mark Revised ◉“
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
              {/* Top Exam Bar */}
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

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowCalculator((prev) => !prev)}
                    className={`rounded-xl border px-4 py-3 text-sm font-bold transition ${
                      showCalculator
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    🧮 {showCalculator ? "Hide Calculator" : "CAT Calculator"}
                  </button>
<div className="flex flex-wrap items-center gap-2">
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
</div>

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

                    {/* Explanation only shows in Practice Mode */}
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

                  {/* Action Buttons */}
                  <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={currentIndex === 0}
                        onClick={() => setCurrentIndex((prev) => prev - 1)}
                        className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
                      >
                        ← Previous
                      </button>

                      <button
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
                            onClick={clearResponse}
                            className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            Clear Response
                          </button>
                        )}
                    </div>

                    {isFullMockMode ? (
                      <button
                        onClick={goToNextQuestion}
                        className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
                      >
                        {currentIndex === sessionQuestionCount - 1
                          ? "Save & Submit Mock"
                          : "Save & Next →"}
                      </button>
                    ) : !revealed.includes(currentIndex) ? (
                      <button
                        onClick={submitAnswer}
                        className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
                      >
                        Check Answer
                      </button>
                    ) : (
                      <button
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
                              onClick={() => setCurrentIndex(index)}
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
                    onClick={finalizeTest}
                    className="mt-8 w-full rounded-xl bg-red-600 py-3.5 text-sm font-bold text-white transition hover:bg-red-700"
                  >
                    Submit Section &amp; Finish
                  </button>
                </div>
              </div>

              {showCalculator && (
                <CatCalculator onClose={() => setShowCalculator(false)} />
              )}
            </div>
          )}

          {/* VIEW 5: CAT PERCENTILE PREDICTOR + TOPIC WEAK-AREA REPORT */}
          {showTest && submitted && (
            <div className="mx-auto mt-4 max-w-5xl space-y-6">
              {/* Percentile & Score Banner */}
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
                      🎯 {percentileInsight.nextMilestone}
                    </p>
                  </div>
                </div>
              </div>

              {/* Core Metrics Grid */}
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

              {/* Topic-Wise Weak Area Report */}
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

              {/* Question-by-Question Audit + Toggleable Solutions */}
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
                              â± {formatTime(spent)}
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
                  onClick={resetToDashboard}
                  className="rounded-xl bg-blue-600 px-8 py-4 font-bold text-white hover:bg-blue-700"
                >
                  Back to Dashboard
                </button>
                {incorrectCount > 0 && (
                  <button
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
          <footer className="mx-auto max-w-6xl px-4 pb-6 pt-2 text-right text-xs text-slate-400">
        Built by Aakash
      </footer>
    </main>
  );
}
