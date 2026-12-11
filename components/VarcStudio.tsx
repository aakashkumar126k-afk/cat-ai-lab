"use client";

import React, { useEffect, useRef, useState } from "react";

type VarcEssay = {
  id: string;
  title: string;
  source: string;
  category:
    | "Philosophy & Ethics"
    | "Economics & Policy"
    | "Science & Tech"
    | "Sociology & Culture"
    | "Literature & History";
  url: string;
  excerpt: string;
  wordCount: number;
  addedAt: number;
};

type ReadEssayRecord = VarcEssay & {
  readAt: number;
  wpm: number;
  timeSeconds: number;
  thesis: string;
  keyArguments: string[];
  tone: string;
};

type RcQuestion = {
  question: string;
  options: { A: string; B: string; C: string; D: string };
  correctAnswer: "A" | "B" | "C" | "D";
  explanation: string;
};

type RcPassageSet = {
  essayId: string;
  title: string;
  category: string;
  text: string;
  questions: RcQuestion[];
};

const CATEGORY_COLORS: Record<string, string> = {
  "Philosophy & Ethics": "bg-purple-100 text-purple-800 border-purple-200",
  "Economics & Policy": "bg-amber-100 text-amber-800 border-amber-200",
  "Science & Tech": "bg-cyan-100 text-cyan-800 border-cyan-200",
  "Sociology & Culture": "bg-rose-100 text-rose-800 border-rose-200",
  "Literature & History": "bg-emerald-100 text-emerald-800 border-emerald-200",
};

