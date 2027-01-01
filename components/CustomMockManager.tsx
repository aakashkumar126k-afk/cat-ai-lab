"use client";

import React, { useState } from "react";
import type { CustomMockQuestion, SavedCustomMock } from "@/app/api/custom-mocks/route";

type CustomMockManagerProps = {
  savedMocks: SavedCustomMock[];
  onMocksUpdated: (mocks: SavedCustomMock[]) => void;
  onLaunchCustomMock: (mock: SavedCustomMock) => void;
};

export default function CustomMockManager({
  savedMocks,
  onMocksUpdated,
  onLaunchCustomMock,
}: CustomMockManagerProps) {
  const nextDefaultName = `Mock ${savedMocks.length + 1}`;
  const [mockName, setMockName] = useState(nextDefaultName);
  const [durationMinutes, setDurationMinutes] = useState(40);
  const [draftSection, setDraftSection] = useState("Arithmetic");
  const [draftTopic, setDraftTopic] = useState("Arithmetic");
  const [draftType, setDraftType] = useState<"MCQ" | "TITA">("MCQ");
  const [draftQuestion, setDraftQuestion] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctOption, setCorrectOption] = useState<number>(0);
  const [titaAnswer, setTitaAnswer] = useState("");
  const [explanation, setExplanation] = useState("");
  const [draftQuestions, setDraftQuestions] = useState<CustomMockQuestion[]>([]);
  const [bulkJson, setBulkJson] = useState("");
  const [plainTextInput, setPlainTextInput] = useState("");
  const [showTextUpload, setShowTextUpload] = useState(true);
  const [showBulkBox, setShowBulkBox] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function addQuestionToDraft(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const qText = draftQuestion.trim();
    if (!qText) {
      setErrorMessage("Pehle question ka text likho.");
      return;
    }

    if (draftType === "MCQ") {
      const a = optA.trim();
      const b = optB.trim();
      const c = optC.trim();
      const d = optD.trim();
      if (!a || !b || !c || !d) {
        setErrorMessage("MCQ ke liye Option A, B, C aur D chaaron bharna zaroori hai.");
        return;
      }
      const newQ: CustomMockQuestion = {
        id: `q_${Date.now()}_${draftQuestions.length + 1}`,
        section: draftSection,
        topic: draftTopic.trim() || draftSection,
        questionType: "MCQ",
        question: qText,
        options: [a, b, c, d],
        answer: correctOption,
        titaAnswer: "",
        explanation: explanation.trim() || "Custom uploaded question.",
      };
      setDraftQuestions((prev) => [...prev, newQ]);
      setDraftQuestion("");
      setOptA("");
      setOptB("");
      setOptC("");
      setOptD("");
      setExplanation("");
      setStatusMessage(`Question #${draftQuestions.length + 1} draft mein add ho gaya.`);
    } else {
      const tAns = titaAnswer.trim();
      if (!tAns) {
        setErrorMessage("TITA question ke liye exact answer likho.");
        return;
      }
      const newQ: CustomMockQuestion = {
        id: `q_${Date.now()}_${draftQuestions.length + 1}`,
        section: draftSection,
        topic: draftTopic.trim() || draftSection,
        questionType: "TITA",
        question: qText,
        options: ["A", "B", "C", "D"],
        answer: 0,
        titaAnswer: tAns,
        explanation: explanation.trim() || "Custom TITA question.",
      };
      setDraftQuestions((prev) => [...prev, newQ]);
      setDraftQuestion("");
      setTitaAnswer("");
      setExplanation("");
      setStatusMessage(`TITA Question #${draftQuestions.length + 1} draft mein add ho gaya.`);
    }
  }

  
  function handleParsePlainText() {
    setErrorMessage(null);
    setStatusMessage(null);
    const raw = plainTextInput.trim();
    if (!raw) {
      setErrorMessage("Pehle apna questions aur answers wala text paste karo.");
      return;
    }

    // Split by Q1. / Q1) / 1. / 1) at start of line
    const blocks = raw
      .split(/(?:^|\n)(?=\s*(?:Q\s*\d+\s*[.):-]|\d+\s*[.)]\s))/i)
      .map((b) => b.trim())
      .filter((b) => b.length > 5);

    const parsed: CustomMockQuestion[] = [];
    const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };

    blocks.forEach((block, idx) => {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return;

      let questionLines: string[] = [];
      let optAVal = "";
      let optBVal = "";
      let optCVal = "";
      let optDVal = "";
      let ansRaw = "";
      let expRaw = "";

      for (const line of lines) {
        const cleanedLine = line.replace(/^(?:Q\s*\d+\s*[.):-]|\d+\s*[.)])\s*/i, "");
        const mA = line.match(/^(?:\(?A\)|A\.)\s*(.+)$/i);
        const mB = line.match(/^(?:\(?B\)|B\.)\s*(.+)$/i);
        const mC = line.match(/^(?:\(?C\)|C\.)\s*(.+)$/i);
        const mD = line.match(/^(?:\(?D\)|D\.)\s*(.+)$/i);
        const mAns = line.match(/^(?:Answer|Ans|Correct\s*Answer|Key)\s*[:=-]\s*(.+)$/i);
        const mExp = line.match(/^(?:Explanation|Solution|Sol)\s*[:=-]\s*(.+)$/i);

        if (mAns) {
          ansRaw = mAns[1].trim();
        } else if (mExp) {
          expRaw = mExp[1].trim();
        } else if (mA && !optAVal) {
          optAVal = mA[1].trim();
        } else if (mB && !optBVal) {
          optBVal = mB[1].trim();
        } else if (mC && !optCVal) {
          optCVal = mC[1].trim();
        } else if (mD && !optDVal) {
          optDVal = mD[1].trim();
        } else if (!ansRaw && !expRaw && !optAVal) {
          questionLines.push(questionLines.length === 0 ? cleanedLine : line);
        } else if (expRaw) {
          expRaw += " " + line;
        }
      }

      const qText = questionLines.join(" ").trim();
      if (!qText) return;

      const hasMcqOptions = Boolean(optAVal && optBVal && optCVal && optDVal);
      const answerLetter = ansRaw.toUpperCase().match(/^([ABCD])\b/);
      if (hasMcqOptions) {
        // Never silently default an unrecognized/missing MCQ key to option A.
        if (!answerLetter) return;
        const ansIdx = letterMap[answerLetter[1]];
        parsed.push({
          id: `txt_${Date.now()}_${idx}`,
          section: draftSection,
          topic: draftTopic.trim() || draftSection,
          questionType: "MCQ",
          question: qText,
          options: [optAVal, optBVal, optCVal, optDVal],
          answer: ansIdx,
          titaAnswer: "",
          explanation: expRaw || "Uploaded from text.",
        });
      } else {
        // A letter key without four options is a malformed MCQ, not a TITA.
        // TITA must carry a non-empty typed answer.
        if (answerLetter || !ansRaw.trim()) return;
        parsed.push({
          id: `txt_${Date.now()}_${idx}`,
          section: draftSection,
          topic: draftTopic.trim() || draftSection,
          questionType: "TITA",
          question: qText,
          options: ["A", "B", "C", "D"],
          answer: 0,
          titaAnswer: ansRaw.trim(),
          explanation: expRaw || "Uploaded from text.",
        });
      }
    });

    if (parsed.length === 0) {
      setErrorMessage("Text se koi question detect nahi hua. Har question ko Q1., Q2. se start karo.");
      return;
    }

    setDraftQuestions((prev) => [...prev, ...parsed]);
    setPlainTextInput("");
    setStatusMessage(`${parsed.length} questions text se automatically add ho gaye! Ab upar "Save" button daba kar mock save kar lo.`);
  }

  function handleImportBulkJson() {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsed = JSON.parse(bulkJson);
      const arr = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(arr) || arr.length === 0) {
        setErrorMessage("JSON mein questions ki valid array honi chahiye.");
        return;
      }

      let invalidCount = 0;
      const converted: CustomMockQuestion[] = arr
        .map((q: any, i: number): CustomMockQuestion | null => {
          const text = String(q?.question || "").trim();
          const rawType = String(q?.questionType || "MCQ").toUpperCase();
          if (!text || (rawType !== "MCQ" && rawType !== "TITA")) {
            invalidCount += 1;
            return null;
          }

          const qType = rawType as "MCQ" | "TITA";
          const rawOpts = Array.isArray(q?.options)
            ? q.options
            : [q?.options?.A, q?.options?.B, q?.options?.C, q?.options?.D];
          const opts = [0, 1, 2, 3].map((index) => String(rawOpts?.[index] ?? "").trim());
          const answerMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
          const rawAnswer = q?.answer;
          const answer = typeof rawAnswer === "number" && Number.isInteger(rawAnswer)
            ? rawAnswer
            : typeof rawAnswer === "string"
              ? answerMap[rawAnswer.trim().toUpperCase()]
              : typeof q?.correctAnswer === "string"
                ? answerMap[q.correctAnswer.trim().toUpperCase()]
                : undefined;
          const titaAnswer = String(q?.titaAnswer ?? "").trim();

          if (qType === "MCQ" && (opts.some((option) => !option) || answer === undefined || answer < 0 || answer > 3)) {
            invalidCount += 1;
            return null;
          }
          if (qType === "TITA" && !titaAnswer) {
            invalidCount += 1;
            return null;
          }

          return {
            id: `bulk_${Date.now()}_${i}`,
            section: String(q?.section || draftSection),
            topic: String(q?.topic || q?.section || draftSection),
            questionType: qType,
            question: text,
            options: qType === "MCQ" ? opts as [string, string, string, string] : ["A", "B", "C", "D"],
            answer: qType === "MCQ" ? answer! : 0,
            titaAnswer: qType === "TITA" ? titaAnswer : "",
            explanation: String(q?.explanation || "Imported question.").trim(),
          };
        })
        .filter((x: CustomMockQuestion | null): x is CustomMockQuestion => x !== null);

      if (invalidCount > 0 || converted.length !== arr.length) {
        setErrorMessage(`${invalidCount || arr.length - converted.length} invalid question(s) found. MCQs need four non-empty options and a valid A–D answer; TITAs need a typed answer. Nothing was imported.`);
        return;
      }
      if (converted.length === 0) {
        setErrorMessage("Koi valid question nahi mila JSON mein.");
        return;
      }

      setDraftQuestions((prev) => [...prev, ...converted]);
      setBulkJson("");
      setShowBulkBox(false);
      setStatusMessage(`${converted.length} questions draft mein import ho gaye.`);
    } catch {
      setErrorMessage("JSON format galat hai—kripya valid JSON paste karein.");
    }
  }

  async function handleSaveMock() {
    setErrorMessage(null);
    setStatusMessage(null);

    if (draftQuestions.length === 0) {
      setErrorMessage("Mock save karne se pehle kam se kam 1 question add karo.");
      return;
    }

    const finalName = mockName.trim() || `Mock ${savedMocks.length + 1}`;
    setSaving(true);

    try {
      const res = await fetch("/api/custom-mocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: finalName,
          durationMinutes,
          questions: draftQuestions,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Mock save nahi ho paya.");
      }

      const list: SavedCustomMock[] = Array.isArray(data.mocks) ? data.mocks : [];
      onMocksUpdated(list);
      try {
        localStorage.setItem("cat_ai_custom_mocks", JSON.stringify(list));
      } catch {
        // Ignore storage errors
      }

      setStatusMessage(
        `"${finalName}" (${draftQuestions.length} Qs) permanently save ho gaya! Jab chahein tab use karein.`
      );
      setDraftQuestions([]);
      setMockName(`Mock ${list.length + 1}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Save error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMock(id: string) {
    try {
      const res = await fetch("/api/custom-mocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      if (res.ok) {
        const data = await res.json();
        const list: SavedCustomMock[] = Array.isArray(data.mocks) ? data.mocks : [];
        onMocksUpdated(list);
        try {
          localStorage.setItem("cat_ai_custom_mocks", JSON.stringify(list));
        } catch {
          // Ignore storage errors
        }
      }
    } catch {
      // Ignore network errors
    }
  }

  return (
    <div
      id="custom-mocks"
      className="mt-10 scroll-mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
            MY REUSABLE MOCK VAULT (MOCK 1, 2, 3...)
          </p>
          <h2 className="mt-1 text-2xl font-black text-slate-900">
            Khud Mock &amp; Questions Upload / Save Karein
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Apne questions aur options daal kar <strong>Mock 1, Mock 2, Mock 3</strong> mein save karo—ye delete nahi honge, jab man kare tab test do.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBulkBox((v) => !v)}
          className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          {showBulkBox ? "Hide Bulk JSON" : "Bulk JSON Paste"}
        </button>
      </div>

      {/* Saved Mocks List (Mock 1, Mock 2, Mock 3...) */}
      <div className="mt-6">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
          Saved Mocks ({savedMocks.length}) — Click Play Anytime
        </h3>

        {savedMocks.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
            Abhi koi custom mock save nahi hai. Neeche form se questions add karke <strong>{nextDefaultName}</strong> save karo.
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {savedMocks.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-black text-indigo-950">{m.name}</span>
                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-700">
                      {m.questions.length} Qs
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Duration: {m.durationMinutes} mins · Reusable
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLaunchCustomMock(m)}
                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-indigo-700"
                  >
                    Start {m.name} →
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMock(m.id)}
                    className="rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mock Name & Duration */}
      <div className="mt-7 grid grid-cols-1 gap-4 rounded-2xl bg-slate-50 p-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">
            Mock Name (e.g. Mock 1, Mock 2)
          </label>
          <input
            type="text"
            value={mockName}
            onChange={(e) => setMockName(e.target.value)}
            placeholder={nextDefaultName}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">
            Timer Duration (Minutes)
          </label>
          <input
            type="number"
            min={5}
            max={180}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 40)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900"
          />
        </div>
        <div className="flex items-end">
          <button
            type="button"
            onClick={handleSaveMock}
            disabled={saving || draftQuestions.length === 0}
            className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving
              ? "Saving Mock..."
              : `Save "${mockName.trim() || nextDefaultName}" (${draftQuestions.length} Qs)`}
          </button>
        </div>
      </div>

      
      <div className="mt-4 rounded-2xl border-2 border-indigo-200 bg-indigo-50/50 p-4">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
            Easy Text Upload (Questions + Options + Answer Paste Karo)
          </label>
          <button
            type="button"
            onClick={() => setShowTextUpload((v) => !v)}
            className="text-xs font-bold text-indigo-700"
          >
            {showTextUpload ? "Hide" : "Show"}
          </button>
        </div>
        {showTextUpload && (
          <div className="mt-2">
            <textarea
              rows={7}
              value={plainTextInput}
              onChange={(e) => setPlainTextInput(e.target.value)}
              placeholder={`Q1. A pipe fills a tank in 12 hrs and another in 18 hrs. Together?\nA) 6.4\nB) 7.2\nC) 8.0\nD) 9.0\nAnswer: B\nExplanation: 1/12 + 1/18 = 5/36 -> 7.2 hrs\n\nQ2. Remainder when 7^82 is divided by 100?\nAnswer: 49`}
              className="w-full rounded-xl border border-indigo-200 bg-white p-3 text-xs font-medium text-slate-800"
            />
            <button
              type="button"
              onClick={handleParsePlainText}
              className="mt-2 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
            >
              Auto-Read Questions & Add to Draft →
            </button>
          </div>
        )}
      </div>

      {showBulkBox && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <label className="mb-2 block text-xs font-bold text-slate-700">
            Paste JSON Array of Questions
          </label>
          <textarea
            rows={5}
            value={bulkJson}
            onChange={(e) => setBulkJson(e.target.value)}
            placeholder='[{"question":"...","questionType":"MCQ","options":["10","20","30","40"],"answer":1,"explanation":"..."}]'
            className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs"
          />
          <button
            type="button"
            onClick={handleImportBulkJson}
            className="mt-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-900"
          >
            Load JSON into Draft
          </button>
        </div>
      )}

      {/* Question + Options Builder Form */}
      <form
        onSubmit={addQuestionToDraft}
        className="mt-6 space-y-4 rounded-2xl border border-slate-200 p-5"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600">Section</label>
            <select
              value={draftSection}
              onChange={(e) => {
                setDraftSection(e.target.value);
                setDraftTopic(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm font-semibold"
            >
              <option value="Arithmetic">Arithmetic</option>
              <option value="Algebra">Algebra</option>
              <option value="Geometry">Geometry</option>
              <option value="Number System">Number System</option>
              <option value="Modern Mathematics">Modern Mathematics</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600">Topic / Chapter</label>
            <input
              type="text"
              value={draftTopic}
              onChange={(e) => setDraftTopic(e.target.value)}
              placeholder="e.g. Percentages, Quadratic Equations"
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600">Question Type</label>
            <select
              value={draftType}
              onChange={(e) => setDraftType(e.target.value === "TITA" ? "TITA" : "MCQ")}
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm font-semibold"
            >
              <option value="MCQ">MCQ (4 Options · +3 / -1)</option>
              <option value="TITA">TITA (Type Answer · +3 / 0)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">Question Text</label>
          <textarea
            rows={3}
            value={draftQuestion}
            onChange={(e) => setDraftQuestion(e.target.value)}
            placeholder="Yahan apna poora question likho ya paste karo..."
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm"
          />
        </div>

        {draftType === "MCQ" ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">Option A</label>
                <input
                  type="text"
                  value={optA}
                  onChange={(e) => setOptA(e.target.value)}
                  placeholder="Option A"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">Option B</label>
                <input
                  type="text"
                  value={optB}
                  onChange={(e) => setOptB(e.target.value)}
                  placeholder="Option B"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">Option C</label>
                <input
                  type="text"
                  value={optC}
                  onChange={(e) => setOptC(e.target.value)}
                  placeholder="Option C"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600">Option D</label>
                <input
                  type="text"
                  value={optD}
                  onChange={(e) => setOptD(e.target.value)}
                  placeholder="Option D"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600">Correct Option</label>
              <select
                value={correctOption}
                onChange={(e) => setCorrectOption(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm font-bold sm:w-48"
              >
                <option value={0}>Option A</option>
                <option value={1}>Option B</option>
                <option value={2}>Option C</option>
                <option value={3}>Option D</option>
              </select>
            </div>
          </>
        ) : (
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600">Exact TITA Answer</label>
            <input
              type="text"
              value={titaAnswer}
              onChange={(e) => setTitaAnswer(e.target.value)}
              placeholder="e.g. 42"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold sm:w-64"
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">
            Solution / Explanation (Optional)
          </label>
          <input
            type="text"
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Short solution ya notes..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700"
        >
          + Add Question to {mockName.trim() || nextDefaultName}
        </button>
      </form>

      {errorMessage && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {statusMessage}
        </div>
      )}

      {/* Current Draft Questions Preview */}
      {draftQuestions.length > 0 && (
        <div className="mt-6 space-y-2.5">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Draft Questions in &quot;{mockName.trim() || nextDefaultName}&quot; ({draftQuestions.length})
          </h4>
          {draftQuestions.map((dq, i) => (
            <div
              key={dq.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-800">
                  Q{i + 1} [{dq.questionType}]: {dq.question}
                </p>
                {dq.questionType === "MCQ" ? (
                  <p className="mt-1 text-slate-600">
                    A: {dq.options[0]} | B: {dq.options[1]} | C: {dq.options[2]} | D: {dq.options[3]} —{" "}
                    <strong className="text-emerald-700">
                      Ans: {String.fromCharCode(65 + dq.answer)}
                    </strong>
                  </p>
                ) : (
                  <p className="mt-1 font-bold text-emerald-700">TITA Ans: {dq.titaAnswer}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraftQuestions((prev) => prev.filter((_, idx) => idx !== i))
                }
                className="rounded-lg bg-red-100 px-2.5 py-1 font-bold text-red-700 hover:bg-red-200"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}