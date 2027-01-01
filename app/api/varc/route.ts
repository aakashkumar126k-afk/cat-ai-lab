import { getVarcRedisNamespace } from "../../../lib/varcRedisNamespace";
import { NextResponse } from "next/server";

export type VarcCategory =
  | "Philosophy & Ethics"
  | "Economics & Policy"
  | "Science & Tech"
  | "Sociology & Culture"
  | "Literature & History";

export type VarcAnalysis = {
  shortSummary: string;
  mainContext: string;
  authorPov: string;
  centralIdea: string;
  criticism: string;
  tone: string;
};

export type VarcEssay = {
  id: string;
  title: string;
  source: string;
  category: VarcCategory;
  url: string;
  excerpt: string;
  wordCount: number;
  addedAt: number;
  analysis?: VarcAnalysis;
  provenance?: "publisher_article" | "synthetic_practice" | "legacy_unverified";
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
  rcLibrary: VarcEssay[];
  rcConsumedIds: string[];
  batchIndex: number;
};

const REDIS_VARC_KEY = `cat_ai_lab:varc_vault_v3${getVarcRedisNamespace(process.env.VERCEL_ENV)}`;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const BATCH_SIZE = 6;

const CURATED_ESSAY_LIBRARY: Omit<VarcEssay, "addedAt">[] = [
  {
    id: "aeon_phil_1",
    title: "The Epistemic Trap of False Certainty in Complex Systems",
    source: "CAT Editorial Reader",
    category: "Philosophy & Ethics",
    url: "https://aeon.co",
    wordCount: 0,
    excerpt: [
      "Modern institutions routinely conflate predictive precision with genuine understanding. When an econometric model or algorithmic classifier performs admirably during tranquil intervals, decision-makers are tempted to treat its statistical regularities as immutable laws rather than fragile artifacts of a transient regime. In nonlinear environments shaped by reflexive human actors, apparent certainty is rarely a sign of epistemic mastery; more often, it conceals an accumulation of unexamined assumptions waiting for an exogenous shock.",
      "Consider the structural logic of efficiency optimization. Stripping away inventory buffers, consolidating suppliers, and maximizing throughput yield immediate accounting gains. Yet the very slack discarded as waste in tranquil seasons operates as the immune system of a complex network during systemic disruption. What appears redundant in the short term is often indistinguishable from resilience in the long term.",
      "Epistemologists describe a parallel vulnerability in evidential reasoning: the tyranny of the legible. Metrics that lend themselves to crisp quantification—quarterly returns, standardized test scores, click-through rates—crowd out slow-moving variables whose erosion escapes daily surveillance. Institutional trust, ecological carrying capacity, and informal civic norms seldom register in aggregate dashboards until their depletion crosses an irreversible threshold.",
      "A rigorous antidote does not reject analytical tools; it disciplines them with epistemic humility. Rather than asking solely which trajectory is most probable under baseline assumptions, resilient thinkers interrogate which irreversible losses follow if those assumptions fail. Preserving dissent inside hierarchical organizations, conducting routine post-mortems on near-misses, and maintaining deliberate margins of safety transform uncertainty from a paralyzing liability into a tractable design constraint.",
      "Ultimately, sound judgment in an interdependent world hinges less on eliminating ambiguity than on calibrating our exposure to it. Institutions that remain hospitable to disconfirming evidence endure precisely because they refuse to mistake the map for the terrain."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Argues that over-reliance on precise predictive models during stable periods breeds systemic fragility, and advocates epistemic humility and built-in redundancy.",
      mainContext: "Epistemology, risk governance, and institutional decision-making under uncertainty.",
      authorPov: "Skeptical of hyper-optimization and quantitative tunnel vision; favors cautious, adaptive robustness over illusory precision.",
      centralIdea: "True resilience in complex systems requires acknowledging structural uncertainty and maintaining buffers rather than maximizing short-term efficiency.",
      criticism: "Maintaining slack and redundancy imposes real short-term economic and opportunity costs that competitive markets or resource-constrained governments may struggle to justify.",
      tone: "Analytical, reflective, and cautiously prescriptive."
    }
  },
  {
    id: "aeon_phil_2",
    title: "Moral Distance and the Architecture of Indifference",
    source: "CAT Editorial Reader",
    category: "Philosophy & Ethics",
    url: "https://aeon.co",
    wordCount: 0,
    excerpt: [
      "Human moral intuition evolved within small, face-to-face bands where harm was immediate, visible, and causally unmistakable. In contemporary globalized societies, however, the consequences of mundane choices—the cobalt in a handset, the carbon embedded in freight, the data harvested by an automated broker—radiate across continents and decades. Distance does not merely dilute empathy; it actively reorganizes the moral imagination so that foreseeable harm feels abstract and administratively remote.",
      "Philosophers often distinguish between malice and bureaucratic detachment. The latter requires no animosity whatsoever. By partitioning responsibility into narrow technical tasks—procurement, compliance, logistics, interface design—modern organizations allow conscientious individuals to participate in harmful outcomes without ever perceiving themselves as moral agents. Each participant optimizes a localized parameter while the aggregate harm remains orphaned.",
      "Digital interfaces intensify this asymmetry by smoothing friction. One-click consumption accelerates convenience while erasing the labor and ecological footprints embedded in supply chains. Conversely, algorithmic curation amplifies distant suffering selectively, provoking acute waves of outrage that rarely translate into sustained institutional reform.",
      "Overcoming moral distance cannot depend purely on cultivating stronger individual emotions; affective empathy is finite and notoriously parochial. Instead, ethical maturity demands structural visibility—transparent auditing, enforceable accountability across corporate boundaries, and civic institutions capable of translating dispersed harms into legible obligations."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Examines how globalization and fragmented bureaucracy dull moral responsibility, arguing that structural accountability—not merely personal empathy—must close the gap.",
      mainContext: "Applied ethics, global supply chains, and institutional responsibility.",
      authorPov: "Critical of modern convenience-driven detachment; believes ethical systems must compensate for the limits of human empathy.",
      centralIdea: "Because individual empathy cannot scale across global networks, society needs institutional transparency to confront dispersed harm.",
      criticism: "Over-bureaucratizing ethics through audits and compliance frameworks can itself create new forms of box-ticking detachment without genuinely shifting moral culture.",
      tone: "Philosophical, incisive, and quietly urgent."
    }
  },
  {
    id: "aeon_phil_3",
    title: "The Paradox of Freedom in Algorithmic Choice",
    source: "CAT Editorial Reader",
    category: "Philosophy & Ethics",
    url: "https://aeon.co",
    wordCount: 0,
    excerpt: [
      "Autonomy is classically conceived as the absence of overt coercion: provided no authority compels a choice, the agent is presumed free. Yet recommender systems and behavioral nudges unsettle this tidy criterion by shaping the choice architecture long before conscious deliberation begins. When preferences are continuously inferred, reinforced, and monetized, the boundary between self-authorship and subtle manipulation grows porous.",
      "The appeal of algorithmic curation lies in its promise to relieve cognitive overload. Faced with an unmanageable ocean of texts, products, and viewpoints, delegation feels rational. The hidden trade-off, however, is serendipity and friction. Systems tuned to maximize engagement privilege immediate gratification over reflective growth, gently narrowing the horizon of what appears plausible or worth exploring.",
      "Defenders of personalized platforms counter that human taste has always been socially mediated—by families, canons, advertisements, and peer norms. What distinguishes algorithmic mediation is not influence itself, but its asymmetry, opacity, and relentless real-time calibration. Unlike a public debate or a library shelf, a proprietary ranking engine cannot be easily inspected or contested by the person it steers.",
      "Reclaiming substantive autonomy therefore requires more than opt-out toggles. It calls for epistemic friction—deliberate exposure to unoptimized ideas, algorithmic transparency, and civic habits that prize contemplation over effortless consumption."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Questions whether choices guided by opaque recommendation engines qualify as genuinely autonomous, calling for transparency and deliberate cognitive friction.",
      mainContext: "Digital ethics, autonomy, and behavioral economics.",
      authorPov: "Concerned that frictionless personalization subtly erodes independent thought and self-authorship.",
      centralIdea: "Freedom requires not just the absence of coercion, but inspectable, unmanipulated environments where genuine deliberation can occur.",
      criticism: "Critics may argue the essay romanticizes a pre-digital past in which cultural gatekeepers were equally opaque and arguably less inclusive.",
      tone: "Measured, probing, and argumentative."
    }
  },
  {
    id: "econ_pol_1",
    title: "Metrics, Goodhart's Law, and the Theater of Productivity",
    source: "CAT Editorial Reader",
    category: "Economics & Policy",
    url: "https://www.project-syndicate.org",
    wordCount: 0,
    excerpt: [
      "Goodhart's Law warns that when a measure becomes a target, it ceases to be a reliable measure. Nowhere is this distortion more pervasive than in modern knowledge economies, where managers routinely substitute visible proxies—ticket closures, message responsiveness, billable hours—for substantive value creation. Once incentives hinge on legible activity, theatrical busyness reliably crowds out quiet diagnosis and long-term craftsmanship.",
      "Unlike assembly lines, intellectual work exhibits extreme lag between effort and outcome. Simplifying an architecture, mentoring a junior analyst, or preventing a recurring operational failure generates compounding dividends months later while registering nothing on a weekly dashboard. Organizations obsessed with granular surveillance inadvertently penalize their highest-leverage contributors.",
      "At the macroeconomic level, the same confusion haunts debates over automation. Framing technological change purely as a zero-sum contest between machines and workers obscures the decisive role of institutions. Whether productivity gains broaden shared prosperity or concentrate rent depends on competition policy, education, labor standards, and tax architecture rather than code alone.",
      "Restoring sanity to performance evaluation demands balancing quantitative indicators with informed qualitative judgment. Metrics should illuminate questions, never replace the hard managerial work of interpreting context."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Shows how over-reliance on short-term productivity metrics distorts incentives in knowledge work and obscures the institutional choices shaping technological progress.",
      mainContext: "Organizational economics, incentive design, and future-of-work policy.",
      authorPov: "Firmly critical of metric-driven micromanagement; advocates qualitative judgment and institutional responsibility.",
      centralIdea: "Proxies cannot substitute for true value creation; sustainable gains require aligning incentives with long-term outcomes.",
      criticism: "Without objective quantitative benchmarks, qualitative evaluations risk becoming vulnerable to favoritism, bias, and vague standards.",
      tone: "Pragmatic, sharp, and analytical."
    }
  },
  {
    id: "econ_pol_2",
    title: "Urban Density, Housing Scarcity, and the Hidden Cost of Inertia",
    source: "CAT Editorial Reader",
    category: "Economics & Policy",
    url: "https://www.project-syndicate.org",
    wordCount: 0,
    excerpt: [
      "Cities are humanity's most potent engines of social mobility and innovation, yet many metropolitan regions have quietly constructed regulatory barriers that ration access to their own prosperity. Restrictive zoning, protracted permitting, and local veto powers often masquerade as preservation of neighborhood character while functioning economically as transfers of wealth from newcomers to incumbent property owners.",
      "The downstream consequences extend far beyond rent checks. When high-productivity hubs fail to build housing commensurate with job growth, workers are pushed to distant peripheries. Commute times lengthen, carbon emissions rise, regional labor markets fragment, and talented individuals from modest backgrounds are priced out of opportunity networks altogether.",
      "Defenders of tight land-use controls raise legitimate concerns about overloaded transit, water stress, and loss of green space. Yet freezing supply rarely resolves infrastructure strain; it merely shifts growth outward into less efficient sprawl. Integrating compact housing with proactive public transit and civic amenities offers a far more coherent path.",
      "Addressing urban scarcity requires shifting the political frame from local nostalgia to regional solidarity, ensuring that thriving cities remain open arenas of renewal rather than fortified enclaves."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Argues that restrictive zoning in major cities entrenches inequality, increases emissions, and suppresses economic mobility, advocating transit-aligned density.",
      mainContext: "Urban economics, public policy, and housing affordability.",
      authorPov: "Strongly pro-supply and reformist; skeptical of NIMBYism disguised as heritage preservation.",
      centralIdea: "Restricting housing supply in productive cities imposes severe social and ecological costs that outweigh localized preservation benefits.",
      criticism: "Rapid deregulation without parallel public investment in transit, affordable housing quotas, and infrastructure can still accelerate displacement and strain civic services.",
      tone: "Direct, persuasive, and policy-oriented."
    }
  },
  {
    id: "econ_pol_3",
    title: "Industrial Policy Returns—Without Guaranteeing Competence",
    source: "CAT Editorial Reader",
    category: "Economics & Policy",
    url: "https://www.project-syndicate.org",
    wordCount: 0,
    excerpt: [
      "After decades in which free-market orthodoxy viewed state intervention with reflexive suspicion, industrial policy has staged a dramatic comeback. Governments across major economies now deploy subsidies, tariffs, and strategic procurement to rebuild semiconductor supply chains, accelerate decarbonization, and insulate critical sectors from geopolitical shocks.",
      "The intellectual rationale for intervention is often compelling: private markets systematically underinvest in foundational technologies whose spillovers benefit society at large, and pure efficiency fails to price strategic vulnerability. Yet acknowledging market failure does not automatically guarantee state competence.",
      "History is littered with well-intentioned subsidy regimes captured by politically connected incumbents, shielded from domestic competition, and perpetuated long after their economic justification evaporated. The decisive variable is not whether a state intervenes, but how it designs discipline—sunset clauses, export benchmarks, transparent auditing, and the political courage to terminate failing bets.",
      "Modern industrial strategy will succeed only if governments pair ambition with rigorous feedback loops, resisting the temptation to treat strategic labels as blank checks."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Notes the global revival of industrial policy while warning that subsidies fail without strict sunset clauses, competition, and accountability.",
      mainContext: "Macroeconomics, geopolitics, and state capacity.",
      authorPov: "Nuanced pragmatist—neither ideological free-marketeer nor uncritical statist.",
      centralIdea: "Industrial policy can solve real market failures, but only when anchored in disciplined governance and measurable performance criteria.",
      criticism: "Even well-designed sunset clauses can prove politically impossible to enforce once regional jobs and lobbying coalitions depend on subsidies.",
      tone: "Balanced, sober, and authoritative."
    }
  },
  {
    id: "sci_tech_1",
    title: "Tipping Points, Noise, and How Scientific Consensus Evolves",
    source: "CAT Editorial Reader",
    category: "Science & Tech",
    url: "https://www.quantamagazine.org",
    wordCount: 0,
    excerpt: [
      "Public debates frequently mischaracterize scientific revision as weakness, interpreting updated recommendations as evidence of confusion or bias. In reality, provisional confidence coupled with systematic correction is the exact engine that gives empirical inquiry its reliability. Scientific consensus is not a decree of infallibility; it is a disciplined snapshot of the best explanation surviving current evidence.",
      "In ecology and climate science, this humility carries practical urgency because natural systems seldom respond linearly. Gradual pressures—rising sea temperatures, nutrient runoff, habitat fragmentation—can be absorbed for decades with muted visible symptoms before abruptly tipping a reef or forest into an alternate equilibrium. Recovery from a shifted regime is almost always slower and far costlier than early prevention.",
      "Computational modeling has expanded our capacity to simulate these vast parameter spaces, yet algorithms cannot substitute for physical intuition or experimental replication. Data saturation without causal theory risks surfacing persuasive but spurious correlations.",
      "Cultivating public data literacy—distinguishing signal from noise, correlation from causation, and evolving consensus from dogma—remains just as critical as funding the next generation of instruments."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Clarifies that scientific revision is a strength rather than a flaw, highlighting nonlinear ecological tipping points and the necessity of public data literacy.",
      mainContext: "Philosophy of science, complex ecology, and science communication.",
      authorPov: "Firmly supportive of empirical rigor and public education; wary of mistaking statistical modeling for causal understanding.",
      centralIdea: "Scientific authority derives from self-correction under evidence, which is essential when navigating nonlinear risks.",
      criticism: "Communicating scientific uncertainty honestly can sometimes be exploited by bad-faith actors to manufacture artificial doubt and delay policy action.",
      tone: "Lucid, informative, and measured."
    }
  },
  {
    id: "sci_tech_2",
    title: "When Prediction Outruns Explanation in Artificial Intelligence",
    source: "CAT Editorial Reader",
    category: "Science & Tech",
    url: "https://nautil.us",
    wordCount: 0,
    excerpt: [
      "Throughout scientific history, forecasting power and mechanistic explanation evolved roughly in tandem: predicting planetary orbits invited laws of gravitation; predicting inheritance invited molecular genetics. Deep learning disrupts this partnership by achieving startling empirical accuracy across vision, translation, and protein folding while leaving its internal representations largely opaque.",
      "This divergence poses a profound epistemic choice. In low-stakes domains such as spam filtering or media tagging, predictive utility suffices. In high-stakes arenas—clinical diagnostics, sentencing, credit allocation, and structural engineering—an inability to articulate why a system produced a verdict erodes accountability and masks brittle failure modes.",
      "Moreover, correlation-heavy models remain notoriously vulnerable to distribution shifts. A diagnostic classifier trained on hospital images may quietly latch onto scanner artifacts or ward labels rather than genuine pathology, succeeding in validation trials only to stumble in unfamiliar clinics.",
      "The frontier of responsible intelligence therefore lies not merely in scaling parameter counts, but in marrying statistical fluency with causal reasoning, interpretability, and rigorous domain oversight."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Explores the gap between AI's high predictive accuracy and its lack of interpretability, arguing that high-stakes applications demand causal explanation.",
      mainContext: "Artificial intelligence, epistemology, and technical governance.",
      authorPov: "Appreciative of deep learning's power but cautious about deploying opaque models in critical human domains.",
      centralIdea: "Empirical accuracy without mechanistic understanding creates brittle, unaccountable systems under real-world shifts.",
      criticism: "Demanding full human interpretability from complex neural systems could forfeit major breakthroughs in areas like medicine where even human reasoning is partly intuitive.",
      tone: "Intellectually rigorous, precise, and cautionary."
    }
  },
  {
    id: "sci_tech_3",
    title: "Replication, Negative Results, and the Incentive Crisis in Research",
    source: "CAT Editorial Reader",
    category: "Science & Tech",
    url: "https://www.quantamagazine.org",
    wordCount: 0,
    excerpt: [
      "The textbook portrait of science celebrates disinterested truth-seeking, yet real laboratories operate within competitive ecosystems of grants, citations, and prestige. When academic journals disproportionately reward novel, positive findings, a subtle publication bias takes hold: surprising results travel swiftly into print, while quiet null findings and replication attempts vanish into file drawers.",
      "Over time, this skew distorts the cumulative record. Early-career researchers face intense pressure to chase statistically flashy outcomes rather than patiently verifying foundational claims. Even honest methodological flexibility—tweaking exclusion criteria or stopping rules after glimpsing trends—can inflate false positives across an entire discipline.",
      "Reform initiatives such as pre-registration, open datasets, and dedicated funding for replication are beginning to rebalance these incentives. Crucially, normalizing the publication of negative results saves future teams from wasting years pursuing dead ends.",
      "Integrity in research is rarely secured by exhorting individuals to be virtuous; it flourishes when institutional rewards align with verification rather than novelty alone."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Diagnoses how academic publishing's obsession with novelty drives publication bias, calling for structural incentives like pre-registration and replication.",
      mainContext: "Scientific methodology, institutional incentives, and academic publishing.",
      authorPov: "Reform-minded and sympathetic to researchers trapped in misaligned institutional systems.",
      centralIdea: "Scientific reliability depends on rewarding careful verification and null results alongside dramatic breakthroughs.",
      criticism: "Excessive emphasis on rigid pre-registration and procedural checks could slow exploratory, curiosity-driven research in emerging fields.",
      tone: "Constructive, candid, and analytical."
    }
  },
  {
    id: "soc_cul_1",
    title: "The Erosion of Third Places and the Rise of Curated Loneliness",
    source: "CAT Editorial Reader",
    category: "Sociology & Culture",
    url: "https://www.theguardian.com/news/series/the-long-read",
    wordCount: 0,
    excerpt: [
      "Sociologists have long emphasized the civic importance of 'third places'—libraries, neighborhood cafés, community parks, and local clubs—spaces distinct from both home and workplace where informal association unfolds. Unlike transactional venues or curated online feeds, physical third places expose citizens to casual, unscripted encounters across age, class, and temperament.",
      "As real estate pressures commercialize urban space and digital platforms substitute algorithmic communities for physical gathering, these intermediary arenas have steadily thinned. People remain perpetually reachable yet paradoxically isolated, exchanging low-friction signals with distant acquaintances while losing the quiet reassurance of shared local presence.",
      "Crucially, loneliness is not merely a private emotional ache; it is a civic vulnerability. When individuals lack trusted offline networks, polarization intensifies because unfamiliar groups are encountered primarily through extreme caricatures rather than everyday proximity.",
      "Rebuilding social cohesion requires treating accessible public spaces—parks, libraries, walkable plazas—as essential infrastructure rather than discretionary luxuries."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Links the decline of accessible physical 'third places' to modern loneliness and political polarization, urging reinvestment in public civic infrastructure.",
      mainContext: "Urban sociology, community cohesion, and digital culture.",
      authorPov: "Concerned about hyper-commercialization and digital substitution; champions tangible public life.",
      centralIdea: "Shared, low-barrier physical spaces are vital for both personal well-being and democratic resilience.",
      criticism: "Offline third places have historically not been equally welcoming to everyone, and digital communities provide irreplaceable belonging for marginalized or isolated individuals.",
      tone: "Empathetic, observant, and reflective."
    }
  },
  {
    id: "soc_cul_2",
    title: "Attention as a Scarce Civic Resource",
    source: "CAT Editorial Reader",
    category: "Sociology & Culture",
    url: "https://www.theguardian.com/news/series/the-long-read",
    wordCount: 0,
    excerpt: [
      "In an era of infinite information, the true bottleneck is no longer access to facts but the finite span of human attention. Yet modern media ecosystems monetize precisely what democracy needs most: calm, sustained focus. Outrage, novelty, and binary framing systematically outperform nuance because emotional arousal keeps eyes tethered to screens.",
      "This dynamic reshapes public discourse from the inside out. Complex policy questions requiring historical literacy and trade-off analysis are compressed into viral clips designed for instant reaction rather than reflection. Citizens grow exhausted by perpetual crisis while losing the mental bandwidth needed to evaluate long-term structural challenges.",
      "Framing distraction purely as a personal willpower deficit misses the structural asymmetry at play. Individual restraint matters, just as nutrition habits matter, yet expecting citizens alone to outwit billion-dollar engagement engines is unrealistic.",
      "Protecting collective attention calls for healthier media norms, public-interest journalism insulated from click-driven economics, and educational habits that cultivate deep reading as a civic skill."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Treats human attention as a threatened civic commons exploited by outrage-driven platforms, arguing for structural media reform alongside deep-reading habits.",
      mainContext: "Media studies, democracy, and cognitive ecology.",
      authorPov: "Critical of attention-extracting business models; rejects blaming users alone for systemic distraction.",
      centralIdea: "A healthy democracy requires institutional protections for sustained, reflective attention.",
      criticism: "Advocating insulation for public-interest media raises difficult questions about who funds, curates, and ensures the neutrality of such platforms.",
      tone: "Eloquent, incisive, and civic-minded."
    }
  },
  {
    id: "soc_cul_3",
    title: "Credentialism and the Narrowing Definition of Merit",
    source: "CAT Editorial Reader",
    category: "Sociology & Culture",
    url: "https://www.theguardian.com/news/series/the-long-read",
    wordCount: 0,
    excerpt: [
      "Meritocracy promised to replace inherited privilege with open competition based on talent and effort. Over recent decades, however, the proxy for merit has narrowed dramatically around elite academic credentials. Standardized examinations and prestigious degrees—originally intended to widen opportunity—now frequently serve as sorting gates that reproduce existing socioeconomic advantages.",
      "When families with ample resources invest heavily in coaching, enrichment, and early preparation, competitive rankings measure accumulated advantage alongside raw aptitude. Even more subtly, credential inflation encourages society to conflate academic brilliance with civic wisdom, sidelining practical craft, caregiving, and local stewardship.",
      "The psychological toll affects both sides of the divide: those who succeed are tempted to view their status as purely self-authored, eroding solidarity, while those locked out experience defeat not as bad luck but as a personal verdict on their worth.",
      "Renewing social mobility requires broadening pathways to dignity—valuing vocational mastery, mid-career retraining, and skills-based hiring alongside traditional universities."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Critiques credential-heavy meritocracy for entrenching inequality and narrowing social respect, proposing broader pathways beyond elite degrees.",
      mainContext: "Sociology of education, inequality, and social mobility.",
      authorPov: "Skeptical of narrow credentialism; empathetic toward those excluded by rigid academic sorting.",
      centralIdea: "A fair society must recognize diverse forms of contribution rather than equating human worth with prestigious degrees.",
      criticism: "Replacing standardized credentials with holistic or subjective hiring criteria can inadvertently reintroduce informal bias and personal networks.",
      tone: "Critical, humane, and thought-provoking."
    }
  },
  {
    id: "lit_his_1",
    title: "Archives, Memory, and Reading the Past Without Hindsight Bias",
    source: "CAT Editorial Reader",
    category: "Literature & History",
    url: "https://daily.jstor.org",
    wordCount: 0,
    excerpt: [
      "Cultural memory is never a passive mirror of antiquity; it is a continuous negotiation between inherited artifacts and contemporary anxieties. Every generation curates which texts, monuments, and testimonies belong in the foreground—and which remain consigned to silence. What appears as settled history in one decade frequently reveals overlooked complexity when examined through recovered letters, trade ledgers, or marginalized voices.",
      "Historians guard against two symmetrical distortions: romanticizing earlier eras as simpler and more harmonious, and judging historical actors solely with the moral clarity of hindsight. Both impulses flatten human ambiguity into convenient caricature.",
      "Ordinary material records—municipal ordinances, household inventories, shipping manifests—often illuminate lived reality far more vividly than grand diplomatic chronicles. They expose how average people navigated scarcity, migration, pricing shifts, and evolving customs under real constraints.",
      "Reading history attentively fosters a dual virtue: humility about the contingency of our own norms, and agency in recognizing that institutions crafted by humans can be thoughtfully remade."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Explains how historical memory is actively constructed and urges reading primary, everyday sources carefully without romanticizing or oversimplifying the past.",
      mainContext: "Historiography, archival studies, and cultural memory.",
      authorPov: "Nuanced and methodologically cautious; values primary texture over ideological simplification.",
      centralIdea: "Understanding the past on its own terms yields both intellectual humility and clearer perspective on present institutions.",
      criticism: "Avoiding moral judgment entirely in the name of context can risk excusing clear historical injustices that even contemporaries challenged.",
      tone: "Scholarly, graceful, and reflective."
    }
  },
  {
    id: "lit_his_2",
    title: "Translation as Transformation: How Ideas Travel Across Languages",
    source: "CAT Editorial Reader",
    category: "Literature & History",
    url: "https://daily.jstor.org",
    wordCount: 0,
    excerpt: [
      "Translation is frequently imagined as a mechanical transfer of fixed meaning from one linguistic vessel to another. Yet seasoned translators know that languages do not merely encode identical concepts in different sounds; they partition experience, humor, rhythm, and social hierarchy differently. Every faithful translation is therefore an act of interpretation.",
      "When philosophical treatises or novels migrate across cultures, metaphors shift and new connotations emerge. Far from corrupting an original purity, these mutations often spark intellectual renewal—enabling classical concepts to converse with unfamiliar traditions and generate hybrid literary forms.",
      "Automated translation engines excel at pragmatic clarity and rapid comprehension, dramatically lowering everyday barriers. Nevertheless, they tend to smooth away stylistic audacity, deliberate ambiguity, and cultural subtext—the very qualities that make enduring literature alive.",
      "Honoring translation means appreciating its invisible craft: translators do not merely carry words across borders; they negotiate empathy between worlds."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Portrays translation as a creative, interpretive bridge rather than mechanical copying, distinguishing pragmatic machine translation from literary craft.",
      mainContext: "Literary theory, linguistics, and cross-cultural exchange.",
      authorPov: "Deeply appreciative of linguistic nuance and human literary craftsmanship.",
      centralIdea: "Translation inevitably transforms meaning, enriching both source and target cultures in ways automation cannot fully replicate.",
      criticism: "In emphasizing untranslatable nuances, literary purists can sometimes undervalue how accessible, imperfect translation dramatically widens global readership.",
      tone: "Lyrical, insightful, and appreciative."
    }
  },
  {
    id: "lit_his_3",
    title: "The Slow Craft of Long-Form Reading in an Age of Skimming",
    source: "CAT Editorial Reader",
    category: "Literature & History",
    url: "https://www.smithsonianmag.com",
    wordCount: 0,
    excerpt: [
      "Reading is not a single uniform skill; the mind adapts its circuitry to the medium it encounters most often. Scanning digital feeds trains rapid pattern matching, keyword hunting, and quick triage—valuable faculties in an abundant information landscape. Yet prolonged immersion in a dense essay or novel exercises a fundamentally different repertoire: inferential reasoning, emotional perspective-taking, and tolerance for unresolved tension.",
      "When skimming becomes the default posture for all texts, readers begin to lose patience with arguments that unfold gradually through nuance, qualification, and counterpoint. Complex ideas demand space to breathe before resolving into synthesis.",
      "Reclaiming deep reading does not require abandoning digital tools altogether. It calls for intentional boundaries—carving out unhurried stretches for linear prose, annotating passages actively, and treating reading as dialogue rather than consumption.",
      "In a culture engineered for speed, sustained attention to well-crafted prose remains one of the quietest yet most powerful acts of intellectual independence."
    ].join("\n\n"),
    analysis: {
      shortSummary: "Contrasts digital skimming with deep linear reading, arguing that unhurried immersion in long-form prose is essential for nuance and independent thought.",
      mainContext: "Literacy, cognitive habits, and print vs. digital culture.",
      authorPov: "Advocates intentional slow reading without falling into simplistic anti-technology nostalgia.",
      centralIdea: "Deep reading cultivates analytical and empathetic capacities that rapid scanning cannot substitute.",
      criticism: "Digital hypertext reading also fosters useful associative thinking and cross-referencing skills across multiple sources simultaneously.",
      tone: "Warm, thoughtful, and articulate."
    }
  }
];

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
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
    rcLibrary: [],
    rcConsumedIds: [],
    batchIndex: 0,
  };
}

