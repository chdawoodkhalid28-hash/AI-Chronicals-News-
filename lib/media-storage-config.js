export function hasMediaStorageConfig(env = process.env) {
  const supabaseUrl = env.SUPABASE_URL || env.ACN_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY1 ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.ACN_SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(env.BLOB_READ_WRITE_TOKEN && supabaseUrl && serviceKey);
}
