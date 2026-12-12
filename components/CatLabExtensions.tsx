"use client";

import React, { useEffect, useState } from "react";

export type BookVaultItem = {
  id: string;
  section: "Quant" | "LRDI";
  chapter: string;
  difficulty: "Moderate" | "Moderate-Difficult" | "Difficult" | "Very Difficult";
  questionType: "MCQ" | "TITA";
  passage?: string;
  question: string;
  options: string[];
  answer: string;
  bookName?: string;
};

export type PhysicalQuestion = {
  id: string;
  passage?: string;
  question: string;
  questionType: "MCQ" | "TITA";
  options: string[];
  answer: string;
  topic?: string;
  difficulty?: string;
};

export type PhysicalMockPayload = {
  id: string;
  title: string;
  mode: "full" | "sectional";
  durationMinutesPerSection: 40;
  sections: {
    VARC: PhysicalQuestion[];
    LRDI: PhysicalQuestion[];
    QA: PhysicalQuestion[];
  };
};

export function useAutoLogMockToSheet(params: {
  submitted: boolean;
  mockTitle: string;
  sectionsLabel: string;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  topicStats?: Record<string, { correct: number; total: number }>;
}) {
  const [sheetStatus, setSheetStatus] = useState<string>("");

  useEffect(() => {
    if (!params.submitted) return;

    const attempted = params.correctCount + params.wrongCount;
    const accuracyPct = attempted > 0 ? Math.round((params.correctCount / attempted) * 100) : 0;
    const pctRatio = params.maxScore > 0 ? params.score / params.maxScore : 0;
    const estPercentile =
      pctRatio >= 0.72
        ? "99.5+ %ile"
        : pctRatio >= 0.58
        ? "98.5+ %ile"
        : pctRatio >= 0.45
        ? "95.0+ %ile"
        : pctRatio >= 0.3
        ? "88.0+ %ile"
        : "<85.0 %ile";

    const strongAreas: string[] = [];
    const needsImprovement: string[] = [];

    if (params.topicStats) {
      Object.entries(params.topicStats).forEach(([topic, st]) => {
        if (st.total <= 0) return;
        const acc = st.correct / st.total;
        if (acc >= 0.7) strongAreas.push(`${topic} (${Math.round(acc * 100)}%)`);
        else if (acc < 0.5) needsImprovement.push(`${topic} (${Math.round(acc * 100)}%)`);
      });
    }

    const logEntry = {
      attemptedDate: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      mockTitle: params.mockTitle,
      sections: params.sectionsLabel,
      score: `${params.score} / ${params.maxScore}`,
      accuracy: `${accuracyPct}%`,
      percentile: estPercentile,
      strongAreas: strongAreas.length > 0 ? strongAreas.join(", ") : "Balanced across sections",
      needsImprovement:
        needsImprovement.length > 0 ? needsImprovement.join(", ") : "Maintain speed & accuracy",
      pdfNote: "Logged on Mock Submit",
    };

    try {
      const existing = JSON.parse(localStorage.getItem("cat_ai_sheet_logs_v1") || "[]");
      localStorage.setItem("cat_ai_sheet_logs_v1", JSON.stringify([logEntry, ...existing].slice(0, 100)));
    } catch {
      // ignore storage quota errors
    }

    let cancelled = false;
    (async () => {
      try {
        setSheetStatus("Syncing to Google Sheet...");
        const res = await fetch("/api/log-mock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(logEntry),
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          setSheetStatus(
            data.savedToSheet
              ? "Saved to Google Sheet ✓"
              : "Saved locally (set GOOGLE_SHEET_WEBHOOK_URL in .env.local for Sheet sync)"
          );
        }
      } catch {
        if (!cancelled) setSheetStatus("Saved locally (offline / webhook pending)");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    params.submitted,
    params.mockTitle,
    params.sectionsLabel,
    params.score,
    params.maxScore,
    params.correctCount,
    params.wrongCount,
    params.topicStats,
  ]);

  return sheetStatus;
}

export function BookVaultPanel() {
  const [vaultItems, setVaultItems] = useState<BookVaultItem[]>([]);
  const [bookName, setBookName] = useState("CAT Quant & LRDI Book");
  const [defaultSection, setDefaultSection] = useState<"Quant" | "LRDI">("Quant");
  const [rawText, setRawText] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  // Filters for Chapter & Difficulty Practice / Book-Only Mock
  const [filterSection, setFilterSection] = useState<"All" | "Quant" | "LRDI">("All");
  const [filterChapter, setFilterChapter] = useState<string>("All");
  const [filterDifficulty, setFilterDifficulty] = useState<string>("All");

  // Active Book Practice / Book-Only Custom Mock State
  const [sessionMode, setSessionMode] = useState<"practice" | "mock">("practice");
  const [sessionItems, setSessionItems] = useState<BookVaultItem[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [responses, setResponses] = useState<Record<number, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("cat_ai_book_vault_v1") || "[]");
      if (Array.isArray(saved)) setVaultItems(saved);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("cat_ai_book_vault_v1", JSON.stringify(vaultItems));
    } catch {
      // ignore
    }
  }, [vaultItems]);

  useEffect(() => {
    if (secondsLeft === null || secondsLeft <= 0 || finished || sessionItems.length === 0) return;
    const t = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          setFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [secondsLeft, finished, sessionItems.length]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText((prev) => (prev ? `${prev}

${text}` : text));
    setStatusMsg(`Loaded ${file.name}`);
  }

  async function handleStructureBookContent() {
    if (!rawText.trim()) {
      setStatusMsg("Please paste book text or upload a text/markdown file first.");
      return;
    }
    setLoading(true);
    setStatusMsg("AI is arranging questions by Section, Chapter & Difficulty...");
    try {
      const res = await fetch("/api/book-vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText, defaultSection, bookName }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatusMsg(data.error || "Could not structure book items.");
        return;
      }
      const normalized: BookVaultItem[] = (data.items || []).map((it: Partial<BookVaultItem>, i: number) => ({
        id: `bv-${Date.now()}-${i}`,
        section: it.section === "LRDI" ? "LRDI" : "Quant",
        chapter: it.chapter || "General",
        difficulty:
          it.difficulty === "Very Difficult" ||
          it.difficulty === "Difficult" ||
          it.difficulty === "Moderate-Difficult"
            ? it.difficulty
            : "Moderate",
        questionType: it.questionType === "TITA" ? "TITA" : "MCQ",
        passage: it.passage || "",
        question: it.question || "",
        options: Array.isArray(it.options) ? it.options : [],
        answer: String(it.answer ?? ""),
        bookName,
      }));
      setVaultItems((prev) => [...normalized, ...prev]);
      setRawText("");
      setStatusMsg(`Added ${normalized.length} isolated Book Vault questions (never mixed into main AI mocks).`);
    } catch {
      setStatusMsg("Network error while structuring book questions.");
    } finally {
      setLoading(false);
    }
  }

  const chapters = Array.from(
    new Set(
      vaultItems
        .filter((item) => filterSection === "All" || item.section === filterSection)
        .map((item) => item.chapter)
    )
  );

  const filteredPool = vaultItems.filter((item) => {
    if (filterSection !== "All" && item.section !== filterSection) return false;
    if (filterChapter !== "All" && item.chapter !== filterChapter) return false;
    if (filterDifficulty !== "All" && item.difficulty !== filterDifficulty) return false;
    return true;
  });

  function startBookSession(mode: "practice" | "mock") {
    if (filteredPool.length === 0) {
      setStatusMsg("No stored book questions match the selected filters.");
      return;
    }
    const picked = mode === "mock" ? filteredPool.slice(0, 22) : filteredPool;
    setSessionMode(mode);
    setSessionItems(picked);
    setCurrentIdx(0);
    setResponses({});
    setFinished(false);
    setSecondsLeft(mode === "mock" ? 40 * 60 : null);
  }

  const activeQ = sessionItems[currentIdx];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
            ISOLATED EXTRA PRACTICE · NEVER MIXED WITH MAIN AI MOCKS
          </span>
          <h2 className="mt-2 text-xl font-extrabold text-slate-900">
            Book Vault (Quant &amp; LRDI Stored Questions)
          </h2>
          <p className="text-sm text-slate-600">
            Store physical book questions arranged by Section, Chapter &amp; Difficulty—practice chapter-wise or build Book-Only mocks.
          </p>
        </div>
        <div className="text-right text-xs font-bold text-slate-600">
          Stored Items: <span className="text-slate-900">{vaultItems.length}</span>
        </div>
      </div>

      {/* Upload & Auto-Arrange */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-3">
        <div>
          <label className="block text-xs font-bold text-slate-700">Book Name</label>
          <input
            value={bookName}
            onChange={(e) => setBookName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">Default Section Hint</label>
          <select
            value={defaultSection}
            onChange={(e) => setDefaultSection(e.target.value as "Quant" | "LRDI")}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="Quant">Quant (QA)</option>
            <option value="LRDI">LRDI (Sets &amp; Caselets)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">Upload Text / Notes File</label>
          <input
            type="file"
            accept=".txt,.md,.csv"
            onChange={handleFileUpload}
            className="mt-1 w-full text-xs text-slate-600"
          />
        </div>
        <div className="md:col-span-3">
          <label className="block text-xs font-bold text-slate-700">
            Paste Book Questions / LRDI Sets (AI auto-sorts by Section, Chapter &amp; Difficulty)
          </label>
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste Quant problems or LRDI passage + questions here..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleStructureBookContent}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {loading ? "Arranging with AI..." : "Store & Arrange in Book Vault"}
            </button>
            {statusMsg && <span className="text-xs font-semibold text-slate-700">{statusMsg}</span>}
          </div>
        </div>
      </div>

      {/* Filter & Practice / Custom Book Mock Launch */}
      <div className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-4">
        <div>
          <label className="block text-xs font-bold text-slate-600">Section</label>
          <select
            value={filterSection}
            onChange={(e) => {
              setFilterSection(e.target.value as "All" | "Quant" | "LRDI");
              setFilterChapter("All");
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="All">All Stored ({vaultItems.length})</option>
            <option value="Quant">Quant</option>
            <option value="LRDI">LRDI</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-600">Chapter / Topic</label>
          <select
            value={filterChapter}
            onChange={(e) => setFilterChapter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="All">All Chapters</option>
            {chapters.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-600">Difficulty</label>
          <select
            value={filterDifficulty}
            onChange={(e) => setFilterDifficulty(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="All">All Levels</option>
            <option value="Moderate">Moderate</option>
            <option value="Moderate-Difficult">Moderate-Difficult</option>
            <option value="Difficult">Difficult</option>
            <option value="Very Difficult">Very Difficult</option>
          </select>
        </div>
        <div className="flex flex-col justify-end gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => startBookSession("practice")}
            className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
          >
            Practice ({filteredPool.length})
          </button>
          <button
            type="button"
            onClick={() => startBookSession("mock")}
            className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-blue-700"
          >
            Book-Only Mock
          </button>
        </div>
      </div>

      {/* Exam Portal Session for Book Vault */}
      {sessionItems.length > 0 && activeQ && (
        <div className="space-y-4 rounded-xl border-2 border-blue-200 bg-slate-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-700">
              {sessionMode === "mock" ? "BOOK-ONLY CUSTOM MOCK" : "BOOK CHAPTER PRACTICE"} · Q{currentIdx + 1} of{" "}
              {sessionItems.length} ({activeQ.section} · {activeQ.chapter} · {activeQ.difficulty})
            </div>
            <div className="flex items-center gap-3">
              {secondsLeft !== null && (
                <span className="rounded-lg bg-blue-100 px-3 py-1 text-xs font-extrabold text-blue-900">
                  {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                </span>
              )}
              <button
                type="button"
                onClick={() => setFinished(true)}
                className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white"
              >
                Finish Session
              </button>
            </div>
          </div>

          {activeQ.passage && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-800">
              <p className="mb-1 text-xs font-bold uppercase text-indigo-700">Set / Caselet Context</p>
              <p className="whitespace-pre-line">{activeQ.passage}</p>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm font-semibold text-slate-900">{activeQ.question}</p>
            {activeQ.questionType === "TITA" || activeQ.options.length === 0 ? (
              <input
                type="text"
                value={responses[currentIdx] || ""}
                onChange={(e) => setResponses((prev) => ({ ...prev, [currentIdx]: e.target.value }))}
                placeholder="Type your TITA answer..."
                className="mt-3 w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {activeQ.options.map((opt, idx) => {
                  const label = ["A", "B", "C", "D"][idx] || String(idx + 1);
                  const selected = responses[currentIdx] === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setResponses((prev) => ({ ...prev, [currentIdx]: label }))}
                      className={
                        selected
                          ? "rounded-lg border-2 border-blue-600 bg-blue-50 p-2.5 text-left text-xs font-bold text-blue-900"
                          : "rounded-lg border border-slate-200 bg-white p-2.5 text-left text-xs font-medium text-slate-800 hover:bg-slate-50"
                      }
                    >
                      {label}) {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {finished && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                <strong>Answer Key:</strong> {activeQ.answer || "Check book key"} · <strong>Your Response:</strong>{" "}
                {responses[currentIdx] || "Unattempted"}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={currentIdx >= sessionItems.length - 1}
              onClick={() => setCurrentIdx((i) => Math.min(sessionItems.length - 1, i + 1))}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              Next Question
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PhysicalMockPanel() {
  const [mockTitle, setMockTitle] = useState("Physical CAT Mock #1");
  const [mode, setMode] = useState<"full" | "sectional">("full");
  const [sectionalTarget, setSectionalTarget] = useState<"VARC" | "LRDI" | "QA">("QA");
  const [rawText, setRawText] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [parsedMock, setParsedMock] = useState<PhysicalMockPayload | null>(null);

  const [activeSec, setActiveSec] = useState<"VARC" | "LRDI" | "QA">("VARC");
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timers, setTimers] = useState<{ VARC: number; LRDI: number; QA: number }>({
    VARC: 40 * 60,
    LRDI: 40 * 60,
    QA: 40 * 60,
  });

  useEffect(() => {
    if (!parsedMock) return;
    const t = window.setInterval(() => {
      setTimers((prev) => ({
        ...prev,
        [activeSec]: prev[activeSec] > 0 ? prev[activeSec] - 1 : 0,
      }));
    }, 1000);
    return () => window.clearInterval(t);
  }, [parsedMock, activeSec]);

  async function handleFileLoad(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const txt = await file.text();
    setRawText((prev) => (prev ? `${prev}

${txt}` : txt));
    setStatusMsg(`Loaded ${file.name}`);
  }

  async function handleBuildPhysicalMock() {
    if (!rawText.trim()) {
      setStatusMsg("Please paste or upload physical mock text first.");
      return;
    }
    setLoading(true);
    setStatusMsg("Parsing physical mock into 40-minute sections...");
    try {
      const res = await fetch("/api/physical-mock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText, mode, sectionalTarget, mockTitle }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatusMsg(data.error || "Failed to build physical mock.");
        return;
      }
      const payload: PhysicalMockPayload = {
        id: `pm-${Date.now()}`,
        title: data.title || mockTitle,
        mode: data.mode === "sectional" ? "sectional" : "full",
        durationMinutesPerSection: 40,
        sections: data.sections,
      };
      setParsedMock(payload);
      const firstSec: "VARC" | "LRDI" | "QA" =
        mode === "sectional"
          ? sectionalTarget
          : payload.sections.VARC.length > 0
          ? "VARC"
          : payload.sections.LRDI.length > 0
          ? "LRDI"
          : "QA";
      setActiveSec(firstSec);
      setQIdx(0);
      setAnswers({});
      setTimers({ VARC: 40 * 60, LRDI: 40 * 60, QA: 40 * 60 });
      setStatusMsg("Physical mock ready with 40-minute timer per section.");
    } catch {
      setStatusMsg("Network error while building physical mock.");
    } finally {
      setLoading(false);
    }
  }

  const secQuestions = parsedMock ? parsedMock.sections[activeSec] || [] : [];
  const currentQ = secQuestions[qIdx];

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
          PHYSICAL MOCK DIGITIZER · 40 MINS PER SECTION
        </span>
        <h2 className="mt-2 text-xl font-extrabold text-slate-900">
          Physical Mock Builder (Full VARC · LRDI · QA &amp; Sectional)
        </h2>
        <p className="text-sm text-slate-600">
          Upload physical test paper text/notes to generate a Full Mock (VARC + LRDI + QA, 40 min each) or a 40-min Sectional Mock.
        </p>
      </div>

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-4">
        <div>
          <label className="block text-xs font-bold text-slate-700">Mock Title</label>
          <input
            value={mockTitle}
            onChange={(e) => setMockTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">Mock Format</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "full" | "sectional")}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="full">Full Mock (VARC + LRDI + QA · 40m each)</option>
            <option value="sectional">Sectional Mock (40m)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">
            {mode === "sectional" ? "Section (40m)" : "Primary Starting Section"}
          </label>
          <select
            value={sectionalTarget}
            onChange={(e) => setSectionalTarget(e.target.value as "VARC" | "LRDI" | "QA")}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="VARC">VARC (40 mins)</option>
            <option value="LRDI">LRDI (40 mins)</option>
            <option value="QA">QA (40 mins)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-700">Upload Paper File</label>
          <input
            type="file"
            accept=".txt,.md,.csv"
            onChange={handleFileLoad}
            className="mt-1 w-full text-xs text-slate-600"
          />
        </div>
        <div className="md:col-span-4">
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste physical mock questions across VARC, LRDI, or QA here..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleBuildPhysicalMock}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "Building 40m Sections..." : "Generate Custom Physical Mock"}
            </button>
            {statusMsg && <span className="text-xs font-semibold text-slate-700">{statusMsg}</span>}
          </div>
        </div>
      </div>

      {parsedMock && (
        <div className="space-y-4 rounded-xl border-2 border-indigo-200 bg-slate-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(mode === "sectional" ? [sectionalTarget] : (["VARC", "LRDI", "QA"] as const)).map((sec) => {
                const rem = timers[sec];
                const mm = String(Math.floor(rem / 60)).padStart(2, "0");
                const ss = String(rem % 60).padStart(2, "0");
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      setActiveSec(sec);
                      setQIdx(0);
                    }}
                    className={
                      activeSec === sec
                        ? "rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white"
                        : "rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700"
                    }
                  >
                    {sec} ({mm}:{ss}) · {parsedMock.sections[sec]?.length || 0}Q
                  </button>
                );
              })}
            </div>
            <div className="text-xs font-bold text-slate-700">{parsedMock.title}</div>
          </div>

          {currentQ ? (
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs font-bold text-slate-500">
                {activeSec} · Question {qIdx + 1} of {secQuestions.length}
              </div>
              {currentQ.passage && (
                <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                  {currentQ.passage}
                </p>
              )}
              <p className="mt-3 text-sm font-semibold text-slate-900">{currentQ.question}</p>
              {currentQ.questionType === "TITA" || currentQ.options.length === 0 ? (
                <input
                  type="text"
                  value={answers[`${activeSec}-${qIdx}`] || ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [`${activeSec}-${qIdx}`]: e.target.value }))
                  }
                  placeholder="Enter answer..."
                  className="mt-3 w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {currentQ.options.map((opt, idx) => {
                    const lbl = ["A", "B", "C", "D"][idx] || String(idx + 1);
                    const key = `${activeSec}-${qIdx}`;
                    const picked = answers[key] === lbl;
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [key]: lbl }))}
                        className={
                          picked
                            ? "rounded-lg border-2 border-indigo-600 bg-indigo-50 p-2.5 text-left text-xs font-bold text-indigo-950"
                            : "rounded-lg border border-slate-200 bg-white p-2.5 text-left text-xs text-slate-800 hover:bg-slate-50"
                        }
                      >
                        {lbl}) {opt}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="mt-4 flex justify-between">
                <button
                  type="button"
                  disabled={qIdx === 0}
                  onClick={() => setQIdx((i) => Math.max(0, i - 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={qIdx >= secQuestions.length - 1}
                  onClick={() => setQIdx((i) => Math.min(secQuestions.length - 1, i + 1))}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600">
              No questions parsed under {activeSec} in this upload.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