async function readVarcVault(): Promise<VarcVaultState> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  try {
    const response = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", REDIS_VARC_KEY]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Redis HTTP " + response.status);
    const payload = await response.json();
    if (payload?.error) throw new Error(String(payload.error));
    if (!payload?.result) return defaultVault();
    let parsed: unknown = payload.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    const obj = parsed as Partial<VarcVaultState>;
    return {
      queue: Array.isArray(obj.queue) ? obj.queue.map((essay) => ({ ...essay, provenance: essay.provenance ?? "legacy_unverified" })) : [],
      lastRefreshedAt: Number(obj.lastRefreshedAt || 0),
      bookmarks: Array.isArray(obj.bookmarks) ? obj.bookmarks.map((essay) => ({ ...essay, provenance: essay.provenance ?? "legacy_unverified" })) : [],
      readHistory: Array.isArray(obj.readHistory) ? obj.readHistory.map((essay) => ({ ...essay, provenance: essay.provenance ?? "legacy_unverified" })) : [],
      consumedIds: Array.isArray(obj.consumedIds) ? obj.consumedIds : [],
      rcLibrary: Array.isArray(obj.rcLibrary) ? obj.rcLibrary.map((essay) => ({ ...essay, provenance: essay.provenance ?? "legacy_unverified" })) : [],
      rcConsumedIds: Array.isArray(obj.rcConsumedIds) ? obj.rcConsumedIds : [],
      batchIndex: Number(obj.batchIndex || 0),
    };
  } catch (error) {
    console.error("VARC Redis read error:", error);
    throw new Error("Could not safely read the saved VARC vault. No data was changed.");
  }
}

