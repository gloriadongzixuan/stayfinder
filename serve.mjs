import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { broker, failure } from "./broker.ts";
import {execFile} from "node:child_process";
let token = process.env.STAYFINDER_FREE_KEY || "";
if (process.argv.includes("--stdin-key")) {
  token = "";
  for await (const chunk of process.stdin) token += chunk;
}
const checkId = process.env.STAYFINDER_CHECK_ID || "";
const check = /^[1-9]\d{0,24}$/.test(checkId) ? (rooms, qualified, winner) => {
  const target = "https://www.airbnb.com/rooms/" + checkId;
  const state = winner === target ? "目标已匹配" :
    qualified.includes(target) ? "目标进入前三，未单独胜出" :
    rooms.includes(target) ? "有目标链接，未进入前三" : "返回的有效链接中没有目标";
  console.log("本次累计核对 · " + state);
} : undefined;
const lookup = broker(token.trim(), Date.now, process.argv.includes("--confirmed-off"), check);
token = "";
const page = await readFile(new URL("./dist/index.html", import.meta.url));
const origin = "http://127.0.0.1:5186";
const server=createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.headers.host !== "127.0.0.1:5186") return res.writeHead(403).end();
  if (
    req.method === "GET" &&
    /^\/(ocr|assets)\/[A-Za-z0-9_-]+\.(bin|css|js)$/.test(req.url)
  ) {
    const data = await readFile(
      new URL("./dist" + req.url, import.meta.url),
    ).catch(() => null);
    if (!data) return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      req.url.endsWith(".css")
        ? "text/css"
        : req.url.endsWith(".js")
          ? "text/javascript"
          : "application/octet-stream",
    );
    return res.end(data);
  }
  if (req.method==="GET" && ["/privacy.html","/notices.txt"].includes(req.url)) {
    const data=await readFile(new URL("./dist"+req.url,import.meta.url)).catch(()=>null);
    if(!data) return res.writeHead(404).end();
    return res.writeHead(200,{"Content-Type":req.url.endsWith(".html") ? "text/html; charset=utf-8" : "text/plain; charset=utf-8"}).end(data);
  }
  if (req.url === "/" && req.method === "GET")
    return res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(page);
  if (
    req.url !== "/api/search" ||
    req.headers.origin !== origin ||
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json"
  )
    return res.writeHead(403).end();
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      raw += part;
      if (raw.length > 2048) return res.writeHead(413).end();
    }
    const { words, details = "" } = JSON.parse(raw);
    if (typeof words !== "string" || !words.trim() || words.length > 240 || typeof details !== "string" || details.length > 120)
      return res.writeHead(400).end();
    const results = await lookup(words, details);
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ results }));
  } catch (e) {
    const reply = failure(e);
    res
      .writeHead(reply.status, Object.fromEntries(reply.headers))
      .end(await reply.text());
  }
})
server.on("error",()=>{console.error("启动失败，请检查端口 5186 是否被占用。");process.exit(1)})
server.listen(5186,"127.0.0.1",()=>{
 console.log(origin+" · 请保持终端打开，按 Control+C 停止")
 if(process.platform==="darwin" && !process.argv.includes("--headless"))execFile("/usr/bin/open",[origin],{},()=>{})
})
