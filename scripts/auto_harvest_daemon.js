const fs = require("fs");
const path = require("path");

const ORIGIN = process.env.APP_ORIGIN || "http://localhost:3000";
const TARGET_TOTAL = Number(process.env.TARGET_TOTAL || 500);
const REFRESH_EVERY = Number(process.env.REFRESH_EVERY || 10);
const MAX_IDLE_STREAK = Number(process.env.MAX_IDLE_STREAK || 8);
const DELAY_MS = Number(process.env.DELAY_MS || 1500);

const bankPath = path.join("data", "verified_bank.json");
const planPath = path.join("data", "harvest_plan.json");
const syllabusPath = path.join("data", "syllabus_chapters.json");

function loadBank() {
  const raw = JSON.parse(fs.readFileSync(bankPath, "utf8"));
  const isWrapped = !Array.isArray(raw) && Array.isArray(raw.questions);
  return { raw, isWrapped, items: isWrapped ? raw.questions : raw };
}

const normKey = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);

function isCatQuality(q, seen) {
  const text = String(q?.question || "").trim();
  if (text.length < 75 || /^(what is|find the value of)\s+\d+\s*[\+\-\*\/]\s*\d+/i.test(text)) {
    return false;
  }
  const key = normKey(text);
  if (!key || seen.has(key)) return false;
  const opts = q.options;
  const hasOpts =
    (Array.isArray(opts) && opts.length >= 4) ||
    (opts && ["A", "B", "C", "D"].every((k) => Boolean(opts[k])));
  return hasOpts && Boolean(String(q.answer || q.correctAnswer || "").trim());
}

function refreshPlan(items) {
  if (!fs.existsSync(syllabusPath)) return [];
  const counts = {};
  for (const q of items) {
    const ch = String(q.chapter || q.topic || "Uncategorized").trim();
    counts[ch] = (counts[ch] || 0) + 1;
  }
  const syllabus = JSON.parse(fs.readFileSync(syllabusPath, "utf8"));
  const PILLAR_TARGETS = {
    Arithmetic: 180,
    Algebra: 120,
    "Geometry & Mensuration": 72,
    "Number System & Speed Math": 60,
    "Modern Maths & Trigonometry": 40,
    "Data Interpretation & Data Sufficiency": 28,
  };
  const queue = [];
  for (const p of syllabus) {
    const perChapter = Math.ceil((PILLAR_TARGETS[p.pillar] || 24) / p.chapters.length);
    for (const ch of p.chapters) {
      const current = counts[ch] || 0;
      const deficit = Math.max(0, perChapter - current);
      if (deficit > 0) queue.push({ pillar: p.pillar, chapter: ch, current, target: perChapter, deficit });
    }
  }
  queue.sort((a, b) => b.deficit - a.deficit);
  fs.writeFileSync(planPath, JSON.stringify(queue, null, 2), "utf8");
  return queue;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let bank = loadBank();
  let plan = refreshPlan(bank.items);
  let step = 0;
  let idleStreak = 0;
  let planIdx = 0;

  while (true) {
    bank = loadBank();
    if (bank.items.length >= TARGET_TOTAL) {
      console.log("TARGET REACHED:", bank.items.length);
      break;
    }

    if (!plan.length) plan = refreshPlan(bank.items);
    const nextTarget = plan[planIdx % plan.length]?.chapter || "Percentages";
    step++;

    try {
      const res = await fetch(`${ORIGIN}/api/harvest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapter: nextTarget, topic: nextTarget, count: 1 }),
      });

      if (!res.ok) {
        idleStreak++;
        console.log(`Step ${step} | ${nextTarget} | HTTP ${res.status} (streak ${idleStreak})`);
        planIdx++;
        if (idleStreak >= MAX_IDLE_STREAK) {
          console.log("Stopping: API rate-limit / repeated failures.");
          break;
        }
        await sleep(DELAY_MS * 2);
        continue;
      }

      const after = loadBank();
      const prev = bank.items.length;
      const slice = after.items.slice(prev);

      if (!slice.length) {
        idleStreak++;
        console.log(`Step ${step} | ${nextTarget} | 0 new items (streak ${idleStreak})`);
        planIdx++;
        if (idleStreak >= MAX_IDLE_STREAK) {
          plan = refreshPlan(after.items);
          planIdx = 0;
          console.log("Refreshed plan after idle streak; continuing once more...");
          idleStreak = 0;
          await sleep(4000);
          continue;
        }
        await sleep(DELAY_MS * 2);
        continue;
      }

      idleStreak = 0;
      const seen = new Set(after.items.slice(0, prev).map((x) => normKey(x.question)));
      const kept = [...after.items.slice(0, prev)];

      for (const q of slice) {
        if (isCatQuality(q, seen)) {
          seen.add(normKey(q.question));
          kept.push({ ...q, chapter: q.chapter || nextTarget, topic: q.chapter || nextTarget });
        }
      }

      fs.writeFileSync(
        bankPath,
        JSON.stringify(after.isWrapped ? { ...after.raw, questions: kept } : kept, null, 2),
        "utf8"
      );

      if (step % REFRESH_EVERY === 0) {
        plan = refreshPlan(kept);
        planIdx = 0;
      }
      console.log(`Step ${step} | ${nextTarget} | Bank: ${kept.length}/${TARGET_TOTAL}`);
    } catch (err) {
      idleStreak++;
      console.log(`Step ${step} | error: ${err.message}`);
      if (idleStreak >= MAX_IDLE_STREAK) break;
      await sleep(DELAY_MS * 3);
    }

    await sleep(DELAY_MS);
  }
}

main();
