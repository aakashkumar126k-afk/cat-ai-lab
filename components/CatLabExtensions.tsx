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
  const [vaultItems, setVaultItems] = useState<BookVaultItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem("cat_ai_book_vault_v1") || "[]");
      return Array.isArray(saved) ? saved as BookVaultItem[] : [];
    } catch {
      return [];
    }
  });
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
    <div className="flex min-h-screen w-full bg-[#f5f7fb]">
      {/* Left Navy Sidebar matching main CAT AI Lab */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between bg-[#0F172A] p-5 text-white md:flex">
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
      <div className="min-w-0 flex-1 space-y-5 p-6 lg:p-8">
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
  type SecKey = "VARC" | "LRDI" | "QA";
  type MistakeTag =
    | "Silly Calculation"
    | "Misread Question"
    | "Time Pressure"
    | "Concept Gap"
    | "Skipped Strategically";

  const MISTAKE_TAGS: MistakeTag[] = [
    "Silly Calculation",
    "Misread Question",
    "Time Pressure",
    "Concept Gap",
    "Skipped Strategically",
  ];

  const [mockTitle, setMockTitle] = useState("Physical CAT Mock #1");
  const [mode, setMode] = useState<"full" | "sectional">("full");
  const [sectionalTarget, setSectionalTarget] = useState<SecKey>("QA");
  const [rawText, setRawText] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [parsedMock, setParsedMock] = useState<PhysicalMockPayload | null>(null);
  const [activeNav, setActiveNav] = useState<"dashboard" | "builder" | "exam" | "review">("dashboard");

  const [activeSec, setActiveSec] = useState<SecKey>("VARC");
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [qTimes, setQTimes] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [timers, setTimers] = useState<{ VARC: number; LRDI: number; QA: number }>({
    VARC: 40 * 60,
    LRDI: 40 * 60,
    QA: 40 * 60,
  });

  // Extra feature: Post-mock mistake reason tagging (persisted in localStorage)
  const [mistakeTags, setMistakeTags] = useState<Record<string, MistakeTag>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved: unknown = JSON.parse(localStorage.getItem("cat_physical_mock_tags_v1") || "{}");
      return saved && typeof saved === "object" && !Array.isArray(saved)
        ? saved as Record<string, MistakeTag>
        : {};
    } catch {
      return {};
    }
  });
  const [keyOverrides, setKeyOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!parsedMock || submitted || activeNav !== "exam") return;
    const t = window.setInterval(() => {
      setTimers((prev) => ({
        ...prev,
        [activeSec]: prev[activeSec] > 0 ? prev[activeSec] - 1 : 0,
      }));
      setQTimes((prev) => {
        const key = `${activeSec}-${qIdx}`;
        return { ...prev, [key]: (prev[key] || 0) + 1 };
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [parsedMock, activeSec, qIdx, submitted, activeNav]);

  useEffect(() => {
    if (!parsedMock || submitted || activeNav !== "exam" || timers[activeSec] > 0) return;
    const activeSections: SecKey[] = mode === "sectional" ? [sectionalTarget] : ["VARC", "LRDI", "QA"];
    const currentPosition = activeSections.indexOf(activeSec);
    const nextSection = activeSections.slice(currentPosition + 1).find(
      (section) => (parsedMock.sections[section] || []).length > 0
    );
    const timeout = window.setTimeout(() => {
      if (nextSection) {
        setActiveSec(nextSection);
        setQIdx(0);
        setVisited((prev) => ({ ...prev, [nextSection + "-0"]: true }));
        setStatusMsg(activeSec + " time is over. Moved to " + nextSection + ".");
      } else {
        setSubmitted(true);
        setActiveNav("review");
        setStatusMsg("Section time is over. Mock submitted for review.");
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [parsedMock, submitted, activeNav, activeSec, timers, mode, sectionalTarget]);

  const sectionsList: SecKey[] =
    mode === "sectional" ? [sectionalTarget] : ["VARC", "LRDI", "QA"];

  function resetExamState(payload: PhysicalMockPayload, firstSec: SecKey) {
    setParsedMock(payload);
    setActiveSec(firstSec);
    setQIdx(0);
    setAnswers({});
    setVisited({ [`${firstSec}-0`]: true });
    setMarked({});
    setQTimes({});
    setKeyOverrides({});
    setSubmitted(false);
    setTimers({ VARC: 40 * 60, LRDI: 40 * 60, QA: 40 * 60 });
    setActiveNav("exam");
  }

  function formatSec(sec: number) {
    const safe = Math.max(0, sec);
    return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
  }

  async function handleFileLoad(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const txt = await file.text();
    setRawText((prev) => (prev ? `${prev}\n\n${txt}` : txt));
    setStatusMsg(`Loaded ${file.name}`);
  }

  function handleLaunchPaperMode() {
    const makeBlank = (sec: SecKey, count: number): PhysicalQuestion[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `${sec}-paper-${i + 1}`,
        section: sec,
        questionType: "MCQ",
        question: `[Physical Booklet] ${sec} Question ${i + 1} — Read from your printed paper and mark your response below.`,
        options: ["Option A", "Option B", "Option C", "Option D"],
        answer: "",
      }));

    const payload: PhysicalMockPayload = {
      id: `pm-paper-${Date.now()}`,
      title: `${mockTitle} (Paper Booklet Mode)`,
      mode,
      durationMinutesPerSection: 40,
      sections: {
        VARC: mode === "full" || sectionalTarget === "VARC" ? makeBlank("VARC", 24) : [],
        LRDI: mode === "full" || sectionalTarget === "LRDI" ? makeBlank("LRDI", 20) : [],
        QA: mode === "full" || sectionalTarget === "QA" ? makeBlank("QA", 22) : [],
      },
    };
    const firstSec: SecKey = mode === "sectional" ? sectionalTarget : "VARC";
    resetExamState(payload, firstSec);
    setStatusMsg("Paper Booklet Mode ready (40m per section, blank OMR shell).");
  }

  async function handleBuildPhysicalMock() {
    if (!rawText.trim()) {
      setStatusMsg("Please paste or upload physical mock text first, or use Paper Booklet Mode.");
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
      const firstSec: SecKey =
        mode === "sectional"
          ? sectionalTarget
          : payload.sections.VARC.length > 0
          ? "VARC"
          : payload.sections.LRDI.length > 0
          ? "LRDI"
          : "QA";
      resetExamState(payload, firstSec);
      setStatusMsg("Ready: 40 minutes per section.");
    } catch {
      setStatusMsg("Network error while building physical mock.");
    } finally {
      setLoading(false);
    }
  }

  function goToQuestion(index: number) {
    setQIdx(index);
    setVisited((prev) => ({ ...prev, [`${activeSec}-${index}`]: true }));
  }

  function goToSection(section: SecKey) {
    setActiveSec(section);
    setQIdx(0);
    setVisited((prev) => ({ ...prev, [`${section}-0`]: true }));
  }

  function toggleMarkAndNext() {
    const key = `${activeSec}-${qIdx}`;
    setMarked((prev) => ({ ...prev, [key]: !prev[key] }));
    if (qIdx < secQuestions.length - 1) goToQuestion(qIdx + 1);
  }

  function clearCurrentResponse() {
    const key = `${activeSec}-${qIdx}`;
    setAnswers((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  function setQuestionTag(key: string, tag: MistakeTag) {
    setMistakeTags((prev) => {
      const next = { ...prev, [key]: tag };
      try {
        localStorage.setItem("cat_physical_mock_tags_v1", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const varcCount = parsedMock?.sections.VARC.length || 0;
  const lrdiCount = parsedMock?.sections.LRDI.length || 0;
  const qaCount = parsedMock?.sections.QA.length || 0;
  const secQuestions = parsedMock ? parsedMock.sections[activeSec] || [] : [];
  const currentQ = secQuestions[qIdx];
  const currentKey = `${activeSec}-${qIdx}`;

  // Palette counts for active section
  const paletteStats = secQuestions.reduce(
    (acc, _, idx) => {
      const k = `${activeSec}-${idx}`;
      const isAns = Boolean((answers[k] || "").trim());
      const isMark = Boolean(marked[k]);
      const isVis = Boolean(visited[k]);
      if (isMark) acc.marked += 1;
      if (isAns) acc.answered += 1;
      if (isVis && !isAns) acc.notAnswered += 1;
      if (!isVis) acc.notVisited += 1;
      return acc;
    },
    { answered: 0, notAnswered: 0, marked: 0, notVisited: 0 }
  );

  // Scoring summary across active mock sections
  const scoringSummary = sectionsList.map((sec) => {
    const qs = parsedMock?.sections[sec] || [];
    let correct = 0;
    let wrong = 0;
    let unattempted = 0;
    qs.forEach((q, idx) => {
      const k = `${sec}-${idx}`;
      const userAns = (answers[k] || "").trim().toUpperCase();
      const expected = (keyOverrides[k] ?? q.answer ?? "").trim().toUpperCase();
      if (!userAns) {
        unattempted += 1;
      } else if (expected && userAns === expected) {
        correct += 1;
      } else if (expected) {
        wrong += 1;
      }
    });
    const isTitaWrong = qs.reduce((acc, q, idx) => {
      const k = `${sec}-${idx}`;
      const userAns = (answers[k] || "").trim().toUpperCase();
      const expected = (keyOverrides[k] ?? q.answer ?? "").trim().toUpperCase();
      if (userAns && expected && userAns !== expected && q.questionType === "TITA") {
        return acc + 1;
      }
      return acc;
    }, 0);
    const mcqWrong = wrong - isTitaWrong;
    const rawScore = correct * 3 - mcqWrong;
    return { sec, total: qs.length, correct, wrong, unattempted, rawScore, maxScore: qs.length * 3 };
  });

  const totalRawScore = scoringSummary.reduce((a, b) => a + b.rawScore, 0);
  const totalMaxScore = scoringSummary.reduce((a, b) => a + b.maxScore, 0);

  return (
    <div className="flex min-h-screen w-full bg-[#f5f7fb]">
      {/* Left Navy Sidebar matching main CAT AI Lab */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between bg-[#0F172A] p-5 text-white md:flex">
        <div className="space-y-6">
          <div>
            <div className="text-base font-black tracking-tight">CAT AI LAB</div>
            <div className="text-[11px] text-slate-400">Physical Mock · 40m / Section</div>
          </div>
          <nav className="space-y-1.5 text-xs font-semibold">
            {(
              [
                ["dashboard", "Dashboard"],
                ["builder", "Upload & Build"],
                ["exam", "40m Exam Simulator"],
                ["review", "Review & Mistake Tags"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveNav(id)}
                className={
                  activeNav === id
                    ? "flex w-full items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-left font-bold text-white"
                    : "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-slate-300 hover:bg-slate-800"
                }
              >
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-[11px] text-slate-300">
          Full Mock: VARC · LRDI · QA (40m each) or 40m Sectional + Mistake-Reason Tagging.
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="min-w-0 flex-1 space-y-5 p-6 lg:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">PHYSICAL MOCK STUDIO</div>
            <h2 className="text-2xl font-extrabold text-slate-900">Physical Mock Simulator</h2>
            <p className="text-xs text-slate-500">
              Digitize physical mock papers into real CAT Full Mocks (VARC + LRDI + QA) or 40m Sectionals with Mistake-Reason Tagging.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800">
              Timer: 40m / Section
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
              Mistake Tags: Saved Locally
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

        {/* Hero Card (Dashboard / Builder) */}
        {(activeNav === "dashboard" || activeNav === "builder") && (
          <div className="rounded-2xl bg-gradient-to-r from-[#1E40AF] via-[#1D4ED8] to-[#2563EB] p-7 text-white shadow-sm">
            <div className="text-[11px] font-extrabold uppercase tracking-widest text-blue-200">
              OFFICIAL 3-SECTION CAT FORMAT · 40 MINUTES EACH
            </div>
            <h3 className="mt-2 text-3xl font-black tracking-tight">
              Digitize Physical Mocks. Simulate Real Exam Pace.
            </h3>
            <p className="mt-2 max-w-2xl text-sm text-blue-100">
              Paste your physical test text to parse questions, or launch Paper Booklet Mode in 1 click to use your printed paper with a live CAT timer, palette, and post-mock mistake-reason tagging.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleBuildPhysicalMock}
                className="rounded-xl bg-[#F59E0B] px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
              >
                {loading ? "Generating..." : "Parse & Start Mock (40m/Sec)"}
              </button>
              <button
                type="button"
                onClick={handleLaunchPaperMode}
                className="rounded-xl bg-white px-5 py-2.5 text-xs font-extrabold text-blue-900 hover:bg-blue-50"
              >
                Quick Paper Booklet Mode (No Typing)
              </button>
            </div>
          </div>
        )}

        {/* Uploader Form */}
        {(activeNav === "dashboard" || activeNav === "builder") && (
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
                onChange={(e) => setSectionalTarget(e.target.value as SecKey)}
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
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste physical mock questions across VARC, LRDI, or QA here..."
                className="w-full rounded-xl border border-slate-300 p-3 text-xs"
              />
              {statusMsg && <p className="mt-2 text-xs font-semibold text-slate-600">{statusMsg}</p>}
            </div>
          </div>
        )}

        {/* Exam Simulator with Real CAT Palette */}
        {parsedMock && activeNav === "exam" && !submitted && (
          <div className="space-y-4">
            {/* Section Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap gap-2">
                {sectionsList.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => goToSection(sec)}
                    className={
                      activeSec === sec
                        ? "rounded-xl bg-[#1D4ED8] px-3.5 py-2 text-xs font-extrabold text-white"
                        : "rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700"
                    }
                  >
                    {sec} ({formatSec(timers[sec])})
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-slate-500">
                  This Q: <strong className="text-slate-900">{formatSec(qTimes[currentKey] || 0)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm("Submit this physical mock now? You will move to the review screen and cannot change responses.")) return;
                    setSubmitted(true);
                    setActiveNav("review");
                  }}
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                >
                  Submit Mock
                </button>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              {/* Left Question Area */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
                {currentQ ? (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <span className="text-xs font-bold text-slate-700">
                        {activeSec} · Question {qIdx + 1} of {secQuestions.length}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                        {currentQ.questionType === "TITA" ? "TITA (+3 / 0)" : "MCQ (+3 / -1)"}
                      </span>
                    </div>

                    {currentQ.passage && (
                      <div className="max-h-60 overflow-y-auto whitespace-pre-line rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                        {currentQ.passage}
                      </div>
                    )}

                    <p className="text-sm font-semibold leading-relaxed text-slate-900">{currentQ.question}</p>

                    {currentQ.questionType === "TITA" || currentQ.options.length === 0 ? (
                      <input
                        type="text"
                        value={answers[currentKey] || ""}
                        onChange={(e) =>
                          setAnswers((prev) => ({ ...prev, [currentKey]: e.target.value }))
                        }
                        placeholder="Enter numerical answer..."
                        className="w-56 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      />
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {currentQ.options.map((opt, idx) => {
                          const lbl = ["A", "B", "C", "D"][idx] || String(idx + 1);
                          const picked = answers[currentKey] === lbl;
                          return (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => setAnswers((prev) => ({ ...prev, [currentKey]: lbl }))}
                              className={
                                picked
                                  ? "rounded-xl border-2 border-[#1D4ED8] bg-blue-50 p-3 text-left text-xs font-bold text-blue-950"
                                  : "rounded-xl border border-slate-200 bg-white p-3 text-left text-xs text-slate-800 hover:bg-slate-50"
                              }
                            >
                              {lbl}) {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={qIdx === 0}
                          onClick={() => goToQuestion(Math.max(0, qIdx - 1))}
                          className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          onClick={toggleMarkAndNext}
                          className="rounded-xl border border-purple-300 bg-purple-50 px-3.5 py-2 text-xs font-bold text-purple-800 hover:bg-purple-100"
                        >
                          {marked[currentKey] ? "Unmark Review" : "Mark for Review & Next"}
                        </button>
                        {answers[currentKey] && (
                          <button
                            type="button"
                            onClick={clearCurrentResponse}
                            className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={qIdx >= secQuestions.length - 1}
                        onClick={() => goToQuestion(Math.min(secQuestions.length - 1, qIdx + 1))}
                        className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
                      >
                        Save &amp; Next
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-slate-600">No questions parsed for {activeSec} yet.</div>
                )}
              </div>

              {/* Right Question Palette */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
                <div className="border-b border-slate-100 pb-2 text-xs font-black uppercase tracking-wider text-slate-700">
                  {activeSec} Question Palette
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded bg-green-600 font-bold text-white">{paletteStats.answered}</span>
                    Answered
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded bg-red-500 font-bold text-white">{paletteStats.notAnswered}</span>
                    Not Answered
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 font-bold text-white">{paletteStats.marked}</span>
                    Marked
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-200 font-bold text-slate-700">{paletteStats.notVisited}</span>
                    Not Visited
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-2 border-t border-slate-100 pt-3">
                  {secQuestions.map((_, idx) => {
                    const k = `${activeSec}-${idx}`;
                    const isAns = Boolean((answers[k] || "").trim());
                    const isMark = Boolean(marked[k]);
                    const isVis = Boolean(visited[k]);
                    const isCurr = idx === qIdx;

                    let style = "rounded-lg bg-slate-100 text-slate-700";
                    if (isMark && isAns) style = "rounded-full bg-purple-600 text-white ring-2 ring-green-400";
                    else if (isMark) style = "rounded-full bg-purple-600 text-white";
                    else if (isAns) style = "rounded-lg bg-green-600 text-white";
                    else if (isVis) style = "rounded-lg bg-red-500 text-white";

                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => goToQuestion(idx)}
                        className={`h-9 w-9 text-xs font-bold ${style} ${isCurr ? "ring-2 ring-blue-600 ring-offset-1" : ""}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Review & Mistake-Reason Tagging Screen */}
        {parsedMock && activeNav === "review" && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-gradient-to-r from-[#0F172A] to-[#1E3A8A] p-6 text-white">
              <div className="text-xs font-bold uppercase tracking-wider text-blue-300">
                MOCK SCORECARD (+3 / -1 / 0)
              </div>
              <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h3 className="text-3xl font-black">
                    {totalRawScore} / {totalMaxScore}
                  </h3>
                  <p className="mt-1 text-xs text-blue-200">{parsedMock.title}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  {scoringSummary.map((s) => (
                    <div key={s.sec} className="rounded-xl bg-white/10 px-4 py-2 text-xs">
                      <div className="font-bold text-amber-300">{s.sec}: {s.rawScore}/{s.maxScore}</div>
                      <div className="text-blue-100">{s.correct}C · {s.wrong}W · {s.unattempted}U</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h4 className="text-sm font-black text-slate-900">
                    Question Review &amp; Mistake-Reason Tagging
                  </h4>
                  <p className="text-xs text-slate-500">
                    Enter or verify the official answer key (A/B/C/D or TITA) and tag why you missed or skipped a question.
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {sectionsList.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => goToSection(sec)}
                      className={
                        activeSec === sec
                          ? "rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white"
                          : "rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700"
                      }
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {(parsedMock.sections[activeSec] || []).map((q, idx) => {
                  const k = `${activeSec}-${idx}`;
                  const userAns = (answers[k] || "").trim().toUpperCase();
                  const expected = (keyOverrides[k] ?? q.answer ?? "").trim().toUpperCase();
                  const isCorrect = Boolean(userAns && expected && userAns === expected);
                  const isWrong = Boolean(userAns && expected && userAns !== expected);

                  return (
                    <div
                      key={k}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-slate-900">Q{idx + 1}</span>
                          <span className="font-mono text-[11px] text-slate-500">{formatSec(qTimes[k] || 0)}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isCorrect
                                ? "bg-green-100 text-green-800"
                                : isWrong
                                ? "bg-red-100 text-red-700"
                                : "bg-slate-200 text-slate-700"
                            }`}
                          >
                            {isCorrect ? "Correct (+3)" : isWrong ? "Wrong" : "Skipped (0)"}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-slate-600">
                          Your ans: <strong>{userAns || "—"}</strong> · Official key:{" "}
                          <input
                            type="text"
                            value={keyOverrides[k] ?? q.answer ?? ""}
                            onChange={(e) =>
                              setKeyOverrides((prev) => ({ ...prev, [k]: e.target.value }))
                            }
                            placeholder="Key"
                            className="ml-1 w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-bold"
                          />
                        </div>
                      </div>

                      {!isCorrect && (
                        <select
                          value={mistakeTags[k] || ""}
                          onChange={(e) => {
                            if (e.target.value) setQuestionTag(k, e.target.value as MistakeTag);
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800"
                        >
                          <option value="">Tag Reason...</option>
                          {MISTAKE_TAGS.map((tag) => (
                            <option key={tag} value={tag}>{tag}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
