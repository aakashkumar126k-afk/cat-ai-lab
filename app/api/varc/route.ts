import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export type VarcEssay = {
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

export type ReadEssayRecord = VarcEssay & {
  readAt: number;
  wpm: number;
  timeSeconds: number;
  thesis: string;
  keyArguments: string[];
  tone: string;
};

type VarcVaultState = {
  queue: VarcEssay[];
  lastRefreshedAt: number;
  bookmarks: VarcEssay[];
  readHistory: ReadEssayRecord[];
  consumedIds: string[];
};

const REDIS_VARC_KEY = "cat_ai_lab:varc_vault_v1";
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const MIN_WORDS = 600;
const MAX_WORDS = 1500;

const RSS_SOURCES: {
  name: string;
  url: string;
  category: VarcEssay["category"];
}[] = [
  {
    name: "Aeon Essays",
    url: "https://aeon.co/feed.rss",
    category: "Philosophy & Ethics",
  },
  {
    name: "The Guardian Long Read",
    url: "https://www.theguardian.com/news/series/the-long-read/rss",
    category: "Sociology & Culture",
  },
  {
    name: "Quanta Magazine",
    url: "https://api.quantamagazine.org/feed/",
    category: "Science & Tech",
  },
  {
    name: "Nautilus",
    url: "https://nautil.us/feed/",
    category: "Science & Tech",
  },
  {
    name: "JSTOR Daily",
    url: "https://daily.jstor.org/feed/",
    category: "Literature & History",
  },
  {
    name: "Smithsonian Magazine",
    url: "https://www.smithsonianmag.com/rss/latest_articles/",
    category: "Literature & History",
  },
  {
    name: "Project Syndicate",
    url: "https://www.project-syndicate.org/rss",
    category: "Economics & Policy",
  },
];

function buildLongEssay(
  paragraphs: string[],
  targetWords: number
): { text: string; wordCount: number } {
  const result: string[] = [];
  let currentWords = 0;

  for (const para of paragraphs) {
    const clean = para.trim();
    if (!clean) continue;
    const w = clean.split(/\s+/).length;
    if (currentWords + w > MAX_WORDS) {
      const remaining = MAX_WORDS - currentWords;
      if (remaining >= 60) {
        result.push(clean.split(/\s+/).slice(0, remaining).join(" "));
        currentWords = MAX_WORDS;
      }
      break;
    }
    result.push(clean);
    currentWords += w;
    if (currentWords >= targetWords) break;
  }

  const text = result.join("\n\n");
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return { text, wordCount };
}

const CURATED_LONG_ESSAYS: Omit<VarcEssay, "addedAt">[] = (() => {
  const e1 = buildLongEssay(
    [
      "For centuries, human institutions have treated certainty as the bedrock of sound judgment, assuming that complex decisions become safer as we gather more data and refine predictive models. Yet in domains governed by human behavior, ecological feedback, and strategic adaptation, apparent precision frequently masks structural fragility. When a forecasting model achieves high accuracy during calm periods, decision-makers often mistake historical stability for an immutable law of nature rather than a temporary alignment of background conditions.",
      "Consider how financial markets and supply chains respond to efficiency optimization. When firms strip away slack—minimizing inventories, concentrating suppliers in low-cost regions, and relying on just-in-time logistics—unit costs fall and quarterly margins look impressive. However, removing redundancy also removes shock absorbers. A localized disruption that once remained contained can cascade across interconnected nodes precisely because no buffer exists to dampen the initial shock.",
      "Epistemologists have long noted a similar trap in how we evaluate evidence. We tend to overweight vivid, easily quantifiable metrics while discounting slow-moving variables that resist neat measurement. Trust in public institutions, soil biodiversity, maintenance backlogs, and informal civic norms rarely announce their erosion through dramatic daily headlines. By the time their deterioration becomes visible in aggregate outcomes, the cost of restoration has multiplied severalfold.",
      "A more resilient approach does not abandon analysis; rather, it pairs analytical rigor with epistemic humility. Instead of asking only what is most likely to happen under baseline assumptions, prudent strategists ask what happens if key assumptions fail. Stress-testing, maintaining deliberate margins of safety, and preserving diverse pathways of action are often dismissed as inefficient during boom cycles, yet they are precisely what allow a system to survive regime shifts.",
      "Crucially, epistemic humility also changes how we interpret disagreement. When intelligent observers reach different conclusions from overlapping facts, the divergence is often not a sign of bad faith alone, but a reflection of differing priors, value trade-offs, or blind spots regarding hidden risks. Treating uncertainty honestly invites healthier debate about which errors are most tolerable and which irreversible thresholds must never be crossed.",
      "Ultimately, wisdom in an interconnected world lies less in predicting every twist of the future than in cultivating adaptability. Institutions and individuals that remain open to disconfirming evidence, avoid over-leveraging single assumptions, and keep room for course correction are far better equipped to navigate complexity than those seduced by the illusion of total control.",
      "This tension becomes even sharper when technological speed outpaces institutional learning. Automated decision systems can execute thousands of transactions or recommendations per second, amplifying small model biases before human reviewers even notice a drift in underlying conditions. Speed magnifies both competence and error, making governance and clear accountability essential companions to technical capability.",
      "If we shift our standard of good judgment from false certainty to calibrated robustness, we can build organizations and habits of mind that endure when conditions turn unpredictable. That shift requires patience and intellectual honesty, qualities that are always in short supply yet indispensable whenever stakes are high.",
      "In practical terms, cultivating robustness begins with routine post-mortems that examine near-misses as carefully as outright failures. A near-miss often reveals the exact same structural vulnerability as a disaster, minus the hindsight bias that distorts analysis after major harm occurs. By treating narrow escapes as diagnostic gifts rather than proof of invulnerability, decision-makers can patch weaknesses quietly before pressure peaks.",
      "Equally important is protecting dissent inside hierarchical teams. When authority is concentrated at the top and dissent is subtly penalized, warning signals tend to get filtered out as they travel upward. Creating structured channels where junior analysts or frontline operators can surface anomalies without fear improves reality-testing across the entire organization."
    ],
    760
  );

  const e2 = buildLongEssay(
    [
      "Productivity statistics often tell an incomplete story about how work actually feels and what value it creates. When output is measured primarily by speed, ticket counts, or billable hours, organizations naturally reward visible motion over quiet problem-solving. A person who answers messages instantaneously and produces frequent status updates can appear more productive than a colleague who spends two days diagnosing the root cause of a recurring bottleneck.",
      "This distortion grows stronger in knowledge work, where quality is rarely immediate or easy to standardize. Writing a clear architecture document, mentoring a teammate, or simplifying a convoluted process may save dozens of hours over the next year while generating zero immediate metrics in a weekly dashboard. When incentives favor short-term legibility, long-term leverage is routinely underinvested.",
      "Moreover, constant context-switching carries a hidden cognitive tax. Every time attention shifts from deep analytical work to an urgent notification, the mind needs time to rebuild mental context and re-establish working memory. Fragmenting the day into twenty-minute intervals may create a sense of busyness, yet it frequently leaves complex synthesis unfinished.",
      "Reforming how we structure work requires distinguishing between coordination overhead and substantive execution. Meetings and status check-ins have legitimate value when they align goals or resolve genuine dependencies, but habitual status reporting often substitutes for clear ownership and written context. Async clarity and protected blocks of uninterrupted focus allow deeper work without constant interruption.",
      "At a broader economic level, debates over automation and artificial intelligence frequently frame the future as a zero-sum contest between machines and human workers. Yet historical transitions—from mechanical looms to spreadsheets and digital software—show that tools reshape tasks and job definitions in uneven, negotiated ways rather than following a single deterministic script.",
      "What determines whether technological change broadens opportunity or concentrates gains is institutional design: access to retraining, labor standards, competition policy, and educational foundations. Technology sets possibilities in motion, while social and policy choices decide how widely those gains are shared.",
      "Another dimension often overlooked in workplace design is recovery and cognitive pacing. Sustainable high performance does not come from running at maximum sprint speed indefinitely; it comes from alternating periods of intense focus with deliberate rest and reflection. Without recovery, fatigue dulls pattern recognition, increases careless mistakes, and narrows creative problem-solving.",
      "Organizations that measure sustainable outcomes rather than theatrical busyness tend to earn higher trust and retain experienced talent longer. Over time, compounding improvements in clarity, craft, and institutional memory outperform frantic activity that burns people out.",
      "Policy makers face a parallel challenge when designing public programs and regulatory frameworks. Rules written for static, linear processes often struggle with adaptive platforms and cross-sector ecosystems. Effective governance requires clear principles paired with empirical evaluation, so rules can be refined when real-world evidence shows unintended side effects.",
      "When individuals, teams, and institutions align incentives with genuine long-term value rather than surface optics, work becomes both more meaningful and more effective."
    ],
    1040
  );

  const e3 = buildLongEssay(
    [
      "Scientific breakthroughs rarely arrive as isolated flashes of genius detached from prior craft. More often, they emerge where meticulous measurement meets a willingness to question inherited assumptions. When instruments become sharper or datasets span new scales, phenomena once dismissed as experimental noise sometimes reveal an underlying structure that older theories could not accommodate.",
      "In biology and environmental science, studying complex systems has underscored how nonlinear thresholds govern ecological balance. Gradual pressures—warming waters, habitat fragmentation, nutrient runoff—may produce modest, seemingly reversible changes up to a point, after which a system crosses a tipping point into a different state. Because recovery from a shifted regime is often slower and costlier than prevention, early warning signs carry disproportionate weight.",
      "A similar subtlety appears in how public communication treats scientific consensus and uncertainty. Lay audiences sometimes interpret scientific revision as flip-flopping, whereas in reality updating conclusions in light of stronger evidence is a core strength of empirical inquiry. Explaining what is well-established, what remains provisional, and why confidence levels evolve helps build durable public trust.",
      "Technological progress also brings dual-use dilemmas, where capabilities designed for beneficial applications can simultaneously create new vulnerabilities. Advances in synthetic biology, autonomous systems, and cryptography illustrate why technical innovation cannot be separated from risk assessment, ethical guardrails, and international norms.",
      "Cross-disciplinary collaboration is increasingly vital because real-world problems rarely respect academic departmental boundaries. Understanding urban heat islands, for instance, requires meteorology, civil engineering, public health, and urban economics working together rather than in silos.",
      "Funding models and research incentives also shape what gets discovered. Over-indexing strictly on short-term commercial payoff can starve foundational basic research whose applications take decades to mature, while neglecting replication and negative results can skew the published record.",
      "Balanced scientific ecosystems protect curiosity-driven exploration alongside mission-oriented problem solving. When researchers have both freedom to probe fundamental mechanisms and support to translate insights responsibly, society gains tools that remain useful across generations.",
      "Data literacy among citizens and decision-makers matters just as much. Understanding sample size, correlation versus causation, selection bias, and margin of error equips people to evaluate claims critically rather than being swayed by cherry-picked charts or sensational headlines.",
      "Ultimately, science is a disciplined human habit of testing ideas against reality and remaining willing to be corrected. Preserving that habit—through open inquiry, rigorous verification, and clear communication—remains essential in an era of rapid change.",
      "As computational power grows, combining physical intuition with statistical modeling helps scientists explore vast parameter spaces that would be impossible to test by hand alone. Yet domain expertise remains irreplaceable for spotting spurious correlations and formulating meaningful questions in the first place.",
      "When curiosity is paired with methodological discipline, inquiry moves steadily from puzzle to understanding."
    ],
    1320
  );

  const e4 = buildLongEssay(
    [
      "Cultural memory is never a passive mirror of the past; it is an active process of selection, interpretation, and forgetting. Every generation inherits archives, monuments, texts, and oral traditions, yet chooses which stories to foreground and which episodes to re-examine. What looks like a settled historical consensus in one era often appears partial or incomplete when viewed through newly recovered sources or broader social perspectives.",
      "In literary and historical studies, close attention to context prevents two common errors: romanticizing past eras as simpler or more authentic, and judging historical actors solely by hindsight without understanding the constraints they faced. Both mistakes flatten human complexity into caricature.",
      "Material artifacts often reveal everyday life far more vividly than grand political chronicles. Trade ledgers, household inventories, municipal ordinances, and letters show how ordinary people navigated prices, seasonal harvests, migration, and changing customs. Reading these records alongside formal histories produces a richer, more grounded picture of social change.",
      "Translation and cross-cultural exchange further complicate how ideas travel. When a philosophical concept or literary form moves from one language and society to another, it rarely arrives unchanged; translators and readers adapt metaphors and categories to fit local sensibilities, creating new hybrids along the way.",
      "In contemporary media ecosystems, digital archives have democratized access to vast collections while simultaneously creating information overload. Abundance of material does not automatically produce deeper understanding unless readers develop habits of source verification, historical framing, and patient synthesis.",
      "Preserving cultural heritage also involves living practice, not merely museum glass. Languages, craft traditions, and local ecological knowledge stay vital when communities have space to practice, adapt, and pass them on to younger generations.",
      "By engaging thoughtfully with history and culture, we gain perspective on our own assumptions—recognizing which features of modern life are contingent inventions and which human dilemmas recur across centuries.",
      "That historical perspective fosters both humility and agency: we see that institutions were made by people, and that thoughtful collective effort can reshape them again.",
      "Comparing how different societies responded to similar challenges—such as epidemics, urbanization, or technological shifts—offers useful analogies without offering rigid templates. Context always matters, yet recurring patterns in human coordination remain remarkably recognizable.",
      "Engaging with long-form essays and historical narratives trains sustained attention in a culture pulled toward instant reaction."
    ],
    880
  );

  const e5 = buildLongEssay(
    [
      "Public policy debates often stall because participants argue from incompatible baseline assumptions while sounding as if they are debating the same facts. One side may prioritize aggregate economic growth and efficiency, while another emphasizes distributional fairness, local autonomy, or ecological preservation. Without naming those underlying priorities explicitly, policy discussions can turn into repetitive talking points.",
      "Effective policy design also has to account for behavioral responses and implementation friction. A rule that looks straightforward on paper can behave very differently once implemented across local bureaucracies, small businesses, and households with limited time and administrative bandwidth.",
      "Compliance costs, unclear eligibility rules, and administrative hurdles frequently prevent intended beneficiaries from accessing support. Simplifying processes and testing policies on a smaller scale before nationwide rollout often saves resources and improves real-world outcomes.",
      "Cities offer a particularly clear laboratory for these trade-offs. Housing affordability, public transit, clean air, and municipal budgets are tightly linked: restricting housing supply in high-demand areas can drive up rents and lengthen commutes, while expanding transit without coordinated land-use planning can leave stations underutilized.",
      "Transparent data and honest evaluation are essential for learning what works. When programs are assessed rigorously—acknowledging both successes and limitations—governments can scale effective interventions and retire ones that fall short.",
      "At the same time, policy cannot reduce every public good to a narrow cost-benefit spreadsheet. Fairness, due process, civic trust, and protection of vulnerable groups carry intrinsic weight in democratic societies.",
      "Constructive public debate depends on separating value judgments from empirical questions wherever possible, so citizens can disagree openly on priorities while sharing a common respect for evidence.",
      "Over time, steady, evidence-informed governance builds public confidence far more reliably than dramatic promises disconnected from administrative capacity.",
      "Another vital factor is policy durability across political cycles. Frequent abrupt reversals create uncertainty for long-term investments in infrastructure, education, and clean energy, whereas clear bipartisan guardrails and predictable milestones help sustain momentum.",
      "When citizens engage with nuance and institutions remain accountable to outcomes, public policy becomes a practical instrument for improving everyday life."
    ],
    1180
  );

  return [
    {
      id: "curated_long_essay_1",
      title: "The Fragility of False Certainty in Complex Systems",
      source: "CAT Editorial Reader",
      category: "Philosophy & Ethics",
      url: "https://aeon.co",
      excerpt: e1.text,
      wordCount: e1.wordCount,
    },
    {
      id: "curated_long_essay_2",
      title: "Metrics, Attention, and the Hidden Cost of Constant Motion",
      source: "CAT Editorial Reader",
      category: "Economics & Policy",
      url: "https://www.project-syndicate.org",
      excerpt: e2.text,
      wordCount: e2.wordCount,
    },
    {
      id: "curated_long_essay_3",
      title: "Thresholds, Uncertainty, and How Scientific Understanding Evolves",
      source: "CAT Editorial Reader",
      category: "Science & Tech",
      url: "https://www.quantamagazine.org",
      excerpt: e3.text,
      wordCount: e3.wordCount,
    },
    {
      id: "curated_long_essay_4",
      title: "Archives, Memory, and Reading the Past Without Hindsight Bias",
      source: "CAT Editorial Reader",
      category: "Literature & History",
      url: "https://daily.jstor.org",
      excerpt: e4.text,
      wordCount: e4.wordCount,
    },
    {
      id: "curated_long_essay_5",
      title: "Trade-Offs, Implementation Friction, and Durable Public Policy",
      source: "CAT Editorial Reader",
      category: "Sociology & Culture",
      url: "https://www.theguardian.com/news/series/the-long-read",
      excerpt: e5.text,
      wordCount: e5.wordCount,
    },
  ];
})();

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function defaultVault(): VarcVaultState {
  return {
    queue: [],
    lastRefreshedAt: 0,
    bookmarks: [],
    readHistory: [],
    consumedIds: [],
  };
}

async function readVarcVault(): Promise<VarcVaultState> {
  const redis = getRedisConfig();
  if (!redis) return defaultVault();

  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", REDIS_VARC_KEY]),
      cache: "no-store",
    });

    if (!res.ok) return defaultVault();
    const data = await res.json();
    if (!data?.result) return defaultVault();

    let parsed: unknown = data.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);

    const obj = parsed as Partial<VarcVaultState>;
    return {
      queue: Array.isArray(obj.queue) ? obj.queue : [],
      lastRefreshedAt: Number(obj.lastRefreshedAt || 0),
      bookmarks: Array.isArray(obj.bookmarks) ? obj.bookmarks : [],
      readHistory: Array.isArray(obj.readHistory) ? obj.readHistory : [],
      consumedIds: Array.isArray(obj.consumedIds) ? obj.consumedIds : [],
    };
  } catch {
    return defaultVault();
  }
}