async function writeVarcVault(vault: VarcVaultState): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  // Merge RC archive state atomically so stale ordinary writes cannot erase concurrent RC changes.
  const script = [
    "local raw = redis.call('GET', KEYS[1])",
    "local current = raw and cjson.decode(raw) or {}",
    "local incoming = cjson.decode(ARGV[1])",
    "local consumed = {}",
    "for _, key in ipairs(current.rcConsumedIds or {}) do consumed[key] = true end",
    "for _, key in ipairs(incoming.rcConsumedIds or {}) do consumed[key] = true end",
    "local mergedConsumed = {}",
    "for key, _ in pairs(consumed) do table.insert(mergedConsumed, key) end",
    "table.sort(mergedConsumed)",
    "local function canonical(essay)",
    "  local url = string.lower(essay.url or '')",
    "  url = string.gsub(url, '[?#].*$', '')",
    "  url = string.gsub(url, '/$', '')",
    "  if url == '' then return essay.id or '' end",
    "  return url",
    "end",
    "local byKey = {}",
    "local ordered = {}",
    "for _, essay in ipairs(incoming.rcLibrary or {}) do",
    "  local key = canonical(essay)",
    "  if key ~= '' and not consumed[key] and not byKey[key] then byKey[key] = #ordered + 1; table.insert(ordered, essay) end",
    "end",
    "for _, essay in ipairs(current.rcLibrary or {}) do",
    "  local key = canonical(essay)",
    "  if key ~= '' and not consumed[key] then",
    "    if byKey[key] then ordered[byKey[key]] = essay else byKey[key] = #ordered + 1; table.insert(ordered, essay) end",
    "  end",
    "end",
    "incoming.rcConsumedIds = mergedConsumed",
    "incoming.rcLibrary = ordered",
    "redis.call('SET', KEYS[1], cjson.encode(incoming))",
    "return 'OK'"
  ].join("\\n");
  try {
    const response = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(vault)]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Redis HTTP " + response.status);
    const payload = await response.json();
    if (payload?.error) throw new Error(String(payload.error));
    if (payload?.result !== "OK") throw new Error("Redis did not confirm the VARC vault merge.");
  } catch (error) {
    console.error("VARC Redis save error:", error);
    throw new Error("Could not persist the VARC vault. The operation was not confirmed.");
  }
}

