/**
 * AI Chronicals News — free external scheduler.
 *
 * GitHub Actions scheduled events only run from the repository's default branch.
 * This external Apps Script trigger dispatches Preview-branch workflows without
 * merging or deploying the website to Production.
 *
 * Store the fine-grained GitHub token in Script Properties as GITHUB_TOKEN.
 * Required token permission: Actions (read and write) for this repository only.
 */
const CONFIG = Object.freeze({
  owner: "chdawoodkhalid28-hash",
  repo: "AI-Chronicals-News-",
  branch: "ai-newsroom-foundation",
  timeZone: "Asia/Karachi",
  intervalMinutes: 5,
  dispatchWindowMinutes: 15,
  jobs: Object.freeze([
    { id: "engineering", hour: 4, minute: 0, workflow: "cron-engineering.yml" },
    { id: "newsroom", hour: 8, minute: 0, workflow: "cron-newsroom.yml" },
    { id: "production", hour: 19, minute: 0, workflow: "cron-production.yml" }
  ])
});

function triggerNewsroom() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log("Skipped: another scheduler execution is active.");
    return;
  }

  try {
    const now = new Date();
    const date = Utilities.formatDate(now, CONFIG.timeZone, "yyyy-MM-dd");
    const hour = Number(Utilities.formatDate(now, CONFIG.timeZone, "H"));
    const minute = Number(Utilities.formatDate(now, CONFIG.timeZone, "m"));
    const due = CONFIG.jobs.filter(job =>
      job.hour === hour && minute >= job.minute &&
      minute < job.minute + CONFIG.dispatchWindowMinutes
    );

    if (!due.length) {
      console.log("No scheduled ACN job is due in this Pakistan-time window.");
      return;
    }

    due.forEach(job => dispatchWorkflow_(job, date));
  } finally {
    lock.releaseLock();
  }
}

function dispatchWorkflow_(job, date) {
  const props = PropertiesService.getScriptProperties();
  const key = "LAST_SUCCESS_" + job.id.toUpperCase() + "_" + date;
  if (props.getProperty(key) === "1") {
    console.log("Already dispatched today: " + job.id);
    return;
  }

  const token = props.getProperty("GITHUB_TOKEN");
  if (!token) throw new Error("GITHUB_TOKEN is missing from Apps Script Script Properties.");

  const url = "https://api.github.com/repos/" + CONFIG.owner + "/" + CONFIG.repo +
    "/actions/workflows/" + job.workflow + "/dispatches";
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    payload: JSON.stringify({ ref: CONFIG.branch }),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  const timestamp = new Date().toISOString();
  props.setProperty("LAST_" + job.id.toUpperCase() + "_AT", timestamp);
  props.setProperty("LAST_" + job.id.toUpperCase() + "_HTTP", String(code));

  if (code !== 204) {
    const detail = response.getContentText().slice(0, 500);
    props.setProperty("LAST_" + job.id.toUpperCase() + "_STATUS", "failed");
    props.setProperty("LAST_" + job.id.toUpperCase() + "_ERROR", "HTTP " + code + ": " + detail);
    throw new Error("GitHub dispatch failed for " + job.id + " (HTTP " + code + "). Check token Actions permission and workflow filename.");
  }

  props.setProperty(key, "1");
  props.setProperty("LAST_" + job.id.toUpperCase() + "_STATUS", "success");
  props.deleteProperty("LAST_" + job.id.toUpperCase() + "_ERROR");
  console.log("GitHub accepted " + job.id + " workflow dispatch for " + date + ".");
}

/** Run once manually after saving GITHUB_TOKEN. Does not dispatch immediately. */
function installScheduler() {
  if (!PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN")) {
    throw new Error("GITHUB_TOKEN is missing. Add it in Project Settings → Script Properties before installing the trigger.");
  }
  removeScheduler();
  ScriptApp.newTrigger("triggerNewsroom")
    .timeBased()
    .everyMinutes(CONFIG.intervalMinutes)
    .create();
  console.log("Scheduler installed. Jobs dispatch during their next Pakistan-time window.");
  schedulerStatus();
}

/** Removes only this project's external scheduler trigger. */
function removeScheduler() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

/** Read-only diagnostic; never returns the GitHub token. */
function schedulerStatus() {
  const props = PropertiesService.getScriptProperties();
  const triggers = ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom");
  const status = {
    timeZone: CONFIG.timeZone,
    triggerCount: triggers.length,
    intervalMinutes: CONFIG.intervalMinutes,
    dispatchWindowMinutes: CONFIG.dispatchWindowMinutes,
    schedule: CONFIG.jobs.map(job => ({
      job: job.id,
      pakistanTime: String(job.hour).padStart(2, "0") + ":" + String(job.minute).padStart(2, "0"),
      workflow: job.workflow,
      lastStatus: props.getProperty("LAST_" + job.id.toUpperCase() + "_STATUS") || "not_run",
      lastAt: props.getProperty("LAST_" + job.id.toUpperCase() + "_AT") || null,
      lastError: props.getProperty("LAST_" + job.id.toUpperCase() + "_ERROR") || null
    })),
    tokenConfigured: Boolean(props.getProperty("GITHUB_TOKEN"))
  };
  console.log(JSON.stringify(status, null, 2));
  return status;
}

/** Manually dispatch the newsroom scan once to test GitHub authentication. */
function testNewsroomDispatch() {
  const date = Utilities.formatDate(new Date(), CONFIG.timeZone, "yyyy-MM-dd");
  const job = CONFIG.jobs.find(item => item.id === "newsroom");
  dispatchWorkflow_(job, date + "-manual-" + new Date().getTime());
}
