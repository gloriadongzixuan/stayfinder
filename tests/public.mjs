import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { onRequestPost } from "../functions/api/search.js";
import { reserveCredit } from "../limits.js";

const sql = new DatabaseSync(":memory:");
const db={
  prepare(query) {
    const stmt={
      query, args:[],
      bind(...args){this.args=args;return this;},
      first(){return sql.prepare(query).get(...this.args);},
    };
    return stmt;
  },
  batch(ops){return ops.map(op=>({results:sql.prepare(op.query).all(...op.args)}));}
};
const env={STAYFINDER_PUBLIC_SEARCH:"free-confirmed",STAYFINDER_FREE_KEY:"local-fixture",STAY_LIMITS:db};
const origin="https://stayfinder.example";
const input="Maple Blue Kyoto";
function call(ip="192.0.2.8",vars=env,who=origin){
 const body=JSON.stringify({words:input});
 const request=new Request(origin+"/api/search",{method:"POST",body,headers:{
  'CF-Connecting-IP':ip,origin:who,'content-type':'application/json','content-length':String(body.length)
 }});
 return onRequestPost({request,env:vars});
}
let calls=0,paid=false;
globalThis.fetch=async(url,opts)=>{
 assert.equal(opts.headers.Authorization,"Bearer local-fixture");
 if(url==="https://api.tavily.com/usage")return Response.json({
   account:{current_plan:"Researcher",plan_usage:0,plan_limit:1000,paygo_usage:0,paygo_limit:null,auto_upgrade:paid},
   key:{usage:0,limit:1000}});
 assert.equal(url,"https://api.tavily.com/search");
 calls++;
 return Response.json({results:[{url:"https://www.airbnb.jp/rooms/123456",title:input}]});
};
assert.equal((await call("192.0.2.8",env,"https://other.example")).status,403);
assert.equal((await call("",env)).status,403);
for(const field of Object.keys(env))assert.equal((await call("192.0.2.8",{...env,[field]:undefined})).status,403);
assert.equal((await call("192.0.2.8",{...env,STAY_LIMITS:{}})).status,502);
assert.equal(calls,0);
const attempts=await Promise.all(Array.from({length:12},()=>call()));
assert.equal(attempts.filter(r=>r.status===200).length,5);
assert.equal(calls,5);
for(const response of attempts) {
 const data=await response.json();
 if(response.ok)assert.equal(data.results[0].url,"https://www.airbnb.com/rooms/123456");
 else assert.equal(data.error,"daily");
}
assert.equal((await call("192.0.2.9")).status,200);
assert.equal(calls,6);
paid=true;
assert.equal((await (await call("192.0.2.10")).json()).error,"billing-flags");
assert.equal(calls,6);
paid=false;
await reserveCredit(db,999);
assert.equal((await (await call("192.0.2.11")).json()).error,"exhausted");
assert.equal(calls,6);
const stored=JSON.stringify(sql.prepare("SELECT * FROM stay_limits").all());
for(const s of [input,"192.0.2.","local-fixture"])assert.ok(!stored.includes(s));
console.log("Passed public endpoint, daily and global limits, billing stop and storage checks.");

import {reserveSearch} from "../limits.js";
const end=Date.UTC(2027,0,31,16);
const start=end-3600000;
for(let i=0;i<1798;i++)await reserveSearch(db,start);
const race=await Promise.allSettled(Array.from({length:20},()=>reserveSearch(db,start)));
assert.equal(race.filter(x=>x.status==="fulfilled").length,2);
await assert.rejects(reserveSearch(db,end-60001),/monthly/);
await assert.rejects(reserveSearch(db,end-500),/monthly/);
await reserveSearch(db,end);
const enabled={...env,DEEPSEEK_API_KEY:"sk-fixture"};
let sent=0,currency="CNY",broken=false;
globalThis.fetch=async(url,opts)=>{
 if(url.endsWith("/usage"))return Response.json({account:{current_plan:"Researcher",plan_usage:0,plan_limit:1000,paygo_usage:0,paygo_limit:null,auto_upgrade:false},key:{usage:0,limit:1000}});
 if(url==="https://api.tavily.com/search")return Response.json({results:[]});
 assert.equal(opts.headers.Authorization,"Bearer sk-fixture");
 if(url.endsWith("/user/balance"))return Response.json({is_available:true,balance_infos:[{currency,total_balance:"1.00"}]});
 assert.equal(url,"https://api.deepseek.com/v1/tools/search");
 sent++;
 if(broken)throw Error("timeout");
 const body=JSON.parse(opts.body);
 return Response.json({type:body.type,results:[
 {title:input,url:"https://www.airbnb.com.fake.org/rooms/90",rerank_score:3},
 {title:input,url:"https://www.airbnb.com/rooms/123456?utm_test=x",rerank_score:2}]});
};
sql.exec("DELETE FROM stay_limits");
const answer=await call("192.0.2.15",enabled);
assert.equal((await answer.json()).results[0].url,"https://www.airbnb.com/rooms/123456");
const visual=async consent=>{
 const body=JSON.stringify({words:"",image:"/9j/AA==",visual:consent});
 return onRequestPost({env:enabled,request:new Request(origin+"/api/search",{method:"POST",body,headers:{
  'CF-Connecting-IP':"192.0.2.16",origin,'content-type':'application/json','content-length':String(body.length)}})});
};
assert.equal((await visual(false)).status,400);
assert.equal((await (await visual(true)).json()).results[0].url,"https://www.airbnb.com/rooms/123456");
currency="USD";
assert.equal((await visual(true)).status,403);
assert.equal(sent,2);
currency="CNY";broken=true;
assert.equal((await visual(true)).status,502);
assert.equal(sql.prepare("SELECT uses FROM stay_limits WHERE id LIKE 'ds:%'").get().uses,3);
sql.exec("UPDATE stay_limits SET uses=1800 WHERE id LIKE 'ds:%'");
assert.equal((await (await visual(true)).json()).error,"monthly");
assert.equal(sent,3);
console.log("DeepSeek: monthly cap, race, rollover, currency, timeout, fallback, image opt-in and official URLs passed");
