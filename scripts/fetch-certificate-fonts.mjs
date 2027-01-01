// 증서 글꼴(Noto Serif KR / Noto Sans KR, SIL OFL)을 Google Fonts에서 한 번 내려받아
// public/fonts/certificate 에 둔다. 빌드할 때는 외부에서 아무것도 받지 않는다.
// 글꼴을 바꾸거나 새로 받을 때만 실행한다: node scripts/fetch-certificate-fonts.mjs
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "fonts", "certificate");
const families = [
  { google: "Noto+Serif+KR:wght@400;900", name: "WePray Certificate Serif" },
  { google: "Noto+Sans+KR:wght@500;700", name: "WePray Certificate Sans" }
];
// woff2 + unicode-range 조각을 받으려면 최신 브라우저 UA가 필요하다.
const headers = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36" };

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const saved = new Map();
let css = "/* scripts/fetch-certificate-fonts.mjs 가 만든 파일. 직접 고치지 않는다. Noto Serif KR / Noto Sans KR — SIL Open Font License 1.1 */\n";
for (const family of families) {
  const response = await fetch(`https://fonts.googleapis.com/css2?family=${family.google}&display=swap`, { headers });
  if (!response.ok) throw new Error(`css ${family.google}: ${response.status}`);
  let text = (await response.text()).replace(/\/\*[^*]*\*\/\n?/g, "");
  text = text.replace(/font-family:\s*'[^']+'/g, `font-family: '${family.name}'`);
  const urls = [...new Set([...text.matchAll(/url\((https:[^)]+)\)/g)].map((match) => match[1]))];
  for (const url of urls) {
    if (!saved.has(url)) {
      const file = await fetch(url, { headers });
      if (!file.ok) throw new Error(`font ${url}: ${file.status}`);
      const name = `${saved.size.toString(36).padStart(3, "0")}-${path.basename(new URL(url).pathname)}`;
      await writeFile(path.join(outDir, name), Buffer.from(await file.arrayBuffer()));
      saved.set(url, name);
    }
    text = text.split(`url(${url})`).join(`url(./${saved.get(url)})`);
  }
  css += text;
}
await writeFile(path.join(outDir, "fonts.css"), css);
console.log(`saved ${saved.size} font files + fonts.css to ${outDir}`);