async function consumeRcEssaysAtomically(essayIds: string[]): Promise<{ queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return cjson.encode({error='VARC vault is empty.'}) end
    local vault = cjson.decode(raw)
    local ids = cjson.decode(ARGV[1])
    local keys = {}
    local seenIds = {}
    local function findEssay(id)
      for _, field in ipairs({'rcLibrary','queue','bookmarks','readHistory'}) do
        for _, essay in ipairs(vault[field] or {}) do
          if essay.id == id then return essay end
        end
      end
      return nil
    end
    for _, id in ipairs(ids) do
      if seenIds[id] then return cjson.encode({error='Duplicate essay IDs are not allowed.'}) end
      seenIds[id] = true
      local essay = findEssay(id)
      if not essay or essay.provenance ~= 'publisher_article' or not essay.url or not essay.excerpt then
        return cjson.encode({error='One or more essays are not eligible publisher articles in the RC library.'})
      end
      local canonical = string.lower(string.gsub(essay.url, '[?#].*$', ''))
      canonical = string.gsub(canonical, '/$', '')
      if canonical == '' then canonical = id end
      for _, used in ipairs(vault.rcConsumedIds or {}) do
        if used == canonical then return cjson.encode({error='One or more essays have already been used in an RC test.'}) end
      end
      keys[#keys + 1] = canonical
    end
    local usedKeys = {}
    for _, key in ipairs(vault.rcConsumedIds or {}) do usedKeys[key] = true end
    vault.rcConsumedIds = vault.rcConsumedIds or {}
    vault.consumedIds = vault.consumedIds or {}
    local consumedIds = {}
    for _, id in ipairs(vault.consumedIds) do consumedIds[id] = true end
    for _, id in ipairs(ids) do
      if not consumedIds[id] then table.insert(vault.consumedIds, id); consumedIds[id] = true end
    end
    for _, key in ipairs(keys) do
      if not usedKeys[key] then table.insert(vault.rcConsumedIds, key); usedKeys[key] = true end
    end
    local selected = {}
    for _, id in ipairs(ids) do selected[id] = true end
    for _, field in ipairs({'queue','bookmarks'}) do
      local filtered = {}
      for _, essay in ipairs(vault[field] or {}) do
        if not selected[essay.id] then table.insert(filtered, essay) end
      end
      vault[field] = filtered
    end
    redis.call('SET', KEYS[1], cjson.encode(vault))
    return cjson.encode({queue=vault.queue or {}, bookmarks=vault.bookmarks or {}, consumedCount=#vault.consumedIds})
  `;
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essayIds)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC consumption failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC consumption returned no confirmation.");
  return result as { queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number };
}

async function archiveRcEssaysAtomically(essays: VarcEssay[]): Promise<{ saved: number; rcPoolCount: number; rcConsumedIds: string[] }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = [
    "local raw = redis.call('GET', KEYS[1])",
    "if not raw then return cjson.encode({error='VARC vault is empty.'}) end",
    "local vault = cjson.decode(raw)",
    "vault.rcLibrary = vault.rcLibrary or {}",
    "vault.rcConsumedIds = vault.rcConsumedIds or {}",
    "local consumed = {}",
    "for _, key in ipairs(vault.rcConsumedIds) do consumed[key] = true end",
    "local byKey = {}",
    "local ordered = {}",
    "local function canonical(essay)",
    "  local url = string.lower(essay.url or '')",
    "  url = string.gsub(url, '[?#].*$', '')",
    "  url = string.gsub(url, '/$', '')",
    "  if url == '' then return essay.id or '' end",
    "  return url",
    "end",
    "for _, essay in ipairs(vault.rcLibrary) do",
    "  local key = canonical(essay)",
    "  if key ~= '' and not consumed[key] and not byKey[key] then",
    "    byKey[key] = true",
    "    table.insert(ordered, essay)",
    "  end",
    "end",
    "local incoming = cjson.decode(ARGV[1])",
    "local saved = 0",
    "for _, essay in ipairs(incoming) do",
    "  if essay.id and essay.provenance == 'publisher_article' and essay.url and essay.excerpt then",
    "    local key = canonical(essay)",
    "    if key ~= '' and not consumed[key] then",
    "      if byKey[key] then",
    "        for index, existing in ipairs(ordered) do",
    "          if canonical(existing) == key then ordered[index] = essay; break end",
    "        end",
    "      else",
    "        byKey[key] = true",
    "        table.insert(ordered, essay)",
    "      end",
    "      saved = saved + 1",
    "    end",
    "  end",
    "end",
    "vault.rcLibrary = ordered",
    "redis.call('SET', KEYS[1], cjson.encode(vault))",
    "return cjson.encode({saved=saved, rcPoolCount=#ordered, rcConsumedIds=vault.rcConsumedIds})"
  ].join("\n");
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essays)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC archive failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC archive returned no confirmation.");
  return result as { saved: number; rcPoolCount: number; rcConsumedIds: string[] };
}

function buildCuratedBatch(batchIndex: number, now: number): VarcEssay[] {
  const total = CURATED_ESSAY_LIBRARY.length;
  const start = (batchIndex * BATCH_SIZE) % total;
  const picked: VarcEssay[] = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    const item = CURATED_ESSAY_LIBRARY[(start + i) % total];
    const excerpt = String(item.excerpt || "").trim();
    picked.push({
      ...item,
      id: `${item.id}_b${batchIndex}_${i}`,
      excerpt,
      wordCount: excerpt.split(/\s+/).filter(Boolean).length,
      provenance: "synthetic_practice",
      addedAt: now,
    });
  }
  return picked;
}


function canonicalEssayKey(essay: Pick<VarcEssay, "id" | "url">): string {
  const url = String(essay.url || "").trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/$/, "");
  return url || String(essay.id || "").trim();
}

function buildRcPool(vault: VarcVaultState): VarcEssay[] {
  const consumed = new Set(vault.rcConsumedIds || []);
  const unique = new Map<string, VarcEssay>();
  for (const essay of [...(vault.rcLibrary || []), ...vault.queue, ...vault.bookmarks, ...vault.readHistory]) {
    if (!essay || essay.provenance !== "publisher_article" || !essay.excerpt || !essay.url) continue;
    const key = canonicalEssayKey(essay);
    if (!key || consumed.has(key)) continue;
    if (!unique.has(key)) unique.set(key, essay);
  }
  return Array.from(unique.values()).sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
}

async function buildNextQueue(vault: VarcVaultState, forceRefresh: boolean, now: number): Promise<VarcVaultState> {
  const nextBatchIndex = forceRefresh ? (vault.batchIndex + 1) % 1000 : vault.batchIndex;
  const curated = buildCuratedBatch(nextBatchIndex, now);
  return {
    ...vault,
    queue: curated.slice(0, BATCH_SIZE),
    batchIndex: nextBatchIndex,
    lastRefreshedAt: now,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";
  const now = Date.now();

  let vault = await readVarcVault();
  const needsRefresh =
    forceRefresh ||
    vault.queue.length < 4 ||
    vault.queue.some((essay) => essay.provenance === "legacy_unverified") ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (needsRefresh) {
    vault = await buildNextQueue(vault, forceRefresh, now);
    await writeVarcVault(vault);
  }

  const msRemaining = Math.max(0, FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now)));
  return NextResponse.json(
    {
      queue: vault.queue,
      bookmarks: vault.bookmarks,
      readHistory: vault.readHistory,
      rcPool: buildRcPool(vault),
      rcConsumedIds: vault.rcConsumedIds,
      consumedCount: vault.consumedIds.length,
      batchIndex: vault.batchIndex,
      msRemaining,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const now = Date.now();
    let vault = await readVarcVault();

    if (action === "refresh") {
      vault = await buildNextQueue(vault, true, now);
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          rcPool: buildRcPool(vault),
          rcConsumedIds: vault.rcConsumedIds,
          consumedCount: vault.consumedIds.length,
          batchIndex: vault.batchIndex,
          msRemaining: FORTY_EIGHT_HOURS_MS,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "get_rc_pool") {
      return NextResponse.json({ essays: buildRcPool(vault), rcConsumedIds: vault.rcConsumedIds || [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "archive_for_rc") {
      const essays = Array.isArray(body.essays) ? body.essays as VarcEssay[] : [];
      const archived = await archiveRcEssaysAtomically(essays);
      return NextResponse.json(archived, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id || essay.provenance !== "publisher_article" || !essay.url || !essay.excerpt) {
        return NextResponse.json({ error: "A complete publisher essay is required." }, { status: 400 });
      }
      const exists = vault.bookmarks.some((item) => item.id === essay.id);
      vault.bookmarks = exists
        ? vault.bookmarks.filter((item) => item.id !== essay.id)
        : [essay, ...vault.bookmarks.filter((item) => item.id !== essay.id)].slice(0, 500);
      await writeVarcVault(vault);
      return NextResponse.json({ bookmarks: vault.bookmarks, queue: vault.queue });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) return NextResponse.json({ error: "Missing record" }, { status: 400 });
      if (!vault.consumedIds.includes(record.id)) vault.consumedIds.push(record.id);
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      const existingHistory = Array.isArray(vault.readHistory) ? vault.readHistory : [];
      vault.readHistory = [record, ...existingHistory.filter((r) => r.id !== record.id)];
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          consumedCount: vault.consumedIds.length,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "consume_for_test") {
      const essayIds = Array.isArray(body.essayIds)
        ? body.essayIds.map((id: unknown) => String(id || "").trim()).filter(Boolean)
        : [];
      if (essayIds.length !== 4 || new Set(essayIds).size !== 4) {
        return NextResponse.json({ error: "Exactly four unique essay IDs are required." }, { status: 400 });
      }
      const updated = await consumeRcEssaysAtomically(essayIds);
      return NextResponse.json(updated, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC vault update failed" },
      { status: 500 }
    );
  }
}
, '')
      url = string.gsub(url, '/

async function consumeRcEssaysAtomically(essayIds: string[]): Promise<{ queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return cjson.encode({error='VARC vault is empty.'}) end
    local vault = cjson.decode(raw)
    local ids = cjson.decode(ARGV[1])
    local keys = {}
    local seenIds = {}
    local function findEssay(id)
      for _, field in ipairs({'rcLibrary','queue','bookmarks','readHistory'}) do
        for _, essay in ipairs(vault[field] or {}) do
          if essay.id == id then return essay end
        end
      end
      return nil
    end
    for _, id in ipairs(ids) do
      if seenIds[id] then return cjson.encode({error='Duplicate essay IDs are not allowed.'}) end
      seenIds[id] = true
      local essay = findEssay(id)
      if not essay or essay.provenance ~= 'publisher_article' or not essay.url or not essay.excerpt then
        return cjson.encode({error='One or more essays are not eligible publisher articles in the RC library.'})
      end
      local canonical = string.lower(string.gsub(essay.url, '[?#].*$', ''))
      canonical = string.gsub(canonical, '/$', '')
      if canonical == '' then canonical = id end
      for _, used in ipairs(vault.rcConsumedIds or {}) do
        if used == canonical then return cjson.encode({error='One or more essays have already been used in an RC test.'}) end
      end
      keys[#keys + 1] = canonical
    end
    local usedKeys = {}
    for _, key in ipairs(vault.rcConsumedIds or {}) do usedKeys[key] = true end
    vault.rcConsumedIds = vault.rcConsumedIds or {}
    vault.consumedIds = vault.consumedIds or {}
    local consumedIds = {}
    for _, id in ipairs(vault.consumedIds) do consumedIds[id] = true end
    for _, id in ipairs(ids) do
      if not consumedIds[id] then table.insert(vault.consumedIds, id); consumedIds[id] = true end
    end
    for _, key in ipairs(keys) do
      if not usedKeys[key] then table.insert(vault.rcConsumedIds, key); usedKeys[key] = true end
    end
    local selected = {}
    for _, id in ipairs(ids) do selected[id] = true end
    for _, field in ipairs({'queue','bookmarks'}) do
      local filtered = {}
      for _, essay in ipairs(vault[field] or {}) do
        if not selected[essay.id] then table.insert(filtered, essay) end
      end
      vault[field] = filtered
    end
    redis.call('SET', KEYS[1], cjson.encode(vault))
    return cjson.encode({queue=vault.queue or {}, bookmarks=vault.bookmarks or {}, consumedCount=#vault.consumedIds})
  `;
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essayIds)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC consumption failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC consumption returned no confirmation.");
  return result as { queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number };
}

async function archiveRcEssaysAtomically(essays: VarcEssay[]): Promise<{ saved: number; rcPoolCount: number; rcConsumedIds: string[] }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = [
    "local raw = redis.call('GET', KEYS[1])",
    "if not raw then return cjson.encode({error='VARC vault is empty.'}) end",
    "local vault = cjson.decode(raw)",
    "vault.rcLibrary = vault.rcLibrary or {}",
    "vault.rcConsumedIds = vault.rcConsumedIds or {}",
    "local consumed = {}",
    "for _, key in ipairs(vault.rcConsumedIds) do consumed[key] = true end",
    "local byKey = {}",
    "local ordered = {}",
    "local function canonical(essay)",
    "  local url = string.lower(essay.url or '')",
    "  url = string.gsub(url, '[?#].*$', '')",
    "  url = string.gsub(url, '/$', '')",
    "  if url == '' then return essay.id or '' end",
    "  return url",
    "end",
    "for _, essay in ipairs(vault.rcLibrary) do",
    "  local key = canonical(essay)",
    "  if key ~= '' and not consumed[key] and not byKey[key] then",
    "    byKey[key] = true",
    "    table.insert(ordered, essay)",
    "  end",
    "end",
    "local incoming = cjson.decode(ARGV[1])",
    "local saved = 0",
    "for _, essay in ipairs(incoming) do",
    "  if essay.id and essay.provenance == 'publisher_article' and essay.url and essay.excerpt then",
    "    local key = canonical(essay)",
    "    if key ~= '' and not consumed[key] then",
    "      if byKey[key] then",
    "        for index, existing in ipairs(ordered) do",
    "          if canonical(existing) == key then ordered[index] = essay; break end",
    "        end",
    "      else",
    "        byKey[key] = true",
    "        table.insert(ordered, essay)",
    "      end",
    "      saved = saved + 1",
    "    end",
    "  end",
    "end",
    "vault.rcLibrary = ordered",
    "redis.call('SET', KEYS[1], cjson.encode(vault))",
    "return cjson.encode({saved=saved, rcPoolCount=#ordered, rcConsumedIds=vault.rcConsumedIds})"
  ].join("\n");
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essays)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC archive failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC archive returned no confirmation.");
  return result as { saved: number; rcPoolCount: number; rcConsumedIds: string[] };
}

