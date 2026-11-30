export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const hasAdminPassword = Boolean(process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD);

  return res.status(200).json({
    service: "AI Chronicals News",
    status: "online",
    mode: "foundation",
    capabilities: {
      adminPasswordConfigured: hasAdminPassword,
      openAIKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
      geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      bulandResearchFallback: "openai-search-then-gemini-google-search",
      blobTokenConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      approvalQueuePersistence: process.env.BLOB_READ_WRITE_TOKEN ? "private-vercel-blob-configured-unverified" : "browser-local-only",
      approvalQueueStorageConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN)
    },
    publishing: "website-enabled-admin-approval-required-video-disabled",
    checkedAt: new Date().toISOString()
  });
}
