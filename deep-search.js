import { BudgetStop, NoMatch } from "./broker.ts";
import { reserveSearch } from "./limits.js";
import { ranked, SearchLimit } from "./src/match.ts";
import { hostMatches } from "./src/host.ts";
import { listing } from "./src/search.ts";

export async function deepSearch(db,key,words,details="",images=[]) {
  const headers={Authorization:"Bearer "+key,"Content-Type":"application/json"};
  const balance=await fetch("https://api.deepseek.com/user/balance",{
    headers,redirect:"error",signal:AbortSignal.timeout(4500)
  });
  if(!balance.ok) throw new BudgetStop("ds-offline");
  const account=await balance.json();
  if(account.is_available!==true || !Array.isArray(account.balance_infos) ||
     account.balance_infos.length!==1 || account.balance_infos[0]?.currency!=="CNY" ||
     !(Number(account.balance_infos[0].total_balance)>=0.005)) throw new BudgetStop("ds-offline");
  // A description is a clue, not necessarily the verbatim title of the listing.
  const hint=words.normalize("NFKC").replace(/^(?:这家|這家|这是一家|這是一家)?(?:是)?(?:位于|位於|在)/u,"")
    .replace(/的(?:一家)?(?:民宿|旅馆|旅館|住宿|房源)[。！!]?$/u,"").trim()||words;
  if(images.length){
    const jobs=images.map(image=>searchRows(db,headers,hint,details,image));
    if(words)jobs.push(searchRows(db,headers,hint,details,""));
    const batches=await Promise.all(jobs);
    const textRows=words?batches.pop():[];
    return matchPhotos(hint,batches,textRows,details);
  }
  const rows=await searchRows(db,headers,words,details,"");
  const host=words.match(/^hosted by (.+)$/i)?.[1];
  const hits=ranked(words,rows);
  const url=host?hostMatches(host,details,rows):
    hits.length&&hits[0].score!==hits[1]?.score?hits[0].url:"";
  if(!url)throw new NoMatch(host?"host":rows.length?"weak":"no-room");
  return [{url,title:"Possible Airbnb listing"}];
}

async function searchRows(db,headers,words,details,image) {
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
  return rows;
}

function matchPhotos(words,batches,textRows,details){
  const votes=new Map();
  for(const batch of batches){
    const urls=new Set(batch.filter(r=>Number.isFinite(r.score)&&r.score>=1.5).map(r=>r.url));
    for(const url of urls)votes.set(url,(votes.get(url)||0)+1);
  }
  const textIds=new Set(textRows.map(r=>r.url));
  const host=words.match(/^hosted by (.+)$/i)?.[1];
  const named=ranked(details||words,textRows);
  const uniqueName=host?hostMatches(host,details,textRows):
    named.length&&named[0].score!==named[1]?.score?named[0].url:"";
  const candidates=[...votes].map(([url,count])=>({
    url, count, shared:textIds.has(url), score:2*count+Number(textIds.has(url))
  })).sort((a,b)=>b.score-a.score);
  const best=candidates[0];
  if(best && (best.score===candidates[1]?.score || (uniqueName&&best.url!==uniqueName)))
    throw new NoMatch("tie");
  if(best && (best.count>=2||best.shared||(!words&&batches.length===1&&votes.size===1)))
    return [{url:best.url,title:"Possible match · check the photos"}];
  // A distinctive title can still succeed when photos have no indexed source.
  if(!best && uniqueName && (host||(details||words).trim().split(/\s+/).length>=3||(details||words).length>=10))
    return [{url:uniqueName,title:"Possible Airbnb listing"}];
  throw new NoMatch(batches.some(b=>b.length)?"visual-weak":"visual-empty");
}
