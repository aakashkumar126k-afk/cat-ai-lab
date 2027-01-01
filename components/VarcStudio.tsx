"use client";

function renderHighlightedParagraph(
  text: string,
  isArchive: boolean,
  keyLines?: string[]
) {
  if (!text) return "";
  if (!isArchive || !Array.isArray(keyLines) || keyLines.length === 0) {
    return text;
  }

  let nodes: React.ReactNode[] = [text];
  for (const rawLine of keyLines.slice(0, 6)) {
    const line = String(rawLine || "").trim();
    if (line.length < 18) continue;

    const nextNodes: React.ReactNode[] = [];
    nodes.forEach((node, nIdx) => {
      if (typeof node !== "string") {
        nextNodes.push(node);
        return;
      }
      const lower = node.toLowerCase();
      const idx = lower.indexOf(line.toLowerCase());
      if (idx === -1) {
        nextNodes.push(node);
        return;
      }
      const before = node.slice(0, idx);
      const match = node.slice(idx, idx + line.length);
      const after = node.slice(idx + line.length);
      if (before) nextNodes.push(before);
      nextNodes.push(
        <mark
          key={`hl-${nIdx}-${idx}`}
          className="rounded bg-amber-100 px-1 py-0.5 font-medium text-slate-900"
        >
          {match}
        </mark>
      );
      if (after) nextNodes.push(after);
    });
    nodes = nextNodes;
  }
  return nodes;
}

export interface VarcAnalysis {
  shortSummary: string;
  mainContext: string;
  authorPov: string;
  centralIdea: string;
  criticism: string;
  tone: string;
}
import { verifyCatEssay } from "../lib/catEssayVerifier";
import { formatRcMockForClipboard } from "@/lib/rcMockClipboard";
import { ROTATION_WINDOW_MS, essayFingerprint, legacyEssayFingerprint } from "@/lib/varcSources";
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
  imageUrl?: string;
  articleImages?: Array<{ url: string; alt?: string; caption?: string }>;
  excerpt: string;
  wordCount: number;
  provenance?: "publisher_article" | "synthetic_practice" | "legacy_unverified";
  analysis?: VarcAnalysis;
  addedAt: number;
  publishedAt?: string;
  fetchedAt?: string;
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

function readerImageIdentity(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    let path = decodeURIComponent(parsed.pathname).toLowerCase();
    const dot = path.lastIndexOf('.');
    if (dot >= 0) path = path.slice(0, dot);
    const slash = path.lastIndexOf('/');
    const base = path.slice(slash + 1);
    const dash = Math.max(base.lastIndexOf('-'), base.lastIndexOf('_'));
    if (dash > 0) {
      const suffix = base.slice(dash + 1);
      if (/^\\d{2,4}x\\d{2,4}$/.test(suffix) || /^\\d{2,4}w$/.test(suffix)) path = path.slice(0, slash + 1) + base.slice(0, dash);
    }
    return path;
  } catch {
    return rawUrl.toLowerCase().split('?')[0].split('#')[0];
  }
}

