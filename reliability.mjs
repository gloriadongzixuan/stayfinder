import assert from "node:assert/strict";
import { broker, BudgetStop } from "./broker.ts";
import { ranked } from "./src/match.ts";
let time = 0,
  calls = 0;
const pool = broker("test-key", () => time);
globalThis.fetch = async (url) => {
  calls++;
  return new Response(null, {
    status: 429,
    headers: { "Retry-After": "60" },
  });
};
await assert.rejects(broker(undefined)("first"), BudgetStop);
await assert.rejects(pool("name@example.org"), BudgetStop);
assert.equal(calls, 0);
await assert.rejects(pool("first"), (e) => e.seconds === 60);
time = 20000;
await assert.rejects(pool("second"), (e) => e.seconds === 40);
assert.equal(calls, 1);
time = 61000;
await assert.rejects(pool("third"), (e) => e.seconds === 60);
assert.equal(calls, 2);
const account = {
  current_plan: "Researcher",
  plan_usage: 999,
  plan_limit: 1000,
  paygo_usage: 0,
  paygo_limit: 0,
};
const env = { key: { usage: 1, limit: 1000 }, account };
let client = broker("test-key");
let usage = 0,
  searches = 0;
const words = "Maison du Cèdre Bleu";
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.headers.Authorization, "Bearer test-key");
  if (url.endsWith("/usage")) {
    usage++;
    return Response.json(env);
  }
  assert.equal(url, "https://api.tavily.com/search");
  assert.equal(JSON.parse(opts.body).search_depth, "basic");
  searches++;
  account.plan_usage++;
  return Response.json({
    results: [{ title: words, url: "https://www.airbnb.com/rooms/123" }],
  });
};
const batch = await Promise.all(
  Array.from({ length: 50 }, () => client(words)),
);
assert.equal(batch[0][0].url, "https://www.airbnb.com/rooms/123");
assert.equal(usage, 1);
assert.equal(searches, 1);
await assert.rejects(client(words), (e) => e.message === "exhausted");
account.plan_usage = 0;
client = broker("test-key");
for (const invalid of [
  { current_plan: "paid" },
  { paygo_usage: 1 },
  { paygo_limit: 1 },
  { paygo_limit: null },
  { plan_usage: null },
  { plan_limit: 5000 },
]) {
  env.account = { ...account, ...invalid };
  await assert.rejects(client(words), BudgetStop);
}
assert.equal(searches, 1);
for (const title of [
  "Maison française",
  "Casa española",
  "Unter den Linden",
  "Giardino segreto",
  "Quinta do Paraíso",
  "Русский дом",
  "北京故宫",
  "京都庭園",
  "서울 한옥",
  "بيت البحر",
  "दिल्ली महल",
  "Het Blauwe Huis",
  "İstanbul Sahil",
  "Rumah Indah",
  "Nhà biển",
  "บ้านสวน",
  "臺北住宿",
]) {
  assert.equal(
    ranked(title, [{ title, url: "https://airbnb.com/rooms/123" }]).length,
    1,
    title,
  );
}
console.log(
  "Passed cooldowns, 50-way coalescing, budget stops and 17 language examples",
);

env.account = account;
env.key.limit = 1;
await assert.rejects(client(words), BudgetStop);
assert.equal(searches,1);
env.key.limit = 1000;
globalThis.fetch = async (url) => url.endsWith("/usage") ? Response.json(env)
  : Response.json({results:[1,2].map(id=>({url:"https://www.airbnb.com/rooms/"+id,title:words}))});
await assert.rejects(client(words),e=>e.message==="tie");
globalThis.fetch = async (url) => url.endsWith("/usage") ? Response.json(env)
  : new Response(null,{status:432});
