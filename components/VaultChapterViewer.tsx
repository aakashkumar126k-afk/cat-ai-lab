"use client";

import React, { useMemo, useState } from "react";

export type VaultQuestion = {
  id: string;
  section?: string;
  topic?: string;
  chapter?: string;
  questionType?: "MCQ" | "TITA" | string;
  question: string;
  options?: string[] | { A?: string; B?: string; C?: string; D?: string };
  answer?: number;
  correctAnswer?: string;
  titaAnswer?: string;
  explanation?: string;
};

export function classifyChapter(q: VaultQuestion): string {
  if (q.chapter && q.chapter.trim() && q.chapter !== "Geometry") {
    return q.chapter.trim();
  }
  const text = `${q.topic || ""} ${q.question || ""}`.toLowerCase();
  const sec = String(q.section || "").toLowerCase();

  if (sec.includes("varc") || /passage|author|infer|para\s*jumble|odd\s*one|summary/.test(text)) {
    if (/para\s*jumble/.test(text)) return "Para Jumbles";
    if (/summary/.test(text)) return "Para Summary";
    if (/odd\s*one/.test(text)) return "Odd One Out";
    return "Reading Comprehension (RC)";
  }
  if (sec.includes("lrdi") || /arrangement|seating|tournament|venn|di\b|chart|table|graph/.test(text)) {
    if (/venn|set/.test(text)) return "Venn Diagrams & Sets";
    if (/table|chart|graph|data/.test(text)) return "Data Interpretation";
    return "Logical Reasoning Sets";
  }
  if (/mixture|alligation|milk|water|alloy|concentration/.test(text)) return "Mixtures & Alligations";
  if (/train|boat|stream|speed|distance|km\/h|m\/s|relative|race|tsd\b/.test(text)) return "Time, Speed & Distance";
  if (/pipe|cistern|men\b|women|days|hours|efficiency|wages|work/.test(text)) return "Time & Work";
  if (/simple interest|compound interest|\bsi\b|\bci\b|installment/.test(text)) return "SI & CI";
  if (/profit|loss|discount|marked price|\bcp\b|\bsp\b/.test(text)) return "Profit, Loss & Discount";
  if (/percent/.test(text)) return "Percentages";
  if (/ratio|proportion|partnership/.test(text)) return "Ratio & Proportion";
  if (/average|weighted/.test(text)) return "Averages";
  if (/log|logarithm/.test(text)) return "Logarithms";
  if (/quadratic|discriminant|roots?\b/.test(text)) return "Quadratics";
  if (/inequalit|modulus|function|\bap\b|\bgp\b|sequence|series/.test(text)) return "Sequences, Functions & Inequalities";
  if (/triangle|circle|polygon|chord|tangent|area|volume|cone|cylinder|sphere|quadrilateral|geometry|mensuration/.test(text)) {
    return "Geometry & Mensuration";
  }
  if (/remainder|divisib|factor|lcm|hcf|unit digit|prime|factorial|number system/.test(text)) return "Number System";
  if (/permut|combinat|probabilit|set theory/.test(text)) return "Permutation, Combination & Probability";
  return q.topic || q.section || "Uncategorized";
}

function getOptionsList(q: VaultQuestion): string[] {
  if (Array.isArray(q.options)) return q.options;
  if (q.options && typeof q.options === "object") {
    return [q.options.A ?? "", q.options.B ?? "", q.options.C ?? "", q.options.D ?? ""];
  }
  return [];
}

function getAnswerLabel(q: VaultQuestion): string {
  if (q.questionType === "TITA") return q.titaAnswer || "TITA";
  if (typeof q.answer === "number" && q.answer >= 0 && q.answer <= 3) {
    return String.fromCharCode(65 + q.answer);
  }
  return q.correctAnswer || "A";
}

function formatQuestionsAsText(items: VaultQuestion[]): string {
  return items
    .map((q, idx) => {
      const ch = classifyChapter(q);
      const opts = getOptionsList(q);
      const optBlock =
        q.questionType === "TITA"
          ? ""
          : `\nA) ${opts[0] || ""}\nB) ${opts[1] || ""}\nC) ${opts[2] || ""}\nD) ${opts[3] || ""}`;
      const exp = q.explanation ? `\nExplanation: ${q.explanation}` : "";
      return `Q${idx + 1}. [${ch}] ${q.question}${optBlock}\nAnswer: ${getAnswerLabel(q)}${exp}`;
    })
    .join("\n\n---\n\n");
}

type Props = {
  questions: VaultQuestion[];
  onRefresh?: () => void;
  onClose?: () => void;
};

