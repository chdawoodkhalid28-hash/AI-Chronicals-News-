/**
 * AI Chronicals News — free external scheduler.
 * Stores the GitHub token only in Apps Script Script Properties.
 */
const CONFIG = Object.freeze({
  owner: "chdawoodkhalid28-hash",
  repo: "AI-Chronicals-News-",
  branch: "ai-newsroom-foundation",
  workflow: "newsroom-free-autopilot.yml",
  intervalMinutes: 15
});

function triggerNewsroom() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log("Skipped: a previous scheduler execution is still running.");
    return;
  }

  const props = PropertiesService.getScriptProperties();
  try {
    const token = props.getProperty("GITHUB_TOKEN");
    if (!token) throw new Error("GITHUB_TOKEN is missing from Script Properties.");

    const url = `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/actions/workflows/${CONFIG.workflow}/dispatches`;
    const response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      payload: JSON.stringify({ ref: CONFIG.branch }),
      muteHttpExceptions: true
    });

    const code = response.getResponseCode();
    if (code !== 204) {
      const detail = response.getContentText().slice(0, 500);
      props.setProperty("LAST_DISPATCH_STATUS", "failed");
      props.setProperty("LAST_DISPATCH_AT", new Date().toISOString());
      props.setProperty("LAST_DISPATCH_ERROR", `HTTP ${code}: ${detail}`);
      throw new Error(`GitHub workflow dispatch failed (HTTP ${code}). Check token Actions permission and workflow file.`);
    }

    props.setProperty("LAST_DISPATCH_STATUS", "success");
    props.setProperty("LAST_DISPATCH_AT", new Date().toISOString());
    props.deleteProperty("LAST_DISPATCH_ERROR");
    console.log("GitHub Actions workflow dispatched successfully.");
  } catch (error) {
    if (props.getProperty("LAST_DISPATCH_STATUS") !== "failed") {
      props.setProperty("LAST_DISPATCH_STATUS", "error");
      props.setProperty("LAST_DISPATCH_AT", new Date().toISOString());
      props.setProperty("LAST_DISPATCH_ERROR", String(error).slice(0, 500));
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Run once manually after setting GITHUB_TOKEN.
 * Replaces duplicate triggers, installs a 15-minute trigger, then tests it.
 */
function installScheduler() {
  removeScheduler();
  ScriptApp.newTrigger("triggerNewsroom")
    .timeBased()
    .everyMinutes(CONFIG.intervalMinutes)
    .create();
  triggerNewsroom();
}

/** Removes only this project's newsroom scheduler triggers. */
function removeScheduler() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

/** Read-only diagnostic; token and secret values are never returned. */
function schedulerStatus() {
  const props = PropertiesService.getScriptProperties();
  const triggers = ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom");
  const status = {
    triggerCount: triggers.length,
    intervalMinutes: CONFIG.intervalMinutes,
    tokenConfigured: Boolean(props.getProperty("GITHUB_TOKEN")),
    lastDispatchStatus: props.getProperty("LAST_DISPATCH_STATUS") || "not_run",
    lastDispatchAt: props.getProperty("LAST_DISPATCH_AT") || null,
    lastDispatchError: props.getProperty("LAST_DISPATCH_ERROR") || null
  };
  console.log(JSON.stringify(status, null, 2));
  return status;
}