await assert.rejects(client(words), e=>e.message==="exhausted");
import { onRequestPost } from "./functions/api/search.js";
assert.equal((await onRequestPost({env:{STAYFINDER_FREE_KEY:"test-key"}})).status,403);
console.log("Passed key cap, ambiguous matches, quota error and public default-off checks");
let requests = 0;
env.account = {...account,plan_usage:999,paygo_limit:null};
globalThis.fetch = async url => {
  if(url.endsWith("/usage")) return Response.json(env);
  requests++;
  return Response.json({results:[]});
};
await assert.rejects(broker("local")(words),e=>e.message==="confirm-off");
const confirmed=()=>broker("local",Date.now,true);
for (const invalid of [{paygo_limit:undefined},{paygo_limit:1},{paygo_usage:1},{paygo_enabled:true},{auto_upgrade:true},{plan_usage:1000},{current_plan:"paid"}]) {
 const original=env.account;
 env.account={...original,...invalid};
 await assert.rejects(confirmed()(words),BudgetStop);
 env.account=original;
}
assert.equal(requests,0);
const last=confirmed();
await assert.rejects(last(words),e=>e.message==="empty");
await assert.rejects(last(words),e=>e.message==="exhausted");
assert.equal(requests,1);
console.log("Passed local confirmation, missing fields, paid flags, stale usage and final credit tests");
import {targetedQuery,failure} from "./broker.ts";
const testWords="Steps to Cedar Market Book Cafe Stay Riverton";
assert.equal(targetedQuery(testWords),'"Steps to Cedar Market" "Book Cafe" Riverton Airbnb');
const candidate={title:"[Top 5%] Steps to Cedar Market, Book Cafe& Stay - Guest suites in Riverton-si",url:"https://www.airbnb.com/rooms/123456"};
env.account.plan_usage=10;
let responses=[],queries=[];
globalThis.fetch=async(url,opts)=>{
 if(url.endsWith("/usage"))return Response.json(env);
 queries.push(JSON.parse(opts.body).query);
 return Response.json({results:responses.shift()});
};
responses=[[candidate]];
assert.equal((await confirmed()(testWords))[0].url,candidate.url);
assert.equal(queries.length,1);
responses=[[],[candidate]];
assert.equal((await confirmed()(testWords))[0].url,candidate.url);
assert.equal(queries.length,3);
for (const [reason,rows] of [["no-room",[{...candidate,url:"https://www.airbnb.com/s/Jeju"}]],["weak",[{...candidate,title:"Another name"}]],["empty",[]],["tie",[candidate,{...candidate,url:candidate.url+"1"}]]]){
 responses=[rows,rows];
 const err=await confirmed()(testWords).catch(e=>e);
 assert.equal((await failure(err).json()).reason,reason);
}
env.account.plan_usage=999;
responses=[[],[candidate]];
await assert.rejects(confirmed()(testWords),e=>e.message==="exhausted");
assert.equal(responses.length,1);
console.log("Focused query, fallback, four miss types and budget recheck passed");
env.account.plan_usage=0;
const translated={url:candidate.url,title:"Guest suite in Riverton",content:"Steps to Cedar Market, Book Cafe & Stay."};
assert.equal(ranked(testWords,[translated])[0].url,candidate.url);
for (const content of ["A cafe near Cedar Market. Book your stay here.", "https://fake.invalid/steps-to-cedar-market-book-cafe", "Steps to Cedar Market only"])
  assert.deepEqual(ranked(testWords,[{...translated,content}]),[]);
assert.deepEqual(ranked(testWords,[{...translated,url:"https://airbnb.com.fake.org/rooms/1"}]),[]);
const trace=[];
const diagnostic=broker("test",Date.now,true,(...args)=>trace.push(args));
responses=[[{...translated,content:"Other listing"}],[translated]];
assert.equal((await diagnostic(testWords))[0].url,candidate.url);
assert.deepEqual(trace[0],[[candidate.url],[],undefined]);
assert.equal(trace[1][2],candidate.url);
assert.equal(queries.at(-1),"Airbnb Cedar Market Book Cafe Riverton");
console.log("Passed summary evidence and read-only trace checks");

// Same listing on two regional sites. Preserve large numeric IDs as strings.
const multi="Blue Maple Garden Library Kyoto";
const sampleId="9876543210123456789";
const canonical="https://www.airbnb.com/rooms/"+sampleId;
let made=0;
globalThis.fetch=async (url,opts)=>{
  if(url.endsWith("/usage")) return Response.json(env);
  made++;
  const p=JSON.parse(opts.body);
  assert.equal(p.exact_match,true);
  assert.equal(p.search_depth,"basic");
  assert.deepEqual(p.include_domains,[]);
  assert.equal(p.query,'"Blue Maple Garden Library" Kyoto Airbnb');
  assert.ok(!p.query.includes(sampleId));
  return Response.json({results:[
    {url:"https://www.airbnb.ie.fake.test/rooms/123",title:multi},
    {url:"https://www.airbnb.com/stays/kyoto",title:multi},
    ...["fr","ie"].map(d=>({url:"https://www.airbnb."+d+"/rooms/"+sampleId+"?x=2",title:multi})),
  ]});
};
assert.equal((await confirmed()(multi))[0].url,canonical);
assert.equal(made,1);
assert.equal(targetedQuery("[Top 5%] Steps to Cedar Market, Book Cafe& Stay Riverton"),targetedQuery(testWords));
console.log("Passed regional domains, malicious lookalikes, duplicate IDs and one-request match");
import {collectionCity} from "./broker.ts";
const name = "Autumn Leaf Garden House";
const pages = ["east","west"].map(x=>({url:"https://airbnb.com/"+x+"/stays",content:"Guest suite in Kyoto\n\n[Top 5%] "+name}));
assert.equal(collectionCity(name,pages),"Kyoto");
assert.equal(collectionCity(name,[pages[0],pages[0]]),"");
assert.equal(collectionCity(name,pages.map(p=>({...p,url:p.url.replace(".com/",".com.fake.org/")}))),"");
assert.equal(collectionCity(name+" Kyoto",pages),"");
assert.equal(collectionCity(name,[...pages,{...pages[1],content:"Room in Osaka\n"+name}]),"");
assert.deepEqual(ranked(name,pages),[]);
console.log("Passed collection hints, conflicts, spoofed hosts and non-room exclusion");
for(const title of ["Steps to Cedar Market in Riverton", "Cedar Market Coffee Book Club Riverton",
 "Book Cafe Stay near Cedar Market in Jeju City","Steps to Cedar Market Book Cafe Stay Busan"]){
 assert.deepEqual(ranked(testWords,[{...candidate,title}]),[],title);
}
assert.deepEqual(ranked("Holly Studio 12",[{...candidate,title:"Holly Studio 120"}]),[]);
console.log("Passed four competing titles and wrong room numbers");

