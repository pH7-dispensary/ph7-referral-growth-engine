export function previewKey() {
  const key = process.env.CARD_REFER_LOCAL_KEY;
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL_ENV ||
      process.env.APP_ENV !== "development" || !key || !/^[0-9a-f]{64}$/.test(key)) return null;
  return key;
}
