import { readFile } from "node:fs/promises";
import { resolveTemplate } from "./admin/templateflyer-routing.js";
import { saveUploadedMedia } from "./media-upload.js";

const ESCAPE = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));

const DESK_BY_CATEGORY = {
  politics:"Politics", government:"Politics", parliament:"Politics",
  courts:"Courts & Legal Affairs", judiciary:"Courts & Legal Affairs", legal:"Courts & Legal Affairs",
  crime:"Crime & Public Safety", public_safety:"Crime & Public Safety",
  business:"Business & Economy", economy:"Business & Economy", finance:"Finance & Markets", markets:"Finance & Markets",
  weather:"Climate & Environment", disasters:"Climate & Environment", climate:"Climate & Environment",
  health:"Science & Health", science:"Science & Health", technology:"Technology & AI",
  education:"Education", sports:"Sports", world:"World", diplomacy:"World", foreign_affairs:"World",
  culture:"Newsroom / Editor-in-Chief", entertainment:"Newsroom / Editor-in-Chief"
};

const TEMPLATE_FILES = {
  "Politics & Government":"politics.svg",
  "Courts & Judiciary":"courts-legal.svg",
  "Crime & Public Safety":"crime-public-safety.svg",
  "Business & Economy":"business-economy.svg",
  "Weather & Disasters":"weather-environment.svg",
  "Health & Science":"health-science.svg",
  "Education":"education-culture.svg",
  "Sports":"sports.svg",
  "Entertainment & Culture":"entertainment-lifestyle.svg",
  "World & Foreign Affairs":"international.svg"
};

export async function renderExistingMasterTemplate(article, template) {
  const filename = TEMPLATE_FILES[template];
  if (!filename) throw new Error("No SVG master asset exists for the selected TemplateFlyer");
  const path = new URL("../public/assets/department-templateflyers/" + filename, import.meta.url);
  let svg = await readFile(path, "utf8");
  const headline = ESCAPE(String(article.headline || "").slice(0, 58));
  const summary = ESCAPE(String(article.summary || article.body || "").slice(0, 92));
  svg = svg.replace(/<filter\b[\s\S]*?<\/filter>/gi, "").replace(/\sfilter="url\(#[^"]+\)"/g, "");
  svg = svg.replace("HEADLINE / VISUAL AREA", "VERIFIED NEWS UPDATE");
  svg = svg.replace("Your verified story starts here.", headline);
  svg = svg.replace("Add an approved photograph and source attribution.", summary);
  const overlay = '<g id="acn-broadcast-lower-third"><rect x="0" y="1015" width="1080" height="76" fill="#050b18" fill-opacity=".96"/><rect x="0" y="1015" width="14" height="76" fill="#35e7ff"/><text x="72" y="1045" font-family="Arial,sans-serif" font-size="15" font-weight="700" fill="#35e7ff">LOWER THIRD • VERIFIED UPDATE</text><text x="72" y="1076" font-family="Arial,sans-serif" font-size="23" font-weight="700" fill="#ffffff">' + headline + '</text></g><g id="acn-broadcast-ticker"><rect x="0" y="1092" width="1080" height="54" fill="#0b2a4c"/><text x="34" y="1127" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="#ffffff">NEWS TICKER • AI CHRONICALS NEWS • ' + headline + '</text></g><text x="72" y="1178" font-family="Arial,sans-serif" font-size="13" fill="#b8c5df">EDITORIAL TEMPLATE GRAPHIC • NOT EVENT PHOTOGRAPHY • SOURCES: ' + String((article.sources || []).length) + '</text>';
  return svg.replace("</svg>", overlay + "</svg>");
}

export async function createVerifiedStoryGraphic(article, adapters = {}) {
  if (!article?.id || !article?.headline) throw new Error("A saved article ID and headline are required");
  const category = String(article.category || "").toLowerCase().replace(/[^a-z0-9]+/g,"_");
  const director = DESK_BY_CATEGORY[category] || "Newsroom / Editor-in-Chief";
  const route = await (adapters.resolveTemplate || resolveTemplate)(director, category, {});
  if (route.status !== "ROUTED" || !route.template) {
    const error = new Error("No approved TemplateFlyer mapping for this story; hold for Assignment Desk");
    error.code = "TEMPLATE_ROUTE_HOLD";
    error.statusCode = 422;
    throw error;
  }
  const svg = await renderExistingMasterTemplate({ ...article, sources: article.sources || [] }, route.template);
  const data = Buffer.from(svg, "utf8").toString("base64");
  const save = adapters.save || saveUploadedMedia;
  const asset = await save({
    data,
    mimeType: "image/svg+xml",
    altText: "AI-generated editorial SVG graphic for: " + String(article.headline).slice(0, 420),
    sourceCredit: "AI Chronicals News editorial template renderer; not event photography",
    rightsStatus: "pending_review",
    articleId: article.id,
    aiGenerated: true
  }, adapters.storage || {});
  return { ...asset, template: route.template, director: route.director || director, graphicType: "templateflyer_with_broadcast_lowerthird_ticker", publication: "NOT_PUBLISHED" };
}
