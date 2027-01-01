const ORIGIN = process.env.APP_ORIGIN || "http://localhost:3000";
const TARGET_TOTAL = Number(process.env.TARGET_TOTAL || 0);
const MAX_STEPS = Number(process.env.MAX_STEPS || 120);
const DELAY_MS = Number(process.env.DELAY_MS || 2500);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getVaultStats() {
  const response = await fetch(`${ORIGIN}/api/harvest?mode=stats`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Vault stats request failed: HTTP ${response.status}`);
  return response.json();
}

(async () => {
  for (let step = 1; step <= MAX_STEPS; step += 1) {
    let before;
    try {
      before = await getVaultStats();
    } catch (error) {
      console.error(`Step ${step} | stats request failed: ${error.message}`);
      break;
    }

    if (TARGET_TOTAL > 0 && Number(before.total || 0) >= TARGET_TOTAL) {
      console.log(`Target reached: ${before.total}/${TARGET_TOTAL}`);
      break;
    }

    let response;
    let result;
    try {
      response = await fetch(`${ORIGIN}/api/harvest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      result = await response.json();
    } catch (error) {
      console.error(`Step ${step} | harvest request failed: ${error.message}`);
      break;
    }

    const message = String(result.message || result.error || "");
    if (
      result.status === "chapter_targets_met" ||
      result.status === "capped"
    ) {
      console.log(`Harvesting stopped: ${result.status}. Current Vault: ${result.total ?? before.total}`);
      break;
    }

    if (response.status === 429 || /quota|429|exceeded your current quota/i.test(message)) {
      console.log(`Step ${step} | provider quota reached. Stopping cleanly.`);
      break;
    }

    let after;
    try {
      after = await getVaultStats();
    } catch (error) {
      console.error(`Step ${step} | post-harvest stats failed: ${error.message}`);
      break;
    }

    const added = Math.max(0, Number(after.total || 0) - Number(before.total || 0));
    console.log(
      `Step ${step} | ${result.section || "Unassigned"} / ${result.chapter || "Chapter pending"} | HTTP ${response.status} | +${added} | Vault ${after.total}`
    );

    await sleep(DELAY_MS);
  }
})();
