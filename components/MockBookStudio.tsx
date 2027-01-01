"use client";

import React, { useState } from "react";
import type { CustomMockQuestion, SavedCustomMock } from "@/app/api/custom-mocks/route";

export type MockStudioSection = "VARC" | "LRDI" | "QA";

type MockBookStudioProps = {
  savedMocks: SavedCustomMock[];
  onMocksUpdated: (mocks: SavedCustomMock[]) => void;
  onLaunchCustomMock: (mock: SavedCustomMock) => void;
  onBookQuestionsAdded?: () => void;
};

type ParsedItem = {
  id: string;
  section: MockStudioSection;
  topic: string;
  statement: string;
  questionType: "MCQ" | "TITA";
  question: string;
  options: [string, string, string, string];
  answer: number;
  titaAnswer: string;
  explanation: string;
};

const SECTION_TOPICS: Record<MockStudioSection, string[]> = {
  VARC: [
    "Reading Comprehension (RC)",
    "Para Jumbles",
    "Para Summary",
    "Odd One Out",
  ],
  LRDI: [
    "Arrangement & Seating",
    "Games & Tournaments",
    "Data Tables & Charts",
    "Quant-based DI/LR",
  ],
  QA: [
    "Arithmetic",
    "Algebra",
    "Geometry",
    "Number System",
    "Modern Mathematics",
  ],
};

function parseTextIntoItems(
  rawText: string,
  section: MockStudioSection,
  topic: string,
  sharedStatement: string,
  defaultType: "MCQ" | "TITA"
): { items: ParsedItem[]; rejected: number } {
  const cleaned = rawText.trim();
  if (!cleaned) return { items: [], rejected: 0 };

  let extractedPassage = sharedStatement.trim();
  let workingText = cleaned;

  const tagMatch = workingText.match(/\[PASSAGE\]([\s\S]*?)\[\/PASSAGE\]/i);
  if (tagMatch) {
    if (!extractedPassage) extractedPassage = tagMatch[1].trim();
    workingText = workingText.replace(tagMatch[0], "").trim();
  }

  const blocks = workingText
    .split(/(?:^|\n)(?=\s*(?:Q\s*\d+\s*[.):-]?|\d+\s*[.)])\s)/i)
    .map((b) => b.trim())
    .filter((b) => b.length > 4);

  const items: ParsedItem[] = [];
  let rejected = 0;
  const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };

  blocks.forEach((block, idx) => {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const qLines: string[] = [];
    let optA = "";
    let optB = "";
    let optC = "";
    let optD = "";
    let ansRaw = "";
    let expRaw = "";
    let explicitType: "MCQ" | "TITA" | null = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const mAns = line.match(/^(?:Answer|Ans|Correct\s*Answer|Key)\s*[:=-]\s*(.+)$/i);
      const mExp = line.match(/^(?:Explanation|Solution|Sol)\s*[:=-]\s*(.+)$/i);
      const mType = line.match(/^(?:Type|Format)\s*[:=-]\s*(TITA|MCQ)$/i);
      const mA = line.match(/^(?:\(?A\)?|A\.)\s*(.+)$/i);
      const mB = line.match(/^(?:\(?B\)?|B\.)\s*(.+)$/i);
      const mC = line.match(/^(?:\(?C\)?|C\.)\s*(.+)$/i);
      const mD = line.match(/^(?:\(?D\)?|D\.)\s*(.+)$/i);

      if (mType) {
        explicitType = mType[1].toUpperCase() as "MCQ" | "TITA";
      } else if (mAns) {
        ansRaw = mAns[1].trim();
      } else if (mExp) {
        expRaw = mExp[1].trim();
      } else if (mA && !optA) {
        optA = mA[1].trim();
      } else if (mB && !optB) {
        optB = mB[1].trim();
      } else if (mC && !optC) {
        optC = mC[1].trim();
      } else if (mD && !optD) {
        optD = mD[1].trim();
      } else if (!ansRaw && !expRaw && !optA && !optB && !optC && !optD) {
        const stripped =
          i === 0
            ? line.replace(/^(?:Q\s*\d+\s*[.):-]?|\d+\s*[.)])\s*/i, "").trim()
            : line;
        if (stripped) qLines.push(stripped);
      } else if (expRaw) {
        expRaw += " " + line;
      }
    }

    const qText = qLines.join(" ").trim();
    if (!qText) return;

    const hasAllFourOpts = Boolean(optA && optB && optC && optD);
    const inferredType: "MCQ" | "TITA" = hasAllFourOpts ? "MCQ" : defaultType;
    const finalType: "MCQ" | "TITA" = explicitType ?? inferredType;
    const letterMatch = ansRaw.toUpperCase().match(/^([ABCD])\b/);

    // Reject malformed imports rather than converting incomplete MCQs into
    // TITA questions or silently assigning missing MCQ keys to option A.
    if (finalType === "MCQ" && (!hasAllFourOpts || !letterMatch)) { rejected += 1; return; }
    if (finalType === "TITA" && (!ansRaw.trim() || hasAllFourOpts)) { rejected += 1; return; }
    const ansIndex = letterMatch ? letterMap[letterMatch[1]] : 0;

    items.push({
      id: `ms_${Date.now()}_${idx}`,
      section,
      topic,
      statement: extractedPassage,
      questionType: finalType,
      question: qText,
      options: finalType === "MCQ"
        ? [optA, optB, optC, optD]
        : ["A", "B", "C", "D"],
      answer: ansIndex,
      titaAnswer: finalType === "TITA" ? ansRaw.trim() : "",
      explanation: expRaw || "Added via Mock & Book Studio.",
    });
  });

  return { items, rejected };
}