export default function VarcStudio() {
  const [subTab, setSubTab] = useState<"queue" | "bookmarks" | "archive">("queue");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [lengthFilter, setLengthFilter] = useState<"all" | "short" | "medium" | "long">("all");
  const [fontScale, setFontScale] = useState<"sm" | "md" | "lg">("md");
  const [queue, setQueue] = useState<VarcEssay[]>([]);
  const [bookmarks, setBookmarks] = useState<VarcEssay[]>([]);
  const [readHistory, setReadHistory] = useState<ReadEssayRecord[]>([]);
  const [msRemaining, setMsRemaining] = useState<number>(0);
  const [loadingVault, setLoadingVault] = useState<boolean>(true);
  const [refreshingQueue, setRefreshingQueue] = useState<boolean>(false);

  // Reader State
  const [activeEssay, setActiveEssay] = useState<VarcEssay | null>(null);
  const [readSeconds, setReadSeconds] = useState<number>(0);
  const [selectedSnippet, setSelectedSnippet] = useState<string>("");
  const [explainerLoading, setExplainerLoading] = useState<boolean>(false);
  const [explainerResult, setExplainerResult] = useState<{
    type: string;
    simpleMeaning: string;
    easySynonymsOrTakeaway: string;
  } | null>(null);
  const [markingRead, setMarkingRead] = useState<boolean>(false);
  const [justCompletedSummary, setJustCompletedSummary] =
    useState<ReadEssayRecord | null>(null);
  const passageContainerRef = useRef<HTMLDivElement | null>(null);

  // 4-RC Exam Mode State
  const [generatingTest, setGeneratingTest] = useState<boolean>(false);
  const [rcTestPassages, setRcTestPassages] = useState<RcPassageSet[] | null>(null);
  const [activePassageIdx, setActivePassageIdx] = useState<number>(0);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0); // 0..15
  const [rcAnswers, setRcAnswers] = useState<Record<number, "A" | "B" | "C" | "D">>({});
  const [rcSubmitted, setRcSubmitted] = useState<boolean>(false);
  const [rcSecondsLeft, setRcSecondsLeft] = useState<number>(40 * 60);

  async function loadVault(forceRefresh = false) {
    if (forceRefresh) setRefreshingQueue(true);
    else setLoadingVault(true);

    try {
      const res = await fetch(`/api/varc${forceRefresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setQueue(data.queue || []);
        setBookmarks(data.bookmarks || []);
        setReadHistory(data.readHistory || []);
        setMsRemaining(data.msRemaining || 0);
      }
    } finally {
      setLoadingVault(false);
      setRefreshingQueue(false);
    }
  }

  useEffect(() => {
    loadVault(false);
  }, []);

  // Reader Stopwatch
  useEffect(() => {
    if (!activeEssay || justCompletedSummary) return;
    const timer = setInterval(() => {
      setReadSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [activeEssay, justCompletedSummary]);

  // RC Exam Timer
  useEffect(() => {
    if (!rcTestPassages || rcSubmitted) return;
    const timer = setInterval(() => {
      setRcSecondsLeft((prev) => {
        if (prev <= 1) {
          setRcSubmitted(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [rcTestPassages, rcSubmitted]);

  function openReader(essay: VarcEssay) {
    setActiveEssay(essay);
    setReadSeconds(0);
    setSelectedSnippet("");
    setExplainerResult(null);
    setJustCompletedSummary(null);
  }

  async function handleTextSelection() {
    if (!activeEssay) return;
    const selection = window.getSelection();
    const text = selection ? selection.toString().trim() : "";
    if (!text || text.length < 2 || text.length > 450) return;
    if (text === selectedSnippet) return;

    setSelectedSnippet(text);
    setExplainerLoading(true);
    setExplainerResult(null);

    try {
      const res = await fetch("/api/varc/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "explain",
          selectedText: text,
          contextText: activeEssay.excerpt,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setExplainerResult(data);
      }
    } finally {
      setExplainerLoading(false);
    }
  }

  async function toggleBookmark(essay: VarcEssay) {
    const res = await fetch("/api/varc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "bookmark", essay }),
    });
    if (res.ok) {
      const data = await res.json();
      setBookmarks(data.bookmarks || []);
    }
  }

  async function handleMarkAsRead() {
    if (!activeEssay || markingRead) return;
    setMarkingRead(true);

    try {
      const sumRes = await fetch("/api/varc/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "summarize",
          title: activeEssay.title,
          excerpt: activeEssay.excerpt,
        }),
      });

      const sumData = sumRes.ok
        ? await sumRes.json()
        : {
            thesis: "Completed reading session.",
            keyArguments: ["Key points logged to your archive."],
            tone: "Analytical",
          };

      const safeSeconds = Math.max(15, readSeconds);
      const wpm = Math.round((activeEssay.wordCount / safeSeconds) * 60);

      const record: ReadEssayRecord = {
        ...activeEssay,
        readAt: Date.now(),
        wpm,
        timeSeconds: safeSeconds,
        thesis: sumData.thesis || "",
        keyArguments: Array.isArray(sumData.keyArguments) ? sumData.keyArguments : [],
        tone: sumData.tone || "Analytical",
      };

      const saveRes = await fetch("/api/varc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", record }),
      });

      if (saveRes.ok) {
        const updated = await saveRes.json();
        setQueue(updated.queue || []);
        setBookmarks(updated.bookmarks || []);
        setReadHistory(updated.readHistory || []);
      }

      setJustCompletedSummary(record);
    } finally {
      setMarkingRead(false);
    }
  }

  async function startUnreadRcTest() {
    const pool = [...queue];
    if (pool.length < 4) {
      alert("Need at least 4 unread essays in your queue. Click 'Refresh Essays' first!");
      return;
    }

    // Pick 4 diverse-category unread essays
    const chosen: VarcEssay[] = [];
    const usedCats = new Set<string>();
    const shuffled = pool.sort(() => Math.random() - 0.5);

    for (const item of shuffled) {
      if (chosen.length >= 4) break;
      if (!usedCats.has(item.category)) {
        chosen.push(item);
        usedCats.add(item.category);
      }
    }
    for (const item of shuffled) {
      if (chosen.length >= 4) break;
      if (!chosen.some((c) => c.id === item.id)) {
        chosen.push(item);
      }
    }

    setGeneratingTest(true);
    try {
      const res = await fetch("/api/varc/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_rc_test",
          essays: chosen,
        }),
      });

      if (!res.ok) {
        alert("Could not generate RC test right now. Please try again.");
        return;
      }

      const data = await res.json();
      const passages: RcPassageSet[] = data.passages || [];
      if (passages.length === 0) {
        alert("Failed to build RC questions. Please retry.");
        return;
      }

      // Immediately retire these 4 essays so they never repeat in suggestions
      const consumedIds = chosen.map((c) => c.id);
      const consumeRes = await fetch("/api/varc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "consume_for_test", essayIds: consumedIds }),
      });
      if (consumeRes.ok) {
        const updated = await consumeRes.json();
        setQueue(updated.queue || []);
        setBookmarks(updated.bookmarks || []);
      }

      setRcTestPassages(passages);
      setActivePassageIdx(0);
      setActiveQuestionIdx(0);
      setRcAnswers({});
      setRcSubmitted(false);
      setRcSecondsLeft(40 * 60);
    } finally {
      setGeneratingTest(false);
    }
  }

  const hoursLeft = Math.max(1, Math.round(msRemaining / (1000 * 60 * 60)));
  const bookmarkedIds = new Set(bookmarks.map((b) => b.id));

  // =========================================================
  // VIEW A: SPLIT-SCREEN 4-RC CAT EXAM MODE (16 QUESTIONS)
  // =========================================================
  if (rcTestPassages) {
    const flatQuestions: {
      globalIdx: number;
      passageIdx: number;
      passage: RcPassageSet;
      q: RcQuestion;
    }[] = [];
    rcTestPassages.forEach((p, pIdx) => {
      (p.questions || []).forEach((q) => {
        flatQuestions.push({
          globalIdx: flatQuestions.length,
          passageIdx: pIdx,
          passage: p,
          q,
        });
      });
    });

    const currentItem = flatQuestions[activeQuestionIdx] || flatQuestions[0];
    const currentPassage = currentItem?.passage;

    let correctCount = 0;
    let wrongCount = 0;
    flatQuestions.forEach((item) => {
      const picked = rcAnswers[item.globalIdx];
      if (!picked) return;
      if (picked === item.q.correctAnswer) correctCount++;
      else wrongCount++;
    });
    const totalScore = correctCount * 3 - wrongCount;

    const mins = Math.floor(rcSecondsLeft / 60);
    const secs = rcSecondsLeft % 60;

    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        {/* Top Exam Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div>
            <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
              CAT VARC Sectional (4 Unread RCs)
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              Passage {currentItem.passageIdx + 1} of {rcTestPassages.length}:{" "}
              {currentPassage.category}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {!rcSubmitted ? (
              <div className="rounded-xl bg-slate-900 px-4 py-2 font-mono text-sm font-bold text-white">
                {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">
                Score: {totalScore} / {flatQuestions.length * 3} ({correctCount} Right,{" "}
                {wrongCount} Wrong)
              </div>
            )}

            {!rcSubmitted ? (
              <button
                onClick={() => setRcSubmitted(true)}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
              >
                Submit VARC Test
              </button>
            ) : (
              <button
                onClick={() => setRcTestPassages(null)}
                className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold text-white hover:bg-slate-900"
              >
                Back to Reading Studio
              </button>
            )}
          </div>
        </div>

        {/* Question Navigator Bar */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-3">
          {flatQuestions.map((item) => {
            const answered = Boolean(rcAnswers[item.globalIdx]);
            const isCurrent = item.globalIdx === activeQuestionIdx;
            const isRight =
              rcSubmitted && rcAnswers[item.globalIdx] === item.q.correctAnswer;
            const isWrong =
              rcSubmitted &&
              answered &&
              rcAnswers[item.globalIdx] !== item.q.correctAnswer;

            let btnStyle = "bg-slate-100 text-slate-700";
            if (rcSubmitted) {
              if (isRight) btnStyle = "bg-green-600 text-white";
              else if (isWrong) btnStyle = "bg-red-500 text-white";
            } else if (answered) {
              btnStyle = "bg-indigo-600 text-white";
            }

            return (
              <button
                key={item.globalIdx}
                onClick={() => {
                  setActiveQuestionIdx(item.globalIdx);
                  setActivePassageIdx(item.passageIdx);
                }}
                className={`h-8 w-8 rounded-lg text-xs font-bold transition ${btnStyle} ${
                  isCurrent ? "ring-2 ring-slate-900 ring-offset-1" : ""
                }`}
              >
                {item.globalIdx + 1}
              </button>
            );
          })}
        </div>

        {/* Split-Screen CAT Interface */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left Pane: Fixed Passage */}
          <div className="h-[68vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                {currentPassage.category}
              </span>
              <span className="text-xs font-medium text-slate-400">
                Passage {activePassageIdx + 1}
              </span>
            </div>
            <h3 className="mb-4 text-lg font-bold text-slate-900">
              {currentPassage.title}
            </h3>
            <div className="space-y-4 font-serif text-[15.5px] leading-7 text-slate-800">
              {currentPassage.text.split(/\n+/).map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </div>

          {/* Right Pane: Question & Options */}
          <div className="flex h-[68vh] flex-col justify-between overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Question {activeQuestionIdx + 1} of {flatQuestions.length}
              </p>
              <p className="mt-2 text-base font-bold leading-6 text-slate-900">
                {currentItem.q.question}
              </p>

              <div className="mt-5 space-y-3">
                {(["A", "B", "C", "D"] as const).map((optKey) => {
                  const selected = rcAnswers[activeQuestionIdx] === optKey;
                  const isCorrectOpt = currentItem.q.correctAnswer === optKey;

                  let cardClass =
                    "border-slate-200 bg-slate-50 hover:border-indigo-400";
                  if (rcSubmitted) {
                    if (isCorrectOpt) {
                      cardClass =
                        "border-green-600 bg-green-50 text-green-900 font-semibold";
                    } else if (selected && !isCorrectOpt) {
                      cardClass = "border-red-500 bg-red-50 text-red-900";
                    }
                  } else if (selected) {
                    cardClass =
                      "border-indigo-600 bg-indigo-50 text-indigo-950 font-semibold";
                  }

                  return (
                    <button
                      key={optKey}
                      disabled={rcSubmitted}
                      onClick={() =>
                        setRcAnswers((prev) => ({
                          ...prev,
                          [activeQuestionIdx]: optKey,
                        }))
                      }
                      className={`w-full rounded-xl border p-3.5 text-left text-sm transition ${cardClass}`}
                    >
                      <span className="mr-2.5 inline-block font-extrabold">
                        ({optKey})
                      </span>
                      {currentItem.q.options[optKey]}
                    </button>
                  );
                })}
              </div>

              {/* Explanation hidden until rcSubmitted is true */}
              {rcSubmitted && (
                <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-4">
                  <p className="text-xs font-extrabold uppercase text-indigo-800">
                    Correct Option: ({currentItem.q.correctAnswer})
                  </p>
                  <p className="mt-1.5 text-sm leading-6 text-slate-700">
                    {currentItem.q.explanation}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-between border-t pt-4">
              <button
                disabled={activeQuestionIdx === 0}
                onClick={() => {
                  const next = activeQuestionIdx - 1;
                  setActiveQuestionIdx(next);
                  setActivePassageIdx(flatQuestions[next].passageIdx);
                }}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
              >
                Previous
              </button>

              <button
                disabled={activeQuestionIdx === flatQuestions.length - 1}
                onClick={() => {
                  const next = activeQuestionIdx + 1;
                  setActiveQuestionIdx(next);
                  setActivePassageIdx(flatQuestions[next].passageIdx);
                }}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Save &amp; Next
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================
  // VIEW B: ACTIVE ESSAY READER + INLINE EASY-ENGLISH BOX
  // =========================================================
  if (activeEssay) {
    const mins = Math.floor(readSeconds / 60);
    const secs = readSeconds % 60;
    const liveWpm =
      readSeconds > 5 ? Math.round((activeEssay.wordCount / readSeconds) * 60) : 0;

    return (
      <div className="mx-auto max-w-6xl px-4 py-6">
        {/* Top Reader Bar */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <button
            onClick={() => setActiveEssay(null)}
            className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            &larr; Back to Queue
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`rounded-full border px-3 py-1 text-xs font-bold ${
                CATEGORY_COLORS[activeEssay.category] ||
                "bg-slate-100 text-slate-700"
              }`}
            >
              {activeEssay.category}
            </span>
            <span className="rounded-xl bg-slate-100 px-3 py-1.5 font-mono text-xs font-bold text-slate-700">
              Time: {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
              {liveWpm > 0 ? ` (${liveWpm} WPM)` : ""}
            </span>

            {!justCompletedSummary && (
              <button
                onClick={handleMarkAsRead}
                disabled={markingRead}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                {markingRead ? "Summarizing..." : "Mark as Read & Save Key Points"}
              </button>
            )}
          </div>
        </div>

        {/* Post-Read Crisp Summary Card */}
        {justCompletedSummary && (
          <div className="mb-6 rounded-2xl border-2 border-emerald-500 bg-emerald-50/70 p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                Saved to Read Archive &bull; Never Repeats
              </span>
              <span className="text-xs font-bold text-emerald-900">
                Speed: {justCompletedSummary.wpm} WPM &bull; Tone:{" "}
                {justCompletedSummary.tone}
              </span>
            </div>

            <p className="mt-3 text-sm font-bold text-slate-900">
              Core Thesis:{" "}
              <span className="font-normal text-slate-800">
                {justCompletedSummary.thesis}
              </span>
            </p>

            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-800">
              {justCompletedSummary.keyArguments.map((arg, idx) => (
                <li key={idx}>{arg}</li>
              ))}
            </ul>

            <button
              onClick={() => setActiveEssay(null)}
              className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              Done &amp; Return to List
            </button>
          </div>
        )}

        {/* Two-Column Reader + Sticky Side Easy-English Box */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Passage Text (2 cols) */}
          <div
            ref={passageContainerRef}
            onMouseUp={handleTextSelection}
            onTouchEnd={handleTextSelection}
            className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm lg:col-span-2"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {activeEssay.source} &bull; {activeEssay.wordCount} words
            </p>
            <h1 className="mt-1.5 text-2xl font-extrabold leading-snug text-slate-900">
              {activeEssay.title}
            </h1>

            <div className="mt-6 space-y-5 font-serif text-[17px] leading-8 text-slate-800 selection:bg-amber-200 selection:text-slate-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-500">
                <span>~{Math.max(3, Math.round(activeEssay.wordCount / 210))} min read &bull; {activeEssay.wordCount} words</span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button type="button" onClick={() => setFontScale("sm")} className={fontScale === "sm" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A-</button>
                  <button type="button" onClick={() => setFontScale("md")} className={fontScale === "md" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A</button>
                  <button type="button" onClick={() => setFontScale("lg")} className={fontScale === "lg" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A+</button>
                </div>
              </div>
              {activeEssay.excerpt.split(/\n+/).map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
          </div>

          {/* Sticky Right Companion: Plain-English Explainer Box */}
          <div className="lg:col-span-1">
            <div className="sticky top-6 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-indigo-950">
                  Easy-English Explainer
                </h3>
                <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                  Highlight Text
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                Select any difficult word or complex sentence in the essay to see
                its plain-English meaning in context.
              </p>

              {selectedSnippet && (
                <div className="mt-4 rounded-xl border border-indigo-200 bg-white p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Selected Text
                  </p>
                  <p className="mt-1 text-xs font-semibold italic text-slate-800">
                    &ldquo;{selectedSnippet}&rdquo;
                  </p>

                  {explainerLoading && (
                    <p className="mt-3 text-xs font-semibold text-indigo-600">
                      Translating into easy English...
                    </p>
                  )}

                  {explainerResult && (
                    <div className="mt-3 border-t border-slate-100 pt-3">
                      <p className="text-[11px] font-bold uppercase text-emerald-700">
                        {explainerResult.type === "word"
                          ? "Simple Meaning in Context"
                          : "In Simple Words"}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-slate-800">
                        {explainerResult.simpleMeaning}
                      </p>

                      {explainerResult.easySynonymsOrTakeaway && (
                        <div className="mt-2.5 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                          <span className="font-bold text-slate-900">
                            {explainerResult.type === "word"
                              ? "Easy Synonyms: "
                              : "Core Idea: "}
                          </span>
                          {explainerResult.easySynonymsOrTakeaway}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================
  // VIEW C: MAIN VARC STUDIO DASHBOARD
  // =========================================================
  const displayedList =
    subTab === "queue"
      ? queue
      : subTab === "bookmarks"
        ? bookmarks
        : [];

  const filteredList =
    categoryFilter === "All"
      ? displayedList
      : displayedList.filter((item) => item.category === categoryFilter);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      {/* Hero Control Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
              CAT &amp; Upper-Level Reading Gym
            </span>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
              VARC Reading Studio &amp; Unread RC Engine
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Curated from Aeon, Guardian Long Read, Quanta, Nautilus, JSTOR Daily,
              Smithsonian &amp; Project Syndicate. Refreshes every 48 hours.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => loadVault(true)}
              disabled={refreshingQueue}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {refreshingQueue ? "Fetching Fresh Essays..." : "Refresh Queue Now"}
            </button>

            <button
              onClick={startUnreadRcTest}
              disabled={generatingTest || queue.length < 4}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {generatingTest
                ? "Building 4-RC CAT Test..."
                : "Start 4-RC Sectional from Unread (16 Qs)"}
            </button>
          </div>
        </div>

        {/* Sub-Tabs + 48h Timer */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSubTab("queue")}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                subTab === "queue"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              48-Hr Reading Queue ({queue.length})
            </button>
            <button
              onClick={() => setSubTab("bookmarks")}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                subTab === "bookmarks"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Bookmarked ({bookmarks.length})
            </button>
            <button
              onClick={() => setSubTab("archive")}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                subTab === "archive"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Read Archive ({readHistory.length})
            </button>
          </div>

          <span className="text-xs font-semibold text-slate-500">
            Next Auto-Rotation in ~{hoursLeft}h
          </span>
        </div>
      </div>

      {/* Category Filter Pills (for Queue & Bookmarks) */}
      {subTab !== "archive" && (
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            "All",
            "Philosophy & Ethics",
            "Economics & Policy",
            "Science & Tech",
            "Sociology & Culture",
            "Literature & History",
          ].map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                categoryFilter === cat
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Content Grid */}
      {loadingVault ? (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm font-semibold text-slate-500">
          Curating fresh CAT-level essays from your sources...
        </div>
      ) : subTab === "archive" ? (
        <div className="mt-5 space-y-4">
          {readHistory.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No essays marked as read yet. Open any essay from the queue and click
              &ldquo;Mark as Read&rdquo; to save its crisp takeaway here.
            </div>
          ) : (
            readHistory.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full border px-3 py-0.5 text-xs font-bold ${
                      CATEGORY_COLORS[item.category] ||
                      "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {item.category}
                  </span>
                  <span className="text-xs font-bold text-emerald-700">
                    {item.wpm} WPM &bull; Tone: {item.tone} &bull; {item.source}
                  </span>
                </div>
                <h3 className="mt-2 text-base font-extrabold text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  Thesis:{" "}
                  <span className="font-normal text-slate-700">{item.thesis}</span>
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
                  {item.keyArguments.map((arg, idx) => (
                    <li key={idx}>{arg}</li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredList.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No essays in this category right now. Switch to &ldquo;All&rdquo; or
              click &ldquo;Refresh Queue Now&rdquo;.
            </div>
          ) : (
            filteredList.map((essay) => {
              const isBookmarked = bookmarkedIds.has(essay.id);
              return (
                <div
                  key={essay.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full border px-3 py-0.5 text-xs font-bold ${
                          CATEGORY_COLORS[essay.category] ||
                          "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {essay.category}
                      </span>
                      <span className="text-xs font-semibold text-slate-400">
                        {essay.source} &bull; {essay.wordCount} words &bull; ~{Math.max(3, Math.round(essay.wordCount / 210))} min read
                      </span>
                    </div>

                    <h3 className="mt-3 text-lg font-extrabold leading-snug text-slate-900">
                      {essay.title}
                    </h3>

                    <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">
                      {essay.excerpt}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t pt-3.5">
                    <button
                      onClick={() => openReader(essay)}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      Read Essay &rarr;
                    </button>

                    <button
                      onClick={() => toggleBookmark(essay)}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                        isBookmarked
                          ? "border-amber-400 bg-amber-50 text-amber-800"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {isBookmarked ? "Bookmarked" : "Bookmark"}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