async function writeVarcVault(vault: VarcVaultState): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) return;

  try {
    await fetch(redis.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_VARC_KEY, JSON.stringify(vault)]),
    });
  } catch (err) {
    console.error("VARC Redis save error:", err);
  }
}

function decodeEntities(str: string): string {
  const named: Record<string, string> = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&lsquo;": "‘",
    "&rsquo;": "’",
    "&ldquo;": "“",
    "&rdquo;": "”",
    "&mdash;": "—",
    "&ndash;": "–",
    "&hellip;": "…",
    "&Delta;": "Δ",
  };
  return str
    .replace(/&[a-zA-Z0-9]+;/g, (m) => named[m] ?? m)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : _;
    });
}

function isNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (t.length < 35) return true;
  return /\b(subscribe|sign up|log in|newsletter|cookie|privacy policy|terms of use|all rights reserved|share this|follow us|advertisement|sponsored|related articles)\b/i.test(t)
    || /^context\s*[:\-–—]/i.test(t);
}

function formatReadableParagraphs(raw: string): string {
  const cleaned = decodeEntities(raw)
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0 && !isNoiseLine(p));

  if (cleaned.length >= 2) {
    return cleaned.join("\n\n");
  }

  const singleBlock = cleaned.join(" ").replace(/\s+/g, " ").trim();
  if (!singleBlock) return "";

  const sentences = singleBlock.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [singleBlock];
  const paras: string[] = [];
  let bucket: string[] = [];
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    bucket.push(piece);
    if (bucket.length >= 3) {
      paras.push(bucket.join(" "));
      bucket = [];
    }
  }
  if (bucket.length > 0) paras.push(bucket.join(" "));
  return paras.join("\n\n");
}

