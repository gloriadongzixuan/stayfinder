import { listing } from "./search.ts";
export type Hit = { title: string; url: string };
function clean(s: string) {
  return s
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export function suppliedLinks(input: string): Hit[] {
  const urls = [
    ...new Set(
      (input.match(/https?:\/\/[^\s<>"，。]+/gi) || [])
        .map((s) => listing(s.replace(/[).,;!]+$/, "")))
        .filter(Boolean),
    ),
  ];
  if (urls.length)
    return urls.map((url) => ({ url, title: "Airbnb link in your text" }));
  return [];
}
export function ranked(input: string, results: unknown): (Hit & {score:number})[] {
  if (!Array.isArray(results)) return [];
  const terms = [...new Set(cleanWords(input))];
  if (!terms.length) return [];
  const seen = new Set<string>();
  return results
    .flatMap((r) => {
      if (typeof r?.url !== "string") return [];
      const url = listing(r.url);
      if (!url) return [];
      const title = typeof r.title === "string" ? r.title.slice(0, 240) : "";
      const snippet = typeof r.content === "string" ? r.content.slice(0, 1600) : "";
      // Word boundaries matter for identifiers, e.g. Studio 12 vs Studio 120.
      const tokens = (text: string) => cleanWords(text).map(clean).filter(Boolean);
      const titleWords = tokens(title);
      const heading = new Set(titleWords);
      const useful = terms.map(clean).filter(Boolean);
      if (!useful.length) return [];
      const score = useful.filter(t => heading.has(t)).length;
      const phrase = (words: string[]) => " " + words.join(" ") + " ";
      const name = useful.slice(0, -1);
      const last = useful.at(-1)!;
      const body = phrase(tokens(snippet.replace(/https?:\/\/\S+/gi, " ")));
      // All search terms need support. A short generic title can be supplemented
      // only by a full ordered name with a corroborating location.
      const phraseInBody = useful.length >= 4 && name.join("").length >= 10 &&
        body.includes(phrase(name)) && (body.includes(" " + last + " ") || heading.has(last));
      const locations = new Set([
        "tokyo",
        "japan",
        "seoul",
        "korea",
        "jeju",
        "osaka",
        "kyoto",
        "shibuya",
        "shinjuku",
        "london",
        "paris",
        "bali",
        "city",
        "rent",
        "houses",
        "guest",
      ]);
      const distinct = terms.filter(t => !locations.has(t));
      const strongTitle = distinct.length > 0 && score === useful.length;
      const strongBody = phraseInBody && distinct.length >= 3;
      if (!strongTitle && !strongBody) return [];
      const exactHeading = phrase(titleWords).includes(phrase(useful));
      const points = exactHeading ? 4 * terms.length :
        strongBody ? 2 * terms.length + score : score;
      return [{ url, title, score: points }];
    })
    .sort((a, b) => b.score - a.score)
    .filter(hit => {
      if (seen.has(hit.url)) return false;
      seen.add(hit.url);
      return true;
    })
    .slice(0, 3);
}
function cleanWords(input: string) {
  const stop = new Set(
    "the in of to at with and airbnb apartment house room hotel stay near for".split(
      " ",
    ),
  );
  return Array.from(
    new Intl.Segmenter(undefined, { granularity: "word" }).segment(
      input.normalize("NFKC").toLowerCase().replace(/\[?top\s*\d+\s*%\]?/gi," "),
    ),
  )
    .filter((x) => x.isWordLike && x.segment.length > 1 && !stop.has(x.segment))
    .map((x) => x.segment);
}
export class SearchLimit extends Error {
  seconds: number;
  constructor(value: unknown) {
    super("429");
    const n =
      Number(value) ||
      (typeof value === "string" ? (Date.parse(value) - Date.now()) / 1000 : 0);
    this.seconds = Math.max(1, Math.ceil(n || 60));
  }
}

export async function remote(words: string, signal?: AbortSignal, details = "", images: string[] = []): Promise<Hit[]> {
  const res = await fetch("/api/search", {
    method: "POST", signal, credentials: "omit", redirect: "error",
    referrerPolicy: "no-referrer", cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(images.length ? {words,details,images,visual:true} : details ? { words, details } : { words }),
  });
  if (res.status === 429) throw new SearchLimit(res.headers.get("retry-after"));
  if (res.status === 403)
    throw Error((await res.json().catch(() => ({}))).error || "unverified");
  if (!res.ok) throw Error("unavailable");
  const { results, reason } = await res.json();
  if (results?.length === 0 && ["empty","no-room","weak","tie","host","visual-empty","visual-weak"].includes(reason)) throw Error(reason);
  if (!Array.isArray(results)) throw Error("unavailable");
  if (results.length !== 1 || typeof results[0]?.url !== "string") return [];
  const url = listing(results[0].url);
  return url ? [{ url, title: results[0].title==="Possible match · check the photos" ? results[0].title : "Possible Airbnb listing" }] : [];
}

export function phrases(raw: string) {
  const direct = suppliedLinks(raw);
  if (direct.length) return direct.map((x) => x.url);
  const options = raw.split(/[\n|/:]+/).flatMap((line) => {
    const words =
      line.replace(/^\s*by\s+/i, "").match(/[\p{L}][\p{L}\d’'-]{2,}/gu) || [];
    if (
      !words.length ||
      /airbnb|reviews|superhost|wishlist|check.in|guests/i.test(line)
    )
      return [];
    const phrase = words.slice(0, 9).join(" ");
    if (phrase.length < 5 && !/[^\x00-\x7f]/.test(phrase)) return [];
    const score = words.reduce(
      (n, w) =>
        n +
        (/^[A-Z][a-z]{2,}\d+$/.test(w)
          ? 14
          : /^[A-Z][a-z]{2,}$/.test(w)
            ? 5
            : /[^\x00-\x7f]/.test(w)
              ? 4
              : /^[A-Z]{3,5}$/.test(w)
                ? 1
                : 0),
      0,
    );
    return [{ phrase, score }];
  });
  return [
    ...new Set(options.sort((a, b) => b.score - a.score).map((x) => x.phrase)),
  ].slice(0, 4);
}

// Combine lines around the listing heading; exclude the rest of the screenshot.
export function imageQuery(raw: string, keepPunctuation = false) {
  const url = suppliedLinks(raw)[0]?.url;
  if (url) return url;
  const lines = raw.replace(/\S+@\S+|tvly-\S+|https?:\/\/\S+/gi, " ")
    .normalize("NFKC")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const place = lines.findIndex((l) =>
    /^(?:room|(?:entire )?[a-z ]{2,32}) in .+,/i.test(l),
  );
  const top = lines.findIndex((l) => /top\s*\d+\s*%/i.test(l));
  const titleLines =
    top >= 0
      ? lines.slice(top, place > top ? Math.min(place, top + 3) : top + 2)
      : place > 0
        ? lines.slice(Math.max(0, place - 2), place)
        : [];
  const title = titleLines
    .join(" ")
    .replace(/.*?top\s*\d+\s*%[\s\]】)]*/i, "")
    .replace(keepPunctuation ? /[^\p{L}\p{M}\p{N}’',&-]+/gu : /[^\p{L}\p{M}\p{N}’'-]+/gu, " ")
    .trim();
  const location =
    place < 0
      ? ""
      : lines[place]
          .replace(/^.*? in /i, "")
          .split(",")[0]
          .replace(/-si$/i, "");
  const phrase =
    title.length >= 5
      ? title
      : phrases(
          lines
            .filter(
              (l) => !/^stay with|\bbed[s]?\b|bathroom|guest favorite/i.test(l),
            )
            .join("\n"),
        )[0] || "";
  return [phrase, location]
    .join(" ")
    .replace(/\S+@\S+|\d{6,}/g, "")
    .trim()
    .slice(0, 130);
}