function buildCuratedBatch(batchIndex: number, now: number): VarcEssay[] {
  const total = CURATED_ESSAY_LIBRARY.length;
  const start = (batchIndex * BATCH_SIZE) % total;
  const picked: VarcEssay[] = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    const item = CURATED_ESSAY_LIBRARY[(start + i) % total];
    const excerpt = String(item.excerpt || "").trim();
    picked.push({
      ...item,
      id: `${item.id}_b${batchIndex}_${i}`,
      excerpt,
      wordCount: excerpt.split(/\s+/).filter(Boolean).length,
      provenance: "synthetic_practice",
      addedAt: now,
    });
  }
  return picked;
}


function canonicalEssayKey(essay: Pick<VarcEssay, "id" | "url">): string {
  const url = String(essay.url || "").trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/$/, "");
  return url || String(essay.id || "").trim();
}

function buildRcPool(vault: VarcVaultState): VarcEssay[] {
  const consumed = new Set(vault.rcConsumedIds || []);
  const unique = new Map<string, VarcEssay>();
  for (const essay of [...(vault.rcLibrary || []), ...vault.queue, ...vault.bookmarks, ...vault.readHistory]) {
    if (!essay || essay.provenance !== "publisher_article" || !essay.excerpt || !essay.url) continue;
    const key = canonicalEssayKey(essay);
    if (!key || consumed.has(key)) continue;
    if (!unique.has(key)) unique.set(key, essay);
  }
  return Array.from(unique.values()).sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
}

