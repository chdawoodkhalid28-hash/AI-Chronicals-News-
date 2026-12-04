export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const hasAdminPassword = Boolean(process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD);
  const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL);
  const hasSupabaseServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1);
  const hasSupabase = hasSupabaseUrl && hasSupabaseServiceRole;
  const hasBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

  return res.status(200).json({
    service: "AI Chronicals News",
    status: "online",
    mode: "foundation",
    capabilities: {
      adminPasswordConfigured: hasAdminPassword,
      openAIKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
      geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      supabaseUrlConfigured: hasSupabaseUrl,
      supabaseServiceRoleConfigured: hasSupabaseServiceRole,
      supabaseApprovalQueueConfigured: hasSupabase,
      blobTokenConfigured: hasBlob,
      approvalQueuePersistence: hasSupabase ? "supabase-configured-unverified" : hasBlob ? "private-vercel-blob-configured-unverified" : "browser-local-only",
      approvalQueueStorageConfigured: hasSupabase || hasBlob
    },
    publishing: "disabled-pending-admin-approval",
    checkedAt: new Date().toISOString()
  });
}
