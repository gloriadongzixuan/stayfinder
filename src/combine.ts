import { postClues } from "./post.ts";
import { hostCard } from "./host.ts";
import { imageQuery, suppliedLinks } from "./match.ts";
import { clues } from "./search.ts";

export type Evidence = { words: string; details: string };
const fold = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const structured = (s: string) => /top\s*\d+\s*%|(?:room|suite|house|apartment|home|condo|loft|hotel) in .+,/i.test(s);

// A screenshot with a heading is stronger than isolated text in an interior photo.
// Extra clues must not become mandatory title words.
export function combine(text: string, scans: string[]): Evidence {
  const direct = suppliedLinks(text);
  const links = direct.length ? direct : suppliedLinks(scans.join("\n"));
  if (links.length > 1) throw Error("conflict");
  if (links.length) return {words:links[0].url,details:""};
  const notes = clues(text);
  const cards=scans.map(hostCard).filter(c=>c!==undefined);
  if(new Set(cards.map(c=>fold(c.name))).size>1)throw Error("conflict");
  if(cards.length && !scans.some(structured)){
    const card=cards[0];
    return {words:"Hosted by "+card.name,details:[notes,...card.tags].filter(Boolean).join(" ").slice(0,120)};
  }
  const evidence = scans.filter(s=>!hostCard(s)||structured(s)).map(raw => ({
    words: imageQuery(raw, true), heading: structured(raw),
  })).filter(x => x.words && (x.heading || /[\p{L}]{4,}/u.test(x.words)));
  const names = evidence.filter(x=>x.heading);
  const options = names.length ? names : evidence;
  options.sort((a,b)=>b.words.length-a.words.length);
  const first = names.length ? options[0]?.words : notes || options[0]?.words;
  if (!first) throw Error("unreadable");
  const primary = fold(first);
  const extra = new Set<string>();
  for (const value of [notes,...cards.map(c=>c.name),...evidence.map(e=>e.words)]) {
    const key=fold(value);
    if (!key || primary.includes(key) || /@|tvly-|https?:|(?:\d[ .()-]*){7}/i.test(value)) continue;
    if (!names.length || value===notes || cards.some(c=>c.name===value) || names.some(n=>n.words===value) || /^(?:room|guest suite|home|entire .+) in /i.test(value))
      extra.add(value);
  }
  // Don't silently return one of two unrelated screenshot headings.
  for (const n of names) {
    const parts=n.words.split(/\s+/).map(fold).filter(w=>w.length>2);
    if (parts.length>=3 && parts.filter(w=>primary.includes(w)).length<Math.ceil(parts.length/2))
      throw Error("conflict");
  }
  return {words:first,details:[...extra].join(" ").slice(0,120)};
}

// Keep manual descriptions intact even when an image contains a URL or a title.
// Never send booking parameters or share tokens with visual search providers.
export function imageEvidence(text:string, scans:string[]){
  const links=suppliedLinks([text,...scans].join("\n"));
  if(links.length>1)throw Error("conflict");
  const link=links[0]?.url;
  const notes=clues(text);
  const clean=scans.map(s=>s.replace(/https?:\/\/[^\s]+/gi,""));
  const headings=clean.filter(structured);
  const cards=clean.filter(s=>hostCard(s));
  const post=postClues(clean.filter(s=>!structured(s)&&!hostCard(s)));
  const extra=(...values:string[])=>values.filter(Boolean).join(" ").slice(0,120);
  if(headings.length){
    const title=combine("",headings).words;
    if(title)return {words:notes||title,details:notes?extra(title,post):post,link};
  }
  if(cards.length){
    const profile=combine("",cards);
    if(notes)return {words:notes,details:extra(profile.words,profile.details,post),link};
    return {...profile,details:extra(profile.details,post),link};
  }
  return {words:notes||post,details:notes?post:"",link};
}
