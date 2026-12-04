const OWNER = "chdawoodkhalid28-hash";
const REPO = "AI-Chronicals-News-";
const BRANCH = "ai-newsroom-foundation";
const WORKFLOW = "newsroom-free-autopilot.yml";

function triggerNewsroom() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) throw new Error("GITHUB_TOKEN is missing from Script Properties.");

  const url = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;
  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    payload: JSON.stringify({ ref: BRANCH }),
    muteHttpExceptions: true
  });

  if (response.getResponseCode() !== 204) {
    throw new Error(`GitHub dispatch failed: ${response.getResponseCode()} ${response.getContentText()}`);
  }
}

function installScheduler() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));

  ScriptApp.newTrigger("triggerNewsroom").timeBased().everyMinutes(15).create();
  triggerNewsroom();
}

function removeScheduler() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "triggerNewsroom")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}
