import { broker, failure } from "../../broker.ts";
import { admit, reserveCredit } from "../../limits.js";

export async function onRequestPost({ request, env }) {
  const key = env.STAYFINDER_FREE_KEY?.trim();
  const db = env.STAY_LIMITS;
  // Operator attests that both paid switches are off. Never enable previews by default.
  if (env.STAYFINDER_PUBLIC_SEARCH !== "free-confirmed" || !key || !db)
    return Response.json({ error: "missing" }, { status: 403 });
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || request.headers.get("Origin") !== new URL(request.url).origin ||
      request.headers.get("content-type") !== "application/json")
    return new Response(null, { status: 403 });
  const size = Number(request.headers.get("content-length") ?? Infinity);
  if (!Number.isSafeInteger(size) || size < 1 || size > 2048)
    return new Response(null, { status: 413 });
  const data = await request.json().catch(()=>null);
  if (!data || typeof data.words !== "string" || !data.words.trim() || data.words.length>240 ||
      (data.details !== undefined && (typeof data.details !== "string" || data.details.length>120)))
    return new Response(null,{status:400});
  try {
    await admit(db,ip);
    // Each Worker request owns its I/O. Quotas are shared through D1.
    const lookup = broker(key, Date.now, true, undefined, floor=>reserveCredit(db,floor));
    const results = await lookup(data.words,data.details);
    return Response.json({ results }, {headers:{"Cache-Control":"no-store"}});
  } catch(e) {
    return failure(e);
  }
}
