const fs = require("fs");
const path = require("path");

const ORIGIN = process.env.APP_ORIGIN || "http://localhost:3000";
const TARGET_TOTAL = Number(process.env.TARGET_TOTAL || 500);
const PER_CHAPTER_CAP = Number(process.env.PER_CHAPTER_CAP || 18);
const MAX_STEPS = Number(process.env.MAX_STEPS || 120);
const DELAY_MS = Number(process.env.DELAY_MS || 2500);

const bankPath = path.join("data", "verified_bank.json");
const planPath = path.join("data", "harvest_plan.json");
const syllabusPath = path.join("data", "syllabus_chapters.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadBank() {
  const raw = JSON.parse(fs.readFileSync(bankPath, "utf8"));
  const isWrapped = !Array.isArray(raw) && Array.isArray(raw.questions);
  return { raw, isWrapped, items: isWrapped ? raw.questions : raw };
}

function getAllChapters(items) {
  const set = new Set();
  const counts = {};

  if (fs.existsSync(syllabusPath)) {
    const syllabus = JSON.parse(fs.readFileSync(syllabusPath, "utf8"));
    for (const p of syllabus) {
      for (const ch of p.chapters || []) {
        const name = String(ch).trim();
        if (name) {
          set.add(name);
          counts[name] = 0;
        }
      }
    }
  }

  for (const q of items) {
    const ch = String(q.chapter || q.topic || "Uncategorized").trim();
    set.add(ch);
    counts[ch] = (counts[ch] || 0) + 1;
  }

  return Array.from(set)
    .map((chapter) => ({
      chapter,
      current: counts[chapter] || 0,
      deficit: Math.max(0, PER_CHAPTER_CAP - (counts[chapter] || 0)),
    }))
    .sort((a, b) => {
      if (a.current !== b.current) return a.current - b.current;
      return b.deficit - a.deficit;
    });
}

(async () => {
  for (let step = 1; step <= MAX_STEPS; step++) {
    const { items } = loadBank();
    if (items.length >= TARGET_TOTAL) {
      console.log(`Target reached: ${items.length}/${TARGET_TOTAL}`);
      break;
    }

    const queue = getAllChapters(items);
    fs.writeFileSync(planPath, JSON.stringify(queue, null, 2), "utf8");

    const next = queue[0];
    if (!next || next.current >= PER_CHAPTER_CAP) {
      console.log(`All chapters reached cap (${PER_CHAPTER_CAP}).`);
      break;
    }

    const beforeCount = items.length;
    let res, text = "";
    try {
      res = await fetch(`${ORIGIN}/api/harvest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapter: next.chapter, count: 1 }),
      });
      text = await res.text();
    } catch (err) {
      console.log(`Step ${step} | ${next.chapter} | network error: ${err.message}`);
      break;
    }

    if (res.status === 429 || /quota|429|exceeded your current quota/i.test(text)) {
      console.log(`Step ${step} | ${next.chapter} | Quota 429 hit. Stopping cleanly.`);
      break;
    }

    const afterCount = loadBank().items.length;
    const added = Math.max(0, afterCount - beforeCount);
    console.log(`Step ${step} | ${next.chapter} (${next.current} -> ${next.current + added}) | HTTP ${res.status} | +${added}`);

    await sleep(DELAY_MS);
  }
})();
