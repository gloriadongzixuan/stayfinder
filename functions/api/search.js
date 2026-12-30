import { broker, failure, NoMatch, BudgetStop } from "../../broker.ts";
import { admit, reserveCredit } from "../../limits.js";
import { deepSearch } from "../../deep-search.js";

export async function onRequestPost({ request, env }) {
  const key=env.STAYFINDER_FREE_KEY?.trim();
  const ds=env.DEEPSEEK_API_KEY?.trim();
  const db=env.STAY_LIMITS;
  if(env.STAYFINDER_PUBLIC_SEARCH!=="free-confirmed"||!key||!db)
    return Response.json({error:"missing"},{status:403});
  const ip=request.headers.get("CF-Connecting-IP");
  if(!ip||request.headers.get("Origin")!==new URL(request.url).origin||
     request.headers.get("content-type")!=="application/json")return new Response(null,{status:403});
  const size=Number(request.headers.get("content-length")??Infinity);
  if(!Number.isSafeInteger(size)||size<1||size>802048)return new Response(null,{status:413});
  const data=await request.json().catch(()=>null);
  const image=data?.image??"";
  const details=data?.details??"";
  if(typeof image!=="string"||image.length>800000||
    (image&&(data.visual!==true||!image.startsWith("/9j/")||image.length%4!==0||/[^a-zA-Z0-9+/=]/.test(image)))||
    (!image&&size>2048)||typeof data?.words!=="string"||(!image&&!data.words.trim())||
    data.words.length>240||typeof details!=="string"||details.length>120)return new Response(null,{status:400});
  const words=data.words.trim();
  try{
    if(/https?:|www\.|@|tvly-|sk-|(?:\d[ .()-]*){7}/i.test(words+" "+details))throw new BudgetStop("private");
    if(image&&!ds)throw new BudgetStop("ds-offline");
    await admit(db,ip);
    let results;
    if(image)results=await deepSearch(db,ds,words,details,image);
    else{
      const lookup=broker(key,Date.now,true,undefined,floor=>reserveCredit(db,floor));
      try{results=await lookup(words,details);}
      catch(e){
        if(!ds||!(e instanceof NoMatch)||e.message==="tie")throw e;
        results=await deepSearch(db,ds,words,details);
      }
    }
    return Response.json({results},{headers:{"Cache-Control":"no-store"}});
  }catch(e){return failure(e);}
}