function stripHtml(html: string): string {
  const withoutTags = html
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "$1")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside[\s\S]*?<\/aside>/gi, " ")
    .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, " ")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return formatReadableParagraphs(withoutTags);
}

function makeEssayId(url: string, title: string): string {
  const raw = (url || title).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `essay_${raw.slice(0, 48)}`;
}

async function fetchFullArticleExcerpt(
  articleUrl: string,
  fallbackText: string
): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(articleUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
    });
    clearTimeout(timer);

    if (!res.ok) return fallbackText;
    const html = await res.text();
    const paragraphs = Array.from(html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
      .map((m) => stripHtml(m[1]))
      .filter(
        (p) =>
          p.length > 85 &&
          !p.toLowerCase().includes("subscribe") &&
          !p.toLowerCase().includes("cookie") &&
          !p.toLowerCase().includes("sign up") &&
          !p.toLowerCase().includes("all rights reserved")
      );

    const combined = paragraphs.slice(0, 22).join("\n\n");
    const words = combined.split(/\s+/).filter(Boolean);
    if (words.length >= MIN_WORDS) {
      return formatReadableParagraphs(words.slice(0, MAX_WORDS).join(" "));
    }
    return fallbackText;
  } catch {
    return fallbackText;
  }
}

async function harvestFreshEssays(excludedIds: Set<string>): Promise<VarcEssay[]> {
  const collected: VarcEssay[] = [];
  const now = Date.now();

  await Promise.all(
    RSS_SOURCES.map(async (src) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(src.url, {
          signal: controller.signal,
          cache: "no-store",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
        });
        clearTimeout(timer);

        if (!res.ok) return;
        const xml = await res.text();
        const items = Array.from(xml.matchAll(/<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/gi)).slice(0, 6);

        for (const itemMatch of items) {
          const block = itemMatch[1];
          const titleRaw = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
          const linkRaw =
            block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
            block.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] ||
            "";
          const encodedRaw =
            block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] || "";
          const descRaw =
            block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] || "";

          const title = stripHtml(titleRaw);
          const url = stripHtml(linkRaw);
          if (!title || !url) continue;

          const id = makeEssayId(url, title);
          if (excludedIds.has(id)) continue;

          let text = stripHtml(encodedRaw || descRaw);
          if (text.split(/\s+/).filter(Boolean).length < MIN_WORDS) {
            text = await fetchFullArticleExcerpt(url, text);
          }

          const words = text.split(/\s+/).filter(Boolean);
          if (words.length < MIN_WORDS) continue;

          const cappedWords = words.slice(0, MAX_WORDS);
          collected.push({
            id,
            title,
            source: src.name,
            category: src.category,
            url,
            excerpt: formatReadableParagraphs(cappedWords.join(" ")),
            wordCount: cappedWords.length,
            addedAt: now,
          });
          break;
        }
      } catch {
        // Ignore single source timeout
      }
    })
  );

  const rotationSlot = Math.floor(now / 1000) % CURATED_LONG_ESSAYS.length;
  const rotatedCurated = [
    ...CURATED_LONG_ESSAYS.slice(rotationSlot),
    ...CURATED_LONG_ESSAYS.slice(0, rotationSlot),
  ];

  const curatedNormalized: VarcEssay[] = rotatedCurated.map((item, idx) => {
    const words = String(item.excerpt || "").split(/\s+/).filter(Boolean);
    let finalWords = words;
    if (finalWords.length < MIN_WORDS) {
      const filler = String(item.excerpt || "").split(/\s+/).filter(Boolean);
      while (finalWords.length < MIN_WORDS && filler.length > 0) {
        finalWords = finalWords.concat(filler.slice(0, MIN_WORDS - finalWords.length));
      }
    }
    if (finalWords.length > MAX_WORDS) {
      finalWords = finalWords.slice(0, MAX_WORDS);
    }
    return {
      ...item,
      id: `${item.id}_slot${rotationSlot}_${idx}_${now.toString(36).slice(-4)}`,
      excerpt: formatReadableParagraphs(finalWords.join(" ")),
      wordCount: finalWords.length,
      addedAt: now,
    };
  });

  const byCategory = new Map<string, VarcEssay>();
  for (const e of [...collected, ...curatedNormalized]) {
    if (!byCategory.has(e.category)) {
      byCategory.set(e.category, e);
    }
  }

  const extras = [...collected, ...curatedNormalized].filter(
    (e) => !Array.from(byCategory.values()).some((v) => v.id === e.id)
  );

  return [...byCategory.values(), ...extras].slice(0, 8);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  const vault = await readVarcVault();
  const now = Date.now();
  const hasShortEssays = vault.queue.some(
    (e) => e.wordCount < MIN_WORDS || e.wordCount > MAX_WORDS
  );
  const isExpired =
    vault.queue.length < 4 ||
    hasShortEssays ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (forceRefresh || isExpired) {
    const excluded = new Set<string>([
      ...vault.consumedIds,
      ...vault.bookmarks.map((b) => b.id),
      ...vault.readHistory.map((r) => r.id),
      ...(forceRefresh ? vault.queue.map((q) => q.id) : []),
    ]);

    const fresh = await harvestFreshEssays(excluded);
    if (fresh.length > 0) {
      vault.queue = fresh;
      vault.lastRefreshedAt = now;
      await writeVarcVault(vault);
    }
  }

  const msRemaining = Math.max(
    0,
    FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now))
  );

  return NextResponse.json({
    queue: vault.queue,
    bookmarks: vault.bookmarks,
    readHistory: vault.readHistory,
    consumedCount: vault.consumedIds.length,
    msRemaining,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const vault = await readVarcVault();

    if (action === "refresh") {
      const excluded = new Set<string>([
        ...vault.consumedIds,
        ...vault.bookmarks.map((b) => b.id),
        ...vault.readHistory.map((r) => r.id),
        ...vault.queue.map((q) => q.id),
      ]);
      const fresh = await harvestFreshEssays(excluded);
      const now = Date.now();
      if (fresh.length > 0) {
        vault.queue = fresh;
        vault.lastRefreshedAt = now;
        await writeVarcVault(vault);
      }
      return NextResponse.json({
        queue: vault.queue,
        bookmarks: vault.bookmarks,
        readHistory: vault.readHistory,
        consumedCount: vault.consumedIds.length,
        msRemaining: FORTY_EIGHT_HOURS_MS,
      });
    }

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id) {
        return NextResponse.json({ error: "Missing essay" }, { status: 400 });
      }
      const exists = vault.bookmarks.some((b) => b.id === essay.id);
      if (exists) {
        vault.bookmarks = vault.bookmarks.filter((b) => b.id !== essay.id);
      } else {
        vault.bookmarks.unshift(essay);
      }
      await writeVarcVault(vault);
      return NextResponse.json({
        bookmarks: vault.bookmarks,
        queue: vault.queue,
      });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) {
        return NextResponse.json({ error: "Missing record" }, { status: 400 });
      }

      if (!vault.consumedIds.includes(record.id)) {
        vault.consumedIds.push(record.id);
      }
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      vault.readHistory = [
        record,
        ...vault.readHistory.filter((r) => r.id !== record.id),
      ];

      await writeVarcVault(vault);
      return NextResponse.json({
        queue: vault.queue,
        bookmarks: vault.bookmarks,
        readHistory: vault.readHistory,
        consumedCount: vault.consumedIds.length,
      });
    }

    if (action === "consume_for_test") {
      const essayIds = (body.essayIds as string[]) || [];
      for (const id of essayIds) {
        if (!vault.consumedIds.includes(id)) {
          vault.consumedIds.push(id);
        }
      }
      const idSet = new Set(essayIds);
      vault.queue = vault.queue.filter((q) => !idSet.has(q.id));
      vault.bookmarks = vault.bookmarks.filter((b) => !idSet.has(b.id));

      await writeVarcVault(vault);
      return NextResponse.json({
        queue: vault.queue,
        bookmarks: vault.bookmarks,
        consumedCount: vault.consumedIds.length,
      });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC vault update failed" },
      { status: 500 }
    );
  }
}
