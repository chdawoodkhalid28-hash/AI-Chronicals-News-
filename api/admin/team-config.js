export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (process.env.TEAM_MANAGEMENT_ENABLED !== "true") {
    return res.status(503).json({ error: "Team Management is disabled until the database migration and owner sign-in are configured." });
  }
  const supabaseUrl = process.env.SUPABASE_URL || "";
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!supabaseUrl || !anonKey) return res.status(503).json({ error: "Supabase public Auth configuration is missing" });
  return res.status(200).json({ supabaseUrl, anonKey });
}
