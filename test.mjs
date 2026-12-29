import assert from "node:assert/strict";
import { listing, searches } from "./src/search.ts";
for (const id of ["24565067", "1343393544968715482", "44453830"]) {
  for (const domain of ["com", "co.uk", "co.kr", "jp", "com.tw"]) {
    assert.equal(
      listing(
        "https://www.airbnb." + domain + "/rooms/" + id + "/?token=123#test",
      ),
      "https://www.airbnb.com/rooms/" + id,
    );
  }
}
for (const url of [
  "http://airbnb.com/rooms/1",
  "https://airbnb.com.fake.org/rooms/1",
  "https://airbnb.com@fake.org/rooms/1",
  "https://airbnb.com/rooms/5/edit",
  "https://airbnb.com/s/123",
  "https://airbnb.com/rooms/abc",
])
  assert.equal(listing(url), "");
assert.equal(
  searches("KANT HAUS Jeju")[0],
  "site:airbnb.com/rooms KANT HAUS Jeju",
);
assert.equal(
  searches(
    "https://www.booking.com/hotel/jp/dreamy-music-cafe-bar.html?key=secret",
  )[0],
  "site:airbnb.com/rooms dreamy music cafe bar",
);
console.log("Passed link and search tests");
import { suppliedLinks, ranked, remote } from "./src/match.ts";
assert.deepEqual(suppliedLinks("KANT HAUS Jeju"), []);
assert.equal(
  suppliedLinks("see https://www.airbnb.jp/rooms/123456?ref=share")[0].url,
  "https://www.airbnb.com/rooms/123456",
);
const words = "Tokyo Nezu Stained Glass Museum";
const sample = [
  {
    title: words + " & Guest House",
    url: "https://www.airbnb.com/rooms/5815506",
  },
];
assert.deepEqual(
  ranked(words, [
    {
      title: "Nezu station Zoo and Museum Tokyo",
      url: "https://www.airbnb.com/rooms/1234",
    },
  ]),
  [],
);
assert.deepEqual(
  ranked(words, [
    { title: words, url: "https://www.airbnb.com.fake.org/rooms/5" },
  ]),
  [],
);
globalThis.fetch = async (url, opts) => {
  assert.equal(url, "/api/search");
  assert.deepEqual(JSON.parse(opts.body), {words});
  return Response.json({results:sample});
};
assert.equal((await remote(words))[0].url, sample[0].url);
globalThis.fetch = async () => Response.json({results:[{url:"https://airbnb.com.example.org/rooms/123"}]});
assert.deepEqual(await remote(words), []);
import { imageQuery } from "./src/match.ts";
assert.equal(
  imageQuery(
    "[Top 5%] Steps to Cedar\nMarket, Book Cafe& Stay\nRoom in Riverton-si, South Korea\nStay with Host",
  ),
  "Steps to Cedar Market Book Cafe Stay Riverton",
);
for (const title of [
  "东京花园民宿",
  "東京庭園の宿",
  "제주 감귤 하우스",
  "Bright Park House",
  "Maison du Soleil",
  "Casa del Sol",
  "Haus am See",
  "Casa sul Lago",
  "Casa da Praia",
  "Лесной дом",
]) {
  assert.equal(
    ranked(title, [{ title, url: "https://www.airbnb.com/rooms/123" }]).length,
    1,
    title,
  );
}
console.log("Ten same-language title tests passed");
