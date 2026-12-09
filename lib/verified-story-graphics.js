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
  culture:"Entertainment & Culture", entertainment:"Entertainment & Culture"
};

const COLORS = {
  "Politics & Government":["#123a66","#19a7d8"],
  "Courts & Judiciary":["#442d62","#d4b16a"],
  "Crime & Public Safety":["#5b1f32","#f05b62"],
  "Business & Economy":["#075b59","#36c6a2"],
  "Weather & Disasters":["#174d78","#62c8e8"],
  "Health & Science":["#174c59","#6ee7c4"],
  "Education":["#4c3b77","#b9a2ff"],
  "Sports":["#6b351a","#ffad52"],
  "Entertainment & Culture":["#5d245d","#f18ac8"],
  "World & Foreign Affairs":["#203d70","#8baeff"]
};

function safeSvgDocument(article, template, variant) {
  const [base, accent] = COLORS[template] || COLORS["World & Foreign Affairs"];
  const headlineRaw = String(article.headline || "").slice(0, 240);
  const headline = ESCAPE(headlineRaw);
  const summaryRaw = String(article.summary || article.body || "").slice(0, 420);
  const desk = ESCAPE(template);
  const language = article.language === "ur" ? "Noto Nastaliq Urdu, sans-serif" : "Arial, sans-serif";
  const sourceCount = Array.isArray(article.sources) ? article.sources.length : 0;
  const status = "VERIFIED • NOT PUBLISHED";
  const lines = [];
  let remaining = headlineRaw;
  while (remaining.length && lines.length < 3) {
    lines.push(remaining.slice(0, 34));
    remaining = remaining.slice(34);
  }
  const headlineSvg = lines.map((line, i) => '<text x="78" y="'+(360+i*78)+'" font-size="54" font-weight="700" fill="#ffffff">'+ESCAPE(line)+'</text>').join("");
  const summaryLines = [];
  let rest = summaryRaw;
  while (rest.length && summaryLines.length < 3) {
    summaryLines.push(rest.slice(0, 78));
    rest = rest.slice(78);
  }
  const summarySvg = summaryLines.map((line,i)=>'<text x="82" y="'+(660+i*42)+'" font-size="25" fill="#dce8fa">'+ESCAPE(line)+'</text>').join("");
  const ticker = ESCAPE(headlineRaw.slice(0, 115));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" role="img" aria-labelledby="title desc">
<title id="title">${headline}</title><desc id="desc">AI Chronicals News ${desk} master TemplateFlyer, ${status}</desc>
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${base}"/><stop offset="1" stop-color="#071326"/></linearGradient><linearGradient id="accent" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="#ffffff" stop-opacity=".15"/></linearGradient></defs>
<rect width="1200" height="1200" fill="url(#bg)"/><path d="M0 0H1200V180L0 330Z" fill="${accent}" opacity=".17"/><path d="M0 0H22V1200H0Z" fill="${accent}"/>
<text x="78" y="100" font-family="Arial,sans-serif" font-size="28" letter-spacing="5" font-weight="700" fill="#ffffff">AI CHRONICALS NEWS</text>
<text x="78" y="164" font-family="Arial,sans-serif" font-size="24" fill="${accent}">${desk.toUpperCase()}</text>
<rect x="78" y="218" width="1044" height="7" rx="3" fill="url(#accent)"/>
<text x="78" y="300" font-family="${language}" font-size="22" fill="#a9c4e5">VERIFIED NEWS UPDATE</text>
<g font-family="${language}">${headlineSvg}</g>
<rect x="78" y="590" width="1044" height="2" fill="#ffffff" opacity=".2"/>
<g font-family="${language}">${summarySvg}</g>
<rect x="78" y="835" width="1044" height="2" fill="#ffffff" opacity=".18"/>
<text x="82" y="895" font-family="Arial,sans-serif" font-size="22" fill="#b9c9df">SOURCES VERIFIED: ${sourceCount}</text>
<text x="82" y="940" font-family="Arial,sans-serif" font-size="20" fill="#b9c9df">${status}</text>
<rect x="0" y="1000" width="1200" height="112" fill="#050b18" opacity=".96"/>
<rect x="0" y="1000" width="18" height="112" fill="${accent}"/>
<text x="62" y="1042" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="${accent}">LOWER THIRD • ${desk.toUpperCase()}</text>
<text x="62" y="1082" font-family="${language}" font-size="25" fill="#ffffff">${ESCAPE(headlineRaw.slice(0, 78))}</text>
<rect x="0" y="1112" width="1200" height="58" fill="${accent}"/>
<text x="34" y="1150" font-family="${language}" font-size="22" font-weight="700" fill="#061326">BREAKING / NEWS TICKER  •  ${ticker}</text>
<text x="78" y="1190" font-family="Arial,sans-serif" font-size="12" fill="#8da2bf">EDITORIAL GRAPHIC • NOT EVENT PHOTOGRAPHY • PREPARED FOR DIGITAL PUBLICATION</text>
</svg>`;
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
  const svg = safeSvgDocument(article, route.template, "master");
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
