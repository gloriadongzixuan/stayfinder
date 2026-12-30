import { createWorker, PSM } from "tesseract.js";
import worker from "tesseract.js/dist/worker.min.js?raw";
import core from "tesseract.js-core/tesseract-core-lstm.wasm.js?raw";
const codes: Record<string, string> = {
  fr: "fra",
  es: "spa",
  de: "deu",
  it: "ita",
  pt: "por",
  ru: "rus",
  ar: "ara",
  hi: "hin",
  nl: "nld",
  tr: "tur",
  id: "ind",
  vi: "vie",
  th: "tha",
  en: "eng",
  ja: "jpn",
  ko: "kor",
  zh: "chi_sim",
};
// Decode locally, bound the pixel count and normalize JPEG colour noise.
async function prepare(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2400 / Math.max(image.width,image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx=canvas.getContext("2d");
    if (!ctx) throw Error("canvas unavailable");
    ctx.fillStyle="#fff";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    const d=pixels.data;
    for(let i=0;i<d.length;i+=4){
      const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];
      d[i]=d[i+1]=d[i+2]=gray;
    }
    ctx.putImageData(pixels,0,0);
    return canvas;
  } finally {image.close();}
}

export async function readImages(files: File[], progress:(n:number)=>void) {
  const prefs = navigator.languages
    .map((l) =>
      /^zh-(TW|HK|Hant)/i.test(l) ? "chi_tra" : codes[l.split("-")[0]],
    )
    .filter(Boolean);
  const langs = [
    ...new Set([
      "eng",
      ...prefs.slice(0, 2),
      "fra",
      "spa",
      "chi_sim",
      "jpn",
      "kor",
    ]),
  ];
  // v6 initializes with Lang.data instead of Lang.code. Keep bytes only for loading.
  const adapt = `
    self.addEventListener('message', function(event) {
      const job = event.data;
      if (job.action === 'initialize' && Array.isArray(job.payload.langs)) {
        job.payload.langs = job.payload.langs.map(item => item.code || item);
      }
    }, true);
  `;
  const path = URL.createObjectURL(
    new Blob([core, "\n;", adapt, "\n;", worker], {
      type: "application/javascript",
    }),
  );
  try {
    const data = await Promise.all(
      langs.map(async (code) => {
        const res = await fetch("/ocr/" + code + ".bin");
        if (!res.ok) throw Error("Language model unavailable");
        return { code, data: new Uint8Array(await res.arrayBuffer()) };
      }),
    );
    const reader = await createWorker(data, 1, {
      workerPath: path,
      workerBlobURL: false,
      cacheMethod: "none",
    });
    try {
      await reader.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      const scans: string[] = [];
      for(const [index,file] of files.entries()){
        progress(index+1);
        const image=await prepare(file).catch(()=>null);
        if(!image) continue;
        try {
          const data=(await reader.recognize(image)).data;
          if (data.confidence>=25 || /top\s*\d+\s*%|airbnb\./i.test(data.text))
            scans.push(data.text.trim());
        } finally {image.width=image.height=1;}
      }
      return scans;
    } finally {
      await reader.terminate();
    }
  } finally {
    URL.revokeObjectURL(path);
  }
}

// Only called for an explicit, one-shot photo search. Re-encoding strips EXIF.
export async function photoQuery(file: File) {
  const image=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,960/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)throw Error("unreadable");
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [0.8,0.6,0.4]){
      const base64=canvas.toDataURL("image/jpeg",quality).split(",")[1];
      if(base64&&base64.length<=800000)return base64;
    }
    throw Error("unreadable");
  }finally{image.close();}
}
