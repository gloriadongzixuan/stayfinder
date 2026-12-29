export interface AIProvider {
  extract(input: { text: string; image?: File }): Promise<string[]>;
  compare(clues: string[], candidates: string[]): Promise<string[]>;
}

const suffixes = new Set(
  "com co.uk com.au ca jp co.kr com.tw com.hk cn fr de it es ie co.nz com.br mx co.in nl pt ch at be se dk no fi sg com.sg co.za".split(
    " ",
  ),
);
export function officialUrl(raw: string) {
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.replace(/^(www|m)\./, "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !host.startsWith("airbnb.") ||
      !suffixes.has(host.slice(7))
    )
      return "";
    return url;
  } catch {
    return "";
  }
}
export function listing(raw: string) {
    const url = officialUrl(raw);
    if (!url) return "";
    const id = url.pathname.match(/^\/rooms\/([1-9]\d*)\/?$/)?.[1];
    return id ? "https://www.airbnb.com/rooms/" + id : "";
}

export function clues(input: string) {
  // Strip URL parameters before the user can send a query to a search engine.
  return input
    .replace(/https?:\/\/[^\s]+/gi, (raw) => {
      try {
        const url = new URL(raw);
        if (/(^|\.)airbnb\./i.test(url.hostname)) return "";
        const name = decodeURIComponent(
          url.pathname.split("/").filter(Boolean).pop() || "",
        );
        return name
          .replace(/\.(html?|php)$/i, "")
          .replace(/[-_]+/g, " ")
          .replace(/\b\d{5,}\b/g, "");
      } catch {
        return "";
      }
    })
    .replace(/\bsite:\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}
export function searches(text: string) {
  const words = clues(text).replace(/["“”]/g, "").trim();
  if (!words) return [];
  return [
    "site:airbnb.com/rooms " + words,
    'site:airbnb.com/rooms "' + words + '"',
  ];
}
