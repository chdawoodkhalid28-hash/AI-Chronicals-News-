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
      teamManagementConfigured: Boolean(
        process.env.SUPABASE_URL &&
        (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1) &&
        (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY)
      ),
      teamManagementEnabled: process.env.TEAM_MANAGEMENT_ENABLED === "true",
      teamOwnerEmailConfigured: Boolean(process.env.TEAM_OWNER_EMAIL),
      teamManagementReady: Boolean(
        process.env.TEAM_MANAGEMENT_ENABLED === "true" &&
        process.env.SUPABASE_URL &&
        (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1) &&
        (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY) &&
        process.env.TEAM_OWNER_EMAIL
      ),
      openAIKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
      geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      bulandResearchFallback: "openai-search-then-gemini-google-search-then-google-news-rss",
      freeRssFallbackConfigured: true,
      quotaCircuitBreakerEnabled: true,
      blobTokenConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      approvalQueuePersistence: process.env.BLOB_READ_WRITE_TOKEN ? "private-vercel-blob-configured-unverified" : "browser-local-only",
      approvalQueueStorageConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN)
    },
    publishing: "disabled-pending-admin-approval",
    checkedAt: new Date().toISOString()
  });
}