import {combine} from "./src/combine.ts";
import {repeatedRoom} from "./broker.ts";
const label="Forest Road Garden, Books & Stay";
const shot="[Top 5%] Forest Road\nGarden, Books & Stay\nRoom in Kyoto, Japan";
const clues=combine("Maple",[shot,"",shot]);
assert.deepEqual(clues,{words:label+" Kyoto",details:"Maple"});
assert.throws(()=>combine("",[shot,"Room in Paris, France\n[Top 5%] One Pink Elephant Tower"]),/conflict/);
assert.throws(()=>combine("",["",""]),/unreadable/);
assert.deepEqual(combine("Lake View",[""]),{words:"Lake View",details:""});
const other="https://www.airbnb.jp/rooms/456";
assert.throws(()=>combine("",[other,canonical]),/conflict/);
const opaque={url:canonical,title:"Airbnb: Vacation Rentals, Cabins, Beach Houses",content:"We use cookies and other technologies"};
const summaries=pages.map(p=>({...p,content:"Guest suite in Kyoto\n\n[Top 5%] "+label}));
const group=[opaque,...summaries];
assert.equal(repeatedRoom(clues.words,group,[opaque]),canonical);
for(const [a,b] of [[group,[]],[group,[{...opaque,url:other}]],[group.slice(0,2),[opaque]],
 [[...group,{...opaque,url:other}],[opaque]],[group,[{...opaque,title:"Different home"}]]])
 assert.equal(repeatedRoom(clues.words,a,b),"");
assert.equal(repeatedRoom(label+" Osaka",group,[opaque]),"");
let sent=[];
globalThis.fetch=async(url,opts)=>{
 if(url.endsWith("/usage"))return Response.json(env);
 const params=JSON.parse(opts.body);
 assert.equal(params.max_results,20);
 assert.equal(params.search_depth,"basic");
 sent.push(params.query);
 return Response.json({results:responses.shift()});
};
responses=[group,[opaque]];
assert.equal((await confirmed()(clues.words,clues.details))[0].url,canonical);
assert.equal(sent.length,2);
assert.notEqual(sent[0],sent[1]);
responses=[[{title:multi,url:canonical,content:"North Maple"},{title:multi,url:other,content:"Southern village"}]];
assert.equal((await confirmed()(multi,"North"))[0].url,canonical);
responses=[[],[{title:multi,url:canonical}]];
assert.equal((await confirmed()(multi,"Lakeshore"))[0].url,canonical);
assert.ok(sent.at(-1).endsWith(" Lakeshore"));
await assert.rejects(confirmed()(multi,"a@example.com"),BudgetStop);
console.log("Passed multi-image grouping, details, omissions, contradictory rooms and two-pass corroboration");

import {hostMatches} from "./src/host.ts";
const card="认识 你 的 房东\n190 条\n4.98\nLena Dale\n超 赞 房东\n我 会 把 大 量 时间 用 于 : 弹 吉 他 、 散 步\n说 英语 、 韩 语 和 中 文\nprivate biography";
const hc=combine("",[card]);
assert.deepEqual(hc,{words:"Hosted by Lena Dale",details:"guitar walking English Korean Chinese"});
assert.deepEqual(combine("",[card,shot]),{words:label+" Kyoto",details:"Lena Dale"});
const hr={url:canonical,content:"Hosted by Lena Dale. Speaks Korean and English. Loves guitar."};
assert.equal(hostMatches("Lena Dale",hc.details,[hr]),canonical);
assert.equal(hostMatches("Lena Dale",hc.details,[hr,{...hr,url:other}]),"");
assert.equal(hostMatches("Lena Dale",hc.details,[{...hr,content:"Hosted by Lena Dale"}]),"");
assert.equal(hostMatches("Lena Dale",hc.details,[{...hr,url:"https://airbnb.com.fake.org/rooms/123"}]),"");
console.log("Passed host profile extraction, ambiguous host and domain checks");
