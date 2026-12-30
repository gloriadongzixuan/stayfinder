import { listing } from "./search.ts";

// Only map a small vocabulary. Never send a biography, ratings or contact details.
const hints: [RegExp,string][] = [
  [/吉他|guitar/i,"guitar"],[/散步|walking/i,"walking"],[/摄影|拍照|photograph|taking photos/i,"photography"],
  [/英语|english/i,"English"],[/韩语|korean/i,"Korean"],[/中文|汉语|chinese/i,"Chinese"],
  [/日语|japanese/i,"Japanese"],[/西班牙语|spanish/i,"Spanish"],[/法语|french/i,"French"],
];
const compact=(s:string)=>s.normalize("NFKC").replace(/\s/g,"").toLowerCase();
export function hostCard(raw:string){
  const lines=raw.normalize("NFKC").split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!/认识你的房东|認識你的房東|meetyourhost|conoceatuanfitrión|faitesconnaissanceavecvotrehôte/i.test(compact(raw)))return;
  const badge=lines.findIndex(s=>/超赞房东|超讚房東|superhost/i.test(compact(s)));
  if(badge<1)return;
  const name=lines[badge-1];
  if(!/^[\p{L}][\p{L}’' .-]{1,54}$/u.test(name)||/reviews|ratings|hosting|经验|评分|评价|房东/i.test(name))return;
  const labels=compact(lines.slice(badge+1).filter(s=>/时间用于|说英|说韩|说中|说日|说法|说西|ispend|speaks/i.test(compact(s))).join(" "));
  return {name,tags:hints.filter(([re])=>re.test(labels)).map(([,word])=>word)};
}
export function hostMatches(name:string,details:string,rows:{url?:string;content?:string;title?:string}[]){
  const ids=new Set<string>(),supported=new Set<string>();
  const tags=hints.filter(([,word])=>details.split(" ").includes(word));
  const extra=details.split(" ").filter(s=>s&&!tags.some(([,word])=>word===s));
  const norm=(s:string)=>" "+s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ")+" ";
  for(const row of rows){
    const url=listing(row?.url||"");
    if(!url||typeof row.content!=="string")continue;
    const body=norm(row.content.slice(0,6000));
    const matched=["hosted by","stay with","meet your host","host"].some(prefix=>body.includes(norm(prefix+" "+name)))||
      body.includes(norm(name+" is a superhost"));
    if(!matched)continue;
    ids.add(url);
    const text=norm((row.title||"")+" "+body);
    if(extra.length&&!extra.every(word=>text.includes(norm(word))))continue;
    if(tags.filter(([re])=>re.test(body)).length>=2 || extra.join("").length>=4)supported.add(url);
  }
  return ids.size===1&&supported.size===1?[...supported][0]:"";
}