async function buildNextQueue(vault: VarcVaultState, forceRefresh: boolean, now: number): Promise<VarcVaultState> {
  const nextBatchIndex = forceRefresh ? (vault.batchIndex + 1) % 1000 : vault.batchIndex;
  const curated = buildCuratedBatch(nextBatchIndex, now);
  return {
    ...vault,
    queue: curated.slice(0, BATCH_SIZE),
    batchIndex: nextBatchIndex,
    lastRefreshedAt: now,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";
  const now = Date.now();

  let vault = await readVarcVault();
  const needsRefresh =
    forceRefresh ||
    vault.queue.length < 4 ||
    vault.queue.some((essay) => essay.provenance === "legacy_unverified") ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (needsRefresh) {
    vault = await buildNextQueue(vault, forceRefresh, now);
    await writeVarcVault(vault);
  }

  const msRemaining = Math.max(0, FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now)));
  return NextResponse.json(
    {
      queue: vault.queue,
      bookmarks: vault.bookmarks,
      readHistory: vault.readHistory,
      rcPool: buildRcPool(vault),
      rcConsumedIds: vault.rcConsumedIds,
      consumedCount: vault.consumedIds.length,
      batchIndex: vault.batchIndex,
      msRemaining,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const now = Date.now();
    let vault = await readVarcVault();

    if (action === "refresh") {
      vault = await buildNextQueue(vault, true, now);
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          rcPool: buildRcPool(vault),
          rcConsumedIds: vault.rcConsumedIds,
          consumedCount: vault.consumedIds.length,
          batchIndex: vault.batchIndex,
          msRemaining: FORTY_EIGHT_HOURS_MS,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "get_rc_pool") {
      return NextResponse.json({ essays: buildRcPool(vault), rcConsumedIds: vault.rcConsumedIds || [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "archive_for_rc") {
      const essays = Array.isArray(body.essays) ? body.essays as VarcEssay[] : [];
      const archived = await archiveRcEssaysAtomically(essays);
      return NextResponse.json(archived, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id || essay.provenance !== "publisher_article" || !essay.url || !essay.excerpt) {
        return NextResponse.json({ error: "A complete publisher essay is required." }, { status: 400 });
      }
      const exists = vault.bookmarks.some((item) => item.id === essay.id);
      vault.bookmarks = exists
        ? vault.bookmarks.filter((item) => item.id !== essay.id)
        : [essay, ...vault.bookmarks.filter((item) => item.id !== essay.id)].slice(0, 500);
      await writeVarcVault(vault);
      return NextResponse.json({ bookmarks: vault.bookmarks, queue: vault.queue });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) return NextResponse.json({ error: "Missing record" }, { status: 400 });
      if (!vault.consumedIds.includes(record.id)) vault.consumedIds.push(record.id);
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      const existingHistory = Array.isArray(vault.readHistory) ? vault.readHistory : [];
      vault.readHistory = [record, ...existingHistory.filter((r) => r.id !== record.id)];
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          consumedCount: vault.consumedIds.length,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "consume_for_test") {
      const essayIds = Array.isArray(body.essayIds)
        ? body.essayIds.map((id: unknown) => String(id || "").trim()).filter(Boolean)
        : [];
      if (essayIds.length !== 4 || new Set(essayIds).size !== 4) {
        return NextResponse.json({ error: "Exactly four unique essay IDs are required." }, { status: 400 });
      }
      const updated = await consumeRcEssaysAtomically(essayIds);
      return NextResponse.json(updated, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC vault update failed" },
      { status: 500 }
    );
  }
}
, '')
      if url == '' then return essay.id or '' end
      return url
    end
    local byKey = {}
    local ordered = {}
    for _, essay in ipairs(incoming.rcLibrary or {}) do
      local key = canonical(essay)
      if key ~= '' and not consumed[key] and not byKey[key] then
        byKey[key] = #ordered + 1
        table.insert(ordered, essay)
      end
    end
    -- Redis' current value is authoritative for concurrent updates; replace
    -- stale copies of the same article and retain newly archived articles.
    for _, essay in ipairs(current.rcLibrary or {}) do
      local key = canonical(essay)
      if key ~= '' and not consumed[key] then
        if byKey[key] then
          ordered[byKey[key]] = essay
        else
          byKey[key] = #ordered + 1
          table.insert(ordered, essay)
        end
      end
    end
    incoming.rcConsumedIds = mergedConsumed
    incoming.rcLibrary = ordered
    redis.call('SET', KEYS[1], cjson.encode(incoming))
    return 'OK'
  `;
  try {
    const response = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(vault)]),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Redis HTTP " + response.status);
    const payload = await response.json();
    if (payload?.error) throw new Error(String(payload.error));
    if (payload?.result !== "OK") throw new Error("Redis did not confirm the VARC vault merge.");
  } catch (error) {
    console.error("VARC Redis save error:", error);
    throw new Error("Could not persist the VARC vault. The operation was not confirmed.");
  }
}

async function consumeRcEssaysAtomically(essayIds: string[]): Promise<{ queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = `
    local raw = redis.call('GET', KEYS[1])
    if not raw then return cjson.encode({error='VARC vault is empty.'}) end
    local vault = cjson.decode(raw)
    local ids = cjson.decode(ARGV[1])
    local keys = {}
    local seenIds = {}
    local function findEssay(id)
      for _, field in ipairs({'rcLibrary','queue','bookmarks','readHistory'}) do
        for _, essay in ipairs(vault[field] or {}) do
          if essay.id == id then return essay end
        end
      end
      return nil
    end
    for _, id in ipairs(ids) do
      if seenIds[id] then return cjson.encode({error='Duplicate essay IDs are not allowed.'}) end
      seenIds[id] = true
      local essay = findEssay(id)
      if not essay or essay.provenance ~= 'publisher_article' or not essay.url or not essay.excerpt then
        return cjson.encode({error='One or more essays are not eligible publisher articles in the RC library.'})
      end
      local canonical = string.lower(string.gsub(essay.url, '[?#].*$', ''))
      canonical = string.gsub(canonical, '/$', '')
      if canonical == '' then canonical = id end
      for _, used in ipairs(vault.rcConsumedIds or {}) do
        if used == canonical then return cjson.encode({error='One or more essays have already been used in an RC test.'}) end
      end
      keys[#keys + 1] = canonical
    end
    local usedKeys = {}
    for _, key in ipairs(vault.rcConsumedIds or {}) do usedKeys[key] = true end
    vault.rcConsumedIds = vault.rcConsumedIds or {}
    vault.consumedIds = vault.consumedIds or {}
    local consumedIds = {}
    for _, id in ipairs(vault.consumedIds) do consumedIds[id] = true end
    for _, id in ipairs(ids) do
      if not consumedIds[id] then table.insert(vault.consumedIds, id); consumedIds[id] = true end
    end
    for _, key in ipairs(keys) do
      if not usedKeys[key] then table.insert(vault.rcConsumedIds, key); usedKeys[key] = true end
    end
    local selected = {}
    for _, id in ipairs(ids) do selected[id] = true end
    for _, field in ipairs({'queue','bookmarks'}) do
      local filtered = {}
      for _, essay in ipairs(vault[field] or {}) do
        if not selected[essay.id] then table.insert(filtered, essay) end
      end
      vault[field] = filtered
    end
    redis.call('SET', KEYS[1], cjson.encode(vault))
    return cjson.encode({queue=vault.queue or {}, bookmarks=vault.bookmarks or {}, consumedCount=#vault.consumedIds})
  `;
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essayIds)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC consumption failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC consumption returned no confirmation.");
  return result as { queue: VarcEssay[]; bookmarks: VarcEssay[]; consumedCount: number };
}

async function archiveRcEssaysAtomically(essays: VarcEssay[]): Promise<{ saved: number; rcPoolCount: number; rcConsumedIds: string[] }> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("VARC vault persistence is unavailable: Redis credentials are not configured.");
  const script = [
    "local raw = redis.call('GET', KEYS[1])",
    "if not raw then return cjson.encode({error='VARC vault is empty.'}) end",
    "local vault = cjson.decode(raw)",
    "vault.rcLibrary = vault.rcLibrary or {}",
    "vault.rcConsumedIds = vault.rcConsumedIds or {}",
    "local consumed = {}",
    "for _, key in ipairs(vault.rcConsumedIds) do consumed[key] = true end",
    "local byKey = {}",
    "local ordered = {}",
    "local function canonical(essay)",
    "  local url = string.lower(essay.url or '')",
    "  url = string.gsub(url, '[?#].*$', '')",
    "  url = string.gsub(url, '/$', '')",
    "  if url == '' then return essay.id or '' end",
    "  return url",
    "end",
    "for _, essay in ipairs(vault.rcLibrary) do",
    "  local key = canonical(essay)",
    "  if key ~= '' and not consumed[key] and not byKey[key] then",
    "    byKey[key] = true",
    "    table.insert(ordered, essay)",
    "  end",
    "end",
    "local incoming = cjson.decode(ARGV[1])",
    "local saved = 0",
    "for _, essay in ipairs(incoming) do",
    "  if essay.id and essay.provenance == 'publisher_article' and essay.url and essay.excerpt then",
    "    local key = canonical(essay)",
    "    if key ~= '' and not consumed[key] then",
    "      if byKey[key] then",
    "        for index, existing in ipairs(ordered) do",
    "          if canonical(existing) == key then ordered[index] = essay; break end",
    "        end",
    "      else",
    "        byKey[key] = true",
    "        table.insert(ordered, essay)",
    "      end",
    "      saved = saved + 1",
    "    end",
    "  end",
    "end",
    "vault.rcLibrary = ordered",
    "redis.call('SET', KEYS[1], cjson.encode(vault))",
    "return cjson.encode({saved=saved, rcPoolCount=#ordered, rcConsumedIds=vault.rcConsumedIds})"
  ].join("\n");
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["EVAL", script, "1", REDIS_VARC_KEY, JSON.stringify(essays)]),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Atomic RC archive failed: Redis HTTP " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  const result = typeof payload?.result === "string" ? JSON.parse(payload.result) : payload?.result;
  if (!result || result.error) throw new Error(result?.error || "Atomic RC archive returned no confirmation.");
  return result as { saved: number; rcPoolCount: number; rcConsumedIds: string[] };
}

function buildCuratedBatch(batchIndex: number, now: number): VarcEssay[] {
  const total = CURATED_ESSAY_LIBRARY.length;
  const start = (batchIndex * BATCH_SIZE) % total;
  const picked: VarcEssay[] = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    const item = CURATED_ESSAY_LIBRARY[(start + i) % total];
    const excerpt = String(item.excerpt || "").trim();
    picked.push({
      ...item,
      id: `${item.id}_b${batchIndex}_${i}`,
      excerpt,
      wordCount: excerpt.split(/\s+/).filter(Boolean).length,
      provenance: "synthetic_practice",
      addedAt: now,
    });
  }
  return picked;
}


function canonicalEssayKey(essay: Pick<VarcEssay, "id" | "url">): string {
  const url = String(essay.url || "").trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/$/, "");
  return url || String(essay.id || "").trim();
}

function buildRcPool(vault: VarcVaultState): VarcEssay[] {
  const consumed = new Set(vault.rcConsumedIds || []);
  const unique = new Map<string, VarcEssay>();
  for (const essay of [...(vault.rcLibrary || []), ...vault.queue, ...vault.bookmarks, ...vault.readHistory]) {
    if (!essay || essay.provenance !== "publisher_article" || !essay.excerpt || !essay.url) continue;
    const key = canonicalEssayKey(essay);
    if (!key || consumed.has(key)) continue;
    if (!unique.has(key)) unique.set(key, essay);
  }
  return Array.from(unique.values()).sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
}

async function buildNextQueue(vault: VarcVaultState, forceRefresh: boolean, now: number): Promise<VarcVaultState> {
  const nextBatchIndex = forceRefresh ? (vault.batchIndex + 1) % 1000 : vault.batchIndex;
  const curated = buildCuratedBatch(nextBatchIndex, now);
  return {
    ...vault,
    queue: curated.slice(0, BATCH_SIZE),
    batchIndex: nextBatchIndex,
    lastRefreshedAt: now,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";
  const now = Date.now();

  let vault = await readVarcVault();
  const needsRefresh =
    forceRefresh ||
    vault.queue.length < 4 ||
    vault.queue.some((essay) => essay.provenance === "legacy_unverified") ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (needsRefresh) {
    vault = await buildNextQueue(vault, forceRefresh, now);
    await writeVarcVault(vault);
  }

  const msRemaining = Math.max(0, FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now)));
  return NextResponse.json(
    {
      queue: vault.queue,
      bookmarks: vault.bookmarks,
      readHistory: vault.readHistory,
      rcPool: buildRcPool(vault),
      rcConsumedIds: vault.rcConsumedIds,
      consumedCount: vault.consumedIds.length,
      batchIndex: vault.batchIndex,
      msRemaining,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const now = Date.now();
    let vault = await readVarcVault();

    if (action === "refresh") {
      vault = await buildNextQueue(vault, true, now);
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          rcPool: buildRcPool(vault),
          rcConsumedIds: vault.rcConsumedIds,
          consumedCount: vault.consumedIds.length,
          batchIndex: vault.batchIndex,
          msRemaining: FORTY_EIGHT_HOURS_MS,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "get_rc_pool") {
      return NextResponse.json({ essays: buildRcPool(vault), rcConsumedIds: vault.rcConsumedIds || [] }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "archive_for_rc") {
      const essays = Array.isArray(body.essays) ? body.essays as VarcEssay[] : [];
      const archived = await archiveRcEssaysAtomically(essays);
      return NextResponse.json(archived, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id || essay.provenance !== "publisher_article" || !essay.url || !essay.excerpt) {
        return NextResponse.json({ error: "A complete publisher essay is required." }, { status: 400 });
      }
      const exists = vault.bookmarks.some((item) => item.id === essay.id);
      vault.bookmarks = exists
        ? vault.bookmarks.filter((item) => item.id !== essay.id)
        : [essay, ...vault.bookmarks.filter((item) => item.id !== essay.id)].slice(0, 500);
      await writeVarcVault(vault);
      return NextResponse.json({ bookmarks: vault.bookmarks, queue: vault.queue });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) return NextResponse.json({ error: "Missing record" }, { status: 400 });
      if (!vault.consumedIds.includes(record.id)) vault.consumedIds.push(record.id);
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      const existingHistory = Array.isArray(vault.readHistory) ? vault.readHistory : [];
      vault.readHistory = [record, ...existingHistory.filter((r) => r.id !== record.id)];
      await writeVarcVault(vault);
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          consumedCount: vault.consumedIds.length,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "consume_for_test") {
      const essayIds = Array.isArray(body.essayIds)
        ? body.essayIds.map((id: unknown) => String(id || "").trim()).filter(Boolean)
        : [];
      if (essayIds.length !== 4 || new Set(essayIds).size !== 4) {
        return NextResponse.json({ error: "Exactly four unique essay IDs are required." }, { status: 400 });
      }
      const updated = await consumeRcEssaysAtomically(essayIds);
      return NextResponse.json(updated, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC vault update failed" },
      { status: 500 }
    );
  }
}