export default function VaultChapterViewer({ questions, onRefresh, onClose }: Props) {
  const [selectedChapter, setSelectedChapter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [compact, setCompact] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const chapterBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      const ch = classifyChapter(q);
      map.set(ch, (map.get(ch) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [questions]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return questions.filter((q) => {
      const ch = classifyChapter(q);
      if (selectedChapter !== "ALL" && ch !== selectedChapter) return false;
      if (!s) return true;
      return `${q.id} ${q.question} ${q.topic || ""} ${ch}`.toLowerCase().includes(s);
    });
  }, [questions, selectedChapter, search]);

  async function handleCopyFiltered() {
    await navigator.clipboard.writeText(formatQuestionsAsText(filtered));
    setCopiedMsg(`${filtered.length} filtered questions copied!`);
    setTimeout(() => setCopiedMsg(null), 2500);
  }

  function downloadFile(content: string, ext: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vault_${selectedChapter.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handlePrintPdf() {
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) return;
    const html = filtered
      .map((q, i) => {
        const ch = classifyChapter(q);
        const opts = getOptionsList(q);
        return `<div style="margin-bottom:16px;padding-bottom:10px;border-bottom:1px solid #ddd;">
          <p><strong>#${i + 1} [${ch}]</strong> ${q.question}</p>
          ${q.questionType === "TITA" ? "" : `<p>A: ${opts[0] || ""} | B: ${opts[1] || ""} | C: ${opts[2] || ""} | D: ${opts[3] || ""}</p>`}
          <p><strong>Answer:</strong> ${getAnswerLabel(q)}</p>
        </div>`;
      })
      .join("");
    win.document.write(`<html><body><h2>Vault Export (${selectedChapter} · ${filtered.length})</h2>${html}<script>window.onload=()=>window.print();</script></body></html>`);
    win.document.close();
  }

  const handleResetVault = async () => {
    const ok = window.confirm(
      "Kya aapne saare questions download kar liye hain?\nReset karne par vault 0 ho jayega (local backup automatically save hoga)."
    );
    if (!ok) return;
    try {
      const res = await fetch("/api/harvest", { method: "DELETE" });
      if (res.ok) {
        window.location.reload();
      } else {
        alert("Reset failed. Please try again.");
      }
    } catch {
      alert("Reset error. Server check karo.");
    }
  };


  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-lg font-bold">
            Saved Vault Questions ({filtered.length} / {questions.length})
          </h3>
          <p className="text-xs text-slate-400">Chapter-wise breakdown, filter, copy, TXT/JSON &amp; PDF export</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setCompact((v) => !v)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold">
            Compact: {compact ? "ON" : "OFF"}
          </button>
          <button onClick={handleCopyFiltered} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold">
            Copy Filtered
          </button>
          <button onClick={() => downloadFile(formatQuestionsAsText(filtered), "txt", "text/plain;charset=utf-8")} className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold">
            Download TXT
          </button>
          <button onClick={() => downloadFile(JSON.stringify(filtered, null, 2), "json", "application/json")} className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold">
            Download JSON
          </button>
          <button onClick={handlePrintPdf} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold">
            Download PDF
          </button>
          <button
            onClick={handleResetVault}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition"
          >
            Reset Vault (0)
          </button>
          {onRefresh && (
            <button onClick={onRefresh} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold">
              Refresh
            </button>
          )}
          {onClose && (
            <button onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold">
              Close
            </button>
          )}
        </div>
      </div>

      {copiedMsg && (
        <div className="mt-3 rounded-lg bg-emerald-950 px-3 py-2 text-xs text-emerald-300">{copiedMsg}</div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          onClick={() => setSelectedChapter("ALL")}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${selectedChapter === "ALL" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"}`}
        >
          All ({questions.length})
        </button>
        {chapterBreakdown.map(([ch, count]) => (
          <button
            key={ch}
            onClick={() => setSelectedChapter(ch)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${selectedChapter === ch ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"}`}
          >
            {ch} ({count})
          </button>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <select
          value={selectedChapter}
          onChange={(e) => setSelectedChapter(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
        >
          <option value="ALL">All Chapters ({questions.length})</option>
          {chapterBreakdown.map(([ch, count]) => (
            <option key={ch} value={ch}>
              {ch} ({count})
            </option>
          ))}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search keyword, chapter, or ID..."
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
        />
      </div>

      <div className="mt-4 min-h-[320px] max-h-[58vh] space-y-3 overflow-y-auto pr-1">
        {filtered.map((q, idx) => {
          const ch = classifyChapter(q);
          const opts = getOptionsList(q);
          return (
            <div key={q.id || idx} className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="text-xs text-indigo-300">
                #{idx + 1} · ID: {q.id} · <span className="font-semibold text-amber-300">{ch}</span>
              </div>
              <p className="mt-1.5 text-sm text-slate-100">{q.question}</p>
              {q.questionType !== "TITA" && opts.some(Boolean) && (
                <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {["A", "B", "C", "D"].map((letter, i) => (
                    <div key={letter} className="rounded bg-slate-950 px-3 py-1.5 text-xs text-slate-300">
                      <span className="font-bold text-amber-400">{letter}:</span> {opts[i]}
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2 text-xs font-semibold text-emerald-400">
                Answer: {getAnswerLabel(q)}
              </div>
              {q.explanation && (
                <div className="mt-1.5 text-xs text-slate-400">{q.explanation}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