export default function MockBookStudio({
  savedMocks,
  onMocksUpdated,
  onLaunchCustomMock,
  onBookQuestionsAdded,
}: MockBookStudioProps) {
  const [studioMode, setStudioMode] = useState<"generate-mock" | "book-practice">(
    "generate-mock"
  );

  const [mockType, setMockType] = useState<"full" | "sectional">("full");
  const [sectionalChoice, setSectionalChoice] = useState<MockStudioSection>("VARC");
  const [activeEditSection, setActiveEditSection] = useState<MockStudioSection>("VARC");
  const [mockTitle, setMockTitle] = useState(`Mock ${savedMocks.length + 1}`);
  const [durationPerSection, setDurationPerSection] = useState(40);

  const [sectionQuestions, setSectionQuestions] = useState<
    Record<MockStudioSection, ParsedItem[]>
  >({
    VARC: [],
    LRDI: [],
    QA: [],
  });

  const [mockTopic, setMockTopic] = useState(SECTION_TOPICS.VARC[0]);
  const [statementInput, setStatementInput] = useState("");
  const [qTypeInput, setQTypeInput] = useState<"MCQ" | "TITA">("MCQ");
  const [pasteInput, setPasteInput] = useState("");
  const [singleQ, setSingleQ] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctAns, setCorrectAns] = useState<number>(0);
  const [titaAns, setTitaAns] = useState("");
  const [expInput, setExpInput] = useState("");

  const [bookSection, setBookSection] = useState<MockStudioSection>("QA");
  const [bookChapter, setBookChapter] = useState("Arithmetic");
  const [bookPassage, setBookPassage] = useState("");
  const [bookBulkText, setBookBulkText] = useState("");
  const [bookDefaultType, setBookDefaultType] = useState<"MCQ" | "TITA">("MCQ");

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingMock, setSavingMock] = useState(false);
  const [savingBook, setSavingBook] = useState(false);

  const effectiveSection: MockStudioSection =
    mockType === "sectional" ? sectionalChoice : activeEditSection;

  function handleSelectMockType(nextType: "full" | "sectional") {
    setMockType(nextType);
    if (nextType === "sectional") {
      setActiveEditSection(sectionalChoice);
      setMockTopic(SECTION_TOPICS[sectionalChoice][0]);
    }
  }

  function handleSelectSectionalDropdown(sec: MockStudioSection) {
    setSectionalChoice(sec);
    setActiveEditSection(sec);
    setMockTopic(SECTION_TOPICS[sec][0]);
  }

  function handleSwitchEditTab(sec: MockStudioSection) {
    setActiveEditSection(sec);
    setMockTopic(SECTION_TOPICS[sec][0]);
  }

  function appendToSection(sec: MockStudioSection, newItems: ParsedItem[]) {
    setSectionQuestions((prev) => ({
      ...prev,
      [sec]: [...prev[sec], ...newItems],
    }));
  }

  function handleParseMockText() {
    setErrorMsg(null);
    setFeedback(null);
    const result = parseTextIntoItems(
      pasteInput,
      effectiveSection,
      mockTopic,
      statementInput,
      qTypeInput
    );
    const parsed = result.items;
    if (parsed.length === 0) {
      setErrorMsg(
        "Koi question parse nahi hua. Har question ko Q1. ya 1. se shuru karo."
      );
      return;
    }
    appendToSection(effectiveSection, parsed);
    setPasteInput("");
    setFeedback(
      `${parsed.length} questions ${effectiveSection} section mein add ho gaye!${result.rejected ? ` ${result.rejected} invalid question(s) skip hue—options, answer aur type check karo.` : ""}`
    );
  }

  function handleAddSingleQuestion(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    if (!singleQ.trim()) {
      setErrorMsg("Question statement/text likho.");
      return;
    }

    if (qTypeInput === "MCQ") {
      if (!optA.trim() || !optB.trim() || !optC.trim() || !optD.trim()) {
        setErrorMsg("MCQ ke liye A, B, C, D chaaron options likho.");
        return;
      }
      const item: ParsedItem = {
        id: `q_${Date.now()}`,
        section: effectiveSection,
        topic: mockTopic,
        statement: statementInput.trim(),
        questionType: "MCQ",
        question: singleQ.trim(),
        options: [optA.trim(), optB.trim(), optC.trim(), optD.trim()],
        answer: correctAns,
        titaAnswer: "",
        explanation: expInput.trim() || "Added manually.",
      };
      appendToSection(effectiveSection, [item]);
      setSingleQ("");
      setOptA("");
      setOptB("");
      setOptC("");
      setOptD("");
      setExpInput("");
      setFeedback(`1 MCQ ${effectiveSection} mein add ho gaya.`);
    } else {
      if (!titaAns.trim()) {
        setErrorMsg("TITA answer likho.");
        return;
      }
      const item: ParsedItem = {
        id: `tita_${Date.now()}`,
        section: effectiveSection,
        topic: mockTopic,
        statement: statementInput.trim(),
        questionType: "TITA",
        question: singleQ.trim(),
        options: ["A", "B", "C", "D"],
        answer: 0,
        titaAnswer: titaAns.trim(),
        explanation: expInput.trim() || "Added manually (TITA).",
      };
      appendToSection(effectiveSection, [item]);
      setSingleQ("");
      setTitaAns("");
      setExpInput("");
      setFeedback(`1 TITA question ${effectiveSection} mein add ho gaya.`);
    }
  }

  function collectAllMockQuestions(): CustomMockQuestion[] {
    const orderedSections: MockStudioSection[] =
      mockType === "sectional" ? [sectionalChoice] : ["VARC", "LRDI", "QA"];

    const combined: CustomMockQuestion[] = [];
    for (const sec of orderedSections) {
      for (const item of sectionQuestions[sec]) {
        const fullPrompt = item.statement
          ? `[${item.section} · ${item.topic}]\nPassage / Set:\n${item.statement}\n\nQuestion:\n${item.question}`
          : `[${item.section} · ${item.topic}]\n${item.question}`;

        combined.push({
          id: item.id,
          section: item.section,
          topic: item.topic,
          questionType: item.questionType,
          question: fullPrompt,
          options: item.options,
          answer: item.answer,
          titaAnswer: item.titaAnswer,
          explanation: item.explanation,
        });
      }
    }
    return combined;
  }

  async function handleSaveAsMock() {
    setErrorMsg(null);
    setFeedback(null);

    const allQs = collectAllMockQuestions();
    if (allQs.length === 0) {
      setErrorMsg("Mock save karne se pehle kam se kam 1 question add karo.");
      return;
    }

    const finalName =
      mockTitle.trim() ||
      (mockType === "sectional"
        ? `${sectionalChoice} Sectional Mock ${savedMocks.length + 1}`
        : `Full Mock ${savedMocks.length + 1}`);

    const totalMinutes =
      mockType === "sectional"
        ? durationPerSection
        : durationPerSection * 3;

    setSavingMock(true);
    try {
      const res = await fetch("/api/custom-mocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: finalName,
          durationMinutes: totalMinutes,
          questions: allQs,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");

      const updatedList: SavedCustomMock[] = Array.isArray(data.mocks)
        ? data.mocks
        : [];
      onMocksUpdated(updatedList);
      try {
        localStorage.setItem("cat_ai_custom_mocks", JSON.stringify(updatedList));
      } catch {
        // Ignore storage errors
      }

      setFeedback(
        `"${finalName}" (${allQs.length} questions) Mock Portal mein save ho gaya! Upar/neeche Saved Mocks se Start Mock dabakar kabhi bhi test shuru karo.`
      );
      setSectionQuestions({ VARC: [], LRDI: [], QA: [] });
      setStatementInput("");
      setMockTitle(`Mock ${updatedList.length + 1}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error saving mock");
    } finally {
      setSavingMock(false);
    }
  }

  function handleSaveAsPdf() {
    const allQs = collectAllMockQuestions();
    if (allQs.length === 0) {
      setErrorMsg("PDF banane se pehle kam se kam 1 question add karo.");
      return;
    }

    const title = mockTitle.trim() || `Mock ${savedMocks.length + 1}`;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      setErrorMsg("Pop-up blocked hai—browser mein pop-up allow karke PDF save karo.");
      return;
    }

    const htmlRows = allQs
      .map((q, idx) => {
        const optsHtml =
          q.questionType === "MCQ"
            ? `<ul>
                <li>A) ${escapeHtml(q.options[0])}</li>
                <li>B) ${escapeHtml(q.options[1])}</li>
                <li>C) ${escapeHtml(q.options[2])}</li>
                <li>D) ${escapeHtml(q.options[3])}</li>
               </ul>
               <p><strong>Answer:</strong> ${String.fromCharCode(65 + q.answer)}</p>`
            : `<p><strong>TITA Answer:</strong> ${escapeHtml(q.titaAnswer || "—")}</p>`;

        return `<div style="margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid #ddd;">
          <p><strong>Q${idx + 1}.</strong> ${escapeHtml(q.question).replace(/\n/g, "<br/>")}</p>
          ${optsHtml}
          <p style="color:#444;"><em>Explanation:</em> ${escapeHtml(q.explanation)}</p>
        </div>`;
      })
      .join("");

    win.document.write(`<!doctype html>
      <html>
        <head><title>${escapeHtml(title)}</title></head>
        <body style="font-family:Arial,sans-serif;padding:24px;color:#111;">
          <h1>${escapeHtml(title)} (${allQs.length} Questions)</h1>
          ${htmlRows}
          <script>window.onload = function(){ window.print(); };</script>
        </body>
      </html>`);
    win.document.close();
  }

  async function handleSaveBookBulkQuestions() {
    setErrorMsg(null);
    setFeedback(null);

    const result = parseTextIntoItems(
      bookBulkText,
      bookSection,
      bookChapter.trim() || bookSection,
      bookPassage,
      bookDefaultType
    );
    const parsed = result.items;

    if (parsed.length === 0) {
      setErrorMsg(
        "Book text se koi question nahi mila. Har question ko Q1. ya 1. se shuru karo."
      );
      return;
    }

    setSavingBook(true);
    try {
      const payloadQuestions = parsed.map((item) => ({
        id: item.id,
        section: item.section,
        topic: `${item.section} - ${item.topic}`,
        questionType: item.questionType,
        question: item.statement
          ? `${item.statement}\n\n${item.question}`
          : item.question,
        options: {
          A: item.options[0],
          B: item.options[1],
          C: item.options[2],
          D: item.options[3],
        },
        correctAnswer: String.fromCharCode(65 + item.answer),
        titaAnswer: item.titaAnswer,
        explanation: item.explanation,
      }));

      const res = await fetch("/api/harvest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          questions: payloadQuestions,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Book questions save nahi ho paye.");
      }

      setBookBulkText("");
      setFeedback(
        `${data.added ?? parsed.length} book questions (${bookSection} · ${bookChapter}) practice vault mein save ho gaye!${result.rejected ? ` ${result.rejected} invalid question(s) skip hue—options, answer aur type check karo.` : ""} Ab jab bhi aap practice mangoge, ye questions priority par milenge.`
      );
      onBookQuestionsAdded?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error saving book questions"
      );
    } finally {
      setSavingBook(false);
    }
  }

  const totalDraftCount =
    mockType === "sectional"
      ? sectionQuestions[sectionalChoice].length
      : sectionQuestions.VARC.length +
        sectionQuestions.LRDI.length +
        sectionQuestions.QA.length;

  return (
    <section
      id="mock-book-studio"
      className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
            MOCK PORTAL &amp; BOOK DIGITALIZER
          </p>
          <h2 className="mt-1 text-2xl font-black text-slate-900">
            {studioMode === "generate-mock"
              ? "Generate Mock (Full Length ya Sectional)"
              : "Add Extra Practice Question (Book Chapter-Wise Bulk)"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {studioMode === "generate-mock"
              ? "RC / passage / set + question + options (ya TITA) daalo, sections save karo, aur Mock Portal ya PDF mein export karo."
              : "Apni book ke chapter-wise bulk questions paste karke save karo—practice ke waqt yahi questions aayenge."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setStudioMode("generate-mock");
              setErrorMsg(null);
              setFeedback(null);
            }}
            className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
              studioMode === "generate-mock"
                ? "bg-indigo-600 text-white shadow"
                : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Generate Mock
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioMode("book-practice");
              setErrorMsg(null);
              setFeedback(null);
            }}
            className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
              studioMode === "book-practice"
                ? "bg-emerald-600 text-white shadow"
                : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Add Extra Practice Question
          </button>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black uppercase tracking-wider text-indigo-950">
            Mock Portal — Saved Mocks ({savedMocks.length})
          </h3>
          <span className="text-xs font-semibold text-indigo-700">
            Jab chahein tab Start Mock dabakar test dein
          </span>
        </div>

        {savedMocks.length === 0 ? (
          <p className="mt-2 text-xs text-slate-600">
            Abhi koi mock save nahi hai. Neeche questions add karke{" "}
            <strong>Save as Mock</strong> dabao.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {savedMocks.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-3 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-slate-900">
                    {m.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {m.questions.length} Qs · {m.durationMinutes} min
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onLaunchCustomMock(m)}
                  className="shrink-0 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
                >
                  Start Mock
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {studioMode === "generate-mock" ? (
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-4">
            <span className="text-xs font-extrabold uppercase text-slate-600">
              Choose Mode:
            </span>
            <button
              type="button"
              onClick={() => handleSelectMockType("full")}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold ${
                mockType === "full"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 bg-white text-slate-700"
              }`}
            >
              Full Length (VARC + LRDI + QA)
            </button>
            <button
              type="button"
              onClick={() => handleSelectMockType("sectional")}
              className={`rounded-xl px-4 py-2 text-xs font-extrabold ${
                mockType === "sectional"
                  ? "bg-slate-900 text-white"
                  : "border border-slate-300 bg-white text-slate-700"
              }`}
            >
              Sectional Mock
            </button>

            {mockType === "sectional" && (
              <select
                value={sectionalChoice}
                onChange={(e) =>
                  handleSelectSectionalDropdown(e.target.value as MockStudioSection)
                }
                className="rounded-xl border border-indigo-300 bg-white px-3.5 py-2 text-xs font-extrabold text-indigo-900"
              >
                <option value="VARC">VARC</option>
                <option value="LRDI">LRDI</option>
                <option value="QA">QA</option>
              </select>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={mockTitle}
                onChange={(e) => setMockTitle(e.target.value)}
                placeholder="Mock Name (e.g. Mock 1)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
              />
              <input
                type="number"
                min={10}
                max={180}
                value={durationPerSection}
                onChange={(e) =>
                  setDurationPerSection(Number(e.target.value) || 40)
                }
                className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                title="Minutes per section"
              />
              <span className="text-xs font-semibold text-slate-500">
                min/sec
              </span>
            </div>
          </div>

          {mockType === "full" && (
            <div className="flex flex-wrap gap-2">
              {(["VARC", "LRDI", "QA"] as MockStudioSection[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => handleSwitchEditTab(sec)}
                  className={`rounded-xl px-4 py-2 text-xs font-extrabold ${
                    activeEditSection === sec
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {sec} ({sectionQuestions[sec].length} Qs)
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                {effectiveSection} Topic / Sub-type
              </label>
              <select
                value={mockTopic}
                onChange={(e) => setMockTopic(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
              >
                {SECTION_TOPICS[effectiveSection].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Question Format
              </label>
              <select
                value={qTypeInput}
                onChange={(e) =>
                  setQTypeInput(e.target.value === "TITA" ? "TITA" : "MCQ")
                }
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
              >
                <option value="MCQ">MCQ (Options A, B, C, D)</option>
                <option value="TITA">TITA (Type-In-The-Answer)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                RC Passage / Para Jumble / Para Summary / LRDI Set Statement (Optional)
              </label>
              <textarea
                rows={4}
                value={statementInput}
                onChange={(e) => setStatementInput(e.target.value)}
                placeholder="Yahan apna RC passage, Para Jumble sentences, Para Summary paragraph, ya LRDI set ka statement paste karo..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-800"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4">
            <label className="mb-1 block text-xs font-extrabold text-indigo-950">
              Paste {effectiveSection} Questions + Options + Answer (Text Format)
            </label>
            <textarea
              rows={6}
              value={pasteInput}
              onChange={(e) => setPasteInput(e.target.value)}
              placeholder={`Q1. Based on the passage, what is the author's main argument?\nA) Option A text\nB) Option B text\nC) Option C text\nD) Option D text\nAnswer: B\nExplanation: Short explanation...\n\nQ2. (TITA) Enter the exact value:\nAnswer: 18`}
              className="w-full rounded-xl border border-indigo-200 bg-white p-3 text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={handleParseMockText}
              className="mt-2.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
            >
              Add Pasted Questions to {effectiveSection} →
            </button>
          </div>

          <form
            onSubmit={handleAddSingleQuestion}
            className="space-y-3 rounded-2xl border border-slate-200 p-4"
          >
            <p className="text-xs font-extrabold uppercase text-slate-600">
              Ya Ek-Ek Question + Options Daalo ({effectiveSection})
            </p>
            <textarea
              rows={2}
              value={singleQ}
              onChange={(e) => setSingleQ(e.target.value)}
              placeholder="Question likho..."
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs"
            />
            {qTypeInput === "MCQ" ? (
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={optA}
                    onChange={(e) => setOptA(e.target.value)}
                    placeholder="Option A"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={optB}
                    onChange={(e) => setOptB(e.target.value)}
                    placeholder="Option B"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={optC}
                    onChange={(e) => setOptC(e.target.value)}
                    placeholder="Option C"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={optD}
                    onChange={(e) => setOptD(e.target.value)}
                    placeholder="Option D"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-bold text-slate-700">
                    Correct Option:
                  </label>
                  <select
                    value={correctAns}
                    onChange={(e) => setCorrectAns(Number(e.target.value))}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold"
                  >
                    <option value={0}>A</option>
                    <option value={1}>B</option>
                    <option value={2}>C</option>
                    <option value={3}>D</option>
                  </select>
                </div>
              </>
            ) : (
              <input
                type="text"
                value={titaAns}
                onChange={(e) => setTitaAns(e.target.value)}
                placeholder="Exact TITA Answer (e.g. 24)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold sm:w-64"
              />
            )}
            <input
              type="text"
              value={expInput}
              onChange={(e) => setExpInput(e.target.value)}
              placeholder="Explanation (optional)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-900"
            >
              + Add Single Question
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-xs font-bold text-slate-700">
              Ready Questions in Draft:{" "}
              <span className="text-sm font-black text-indigo-700">
                {totalDraftCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleSaveAsPdf}
                disabled={totalDraftCount === 0}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-100 disabled:opacity-40"
              >
                Save as PDF
              </button>
              <button
                type="button"
                onClick={handleSaveAsMock}
                disabled={savingMock || totalDraftCount === 0}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                {savingMock ? "Saving Mock..." : "Save as Mock"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/30 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Section
              </label>
              <select
                value={bookSection}
                onChange={(e) => {
                  const sec = e.target.value as MockStudioSection;
                  setBookSection(sec);
                  setBookChapter(SECTION_TOPICS[sec][0]);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
              >
                <option value="QA">QA</option>
                <option value="LRDI">LRDI</option>
                <option value="VARC">VARC</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Chapter / Topic Name
              </label>
              <input
                type="text"
                value={bookChapter}
                onChange={(e) => setBookChapter(e.target.value)}
                placeholder="e.g. Percentages, Geometry, RC"
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Default Question Type
              </label>
              <select
                value={bookDefaultType}
                onChange={(e) =>
                  setBookDefaultType(e.target.value === "TITA" ? "TITA" : "MCQ")
                }
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs font-bold"
              >
                <option value="MCQ">MCQ</option>
                <option value="TITA">TITA</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Book Passage / Set Statement (Optional)
            </label>
            <textarea
              rows={3}
              value={bookPassage}
              onChange={(e) => setBookPassage(e.target.value)}
              placeholder="Agar chapter ya set ke upar koi common passage/statement hai toh yahan paste karo..."
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Bulk Book Questions + Options + Answer Paste Karein
            </label>
            <textarea
              rows={8}
              value={bookBulkText}
              onChange={(e) => setBookBulkText(e.target.value)}
              placeholder={`Q1. Question text from your book...\nA) Opt 1\nB) Opt 2\nC) Opt 3\nD) Opt 4\nAnswer: C\nExplanation: ...\n\nQ2. Next question...\nAnswer: 15`}
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs"
            />
          </div>

          <button
            type="button"
            onClick={handleSaveBookBulkQuestions}
            disabled={savingBook}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            {savingBook
              ? "Saving Book Questions..."
              : "Save Book Questions for Practice"}
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-800">
          {feedback}
        </div>
      )}
    </section>
  );
}

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}