export function isSafeHttpsUrl(value) {
  if (typeof value !== "string" || value !== value.trim() || !/^https:\/\//i.test(value)) return false;
  const authority = value.slice(8).split(/[/?#]/, 1)[0];
  if (!authority || /[\\s\\\\]/.test(authority)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}
