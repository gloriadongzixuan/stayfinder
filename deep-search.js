import { BudgetStop, NoMatch } from "./broker.ts";
import { reserveSearch } from "./limits.js";
import { ranked, SearchLimit } from "./src/match.ts";
import { hostMatches } from "./src/host.ts";
import { listing } from "./src/search.ts";

export async function deepSearch(db,key,words,details="",image="") {
  const headers={Authorization:"Bearer "+key,"Content-Type":"application/json"};
  const balance=await fetch("https://api.deepseek.com/user/balance",{
    headers,redirect:"error",signal:AbortSignal.timeout(4500)
  });
  if(!balance.ok) throw new BudgetStop("ds-offline");
  const account=await balance.json();
  if(account.is_available!==true || !Array.isArray(account.balance_infos) ||
     account.balance_infos.length!==1 || account.balance_infos[0]?.currency!=="CNY" ||
     !(Number(account.balance_infos[0].total_balance)>=0.005)) throw new BudgetStop("ds-offline");
  const host=words.match(/^hosted by (.+)$/i)?.[1];
  const terms=[host||words,details].join(" ").replace(/[^\p{L}\p{N}\p{M} '-]/gu," ").replace(/\s+/g," ").trim();
  const query=(host?'"'+host.replace(/[^\p{L}\p{M} .'-]/gu," ")+'" '+details.replace(/[^\p{L}\p{N} ]/gu," "):terms);
  const body=image?{type:"image_to_image",image:{base64:image},query:"Airbnb "+terms,count:20}:
    {type:"text",query:query+" site:airbnb.com OR site:airbnb.co.kr OR site:airbnb.jp OR site:airbnb.co.uk",count:30,need_content:false};
  await reserveSearch(db);
  const res=await fetch("https://api.deepseek.com/v1/tools/search",{
    method:"POST",headers,redirect:"error",body:JSON.stringify(body),signal:AbortSignal.timeout(13000)
  });
  if(res.status===429) throw new SearchLimit(res.headers.get("retry-after"));
  if(!res.ok) throw Error("unavailable");
  const data=await res.json();
  if(!Array.isArray(data.results)||data.type!==body.type)throw Error("unavailable");
  const rows=data.results.filter(r=>typeof r?.url==="string"&&listing(r.url)).map(r=>({
    url:listing(r.url),title:String(r.title||"").slice(0,240),
    content:[r.snippet,r.summary].filter(x=>typeof x==="string").join(" ").slice(0,1600),
    score:r.rerank_score
  }));
  let url="";
  if(host)url=hostMatches(host,details,rows);
  else if(image&&!terms){
    // A relevance score is not proof of identity. Only suggest a unique strong source.
    const ids=new Set(rows.filter(r=>Number.isFinite(r.score)&&r.score>=1.5).map(r=>r.url));
    if(ids.size===1)url=[...ids][0];
  } else {
    const hits=ranked(words,rows);
    if(hits.length&&hits[0].score!==hits[1]?.score)url=hits[0].url;
  }
  if(!url)throw new NoMatch(host?"host":rows.length?"weak":"no-room");
  return [{url,title:"Possible Airbnb listing"}];
}
