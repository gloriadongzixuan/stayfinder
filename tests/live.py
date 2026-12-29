"""Opt-in release check for an unmodified local StayFinder build and real Tavily.

The expected URL stays in this process. No routing/interception, no logging of
the key, no direct Airbnb navigation and no retries of a failed test.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from subprocess import Popen, PIPE
import base64, mimetypes, os, re, sys

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:5186"


def require(ok, description):
    if not ok:
        raise SystemExit("NOT PASSED · " + description)


def exercise(page, image, expected):
    external = []
    page.on("request", lambda r: external.append(r.method) if
            not r.url.startswith((BASE + "/", "blob:", "data:")) else None)
    page.goto(BASE)
    field = page.locator("textarea")
    field.wait_for()
    mime = mimetypes.guess_type(image.name)[0]
    require(mime in ("image/png", "image/jpeg", "image/webp"), "unsupported image")
    payload = base64.b64encode(image.read_bytes()).decode()
    files = page.evaluate_handle("""([data,mime])=>{
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      const d = new DataTransfer();
      d.items.add(new File([bytes], "listing." + mime.split("/")[1], {type:mime}));
      return d;
    }""", [payload, mime])
    calls = []
    page.on("request",lambda req: calls.append(req.url) if req.url.startswith((BASE+"/api/", BASE+"/ocr/")) else None)
    field.dispatch_event("drop", {"dataTransfer": files})
    page.locator(".thumb img").wait_for()
    page.wait_for_timeout(650)
    require(not calls, "processing before click")
    with page.expect_response(BASE + "/api/search", timeout=100000) as pending:
        page.get_by_role("button", name="Find my stay").click()
    response = pending.value
    require(not external, "unexpected off-site browser request")
    require(field.input_value() == "", "OCR appeared in the input")
    request = response.request.post_data_json
    require(set(request) <= {"words", "details"} and len(request.get("details","")) <= 120 and 0 < len(request["words"]) <= 240,
            "only a short text query may leave the browser")
    require(expected.rsplit("/", 1)[1] not in request["words"], "answer leaked into query")
    require(response.status == 200, "search request failed (HTTP %d)" % response.status)
    body = response.json()
    require(len(body.get("results", [])) == 1, body.get("reason", "expected one result"))
    require(body["results"][0]["url"] == expected, "incorrect room URL in response")
    result = page.get_by_label("Clean Airbnb link")
    result.wait_for()
    require(result.count() == 1 and result.input_value() == expected, "displayed URL")
    require(page.locator("section a").get_attribute("href") == expected, "link destination")
    page.evaluate("navigator.clipboard.writeText('')")
    page.get_by_role("button", name="Copy link").click()
    page.get_by_text("Copied", exact=True).wait_for(timeout=5000)
    require(page.evaluate("navigator.clipboard.readText()") == expected, "clipboard")
    print("Verified one exact search result, link and clipboard")


def main():
    require(len(sys.argv) == 3, "supply a private screenshot path and canonical room URL")
    image, expected = Path(sys.argv[1]), sys.argv[2]
    require(image.is_file(), "missing screenshot")
    require(re.fullmatch(r"https://www\.airbnb\.com/rooms/[1-9][0-9]+", expected),
            "expected URL must be a canonical room URL")
    require((ROOT / "dist" / "index.html").is_file(), "build first")
    key = os.environ.pop("STAYFINDER_FREE_KEY", "").strip()
    require(key and os.environ.pop("STAYFINDER_CONFIRMED_OFF", "") == "YES",
            "no authenticated free test session with paid billing confirmed off")
    env = {k:v for k,v in os.environ.items() if not k.startswith("STAYFINDER_") and
           k not in ("NODE_OPTIONS", "NODE_PATH")}
    server = Popen(["node", "serve.mjs", "--stdin-key", "--confirmed-off", "--headless"],
                   cwd=ROOT, env=env, stdin=PIPE, stdout=PIPE, text=True)
    try:
        server.stdin.write(key)
        server.stdin.close()
        require(server.stdout.readline().startswith(BASE), "test server did not start")
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=env.get("CHROMIUM_PATH"))
            page = browser.new_page(locale="zh-CN", permissions=["clipboard-read", "clipboard-write"])
            exercise(page, image, expected)
            browser.close()
    finally:
        server.terminate()
        server.wait()


if __name__ == "__main__":
    main()
