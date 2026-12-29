import { mkdir, copyFile, readdir } from "node:fs/promises";
await mkdir("public/ocr", { recursive: true });
for (const code of await readdir("node_modules/@tesseract.js-data")) {
  if (/^[a-z_]+$/.test(code))
    await copyFile(
      "node_modules/@tesseract.js-data/" +
        code +
        "/4.0.0_best_int/" +
        code +
        ".traineddata.gz",
      "public/ocr/" + code + ".bin",
    );
}
await copyFile("NOTICES.txt","public/notices.txt");