function cleanReaderParagraphs(raw: string): string[] {
  const decoded = (raw || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\r\n/g, "\n");

  const paras = decoded
    .split(/\n{2,}|(?<=\.)\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

  return paras.length > 0 ? paras : [decoded.trim()].filter(Boolean);
}


function renderArchiveBreakdown(essay: VarcEssay) {
  return (
    <div className="lg:col-span-12 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-stone-800">
      <div className="font-bold text-amber-900">Archive Breakdown (Safe Mode)</div>
      <p className="mt-1">{String(essay?.title || "Untitled")}</p>
    </div>
  );
}


function getSeenEssaySet(): Set<string> {
  try {
    const raw = localStorage.getItem("cat_ai_lab_seen_essays_v1");
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function markEssaysAsSeen(items: Array<{ id?: string; title?: string; source?: string; url?: string }>) {
  try {
    const set = getSeenEssaySet();
    for (const item of items) {
      if (item?.id) set.add(String(item.id));
      set.add(essayFingerprint(item || {}));
    }
    localStorage.setItem("cat_ai_lab_seen_essays_v1", JSON.stringify(Array.from(set)));
  } catch {}
}


const CYCLE_48H_MS = 48 * 60 * 60 * 1000;
const SEEN_LEDGER_KEY = "cat_ai_lab_seen_essays_v1";
const CYCLE_DEADLINE_KEY = "cat_ai_lab_48h_deadline_v1";
const SHOWN_LEDGER_KEY = "cat_ai_lab_shown_essays_v1";

function getShownEssaySet(): Set<string> {
  try {
    const raw = localStorage.getItem(SHOWN_LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - CYCLE_48H_MS;
    const valid = Array.isArray(parsed) ? parsed.filter((entry: { key?: string; at?: number }) => entry && typeof entry.key === "string" && Number(entry.at) >= cutoff) : [];
    localStorage.setItem(SHOWN_LEDGER_KEY, JSON.stringify(valid));
    return new Set(valid.map((entry: { key: string }) => entry.key));
  } catch { return new Set(); }
}

function markEssaysAsShown(items: Array<{ id?: string; title?: string; source?: string; url?: string }>) {
  try {
    const now = Date.now();
    const cutoff = now - CYCLE_48H_MS;
    const raw = localStorage.getItem(SHOWN_LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const entries: Array<{ key: string; at: number }> = Array.isArray(parsed) ? parsed.filter((entry: { key?: string; at?: number }) => entry && typeof entry.key === "string" && Number(entry.at) >= cutoff) : [];
    const keys = new Set(entries.map((entry) => entry.key));
    for (const item of items) {
      const keysToAdd = [String(item?.id || ""), essayFingerprint(item || {}), legacyEssayFingerprint(item || {})].filter(Boolean);
      for (const key of keysToAdd) if (!keys.has(key)) { entries.push({ key, at: now }); keys.add(key); }
    }
    localStorage.setItem(SHOWN_LEDGER_KEY, JSON.stringify(entries));
  } catch {}
}
function formatHms(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(safe / 3600)).padStart(2, "0");
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
  const sec = String(safe % 60).padStart(2, "0");
  return `${h}:${m}:${sec}`;
}


function cardPreviewText(raw: string): string {
  const cleaned = String(raw || "")
    .replace(/^An editorially independent publication supported by the Simons Foundation\.[\s\S]*?(?=\n\n|[A-Z][a-z]+\s+(?:was|is|are|have|has|had|wrote|argued|claimed|began|turned)\b)/i, "")
    .replace(/^Create a reading list by clicking the Read Later icon[^.]*\.\s*/gi, "")
    .replace(/^Click to tell Google to prioritize [^.]+?\.\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 260 ? cleaned.slice(0, 260).replace(/\s+\S*$/, "") + "..." : cleaned;
}


function toShortCardPreview(raw: string): string {
  const clean = String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= 240) return clean;
  const cut = clean.slice(0, 240);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut) + "...";
}

function toReaderParagraphs(raw: string): string[] {
  const clean = String(raw || "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!clean) return [];
  const existing = clean.split(/\n\n+/).map((x) => x.trim()).filter(Boolean);
  if (existing.length >= 3) return existing;

  const words = clean.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let buf: string[] = [];
  for (const w of words) {
    buf.push(w);
    if (buf.length >= 135 && /[.!?]["”']?$/.test(w)) {
      out.push(buf.join(" "));
      buf = [];
    }
  }
  if (buf.length) out.push(buf.join(" "));
  return out;
}

export default function VarcStudio() {
  const [subTab, setSubTab] = useState<"queue" | "bookmarks" | "archive">("queue");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [fontScale, setFontScale] = useState<"sm" | "md" | "lg">("md");
  const [queue, setQueue] = useState<VarcEssay[]>([]);
  const [bookmarks, setBookmarks] = useState<VarcEssay[]>([]);
  const [readHistory, setReadHistory] = useState<ReadEssayRecord[]>([]);
  const [msRemaining, setMsRemaining] = useState<number>(0);
  const [cycleRemaining, setCycleRemaining] = useState<number>(CYCLE_48H_MS);
  const [loadingVault, setLoadingVault] = useState<boolean>(true);
  const [refreshingQueue, setRefreshingQueue] = useState<boolean>(false);
  const [refreshError, setRefreshError] = useState<string>("");
  const [feedSourceStats, setFeedSourceStats] = useState<Array<{
    source: string; discovered: number; accepted: number; rejected: number; rejectionReasons?: string[];
  }>>([]);
  const [persistentLedgerEnabled, setPersistentLedgerEnabled] = useState<boolean | null>(null);

  // Reader State
  const [activeEssay, setActiveEssay] = useState<VarcEssay | null>(null);

  const fetchFresh48hBatch = async (forceNew = false): Promise<VarcEssay[]> => {
    const batchKey = "cat_ai_lab_48h_batch_v7";
    const now = Date.now();

    try {
      if (forceNew) {
        localStorage.removeItem(batchKey);
      } else {
        const cachedRaw = localStorage.getItem(batchKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached?.expiresAt > now && Array.isArray(cached?.essays) && cached.essays.length > 0) {
            // Reconcile a valid browser-cached batch into the independent server RC
            // library as well. This covers batches cached before the archive write
            // completed or before the independent library was introduced.
            const cachedEssays = cached.essays.filter((essay: VarcEssay) =>
              essay?.provenance === "publisher_article" && Boolean(essay.id && essay.url && essay.excerpt)
            );
            if (cachedEssays.length > 0) {
              const archiveResponse = await fetch("/api/varc", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                cache: "no-store",
                body: JSON.stringify({ action: "archive_for_rc", essays: cachedEssays }),
              });
              if (!archiveResponse.ok) {
                const archiveFailure = await archiveResponse.json().catch(() => ({}));
                throw new Error(archiveFailure?.error || "The cached essays could not be reconciled with the independent RC library.");
              }
            }
            return cached.essays as VarcEssay[];
          }
        }
      }

      // Exclude only essays the user has actually completed, not essays merely fetched.
      // Combine the permanent local seen ledger with the server-synced read archive.
      // This prevents a completed essay from returning even if the archive request is temporarily unavailable.
      let seenIds: string[] = Array.from(new Set([...getSeenEssaySet(), ...getShownEssaySet()]));
      try {
        const historyRaw = localStorage.getItem("cat_ai_lab_varc_history_v1");
        const history = historyRaw ? JSON.parse(historyRaw) : [];
        if (Array.isArray(history)) {
          seenIds = Array.from(new Set([
            ...seenIds,
            ...history.flatMap((item: { id?: string; title?: string; source?: string; url?: string }) => [
              ...(item?.id ? [String(item.id)] : []),
              essayFingerprint(item || {}),
            ]),
          ]));
        }
      } catch {
        // Keep the local seen ledger if the archive cache is malformed.
      }

      // A manual refresh must exclude the current unread queue as well as
      // completed reads; otherwise the API can return the exact same six
      // essays and make Refresh appear to do nothing.
      if (forceNew) {
        seenIds = Array.from(new Set([
          ...seenIds,
          ...queue.flatMap((item) => [
            String(item.id || ""),
            essayFingerprint(item),
          ]).filter(Boolean),
        ]));
      }

      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 70000);
      let res: Response;
      try {
        res = await fetch("/api/varc-feed", {
          signal: ctrl.signal,
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seenIds, count: 6 }),
        });
      } finally {
        clearTimeout(tid);
      }

      if (!res.ok) throw new Error(`VARC feed request failed (HTTP ${res.status}).`);
      const data = await res.json();
      if (data?.error) throw new Error(String(data.error));
      setFeedSourceStats(Array.isArray(data?.sourceStats) ? data.sourceStats : []);
      setPersistentLedgerEnabled(typeof data?.persistentLedgerEnabled === "boolean" ? data.persistentLedgerEnabled : null);
      const rawEssays = Array.isArray(data?.essays) ? data.essays : [];
      // Final client-side guard: stable source+title fingerprints prevent a
      // previously displayed essay returning if a feed changes its URL or ID.
      const excludedKeys = new Set(seenIds);
      const freshOnly = rawEssays.filter((essay: VarcEssay) => {
        const stableKey = essayFingerprint(essay);
        const legacyKey = legacyEssayFingerprint(essay);
        const id = String(essay?.id || "");
        if (excludedKeys.has(stableKey) || excludedKeys.has(legacyKey) || (id && excludedKeys.has(id))) return false;
        excludedKeys.add(stableKey);
        excludedKeys.add(legacyKey);
        if (id) excludedKeys.add(id);
        return true;
      });
      if (Number(data?.shortfall) > 0) {
        const rejected = Array.isArray(data?.diagnostics)
          ? data.diagnostics.filter((item: { status?: string }) => item.status === "rejected").slice(0, 4)
          : [];
        const reasons = rejected
          .map((item: { source?: string; detail?: string }) => `${item.source || "Source"}: ${item.detail || "not eligible"}`)
          .join(" | ");
        setRefreshError(
          `Only ${rawEssays.length} of 6 eligible essays were found. ${reasons ? `Rejections: ${reasons}` : "More distinct-source articles are needed."}`
        );
      } else if (forceNew) {
        setRefreshError(`Refresh complete: ${rawEssays.length} eligible essays found from distinct publications.`);
      }

      // Client-side integrity gate: complete source-linked publisher articles,
      // and never more than one essay from the same publication.
      const sourceSet = new Set<string>();
      const essays = freshOnly.filter((essay: VarcEssay) => {
        const text = String(essay?.excerpt || "");
        const words = text.trim().split(/\s+/).filter(Boolean).length;
        const source = String(essay?.source || "").trim().toLowerCase();
        if (essay.provenance !== "publisher_article" || !source || sourceSet.has(source) || words < 1 || words !== Number(essay.wordCount)) {
          return false;
        }
        sourceSet.add(source);
        return true;
      });

      if (essays.length < 6 && rawEssays.length > essays.length) {
        setRefreshError((current) => current || `The feed returned ${rawEssays.length} essays, but the browser's final integrity check accepted only ${essays.length}. At least one passage had a word-count, duplicate-source, or metadata mismatch.`);
      }

      if (essays.length > 0) {
        // Keep every previously displayed publisher essay in the server-side RC pool.
        // This archive is independent of the six-item reading queue.
        const archiveResponse = await fetch("/api/varc", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "archive_for_rc", essays }),
        });
        if (!archiveResponse.ok) {
          const archiveFailure = await archiveResponse.json().catch(() => ({}));
          throw new Error(archiveFailure?.error || "The essays could not be saved to the independent RC library. The new feed batch was not accepted.");
        }
        // Record every delivered essay, not only completed reads, so unread essays do not resurface after queue replacement.
        markEssaysAsShown(essays);
        localStorage.setItem(batchKey, JSON.stringify({
          essays,
          expiresAt: now + ROTATION_WINDOW_MS,
        }));
      }
      return essays as VarcEssay[];
    } catch (error) {
      throw error;
    }
  };

  const [aiAnalysisMap, setAiAnalysisMap] = useState<Record<string, VarcAnalysis & { keyLines?: string[] }>>({});
  const [aiAnalysisLoading, setAiAnalysisLoading] = useState<boolean>(false);
  const [aiAnalysisError, setAiAnalysisError] = useState<string>("");
  const [readSeconds, setReadSeconds] = useState<number>(0);
  const [selectedSnippet, setSelectedSnippet] = useState<string>("");
  const [explainerLoading, setExplainerLoading] = useState<boolean>(false);
  const [explainerError, setExplainerError] = useState<string>("");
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
  const [rcCopyStatus, setRcCopyStatus] = useState<"idle" | "copied" | "error">("idle");

  async function loadVault(forceRefresh = false) {
    if (forceRefresh) setRefreshingQueue(true);
    else setLoadingVault(true);
    setRefreshError("");

    try {
      // Load saved metadata from the legacy vault, but never use its queue:
      // that queue can contain repeated-source editorial filler.
      const metaRes = await fetch(`/api/varc?t=${Date.now()}`, { cache: "no-store" });
      if (metaRes.ok) {
        const meta = await metaRes.json();
        setBookmarks(Array.isArray(meta.bookmarks) ? meta.bookmarks : []);
        if (Array.isArray(meta.readHistory)) {
          setReadHistory(meta.readHistory);
          try {
            localStorage.setItem("cat_ai_lab_varc_history_v1", JSON.stringify(meta.readHistory));
          } catch {}
        } else {
          try {
            const cachedHistory = localStorage.getItem("cat_ai_lab_varc_history_v1");
            setReadHistory(cachedHistory ? JSON.parse(cachedHistory) : []);
          } catch {
            setReadHistory([]);
          }
        }
      }

      const fresh = await fetchFresh48hBatch(forceRefresh);
      if (fresh.length > 0) {
        setQueue(fresh);
        return;
      }

      if (forceRefresh) {
        // fetchFresh48hBatch already reports server-side rejection diagnostics.
        // Do not overwrite that useful explanation with a generic message.
        setRefreshError((current) => current || "No new eligible essays from distinct publications are available right now. Your current queue has been kept.");
      } else {
        setQueue([]);
        setRefreshError("The live feed did not return enough complete, verified publisher articles. Please try Refresh Essays again later.");
      }
    } catch (error) {
      setRefreshError(
        error instanceof Error ? error.message : "Unable to load essays. Please try again."
      );
      if (!forceRefresh) setQueue([]);
    } finally {
      setLoadingVault(false);
      setRefreshingQueue(false);
    }
  }

  useEffect(() => {
    let deadline = 0;
    try {
      const stored = Number(localStorage.getItem(CYCLE_DEADLINE_KEY) || 0);
      deadline = stored > Date.now() ? stored : Date.now() + CYCLE_48H_MS;
      localStorage.setItem(CYCLE_DEADLINE_KEY, String(deadline));
    } catch {
      deadline = Date.now() + CYCLE_48H_MS;
    }

    let refreshingAtExpiry = false;
    const tick = () => {
      const remaining = Math.max(0, deadline - Date.now());
      setCycleRemaining(remaining);
      if (remaining === 0 && !refreshingAtExpiry) {
        refreshingAtExpiry = true;
        // Keep the timer at 00:00:00 while refreshing. Start the next 48-hour
        // window only after the refresh settles, preventing repeated requests
        // every second while the network request is still in flight.
        void loadVault(true).finally(() => {
          deadline = Date.now() + CYCLE_48H_MS;
          try {
            localStorage.setItem(CYCLE_DEADLINE_KEY, String(deadline));
          } catch {}
          refreshingAtExpiry = false;
          setCycleRemaining(CYCLE_48H_MS);
        });
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    loadVault(false);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("cat_ai_lab_varc_ai_analysis_v1");
      if (saved) setAiAnalysisMap(JSON.parse(saved));
    } catch {}
  }, []);

  useEffect(() => {
    if (!activeEssay) return;
    const isArch = subTab === "archive" || readHistory.some((r) => r.id === activeEssay.id);
    if (!isArch) return;
    const cached = aiAnalysisMap[activeEssay.id];
    if (cached?.centralIdea?.trim() && cached?.shortSummary?.trim()) return;

    let cancelled = false;
    setAiAnalysisLoading(true);
    setAiAnalysisError("");

    fetch("/api/varc-analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: activeEssay.title,
        source: activeEssay.source,
        category: activeEssay.category,
        excerpt: activeEssay.excerpt,
      }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to analyze essay");
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setAiAnalysisMap((prev) => {
          const next = { ...prev, [activeEssay.id]: data };
          try {
            localStorage.setItem("cat_ai_lab_varc_ai_analysis_v1", JSON.stringify(next));
          } catch {}
          return next;
        });
      })
      .catch((err) => {
        if (!cancelled) setAiAnalysisError(String(err?.message || "AI analysis unavailable"));
      })
      .finally(() => {
        if (!cancelled) setAiAnalysisLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeEssay, subTab, readHistory]);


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

  async function explainSnippet(text: string) {
    if (!activeEssay || !text || text.length < 2 || text.length > 450) return;
    setSelectedSnippet(text);
    setExplainerLoading(true);
    setExplainerError("");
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Explainer request failed (HTTP ${res.status})`);
      }
      if (!data?.simpleMeaning) {
        throw new Error("The AI returned an incomplete explanation. Please try again.");
      }
      setExplainerResult({
        type: data.type === "word" ? "word" : "sentence",
        simpleMeaning: String(data.simpleMeaning),
        easySynonymsOrTakeaway: String(data.easySynonymsOrTakeaway || ""),
      });
    } catch (error) {
      setExplainerError(error instanceof Error ? error.message : "Could not explain this selection. Please try again.");
    } finally {
      setExplainerLoading(false);
    }
  }

  async function handleTextSelection() {
    if (!activeEssay) return;
    // Mobile browsers can finalize the selection just after touchend.
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    const selection = window.getSelection();
    const text = selection ? selection.toString().trim() : "";
    const selectedNode = selection?.anchorNode;
    // Ignore selections outside the article (browser chrome, side panel, controls).
    // This prevents accidental explainer requests with unrelated page text.
    if (!selectedNode || !passageContainerRef.current?.contains(selectedNode)) return;
    if (!text || text.length < 2 || text.length > 450 || (text === selectedSnippet && !explainerError)) return;
    await explainSnippet(text);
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

      markEssaysAsSeen([activeEssay]);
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
        const nextQueue = Array.isArray(updated.queue)
          ? updated.queue
          : queue.filter((q) => q.id !== record.id);
        const mergedHistory = [
          record,
          ...((Array.isArray(updated.readHistory) ? updated.readHistory : readHistory) as ReadEssayRecord[]).filter(
            (r: ReadEssayRecord) => r.id !== record.id
          ),
        ];
        setQueue(nextQueue);
        setBookmarks(Array.isArray(updated.bookmarks) ? updated.bookmarks : bookmarks);
        setReadHistory(mergedHistory);
        try {
          localStorage.setItem("cat_ai_lab_varc_history_v1", JSON.stringify(mergedHistory));
        } catch {}
      } else {
        const fallbackHistory = [record, ...readHistory.filter((r) => r.id !== record.id)];
        setQueue((prev) => prev.filter((q) => q.id !== record.id));
        setReadHistory(fallbackHistory);
        try {
          localStorage.setItem("cat_ai_lab_varc_history_v1", JSON.stringify(fallbackHistory));
        } catch {}
      }

      setJustCompletedSummary(record);
    } finally {
      setMarkingRead(false);
    }
  }

  async function startUnreadRcTest() {
    // RC generation uses the independent server-side essay library, not only
    // the six visible queue items. Previously displayed essays remain eligible
    // until a successful RC generation consumes them permanently.
    let pool: VarcEssay[] = [];
    try {
      // Backfill essays already present in the current queue, bookmarks and
      // read archive so the independent pool includes the user's existing history.
      const archiveRes = await fetch("/api/varc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive_for_rc", essays: [...queue, ...bookmarks, ...readHistory] }),
      });
      if (!archiveRes.ok) throw new Error("Could not safely archive previously displayed essays for RC generation.");
      const poolRes = await fetch("/api/varc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get_rc_pool" }),
        cache: "no-store",
      });
      if (!poolRes.ok) throw new Error("Could not load the RC essay library.");
      const poolData = await poolRes.json();
      pool = Array.isArray(poolData.essays) ? poolData.essays : [];
    } catch (error) {
      alert(error instanceof Error ? error.message : "Could not load the RC essay library. Please retry.");
      return;
    }
    if (pool.length < 4) {
      alert("Only " + pool.length + " unused eligible essays are available for RC generation. Refresh the feed to add more essays.");
      return;
    }

    // The server requires four distinct publisher sources. Prefer category
    // diversity within that constraint; never choose repeated publications.
    const chosen: VarcEssay[] = [];
    const usedSources = new Set<string>();
    const usedCats = new Set<string>();
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const sourceKey = (item: VarcEssay) => String(item.source || "").trim().toLowerCase();

    // First pass: four different sources and, where possible, four categories.
    for (const item of shuffled) {
      if (chosen.length >= 4) break;
      const source = sourceKey(item);
      if (!source || usedSources.has(source)) continue;
      if (!usedCats.has(item.category)) {
        chosen.push(item);
        usedSources.add(source);
        usedCats.add(item.category);
      }
    }
    // Second pass: fill any remaining slots with a new source, even if its
    // category repeats. Publication diversity is mandatory; category diversity
    // is only a preference.
    for (const item of shuffled) {
      if (chosen.length >= 4) break;
      const source = sourceKey(item);
      if (!source || usedSources.has(source)) continue;
      chosen.push(item);
      usedSources.add(source);
      usedCats.add(item.category);
    }
    if (chosen.length !== 4) {
      alert("Four unread essays from four different publications are not currently available. Refresh the RC pool and try again.");
      return;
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
        const failure = await res.json().catch(() => ({}));
        const details = Array.isArray(failure?.validationErrors)
          ? failure.validationErrors
              .filter((item: unknown): item is string => typeof item === "string" && Boolean(item.trim()))
              .slice(0, 3)
          : [];
        const message =
          (typeof failure?.error === "string" && failure.error.trim()
            ? failure.error
            : "RC test generation failed (HTTP " + res.status + "). Please retry.") +
          (details.length ? "\n\nValidation details:\n• " + details.join("\n• ") : "");
        alert(message);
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
      if (!consumeRes.ok) {
        const failure = await consumeRes.json().catch(() => ({}));
        alert(
          (typeof failure?.error === "string" && failure.error.trim())
            ? "The RC questions were generated, but the essays could not be permanently retired. The test has not been opened. Please retry after the vault is available."
            : "The RC questions were generated, but permanent essay-consumption could not be confirmed. The test has not been opened."
        );
        return;
      }
      const updated = await consumeRes.json();
      setQueue(updated.queue || []);
      setBookmarks(updated.bookmarks || []);

      setRcTestPassages(passages);
      setRcCopyStatus("idle");
      setActivePassageIdx(0);
      setActiveQuestionIdx(0);
      setRcAnswers({});
      setRcSubmitted(false);
      setRcSecondsLeft(40 * 60);
    } finally {
      setGeneratingTest(false);
    }
  }

  async function handleCopyAllRcQuestions() {
    if (!rcTestPassages?.length) return;

    const content = formatRcMockForClipboard(rcTestPassages, rcAnswers);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = content;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        textarea.style.pointerEvents = "none";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) throw new Error("Clipboard access was denied.");
      }
      setRcCopyStatus("copied");
    } catch {
      setRcCopyStatus("error");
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAllRcQuestions}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-bold text-indigo-800 transition hover:bg-indigo-100"
              title="Copy all four passages and sixteen questions without the answer key"
            >
              {rcCopyStatus === "copied" ? "Copied RC + Questions" : "Copy All RC + Questions"}
            </button>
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

            {rcCopyStatus === "error" && (
              <span className="text-xs font-semibold text-red-600" role="status">
                Clipboard blocked — allow clipboard access and retry.
              </span>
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
                <p key={idx}>{renderHighlightedParagraph(String(para || ""), Boolean((activeEssay as VarcEssay | null)?.id && (subTab === "archive" || readHistory.some((r) => r.id === (activeEssay as VarcEssay | null)?.id))))}</p>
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
                      "border-indigo-600 bg-indigo-50 text-[#222a36] font-semibold";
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
      <div className="varc-reader-view min-h-screen w-full px-4 py-6 sm:px-6 lg:px-8">
        <div className="varc-reader-container mx-auto max-w-7xl">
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

        {/* AI Editorial Breakdown Card (Only in Read Archive) */}
        {activeEssay && (subTab === "archive" || readHistory.some((r) => r.id === activeEssay.id)) && (
          <div className="mb-6 rounded-2xl border border-[#dfd7c8] bg-[#f7f4ee] p-5 text-sm text-[#292524] shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#dfd7c8] pb-2.5">
              <span className="text-xs font-extrabold uppercase tracking-widest text-[#78350f]">
                AI Editorial Breakdown
              </span>
              <span className="rounded-full border border-[#e7e0d3] bg-white px-3 py-0.5 text-xs font-semibold text-[#57534e]">
                {aiAnalysisLoading
                  ? "Analyzing with AI..."
                  : `Tone: ${aiAnalysisMap[activeEssay.id]?.tone || "Loading..."}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!activeEssay) return;
                  setAiAnalysisMap((prev) => {
                    const next = { ...prev };
                    delete next[activeEssay.id];
                    try {
                      localStorage.setItem("cat_ai_lab_varc_ai_analysis_v1", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                  setAiAnalysisError("");
                  setAiAnalysisLoading(true);
                  fetch("/api/varc-analyze", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      title: activeEssay.title,
                      source: activeEssay.source,
                      category: activeEssay.category,
                      excerpt: activeEssay.excerpt,
                    }),
                  })
                    .then(async (r) => {
                      const d = await r.json();
                      if (!r.ok) throw new Error(d.error || "Failed to analyze");
                      return d;
                    })
                    .then((d) => {
                      setAiAnalysisMap((prev) => {
                        const next = { ...prev, [activeEssay.id]: d };
                        try {
                          localStorage.setItem("cat_ai_lab_varc_ai_analysis_v1", JSON.stringify(next));
                        } catch {}
                        return next;
                      });
                    })
                    .catch((e) => setAiAnalysisError(String(e?.message || "AI analysis failed")))
                    .finally(() => setAiAnalysisLoading(false));
                }}
                className="rounded-full border border-amber-300 bg-amber-50 px-3 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Re-analyze with AI
              </button>
            </div>

            {aiAnalysisError && (
              <p className="rounded-lg bg-rose-50 p-3 text-xs font-medium text-rose-700">
                {aiAnalysisError}
              </p>
            )}

            {aiAnalysisLoading && !aiAnalysisMap[activeEssay.id] && (
              <p className="text-xs text-slate-600">
                Gemini is reading this essay to extract Main Idea, Author POV, Tone, Summary &amp; key lines...
              </p>
            )}

            {aiAnalysisMap[activeEssay.id] && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-[#e7e0d3] bg-white p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400e]">Main Idea</div>
                    <p className="mt-1 leading-relaxed text-slate-800">{aiAnalysisMap[activeEssay.id].centralIdea}</p>
                  </div>
                  <div className="rounded-xl border border-[#e7e0d3] bg-white p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400e]">Author POV</div>
                    <p className="mt-1 leading-relaxed text-slate-800">{aiAnalysisMap[activeEssay.id].authorPov}</p>
                  </div>
                  <div className="rounded-xl border border-[#e7e0d3] bg-white p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400e]">Short Summary</div>
                    <p className="mt-1 leading-relaxed text-slate-800">{aiAnalysisMap[activeEssay.id].shortSummary}</p>
                  </div>
                  <div className="rounded-xl border border-[#e7e0d3] bg-white p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#92400e]">Main Context</div>
                    <p className="mt-1 leading-relaxed text-slate-800">{aiAnalysisMap[activeEssay.id].mainContext}</p>
                  </div>
                </div>
                <div className="rounded-xl border border-amber-900/15 bg-amber-50/80 p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900">Criticism &amp; Counterpoints</div>
                  <p className="mt-1 leading-relaxed text-slate-800">{aiAnalysisMap[activeEssay.id].criticism}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Two-Column Reader + Sticky Side Easy-English Box */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Passage Text (2 cols) */}
          <div
            ref={passageContainerRef}
            onMouseUp={handleTextSelection}
            onTouchEnd={handleTextSelection}
            className="varc-reader-paper rounded-2xl border p-7 shadow-sm"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {activeEssay.source} &bull; {activeEssay.wordCount} words
            </p>
            <div className="mt-1.5 flex flex-col gap-4">
              <h1 className="min-w-0 flex-1 text-2xl font-extrabold leading-snug text-slate-900">
                {activeEssay.title}
              </h1>
            </div>
              {/* Easy-English Explainer pinned above the reading passage */}
          <div className="varc-reader-explainer-sticky">
            <div className="varc-reader-side rounded-2xl border p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-indigo-950">
                  Easy-English Explainer
                </h3>
                <span className="rounded-md bg-[#e8dfcf] px-2 py-0.5 text-[11px] font-bold text-[#6d563a]">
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

                  {explainerError && (
                    <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3">
                      <p className="text-xs leading-5 text-rose-700">{explainerError}</p>
                      <button
                        type="button"
                        onClick={() => void explainSnippet(selectedSnippet)}
                        className="mt-2 rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-200"
                      >
                        Try again
                      </button>
                    </div>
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

              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>Source: <strong className="text-slate-700">{activeEssay.source || "CAT Editorial Reader"}</strong></span>
                {activeEssay.category ? <span>• {activeEssay.category}</span> : null}
                {activeEssay.url ? (
                  <a
                    href={activeEssay.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-indigo-600 underline hover:text-indigo-800"
                  >
                    Open Original Source ↗
                  </a>
                ) : null}
              </div>

            {(() => {
              const heroIdentity = activeEssay.imageUrl ? readerImageIdentity(activeEssay.imageUrl) : "";
              const seen = new Set<string>(heroIdentity ? [heroIdentity] : []);
              // Prefer the publisher's canonical hero. Some publishers expose
              // the same artwork again in the article body using a transformed
              // CDN URL, so don't render a second copy beside an existing hero.
              const galleryImages = activeEssay.imageUrl ? [] : (activeEssay.articleImages || []).filter((image) => {
                const identity = readerImageIdentity(image.url);
                if (!identity || seen.has(identity)) return false;
                seen.add(identity);
                return true;
              }).slice(0, 4);
              return (activeEssay.imageUrl || galleryImages.length > 0) ? (
                <section className="varc-reader-media mt-6" aria-label="Images from the original article">
                  {activeEssay.imageUrl && (
                    <figure className="varc-reader-hero">
                      <img src={activeEssay.imageUrl} alt={activeEssay.title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
                      <figcaption>Featured image · {activeEssay.source}</figcaption>
                    </figure>
                  )}
                  {galleryImages.length > 0 && (
                    <div className="varc-reader-gallery">
                      {galleryImages.map((image, index) => (
                        <figure className="varc-reader-figure" key={image.url}>
                          <img src={image.url} alt={image.alt || `Article illustration ${index + 1}`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
                          {image.caption ? <figcaption>{image.caption}</figcaption> : image.alt ? <figcaption>{image.alt}</figcaption> : null}
                        </figure>
                      ))}
                    </div>
                  )}
                </section>
              ) : null;
            })()}

            <div className={`mt-6 space-y-5 font-serif ${fontScale === "sm" ? "text-[15px] leading-7" : fontScale === "lg" ? "text-[19px] leading-9" : "text-[17px] leading-8"} text-slate-800 selection:bg-amber-200 selection:text-slate-900`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs text-slate-500">
                <span>~{Math.max(3, Math.round(activeEssay.wordCount / 210))} min read &bull; {activeEssay.wordCount} words</span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button type="button" onClick={() => setFontScale("sm")} className={fontScale === "sm" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A-</button>
                  <button type="button" onClick={() => setFontScale("md")} className={fontScale === "md" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A</button>
                  <button type="button" onClick={() => setFontScale("lg")} className={fontScale === "lg" ? "rounded bg-white px-2 py-0.5 font-bold text-slate-900 shadow-xs" : "px-2 py-0.5 text-slate-600"}>A+</button>
                </div>
              </div>
              {cleanReaderParagraphs(String((activeEssay as VarcEssay | null)?.excerpt || "")).map((para, idx) => (
                <p key={idx}>{renderHighlightedParagraph(String(para || ""), Boolean((activeEssay as VarcEssay | null)?.id && (subTab === "archive" || readHistory.some((r) => r.id === (activeEssay as VarcEssay | null)?.id))))}</p>
              ))}
            </div>
          </div>


        </div>
        </div>
      </div>
    );
  }

  // =========================================================
  // VIEW C: MAIN VARC STUDIO DASHBOARD
  // =========================================================

  const getArchiveRecords = (): ReadEssayRecord[] => {
    if (Array.isArray(readHistory) && readHistory.length > 0) return readHistory;
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("cat_ai_lab_varc_history_v1");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const displayedList =
    subTab === "queue"
      ? queue
      : subTab === "bookmarks"
        ? bookmarks
        : getArchiveRecords();

  const filteredList = displayedList.filter((e) => {
    if (subTab === "archive") {
      return categoryFilter === "All" || !e.category || e.category === categoryFilter;
    }
    const matchesCategory = categoryFilter === "All" || e.category === categoryFilter;
    if (!matchesCategory) return false;
    return true;
  });

  return (
    <div className="varc-studio-shell min-h-screen bg-[#f4f6fb] text-slate-900">
      <div className="varc-studio-container mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
        {/* Top Workspace Header */}
        <div className="varc-studio-hero mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <span>CAT VARC</span>
              <span>•</span>
              <span>Reading &amp; RC Studio</span>
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              Long-Form Passages &amp; RC Practice
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Complete, source-linked editorial articles with live comprehension tracking, selection explainer, and timed 4-passage RC sets.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => loadVault(true)}
              disabled={refreshingQueue}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {refreshingQueue ? "Refreshing..." : "Refresh Essays"}
            </button>
            <button
              type="button"
              onClick={startUnreadRcTest}
              disabled={generatingTest || queue.length < 4}
              className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generatingTest ? "Building RC Set..." : "Start 4-RC Mock (40m)"}
            </button>
          </div>
        </div>

        {refreshError && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            {refreshError}
          </div>
        )}

        {feedSourceStats.length > 0 && (
          <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              Source discovery diagnostics ({feedSourceStats.length} publications)
              <span className="ml-2 text-xs font-normal text-slate-500">
                {feedSourceStats.reduce((sum, item) => sum + item.discovered, 0)} candidates · {feedSourceStats.reduce((sum, item) => sum + item.accepted, 0)} accepted
              </span>
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Publication</th>
                    <th className="py-2 px-2 text-right font-medium">Found</th>
                    <th className="py-2 px-2 text-right font-medium">Accepted</th>
                    <th className="py-2 px-2 text-right font-medium">Rejected</th>
                    <th className="py-2 pl-3 font-medium">Common rejection</th>
                  </tr>
                </thead>
                <tbody>
                  {feedSourceStats.map((item) => (
                    <tr key={item.source} className="border-t border-slate-100">
                      <td className="py-2 pr-3 font-medium text-slate-700">{item.source}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{item.discovered}</td>
                      <td className="px-2 py-2 text-right font-semibold text-emerald-700 tabular-nums">{item.accepted}</td>
                      <td className="px-2 py-2 text-right text-amber-700 tabular-nums">{item.rejected}</td>
                      <td className="py-2 pl-3 text-slate-500">{item.rejectionReasons?.[0] || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Persistent duplicate ledger: {persistentLedgerEnabled === null ? "status unavailable" : persistentLedgerEnabled ? "connected" : "not configured"}.
            </p>
          </details>
        )}

        {/* Clean Summary Strip (Quant-style metrics) */}
        <div className="varc-metrics mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="varc-metric rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Unread Queue</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{queue.length}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">Full article</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Saved Bookmarks</div>
            <div className="mt-1 text-2xl font-bold text-indigo-600">{bookmarks.length}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">Revisit anytime</div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Completed Reads</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600">{readHistory.length}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {readHistory.length > 0
                ? `Avg ${Math.round(readHistory.reduce((acc, r) => acc + (r.wpm || 0), 0) / readHistory.length)} WPM`
                : "No reads logged yet"}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Next Auto-Refresh</div>
            <div className="mt-1 text-lg font-bold text-slate-900">{formatHms(cycleRemaining)}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">Retired items: {readHistory.length + bookmarks.length}</div>
          </div>
        </div>

        {activeEssay && (() => {
          const essay: VarcEssay = activeEssay;
          return (
          /* Clean Focused Reader View */
          <div className="grid gap-6 lg:grid-cols-12">

            {Boolean((activeEssay as VarcEssay | null)?.id && (subTab === "archive" || readHistory.some((r) => r.id === (activeEssay as VarcEssay | null)?.id))) && renderArchiveBreakdown(essay)}
            <article className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8 lg:col-span-8">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <button
                  type="button"
                  onClick={() => setActiveEssay(null)}
                  className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ← Back to Essays
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-800">
                    {Math.floor(readSeconds / 60)}:{String(readSeconds % 60).padStart(2, "0")}
                  </span>
                  <span>•</span>
                  <span>{essay.wordCount} words</span>
                  <span>•</span>
                  <span>~{Math.max(3, Math.round(essay.wordCount / 210))} min read</span>
                </div>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    CATEGORY_COLORS[essay?.category || ""] || "bg-slate-100 text-slate-700"
                  }`}
                >
                  {essay.category}
                </span>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setFontScale("sm")}
                    className={
                      fontScale === "sm"
                        ? "rounded-md bg-white px-2.5 py-1 font-bold text-slate-900 shadow-2xs"
                        : "px-2.5 py-1 text-slate-600 hover:text-slate-900"
                    }
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => setFontScale("md")}
                    className={
                      fontScale === "md"
                        ? "rounded-md bg-white px-2.5 py-1 font-bold text-slate-900 shadow-2xs"
                        : "px-2.5 py-1 text-slate-600 hover:text-slate-900"
                    }
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => setFontScale("lg")}
                    className={
                      fontScale === "lg"
                        ? "rounded-md bg-white px-2.5 py-1 font-bold text-slate-900 shadow-2xs"
                        : "px-2.5 py-1 text-slate-600 hover:text-slate-900"
                    }
                  >
                    A+
                  </button>
                </div>
              </div>

              <h2 className="mb-2 text-2xl font-bold leading-snug text-slate-900 sm:text-3xl">
                {essay.title}
              </h2>
              <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-400">
                <span>Source: {essay.source}</span>
                {essay.publishedAt && Number.isFinite(Date.parse(essay.publishedAt)) && (
                  <time dateTime={new Date(essay.publishedAt).toISOString()}>
                    Published {new Date(essay.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </time>
                )}
                {essay.url && (
                  <a href={essay.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-600 underline underline-offset-2 hover:text-indigo-800">
                    Open original article ↗
                  </a>
                )}
              </div>

              <div className="mx-auto max-w-[68ch]">
                {String(essay?.excerpt || "").split(/\n+/).map((para: string, idx: number) => (
                  <p
                    key={idx}
                    className={`mb-5 leading-[1.9] text-slate-700 ${
                      fontScale === "sm"
                        ? "text-[15px]"
                        : fontScale === "lg"
                        ? "text-[18px]"
                        : "text-[16.5px]"
                    }`}
                  >
                    <span className="mr-2.5 select-none font-mono text-xs text-slate-400">
                      P{idx + 1}
                    </span>
                    {renderHighlightedParagraph(String(para || ""), Boolean((activeEssay as VarcEssay | null)?.id && (subTab === "archive" || readHistory.some((r) => r.id === (activeEssay as VarcEssay | null)?.id))))}
                  </p>
                ))}
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => toggleBookmark(essay)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {bookmarkedIds.has(essay.id) ? "Bookmarked" : "Bookmark Essay"}
                </button>

                <button
                  type="button"
                  onClick={handleMarkAsRead}
                  disabled={markingRead}
                  className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {markingRead ? "Analyzing Reading..." : "Mark Read & Extract Arguments"}
                </button>
              </div>
            </article>

            {/* Right Side Helper: Selection Explainer & Reading Summary */}
            <aside className="space-y-4 lg:col-span-4">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900">Passage Word / Line Explainer</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Highlight any phrase in the passage to inspect its contextual meaning and logical role.
                </p>

                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  {selectedSnippet ? (
                    <span className="italic">&ldquo;{selectedSnippet}&rdquo;</span>
                  ) : (
                    <span className="text-slate-400">No text highlighted yet...</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleTextSelection}
                  disabled={!selectedSnippet || explainerLoading}
                  className="mt-3 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {explainerLoading ? "Explaining..." : "Explain Selection"}
                </button>

                {explainerResult && (
                  <div className="mt-4 space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 text-xs text-slate-700">
                    <div className="font-bold text-indigo-950">{explainerResult.simpleMeaning}</div>
                    <p className="leading-relaxed">{explainerResult.easySynonymsOrTakeaway}</p>
                    
                  </div>
                )}
              </div>

              {justCompletedSummary && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 text-xs text-slate-800">
                  <div className="text-sm font-bold text-emerald-950">Reading Logged</div>
                  <p className="mt-1 text-slate-700">
                    Speed: <span className="font-semibold">{justCompletedSummary.wpm} WPM</span> • Tone:{" "}
                    <span className="font-semibold">{justCompletedSummary.tone}</span>
                  </p>
                  <p className="mt-2 leading-relaxed">
                    <span className="font-semibold">Core Thesis:</span> {justCompletedSummary.thesis}
                  </p>
                  {Array.isArray(justCompletedSummary.keyArguments) &&
                    justCompletedSummary.keyArguments.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-700">
                        {justCompletedSummary.keyArguments.map((arg, i) => (
                          <li key={i}>{arg}</li>
                        ))}
                      </ul>
                    )}
                </div>
              )}
            </aside>
          </div>
          );
        })()}
        <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      { id: "queue", label: `Queue (${queue.length})` },
                      { id: "bookmarks", label: `Bookmarks (${bookmarks.length})` },
                      { id: "archive", label: `Read Archive (${readHistory.length})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSubTab(tab.id)}
                      className={
                        subTab === tab.id
                          ? "rounded-lg bg-white px-3.5 py-1.5 text-xs font-bold text-slate-900 shadow-2xs"
                          : "rounded-lg px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="text-xs text-slate-500">Full article text is retained; no fixed word-count band is imposed.</div>
              </div>

              {/* Category Filter Strip */}
              <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                {["All", ...Object.keys(CATEGORY_COLORS)].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={
                      categoryFilter === cat
                        ? "rounded-full bg-slate-900 px-3.5 py-1 text-xs font-semibold text-white"
                        : "rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                    }
                  >
                    {cat}
                  </button>
                ))}

                {(categoryFilter !== "All") && (
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter("All");
                    }}
                    className="ml-auto text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>

            {loadingVault ? (
              <div className="rounded-2xl border border-slate-200/90 bg-white p-10 text-center text-sm text-slate-500">
                Loading complete CAT reading articles...
              </div>
            ) : filteredList.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/90 bg-white p-10 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No essays match the active category filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter("All");
                  }}
                  className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  Show All Passages
                </button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredList.map((essay: VarcEssay | ReadEssayRecord) => {
                  const isBookmarked = bookmarkedIds.has(essay.id);
                  const readMins = Math.max(3, Math.round(essay.wordCount / 210));
                  const rec = essay as ReadEssayRecord;

                  return (
                    <div
                      key={essay.id}
                      className="varc-essay-card flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-slate-300"
                    >
                      {essay.imageUrl && /^https:\/\//i.test(essay.imageUrl) && (
                        <div className="varc-essay-image-wrap">
                          <img
                            src={essay.imageUrl}
                            alt={`Article image from ${essay.source}: ${essay.title}`}
                            className="varc-essay-image"
                            loading="lazy"
                            referrerPolicy="strict-origin-when-cross-origin"
                          />
                        </div>
                      )}
                      <div>
                        <div className="varc-publication-line">
                          <span className="varc-publication-name">{essay.source}</span>
                          <span className="varc-publication-rule" aria-hidden="true" />
                          <span className="varc-publication-label">Original publication</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              CATEGORY_COLORS[essay?.category || ""] || "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {essay.category}
                          </span>
                          <span className="text-xs font-medium text-slate-500">
                            {essay.wordCount} words • ~{readMins} min read
                          </span>
                        </div>

                        <h3 className="mt-3 text-lg font-bold leading-snug text-slate-900">
                          {essay.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                          {essay.publishedAt && Number.isFinite(Date.parse(essay.publishedAt)) && (
                            <>
                              <span aria-hidden="true">•</span>
                              <time dateTime={new Date(essay.publishedAt).toISOString()}>
                                Published {new Date(essay.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                              </time>
                            </>
                          )}
                          {essay.url && subTab !== "archive" && (
                            <>
                              <span aria-hidden="true">•</span>
                              <a href={essay.url} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-800" onClick={(event) => event.stopPropagation()}>
                                Original article
                              </a>
                            </>
                          )}
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-slate-600 line-clamp-4">{toShortCardPreview(essay.excerpt || (essay as { content?: string }).content || "")}</p>

                        {subTab === "archive" && rec.thesis && (
                          <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                            <span className="font-semibold">Thesis:</span> {rec.thesis}{" "}
                            {rec.wpm ? `(${rec.wpm} WPM)` : ""}
                          </div>
                        )}
                      </div>

                      <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                        <button
                          type="button"
                          onClick={() => openReader(essay)}
                          className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                          Read Essay →
                        </button>

                        {subTab !== "archive" && (
                          <button
                            type="button"
                            onClick={() => toggleBookmark(essay)}
                            className={
                              isBookmarked
                                ? "rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700"
                                : "rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            }
                          >
                            {isBookmarked ? "Saved" : "Save"}
                          </button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-8 flex items-center justify-between border-t border-slate-200/70 pt-4 text-xs text-slate-400">
          <span>CAT VARC Reading &amp; RC Studio</span>
          <span>Built by Aakash</span>
        </div>
      </div>
    </div>
  );
}
