// Keep only daily pseudonyms and counters. D1 serializes each conditional write.
// No request body, listing, key or network address is stored in these rows.
import { BudgetStop } from "./broker.ts";

const init = "CREATE TABLE IF NOT EXISTS stay_limits (id TEXT PRIMARY KEY, uses INTEGER NOT NULL, expires INTEGER NOT NULL, salt TEXT)";
const reserve = `INSERT INTO stay_limits(id,uses,expires)
  SELECT ?1, ?2+1, ?3 WHERE ?2 < ?4
  ON CONFLICT(id) DO UPDATE SET uses=max(uses,?2)+1
  WHERE max(uses,?2) < ?4 RETURNING uses`;

async function count(db, id, floor, end, limit, code) {
  const row = await db.prepare(reserve).bind(id, floor, end, limit).first();
  if (!row?.uses || row.uses > limit) throw new BudgetStop(code);
}

export async function admit(db, ip, now=Date.now()) {
  const day=Math.floor(now/86400000);
  const end=(day+1)*86400000;
  const saltKey="salt:"+day;
  const batch=await db.batch([
    db.prepare(init),
    db.prepare("DELETE FROM stay_limits WHERE expires <= ?").bind(now),
    db.prepare("INSERT OR IGNORE INTO stay_limits(id,uses,expires,salt) VALUES(?,0,?,hex(randomblob(32)))").bind(saltKey,end),
    db.prepare("SELECT salt FROM stay_limits WHERE id=?").bind(saltKey),
  ]);
  const salt=batch[3]?.results?.[0]?.salt;
  if (!salt || !ip) throw new Error("Limit unavailable");
  const bytes=new TextEncoder().encode(salt+":"+ip);
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const id=Array.from(hash, n=>n.toString(16).padStart(2,"0")).join("");
  await count(db,"daily:"+id,0,end,5,"daily");
}

// Reserve each basic request against the higher of local and provider usage.
// Provider billing switches must remain disabled even when other clients use the account.
export async function reserveCredit(db, floor, now=Date.now()) {
  const t=new Date(now);
  const next=Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,1);
  await count(db,"month:"+next,floor,next,1000,"exhausted");
}

// One shared budget for all production traffic, including tests and timeouts.
// Beijing calendar month, ¥0.005/search at the reviewed rate. No retries.
export async function reserveSearch(db, now=Date.now()) {
  const offset=8*3600000;
  const local=new Date(now+offset);
  const end=Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,1)-offset;
  // Avoid dispatches straddling the billing boundary.
  if(end-now<60000) throw new BudgetStop("monthly");
  await count(db,"ds:"+end,0,end+86400000,1800,"monthly");
}
