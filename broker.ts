import { hostMatches } from "./src/host.ts";
import { listing, officialUrl } from "./src/search.ts";
import { ranked, SearchLimit, type Hit } from "./src/match.ts";
export function targetedQuery(words: string) {
  const parts = words.normalize("NFKC")
    .replace(/^\s*\[?top\s*\d+\s*%\]?/i, "")
    .replace(/[“”"&,，|]+/g, " ").trim().split(/\s+/);
  if (parts.length < 5) return "";
  const end = parts.findIndex((word, i) => i >= 4 && /^(stay|hotel|house|apartment|villa|suite|hostel)$/i.test(word));
  const title = parts.slice(0, end < 0 ? parts.length - 1 : end);
  const city = parts.slice(end < 0 ? -1 : end + 1).join(" ");
  const mid = title.length >= 6 ? Math.ceil(title.length * 0.6) : title.length;
  const groups = [title.slice(0, mid), title.slice(mid)].filter(g => g.length);
  return [...groups.map(g => '"' + g.join(" ") + '"'), city, "Airbnb"].filter(Boolean).join(" ");
}

// Only take a town as a search hint when it immediately precedes the
// same full title in independent Airbnb collection URLs. Never infer a room ID.
export function collectionCity(words: string, rows: unknown[]) {
  function normalize(s: string) {
    return s.normalize("NFKC").replace(/^\s*\[?top\s*\d+\s*%\]?/i, "")
      .toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  }
  const wanted = normalize(words);
  if (wanted.length < 12) return "";
  const places = new Map<string, Set<string>>();
  for (const row of rows) {
    const r = row as {url?:unknown, content?:unknown};
    if (typeof r?.url !== "string" || typeof r.content !== "string") continue;
    const u = officialUrl(r.url);
    if (!u || !u.pathname.includes("/stays")) continue;
    const lines = r.content.slice(0, 6000).replace(/\\\[/g, "[").split(/\n+/).map(s=>s.trim()).filter(Boolean);
    for (let i = 1; i < lines.length; i++) {
      if (normalize(lines[i]) !== wanted) continue;
      const place = lines[i-1].match(/\bin ([\p{L}][\p{L} .'-]{1,38})$/iu)?.[1]?.replace(/-si$/i, "").trim();
      if (!place || place.split(/\s+/).length > 4 || wanted.includes(normalize(place))) continue;
      const pages = places.get(place) || new Set<string>();
      pages.add(u.pathname);
      places.set(place, pages);
    }
  }
  const first = [...places.entries()][0];
  return places.size === 1 && first[1].size >= 2 ? first[0] : "";
}

// Keep punctuation for long listing names. Search engines may index a literal
// heading quite differently from individual words. Avoid guessing multiword towns.
export function fullHeading(words: string) {
  const title = words.normalize("NFKC").replace(/^\s*\[?top\s*\d+\s*%\]?/i, "").trim();
  const fields = title.match(/^(.+\b(?:stay|hotel|house|apartment|villa|suite|hostel|cabin|loft|cottage))\s+([\p{L}][\p{L} .'-]{1,38})$/iu);
  if (!fields || /["“”]/.test(title) || fields[2].split(" ").length > 4) return;
  const name = fields[1], city = fields[2];
  const plain = name.replace(/[&,，|]+/g," ").replace(/\s+/g," ").trim();
  if(plain.split(" ").length < 5 || plain.length < 20 || plain===name) return;
  return {name,city,plain};
}

type Row = {title?:string;url?:string;content?:string};
export function repeatedRoom(words:string, first:Row[], second:Row[]) {
  const info=fullHeading(words);
  if(!info) return "";
  const town=collectionCity(info.name,first);
  if(!town || town.toLowerCase()!==info.city.replace(/-si$/i,"").toLowerCase())return "";
  const rooms=(rows:Row[])=>rows.filter(r=>typeof r?.url==="string" && listing(r.url));
  const found=rooms(first);
  const ids=new Set(found.map(r=>listing(r.url!)));
  if(ids.size!==1)return "";
  const url=listing(found[0].url!);
  const again=rooms(second).filter(r=>listing(r.url!)===url);
  if(!again.length)return "";
  // Never reinterpret a real but contradictory name as a missing title.
  const generic=(r:Row)=>typeof r.title==="string" && /^Airbnb: Vacation Rentals, Cabins/i.test(r.title)
    && typeof r.content==="string" && /^We use cookies\b/i.test(r.content);
  return [...found,...again].every(generic) ? url : "";
}

// Supplemental text can break a tie only between already qualified room URLs.
// Never promote an unrelated candidate solely because of a city or a host name.
function withDetails(hits: (Hit & {score:number})[], rooms:Row[], details:string) {
  const words = [...new Set(details.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])];
  if(!words.length || hits.length<2) return hits;
  return hits.map(hit=>{
    const snippets=rooms.filter(r=>typeof r.url==="string" && listing(r.url)===hit.url)
      .map(r=>String(r.title||"")+" "+String(r.content||"").slice(0,1600)).join(" ").toLowerCase();
    const tokens=new Set(snippets.match(/[\p{L}\p{N}]+/gu) || []);
    const bonus = words.filter(w=>tokens.has(w)).length / (1+words.length);
    return {...hit,score:hit.score+bonus};
  }).sort((a,b)=>b.score-a.score);
}

export class NoMatch extends Error {}
export class BudgetStop extends Error {}
export function broker(key: string | undefined, clock = Date.now, confirmedOff = false, observe?: (rooms: string[], qualified: string[], winner?: string) => void, reserve?: (floor:number)=>Promise<void>) {
  let accountFloor = 0, keyFloor = 0;
  const pending = new Map<string, Promise<Hit[]>>();
  let blockedUntil = 0;
  let tail: Promise<void> = Promise.resolve();
  async function budget() {
    if (!key?.trim() || /\s/.test(key)) throw new BudgetStop("missing");
    const r = await fetch("https://api.tavily.com/usage", {
      headers: { Authorization: "Bearer " + key },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 429) throw new SearchLimit(r.headers.get("retry-after"));
    if ([401,403].includes(r.status)) throw new BudgetStop("auth");
    if (!r.ok) throw new BudgetStop("usage-http-" + r.status);
    const data = await r.json().catch(() => null);
    const a = data?.account, k = data?.key;
    if (!a || !k) throw new BudgetStop("usage-format");
    const plan = String(a.current_plan).trim().toLowerCase();
    if (!["free", "researcher", "researcher (free)"].includes(plan))
      throw new BudgetStop("plan-name");
    if (a.plan_limit !== 1000) throw new BudgetStop("plan-limit");
    if (a.paygo_usage !== 0) throw new BudgetStop("paygo-usage");
    if ([a.paygo_enabled, a.pay_as_you_go_enabled, a.auto_upgrade, a.auto_upgrade_enabled]
      .some(flag => flag !== undefined && flag !== false))
      throw new BudgetStop("billing-flags");
    // Null is ambiguous. Require explicit operator confirmation of both disabled billing switches.
    if (a.paygo_limit === null) {
      if (!confirmedOff) throw new BudgetStop("confirm-off");
    } else if (a.paygo_limit !== 0) throw new BudgetStop("paygo-limit");
    if (!Number.isSafeInteger(a.plan_usage) || a.plan_usage < 0)
      throw new BudgetStop("plan-usage");
    if (!Number.isSafeInteger(k.usage) || k.usage < 0 ||
        (k.limit != null && (!Number.isSafeInteger(k.limit) || k.limit < 0)))
      throw new BudgetStop("key-usage");
    accountFloor = Math.max(accountFloor, a.plan_usage);
    keyFloor = Math.max(keyFloor, k.usage);
    if (accountFloor >= 1000 || keyFloor >= Math.min(k.limit ?? 1000, 1000))
      throw new BudgetStop("exhausted");
    return accountFloor;
  }
  async function request(query: string, exact: boolean) {
    if (clock() < blockedUntil)
      throw new SearchLimit((blockedUntil - clock()) / 1000);
    try {
      const floor = await budget();
      if (reserve) await reserve(floor);
      // Reserve before sending, including when a timeout leaves the cost uncertain.
      accountFloor++;
      keyFloor++;
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(12000),
        redirect: "manual",
        cache: "no-store",
        body: JSON.stringify({
          query,
          search_depth: "basic",
          auto_parameters: false,
          // A stay can be indexed only on a regional Airbnb site. Validate
          // each returned hostname and room path before considering any text.
          exact_match: exact,
          include_domains: [],
          include_answer: false,
          include_images: false,
          include_raw_content: false,
          max_results: 20,
        }),
      });
      if (res.status === 429) throw new SearchLimit(res.headers.get("retry-after"));
      if ([402,432].includes(res.status)) throw new BudgetStop("exhausted");
      if ([401,403].includes(res.status)) throw new BudgetStop("auth");
      if (!res.ok) throw Error("unavailable");
      const { results } = await res.json();
      if (!Array.isArray(results)) throw Error("unavailable");
      return results;
    } catch (err) {
      if (err instanceof SearchLimit) blockedUntil = clock() + err.seconds * 1000;
      throw err;
    }
  }
  async function search(words: string, details: string) {
    const host=words.match(/^hosted by ([\p{L}][\p{L}’' .-]{1,54})$/iu)?.[1];
    if(host){
      const found:Row[]=[];
      for(const query of ['site:airbnb.com/rooms "'+host+'" '+details.replace(/["“”]/g," "), '"Hosted by '+host+'" Airbnb']){
        found.push(...await request(query.trim(),true));
      }
      const url=hostMatches(host,details,found);
      if(!url)throw new NoMatch("host");
      return [{url,title:"Possible Airbnb listing"}];
    }
    const heading=fullHeading(words);
    const focused = heading ? '"' + heading.name + '" ' + heading.city + ' Airbnb' : targetedQuery(words);
    const rows: any[] = [];
    let reason = "empty";
    let pass = 0;
    const shorter = words.replace(/^(?:steps? (?:away )?(?:to|from)|close to|near|walk to)\s+/i, "");
    const fallback = shorter !== words && shorter.split(/\s+/).length >= 4
      ? "Airbnb " + shorter.replace(/\bstay\b/gi, " ").replace(/\s+/g," ").trim()
      : "Airbnb " + words;
    // Keep the precise title intact. Extra clues refine the broader second pass.
    const attempts = heading ? [focused, '"' + heading.plain + '" ' + heading.city + ' Airbnb'] : focused ? [focused, fallback + (details ? " " + details : "")] :
      details ? [fallback + " " + details, fallback] : [fallback];
    for (const base of attempts) {
      const city = pass === 1 ? collectionCity(words, rows) : "";
      const refined = city ? targetedQuery(words + " " + city) : "";
      const query = refined || base;
      pass++;
      const batch = await request(query, Boolean(heading || refined) || (Boolean(focused) && query === focused));
      const inferred = pass===2 && heading ? repeatedRoom(words,rows,batch) : "";
      rows.push(...batch);
      const rooms = rows.filter(r => typeof r?.url === "string" && listing(r.url));
      const hits = withDetails(ranked(words, rooms),rooms,details);
      const tie = hits.length > 1 && hits[0].score === hits[1].score;
      reason = !rows.length ? "empty" : !rooms.length ? "no-room" :
        inferred && !hits.length ? "indirect" : !hits.length ? "weak" : tie ? "tie" : "match";
      if (confirmedOff && !reserve) console.log("StayFinder · pass=%d total=%d rooms=%d qualified=%d status=%s",
        pass, rows.length, rooms.length, hits.length, reason);
      // Diagnostics receive only copied URL strings after scoring. They never supply a result.
      observe?.(rooms.map(r => listing(r.url)), hits.map(h => h.url), tie ? undefined : hits[0]?.url || inferred || undefined);
      if (tie) break;
      if (inferred && !hits.length) return [{url:inferred, title:"Possible match · check the photos"}];
      if (hits.length) return [{url: hits[0].url, title: "Possible Airbnb listing"}];
    }
    throw new NoMatch(reason);
  }
  function lookup(raw: string, extra = "") {
    const details = extra.normalize("NFKC").replace(/\s+/g, " ").trim();
    const words = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!words || words.length > 240 || details.length > 120 || /https?:|www\.|@|tvly-|(?:\d[ .()-]*){7}/i.test(words + " " + details))
      return Promise.reject(new BudgetStop("private"));
    const id = JSON.stringify([words, details]).toLowerCase();
    const existing = pending.get(id);
    if (existing) return existing;
    if (pending.size >= 4) return Promise.reject(new SearchLimit(5));
    const queuedAt = clock();
    const job = tail
      .then(() => {
        if (clock() - queuedAt > 4000) throw new SearchLimit(3);
        return search(words,details);
      })
      .finally(() => {
        pending.delete(id);
      });
    tail = job.then(
      () => {},
      () => {},
    );
    pending.set(id, job);
    return job;
  };
  return Object.assign(lookup,{budget});
}
export function failure(e: unknown) {
  if (e instanceof NoMatch) return Response.json({results: [], reason: e.message}, {headers: {"Cache-Control":"no-store"}});
  if (e instanceof BudgetStop)
    return Response.json({ error: e.message }, { status: 403 });
  if (e instanceof SearchLimit)
    return new Response(null, {
      status: 429,
      headers: { "Retry-After": String(e.seconds) },
    });
  return new Response(null, { status: 502 });
}
