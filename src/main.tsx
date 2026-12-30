import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Github, ImagePlus, ArrowUpRight, Copy, X } from "lucide-react";
import { combine } from "./combine";
import {
  suppliedLinks,
  remote,
  SearchLimit,
  type Hit,
} from "./match";
import { photoQuery, readImages } from "./ocr";
import "./style.css";

function LinkResult({ url, title }: Hit) {
  const [status, setStatus] = useState("Copy link");
  const field = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Copied");
    } catch {
      field.current?.select();
      setStatus(
        document.execCommand("copy") ? "Copied" : "Selected · copy manually",
      );
    }
  }
  return (
    <section>
      <h2>{title}</h2>
      <p>
        Check the photos and room on Airbnb, then tap the heart to save it to
        your wishlist.
      </p>
      <input
        ref={field}
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
        aria-label="Clean Airbnb link"
      />
      <div className="flex flex-wrap gap-3">
        <a className="action" href={url} target="_blank" rel="noreferrer">
          Open Airbnb <ArrowUpRight />
        </a>
        <button onClick={copy} aria-live="polite">
          <Copy />
          {status}
        </button>
      </div>
    </section>
  );
}
function Thumb({file, disabled, remove, index}: {file:File; disabled:boolean; remove:()=>void; index:number}) {
  const [src,setSrc]=useState("");
  useEffect(()=>{
    const url=URL.createObjectURL(file);
    setSrc(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  return <div className="thumb">
    {src && <img alt={"Screenshot "+index} src={src}/>}
    <button type="button" aria-label={"Remove screenshot "+index} disabled={disabled} onClick={remove}><X/></button>
  </div>;
}

function App() {
  const [text,setText]=useState("");
  const [files,setFiles]=useState<File[]>([]);
  const consent=useRef<HTMLDialogElement>(null);
  const mixed=files.length>0 && !!text.trim() && !suppliedLinks(text).length;
  const [drag,setDrag]=useState(false);
  const [busy,setBusy]=useState(false);
  const [info,setInfo]=useState("");
  const [hit,setHit]=useState<Hit>();
  const [wait,setWait]=useState(0);
  const picker=useRef<HTMLInputElement>(null);
  const output=useRef<HTMLDivElement>(null);
  const pending=useRef<AbortController | null>(null);
  const editor=useRef<HTMLTextAreaElement>(null);
  const cached=useRef<{files:File[], job:Promise<string[]>} | null>(null);
  function edit(value:string){
    pending.current?.abort();
    pending.current=null;
    setBusy(false);
    setText(value);
    clear();
  }
  function scan(){
    if(cached.current?.files===files)return cached.current.job;
    const job=readImages(files,n=>{
      if(pending.current && cached.current?.files===files)
        setInfo("Reading screenshot "+n+" of "+files.length+"…");
    });
    cached.current={files,job};
    job.catch(()=>{if(cached.current?.job===job)cached.current=null;});
    return job;
  }
  useEffect(()=>{
    if(!wait)return;
    const timer=setTimeout(()=>setWait(wait-1),1000);
    return ()=>clearTimeout(timer);
  },[wait]);
  useEffect(()=>{if(hit)output.current?.scrollIntoView({block:"nearest"});},[hit]);
  function clear(){setInfo("");setHit(undefined);}
  function add(list:FileList) {
    if(pending.current||!list.length)return;
    clear();
    const next=[...files];
    let invalid=0;
    for(const file of Array.from(list)){
      if(!["image/jpeg","image/png","image/webp"].includes(file.type)||!file.size||file.size>12*1024*1024){invalid++;continue;}
      next.push(file);
    }
    cached.current=null;
    setFiles(next);
    if(invalid)setInfo("Some files were skipped. Add JPG, PNG or WebP images up to 12 MB each.");
  }
  async function submit(visual=false){
    if(pending.current || wait || (!text.trim()&&!files.length))return;
    const request=new AbortController();
    pending.current=request;
    const stale=()=>pending.current!==request;
    let timer:ReturnType<typeof setTimeout> | undefined;
    function timed(ms:number){
      timer=setTimeout(()=>request.abort(),ms);
      return request.signal;
    }
    setBusy(true);
    clear();
    try{
      const given=suppliedLinks(text);
      if(!given.length&&text.trim().length>240){setInfo("Use up to 240 characters.");return;}
      if(given.length>1)throw Error("conflict");
      if(visual&&files.length&&!given.length){
        if(files.length>5){setInfo("Choose up to five photos for visual search.");return;}
        setInfo("Searching by photo…");
        const images:string[]=[];
        for(const file of files){
          images.push(await photoQuery(file));
          if(stale())return;
        }
        // Keep recognizable listing headings when a screenshot accompanies photos.
        let heading="";
        if(text.trim()){
          const scans=await scan().catch(()=>[]);
          if(stale())return;
          const titles=scans.filter(s=>/top\s*\d+\s*%|(?:room|suite|house|apartment|home|condo|loft|hotel) in .+,/i.test(s));
          if(titles.length){
            const clue=combine("",titles).words;
            if(!suppliedLinks(clue).length)heading=clue.slice(0,120);
          }
        }
        setInfo("Searching photos and clues…");
        const [result]=await remote(text.trim(),timed(45000),heading,images);
        if(stale())return;
        if(result){setHit(result);setInfo("Check this match on Airbnb before saving.");}
        else setInfo("No clear photo match.");
        return;
      }
      let scans:string[]=[];
      if(!given.length && files.length){
        setInfo("Reading screenshots…");
        scans=await scan();
        if(stale())return;
      }
      const {words,details}=combine(text.trim(),scans);
      const direct=suppliedLinks(words);
      if(direct.length){
        setHit(direct[0]);
        setInfo("Link from your input. Format checked only.");
        return;
      }
      setInfo("Searching online…");
      const found=await remote(words,timed(61000),details);
      if(stale())return;
      if(found.length===1){setHit(found[0]);setInfo("Check this match before saving.");}
      else setInfo("No verified listing found.");
    }catch(e){
      if(stale())return;
      const err=e as Error;
      if(err instanceof SearchLimit){setWait(err.seconds);setInfo("Search is temporarily limited.");return;}
      const messages:Record<string,string>={
        host:"I found a host name but couldn’t verify one listing. Add the city or a screenshot of the listing title.",
        empty:"No results. Try a shorter name and city.",
        "no-room":"No direct Airbnb room links found.",
        "visual-empty":"No Airbnb listing surfaced in the photo results. Try a clearer exterior or a listing screenshot.",
        "visual-weak":"The photos and search results didn’t identify one listing. Add a name or neighborhood.",
        weak:"I couldn’t confirm the exact listing. Add a screenshot showing the name and city.",
        tie:"Several listings match. Add the neighborhood or a distinctive detail.",
        conflict:"These clues appear to describe different stays. Search for one stay at a time.",
        unreadable:"Add the listing name or a screenshot with readable text.",
        private:"Remove personal details and try again.",
        missing:"Online search is offline. Full Airbnb room links still work.",
        auth:"Online search is temporarily unavailable.",
        daily:"This network has used its five daily searches. Try again after 00:00 UTC.",
        monthly:"The monthly search budget has been reached. Photo search and backup search are paused.",
        "ds-offline":"Backup and photo search are unavailable. Try a listing title and city.",
        exhausted:"Free search allowance used up. Search is paused.",
      };
      setInfo(messages[err.message] || (/^(usage-|plan-|key-|paygo-|billing-|confirm-|unverified)/.test(err.message)
        ? "Free account check failed. Search is paused."
        : "Couldn’t complete the search. Try again later."));
    }finally{
      clearTimeout(timer);
      if(!stale()){pending.current=null;setBusy(false);}
    }
  }
  return (
    <>
      <header className="flex justify-between items-center">
        <strong>StayFinder</strong>
        <a
          href="https://github.com/gloriadongzixuan/stayfinder"
          aria-label="GitHub"
          target="_blank"
          rel="noreferrer"
        >
          <Github size={25} />
        </a>
      </header>
      <main>
        <h1>Find the stay you saw.</h1>
        <p className="intro">
          Add screenshots, a name or a link. Include any details you remember.
        </p>
        <div
          className={"composer " + (drag ? "drag" : "")}
          onClick={e=>{
            if(e.target instanceof Element && !e.target.closest("button,input,textarea"))
              editor.current?.focus();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            setDrag(false);
            if(!e.dataTransfer.files.length)return;
            e.preventDefault();
            add(e.dataTransfer.files);
          }}
          onPaste={(e)=>{
            if(e.clipboardData.files.length && !e.clipboardData.getData("text/plain")){
              e.preventDefault();
              add(e.clipboardData.files);
            }
          }}
        >
          {files.length>0 && <div className="previews">
            {files.map((file,i)=><Thumb key={i} file={file} index={i+1} disabled={busy} remove={()=>{
              clear();cached.current=null;setFiles(files.filter((_,n)=>n!==i));
            }}/>)}
          </div>}
          <textarea
            rows={3}
            value={text}
            ref={editor}
            aria-label="Property name, description or link"
            placeholder="Paste a link, enter a name, or describe the stay…"
            onChange={e=>edit(e.currentTarget.value)}
          />
          <div className="flex justify-between items-center gap-2 flex-wrap">
            <input
              ref={picker}
              type="file" multiple disabled={busy}
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                if (e.target.files) add(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              disabled={busy}
              className="upload"
              onClick={() => picker.current?.click()}
            >
              <ImagePlus />
              {files.length ? "Add more" : "Add screenshots"}
            </button>
            <button
              className="action"
              disabled={busy || wait>0 || (!text.trim() && !files.length)}
              onClick={() => mixed ? consent.current?.showModal() : void submit()}
            >
              {busy ? "Searching…" : wait ? "Retry in "+wait+"s" : "Find my stay"} <ArrowUpRight />
            </button>
          </div>
        </div>
        {files.length>0 && !mixed && !text.trim() && (
          <button className="privacy" disabled={busy||wait>0}
            onClick={()=>consent.current?.showModal()}>Search by photo</button>
        )}
        <dialog ref={consent} aria-labelledby="consent-title"
          style={{margin:"auto",padding:"1.5rem",borderRadius:12,width:"min(90%, 26rem)",color:"inherit"}}>
          <h2 id="consent-title">{mixed?"Search photos and text?":"Search by photo?"}</h2>
          <p className="privacy">
            {files.length>5 ? "Use up to five photos at a time. Remove some photos or search text only." :
              "Share "+files.length+" compressed "+(files.length===1?"image":"images")+
              (mixed?" and search terms":"")+" with a third-party search service for this search. Avoid faces and personal details."}
          </p>
          <div className="flex flex-wrap gap-3 mt-4">
            {files.length<=5 && <button className="action" onClick={()=>{
              consent.current?.close(); void submit(true);
            }}>{mixed?"Search both":"Search photos"}</button>}
            {mixed && <button onClick={()=>{consent.current?.close();void submit();}}>Keep images private</button>}
            <button onClick={()=>consent.current?.close()}>Cancel</button>
          </div>
        </dialog>
        <p className="privacy">
          Search terms are shared with search providers. Images stay on your device unless you choose photo search.
        </p>
        <div ref={output} className="mt-3">
          <p role="status">{info}</p>
          {hit && <LinkResult {...hit}/>}
        </div>
      </main>
      <footer>Independent project. Not affiliated with Airbnb. · <a href="/privacy.html">Privacy &amp; terms</a></footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
