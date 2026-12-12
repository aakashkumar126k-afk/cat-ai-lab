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
  const [activeNav, setActiveNav] = useState<"dashboard" | "practice" | "mock">("dashboard");

  const [filterSection, setFilterSection] = useState<"All" | "Quant" | "LRDI">("All");
  const [filterChapter, setFilterChapter] = useState<string>("All");
  const [filterDifficulty, setFilterDifficulty] = useState<string>("All");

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
    setRawText((prev) => (prev ? `${prev}\n\n${text}` : text));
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
      setStatusMsg(`Added ${normalized.length} isolated Book Vault questions.`);
    } catch {
      setStatusMsg("Network error while structuring book questions.");
    } finally {
      setLoading(false);
    }
  }

  const quantCount = vaultItems.filter((x) => x.section === "Quant").length;
  const lrdiCount = vaultItems.filter((x) => x.section === "LRDI").length;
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
    setActiveNav(mode);
  }

  const activeQ = sessionItems[currentIdx];

  return (
    <div className="grid min-h-[680px] overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm lg:grid-cols-[230px_1fr]">
      {/* Left Navy Sidebar matching main CAT AI Lab */}
      <aside className="flex flex-col justify-between bg-[#0F172A] p-5 text-white">
        <div className="space-y-6">
          <div>
            <div className="text-base font-black tracking-tight">CAT AI LAB</div>
            <div className="text-[11px] text-slate-400">Book Vault · Isolated Practice</div>
          </div>
          <nav className="space-y-1.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveNav("dashboard")}
              className={
                activeNav === "dashboard"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => startBookSession("practice")}
              className={
                activeNav === "practice"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>Chapter Practice</span>
            </button>
            <button
              type="button"
              onClick={() => startBookSession("mock")}
              className={
                activeNav === "mock"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>Book-Only Mock</span>
            </button>
          </nav>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-[11px] text-slate-300">
          Strictly isolated from main AI mock bank.
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">BOOK VAULT WORKSPACE</div>
            <h2 className="text-2xl font-extrabold text-slate-900">Quant &amp; LRDI Book Vault</h2>
            <p className="text-xs text-slate-500">
              Upload physical book content sorted by Section, Chapter &amp; Difficulty for dedicated practice &amp; custom book mocks.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800">
              Vault: {vaultItems.length} Book Qs
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
              Isolated: ON
            </div>
          </div>
        </div>

        {/* Topic/Section Summary Strip */}
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <span className="font-bold uppercase tracking-wider text-slate-400">STORED BOOK POOL:</span>
          <span className="font-bold text-[#2563EB]">Quant: {quantCount}</span>
          <span className="font-bold text-[#2563EB]">LRDI Sets/Qs: {lrdiCount}</span>
          <span className="font-bold text-[#2563EB]">Chapters: {chapters.length}</span>
        </div>

        {/* Royal Blue Hero Card */}
        <div className="rounded-2xl bg-gradient-to-r from-[#1E40AF] via-[#1D4ED8] to-[#2563EB] p-7 text-white shadow-sm">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-blue-200">
            EXTRA PRACTICE · CHAPTER &amp; DIFFICULTY INDEXED
          </div>
          <h3 className="mt-2 text-3xl font-black tracking-tight">
            Practice Your Books. Build Book-Only Mocks.
          </h3>
          <p className="mt-2 max-w-2xl text-sm text-blue-100">
            Every uploaded question stays isolated from main CAT AI mocks—filter by chapter or difficulty and solve in the exam portal.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => startBookSession("mock")}
              className="rounded-xl bg-[#F59E0B] px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
            >
              Start Book-Only Mock (40m)
            </button>
            <button
              type="button"
              onClick={() => startBookSession("practice")}
              className="rounded-xl border border-blue-300/50 bg-[#1E3A8A]/70 px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1E3A8A]"
            >
              Chapter Practice →
            </button>
          </div>
        </div>

        {/* 3 KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Quant Book Questions</div>
            <div className="mt-1 text-2xl font-black text-slate-900">{quantCount}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">LRDI Book Questions</div>
            <div className="mt-1 text-2xl font-black text-slate-900">{lrdiCount}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Matched Filter Pool</div>
            <div className="mt-1 text-2xl font-black text-slate-900">{filteredPool.length}</div>
          </div>
        </div>

        {/* Upload & Arrange Card */}
        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-3">
          <div>
            <label className="block text-xs font-bold text-slate-700">Book Name</label>
            <input
              value={bookName}
              onChange={(e) => setBookName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">Default Section</label>
            <select
              value={defaultSection}
              onChange={(e) => setDefaultSection(e.target.value as "Quant" | "LRDI")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="Quant">Quant (QA)</option>
              <option value="LRDI">LRDI</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">Upload Book Text File</label>
            <input
              type="file"
              accept=".txt,.md,.csv"
              onChange={handleFileUpload}
              className="mt-1 w-full text-xs text-slate-600"
            />
          </div>
          <div className="md:col-span-3">
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste Quant problems or LRDI sets to auto-classify by Section, Chapter & Difficulty..."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={loading}
                onClick={handleStructureBookContent}
                className="rounded-xl bg-[#1D4ED8] px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? "Arranging..." : "Save to Book Vault"}
              </button>
              {statusMsg && <span className="text-xs font-semibold text-slate-600">{statusMsg}</span>}
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-3">
          <select
            value={filterSection}
            onChange={(e) => {
              setFilterSection(e.target.value as "All" | "Quant" | "LRDI");
              setFilterChapter("All");
            }}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="All">All Sections ({vaultItems.length})</option>
            <option value="Quant">Quant ({quantCount})</option>
            <option value="LRDI">LRDI ({lrdiCount})</option>
          </select>
          <select
            value={filterChapter}
            onChange={(e) => setFilterChapter(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="All">All Chapters</option>
            {chapters.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>
          <select
            value={filterDifficulty}
            onChange={(e) => setFilterDifficulty(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="All">All Difficulties</option>
            <option value="Moderate">Moderate</option>
            <option value="Moderate-Difficult">Moderate-Difficult</option>
            <option value="Difficult">Difficult</option>
            <option value="Very Difficult">Very Difficult</option>
          </select>
        </div>

        {/* Exam Portal View */}
        {sessionItems.length > 0 && activeQ && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="text-xs font-bold text-slate-800">
                {sessionMode === "mock" ? "BOOK-ONLY MOCK" : "CHAPTER PRACTICE"} · Q{currentIdx + 1}/
                {sessionItems.length} · {activeQ.section} · {activeQ.chapter} · {activeQ.difficulty}
              </div>
              <div className="flex items-center gap-2">
                {secondsLeft !== null && (
                  <span className="rounded-lg bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                    {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setFinished(true)}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  Submit &amp; Check Key
                </button>
              </div>
            </div>

            {activeQ.passage && (
              <div className="whitespace-pre-line rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
                {activeQ.passage}
              </div>
            )}

            <p className="text-sm font-semibold text-slate-900">{activeQ.question}</p>

            {activeQ.questionType === "TITA" || activeQ.options.length === 0 ? (
              <input
                type="text"
                value={responses[currentIdx] || ""}
                onChange={(e) => setResponses((prev) => ({ ...prev, [currentIdx]: e.target.value }))}
                placeholder="Enter TITA answer..."
                className="w-48 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeQ.options.map((opt, idx) => {
                  const label = ["A", "B", "C", "D"][idx] || String(idx + 1);
                  const picked = responses[currentIdx] === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setResponses((prev) => ({ ...prev, [currentIdx]: label }))}
                      className={
                        picked
                          ? "rounded-xl border-2 border-[#1D4ED8] bg-blue-50 p-2.5 text-left text-xs font-bold text-blue-950"
                          : "rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs text-slate-800 hover:bg-slate-50"
                      }
                    >
                      {label}) {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {finished && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
                Answer: {activeQ.answer || "N/A"} · Your Response: {responses[currentIdx] || "Unattempted"}
              </div>
            )}

            <div className="flex justify-between pt-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentIdx >= sessionItems.length - 1}
                onClick={() => setCurrentIdx((i) => Math.min(sessionItems.length - 1, i + 1))}
                className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                Next Question
              </button>
            </div>
          </div>
        )}
      </div>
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
  const [activeNav, setActiveNav] = useState<"dashboard" | "builder" | "exam">("dashboard");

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
    setRawText((prev) => (prev ? `${prev}\n\n${txt}` : txt));
    setStatusMsg(`Loaded ${file.name}`);
  }

  async function handleBuildPhysicalMock() {
    if (!rawText.trim()) {
      setStatusMsg("Please paste or upload physical mock text first.");
      return;
    }
    setLoading(true);
    setStatusMsg("Building 40m-per-section physical mock...");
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
      setActiveNav("exam");
      setStatusMsg("Ready: 40 minutes per section.");
    } catch {
      setStatusMsg("Network error while building physical mock.");
    } finally {
      setLoading(false);
    }
  }

  const varcCount = parsedMock?.sections.VARC.length || 0;
  const lrdiCount = parsedMock?.sections.LRDI.length || 0;
  const qaCount = parsedMock?.sections.QA.length || 0;
  const secQuestions = parsedMock ? parsedMock.sections[activeSec] || [] : [];
  const currentQ = secQuestions[qIdx];

  return (
    <div className="grid min-h-[680px] overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] shadow-sm lg:grid-cols-[230px_1fr]">
      {/* Left Navy Sidebar matching main CAT AI Lab */}
      <aside className="flex flex-col justify-between bg-[#0F172A] p-5 text-white">
        <div className="space-y-6">
          <div>
            <div className="text-base font-black tracking-tight">CAT AI LAB</div>
            <div className="text-[11px] text-slate-400">Physical Mock · 40m / Section</div>
          </div>
          <nav className="space-y-1.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveNav("dashboard")}
              className={
                activeNav === "dashboard"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("builder")}
              className={
                activeNav === "builder"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>Upload &amp; Build</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("exam")}
              className={
                activeNav === "exam"
                  ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                  : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
              }
            >
              <span>40m Exam Simulator</span>
            </button>
          </nav>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-[11px] text-slate-300">
          Full Mock: VARC · LRDI · QA (40m each) or 40m Sectional.
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">PHYSICAL MOCK STUDIO</div>
            <h2 className="text-2xl font-extrabold text-slate-900">Physical Mock Simulator</h2>
            <p className="text-xs text-slate-500">
              Convert physical mock papers into Full Mocks (VARC + LRDI + QA, 40m each) or 40m Sectional Mocks.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800">
              Timer: 40m / Section
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
              Sheet Auto-Log: ON
            </div>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <span className="font-bold uppercase tracking-wider text-slate-400">SECTION BREAKDOWN:</span>
          <span className="font-bold text-[#2563EB]">VARC: {varcCount}Q (40m)</span>
          <span className="font-bold text-[#2563EB]">LRDI: {lrdiCount}Q (40m)</span>
          <span className="font-bold text-[#2563EB]">QA: {qaCount}Q (40m)</span>
        </div>

        {/* Royal Blue Hero Card */}
        <div className="rounded-2xl bg-gradient-to-r from-[#1E40AF] via-[#1D4ED8] to-[#2563EB] p-7 text-white shadow-sm">
          <div className="text-[11px] font-extrabold uppercase tracking-widest text-blue-200">
            OFFICIAL 3-SECTION CAT FORMAT · 40 MINUTES EACH
          </div>
          <h3 className="mt-2 text-3xl font-black tracking-tight">
            Digitize Physical Mocks. Simulate Real Exam Pace.
          </h3>
          <p className="mt-2 max-w-2xl text-sm text-blue-100">
            Paste or upload your physical test paper to run a Full Mock (VARC + LRDI + QA · 40m each) or a focused 40m Sectional.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleBuildPhysicalMock}
              className="rounded-xl bg-[#F59E0B] px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
            >
              {loading ? "Generating..." : "Generate Custom Mock (40m/Sec)"}
            </button>
            <button
              type="button"
              onClick={() => setActiveNav("exam")}
              className="rounded-xl border border-blue-300/50 bg-[#1E3A8A]/70 px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1E3A8A]"
            >
              Open Exam Runner →
            </button>
          </div>
        </div>

        {/* 3 KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Section Timer</div>
            <div className="mt-1 text-2xl font-black text-slate-900">40:00</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Mock Mode</div>
            <div className="mt-1 text-2xl font-black text-slate-900">
              {mode === "full" ? "Full (3 Sec)" : "Sectional"}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Parsed Questions</div>
            <div className="mt-1 text-2xl font-black text-slate-900">
              {varcCount + lrdiCount + qaCount}
            </div>
          </div>
        </div>

        {/* Uploader Form */}
        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-4">
          <div>
            <label className="block text-xs font-bold text-slate-700">Mock Title</label>
            <input
              value={mockTitle}
              onChange={(e) => setMockTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">Format</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "full" | "sectional")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="full">Full Mock (VARC + LRDI + QA · 40m each)</option>
              <option value="sectional">Sectional Mock (40m)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">
              {mode === "sectional" ? "Section (40m)" : "Primary Section"}
            </label>
            <select
              value={sectionalTarget}
              onChange={(e) => setSectionalTarget(e.target.value as "VARC" | "LRDI" | "QA")}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="VARC">VARC (40m)</option>
              <option value="LRDI">LRDI (40m)</option>
              <option value="QA">QA (40m)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">Upload Paper Text</label>
            <input
              type="file"
              accept=".txt,.md,.csv"
              onChange={handleFileLoad}
              className="mt-1 w-full text-xs text-slate-600"
            />
          </div>
          <div className="md:col-span-4">
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste physical mock questions across VARC, LRDI, or QA here..."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs"
            />
            {statusMsg && <p className="mt-2 text-xs font-semibold text-slate-600">{statusMsg}</p>}
          </div>
        </div>

        {/* Exam Simulator */}
        {parsedMock && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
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
                          ? "rounded-xl bg-[#1D4ED8] px-3.5 py-2 text-xs font-extrabold text-white"
                          : "rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700"
                      }
                    >
                      {sec} ({mm}:{ss})
                    </button>
                  );
                })}
              </div>
              <div className="text-xs font-bold text-slate-700">{parsedMock.title}</div>
            </div>

            {currentQ ? (
              <div className="space-y-3">
                <div className="text-xs font-bold text-slate-500">
                  {activeSec} · Q{qIdx + 1} of {secQuestions.length}
                </div>
                {currentQ.passage && (
                  <div className="whitespace-pre-line rounded-xl bg-slate-50 p-3.5 text-xs text-slate-700">
                    {currentQ.passage}
                  </div>
                )}
                <p className="text-sm font-semibold text-slate-900">{currentQ.question}</p>
                {currentQ.questionType === "TITA" || currentQ.options.length === 0 ? (
                  <input
                    type="text"
                    value={answers[`${activeSec}-${qIdx}`] || ""}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [`${activeSec}-${qIdx}`]: e.target.value }))
                    }
                    placeholder="Enter answer..."
                    className="w-48 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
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
                              ? "rounded-xl border-2 border-[#1D4ED8] bg-blue-50 p-2.5 text-left text-xs font-bold text-blue-950"
                              : "rounded-xl border border-slate-200 bg-white p-2.5 text-left text-xs text-slate-800 hover:bg-slate-50"
                          }
                        >
                          {lbl}) {opt}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <button
                    type="button"
                    disabled={qIdx === 0}
                    onClick={() => setQIdx((i) => Math.max(0, i - 1))}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={qIdx >= secQuestions.length - 1}
                    onClick={() => setQIdx((i) => Math.min(secQuestions.length - 1, i + 1))}
                    className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                  >
                    Next Question
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600">No questions parsed for {activeSec} yet.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
