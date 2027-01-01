import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const outputRoot = join(process.cwd(), "dist");

function filesBelow(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(path) : path.endsWith(".html") ? [path] : [];
  });
}

const forbidden = [
  { label: "OceanAl typo", pattern: /\bOceanAl\b/ },
  { label: "source filename label", pattern: /來源檔案：/ },
  { label: "technical Markdown filename", pattern: /[《『]?[^<>\n]+\.md[》』]?/ },
];

const failures = [];
const htmlFiles = filesBelow(outputRoot);

if (htmlFiles.some((path) => relative(outputRoot, path).split("/").includes("chapter-NaN"))) {
  failures.push("Invalid chapter-NaN route was generated");
}

for (const path of htmlFiles) {
  const html = readFileSync(path, "utf8");
  for (const rule of forbidden) {
    if (rule.pattern.test(html)) failures.push(`${relative(outputRoot, path)}: ${rule.label}`);
  }
  for (const heading of html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/g)) {
    const text = heading[1].replace(/<[^>]+>/g, "");
    if (/(?:\*\*|__|`|\p{Extended_Pictographic})/u.test(text)) {
      failures.push(`${relative(outputRoot, path)}: heading decoration leaked into public text`);
      break;
    }
  }
  if (path.endsWith(join("contents", "index.html"))) {
    const readerLinks = [...html.matchAll(/href="[^"]+\/read\/([^/]+)\/"/g)].map((match) => match[1]);
    if (new Set(readerLinks).size !== readerLinks.length) failures.push(`${relative(outputRoot, path)}: duplicate reader links`);
  }
}

const bilingualPages = htmlFiles.filter((path) => {
  const html = readFileSync(path, "utf8");
  return html.includes('data-language="en"') && html.includes('data-language="zh"');
});

for (const path of bilingualPages) {
  const html = readFileSync(path, "utf8");
  for (const mode of ["en", "zh"]) {
    if (!html.includes(`data-language-mode="${mode}"`)) failures.push(`${relative(outputRoot, path)}: missing ${mode} language option`);
  }
  if (html.includes('data-language-mode="bilingual"')) failures.push(`${relative(outputRoot, path)}: obsolete bilingual language option`);
}

for (const path of htmlFiles.filter((path) => path.includes(`${join("read", "")}`))) {
  const html = readFileSync(path, "utf8");
  if (!html.includes('"@type":"Chapter"')) failures.push(`${relative(outputRoot, path)}: missing Chapter JSON-LD`);
  if (!html.includes('"@type":"BreadcrumbList"')) failures.push(`${relative(outputRoot, path)}: missing BreadcrumbList JSON-LD`);
}

if (!htmlFiles.some((path) => readFileSync(path, "utf8").includes('property="og:image"'))) failures.push("Missing social preview metadata");

if (bilingualPages.length === 0) failures.push("No bilingual output was generated");

const superIp = join(outputRoot, "books", "oceanai-super-ip");
if (existsSync(superIp)) {
  const getHtml = (...parts) => {
    const file = join(...parts, "index.html");
    if (existsSync(file)) return readFileSync(file, "utf8");
    failures.push("Missing expected route " + relative(outputRoot, file));
    return "";
  };
  const expectedUnits = ["foreword", "prologue", "opening", ...Array.from({ length: 7 }, (_, index) => "chapter-" + (index + 1)), "closing"];
  const declaration = getHtml(superIp, "read", "foreword");
  const finalChapter = getHtml(superIp, "read", "chapter-7");
  if (!declaration.includes("The ultimate purpose of creation is to enrich human life.") || !declaration.includes("創造的最終目的，是豐富人類的生活。")) failures.push("Missing bilingual opening declaration");
  for (const phrase of ["The Continuity of Creation", "創造的延續", "Artificial Intelligence and the Evolution of IP", "人工智能與 IP 的演化", "Generative Value", "生成性價值"]) {
    if (!finalChapter.includes(phrase)) failures.push("Missing Chapter 7 text: " + phrase);
  }
  for (const ext of ["pdf", "docx"]) {
    if (!getHtml(superIp).includes("OceanAI-011." + ext)) failures.push("Missing edition 011 download: " + ext);
  }
  const domains = getHtml(superIp, "read", "chapter-2");
  const culture = getHtml(superIp, "read", "chapter-6");
  if (!domains.includes("品牌、社群、商業") || !domains.includes("Brand, Community, Business")) failures.push("Missing bilingual business entry in the four domains");
  if (!culture.includes("Business as Cultural Practice") || !culture.includes("商業作為文化實踐")) failures.push("Missing bilingual business section");
  if (!getHtml(superIp).includes("OceanAI-011.zip")) failures.push("Missing edition 011 download");
  const shelf = getHtml(outputRoot);
  if (!/\/books\/wisdom-sea\//u.test(shelf) || !/\/books\/oceanai-super-ip\//u.test(shelf)) failures.push("Bookshelf must link to both books");
  const contents = getHtml(superIp, "contents");
  for (const unit of expectedUnits) {
    if (!contents.includes('/read/' + unit + '/"')) failures.push("011 contents omits " + unit);
  }
  const imageRefs = [];
  let caseCaptions = 0;
  let tables = 0;
  const mediaRoot = join(outputRoot, "manuscript-media", "oceanai-super-ip");
  for (const unit of expectedUnits) {
    const html = getHtml(superIp, "read", unit);
    for (const [section] of html.matchAll(/<section[^>]+data-language="(?:en|zh)"[^>]*>[\s\S]*?<\/section>/gu)) {
      for (const [figure] of section.matchAll(/<figure\b[^>]*class="edition-figure[^"]*"[^>]*>[\s\S]*?<\/figure>/gu)) {
        const original = figure.match(/class="edition-figure-original" href="[^"]*\/manuscript-media\/oceanai-super-ip\/([A-Za-z0-9._-]+)" aria-label="[^"]+"/u)?.[1];
        if (!original || !existsSync(join(mediaRoot, original))) failures.push("011 original image missing in " + unit);
        else imageRefs.push(original);
        const img = figure.match(/<img\b[^>]+>/u)?.[0] ?? "";
        const fallback = img.match(/\bsrc="[^"]*\/manuscript-media\/oceanai-super-ip\/([A-Za-z0-9._-]+\.webp)"/u)?.[1];
        const previews = [...figure.matchAll(/\/manuscript-media\/oceanai-super-ip\/([A-Za-z0-9._-]+\.webp)/gu)].map((match) => match[1]);
        if (!fallback || !/ width="[1-9]\d*" height="[1-9]\d*"/u.test(img) || !/ loading="lazy"/u.test(img) ||
            previews.length < 3 || previews.some((preview) => !existsSync(join(mediaRoot, preview)))) failures.push("011 preview or dimensions missing for " + original);
        if (figure.includes('class="edition-case-caption"')) {
          caseCaptions++;
          if (!/<source media="\(max-width: 600px\)" srcset="[^"]+-art\.webp" width="[1-9]\d*" height="[1-9]\d*"/u.test(figure))
            failures.push("011 mobile artwork preview missing for " + original);
        }
      }
      tables += [...section.matchAll(/<table>/gu)].length;
    }
  }
  if (imageRefs.length !== 40 || new Set(imageRefs).size !== 20 || imageRefs.filter((image) => image === "oceanai-creative-dna-white.png").length !== 2) failures.push("011 must render all 20 images, including Creative DNA, in both languages");
  if (caseCaptions !== 6) failures.push("011 must render three mobile case captions in each language");
  if (tables !== 14) failures.push("011 must render 7 editable content tables in each language");
  const chapterOne = getHtml(superIp, "read", "chapter-1");
  for (const lang of ["en", "zh"]) {
    const asset = "story-to-experience-" + lang;
    const title = lang === "en" ? "Seven elements and what they do" : "七項要素與作用";
    const section = chapterOne.match(new RegExp('data-story-lang="' + lang + '"[\\s\\S]*?<\\/table>', "u"))?.[0] ?? "";
    const table = section.match(/<tbody>([\s\S]*?)<\/tbody>/u)?.[1] ?? "";
    const assetUrl = "/editorial-diagrams/oceanai-super-ip/" + asset;
    const destinations = [...section.matchAll(/(?:href|src)="([^"]+)"/gu)].map((match) => match[1]);
    if (destinations.length !== 2 || !destinations[0].endsWith(assetUrl + ".png") || !destinations[1].endsWith(assetUrl + ".webp") ||
        !section.includes('<div class="edition-story-table"><h4 id="edition-story-table-' + lang + '">' + title + "</h4>") || section.includes("<details") ||
        [...table.matchAll(/<tr>/gu)].length !== 7) failures.push("011 Chapter 1 missing Story to Experience diagram or matching seven-element table: " + lang);
    for (const extension of ["png", "webp"]) {
      if (!existsSync(join(outputRoot, "editorial-diagrams", "oceanai-super-ip", asset + "." + extension))) failures.push("011 missing packaged chapter illustration: " + asset + "." + extension);
    }
  }
  const chapterTwo = getHtml(superIp, "read", "chapter-2");
  for (const lang of ["en", "zh"]) {
    const illustration = "core-identity-" + lang;
    const diagrams = [...chapterTwo.matchAll(/data-identity-lang="(en|zh)"[\s\S]*?<\/figure>/gu)].filter((match) => match[1] === lang);
    if (diagrams.length !== 1 || !diagrams[0][0].includes("/" + illustration + ".webp") ||
        !diagrams[0][0].includes("/" + illustration + ".png") || !diagrams[0][0].includes("<table>")) {
      failures.push("011 missing matching Core Identity diagram or source table: " + lang);
    }
    for (const extension of ["webp", "png"]) {
      if (!existsSync(join(outputRoot, "editorial-diagrams", "oceanai-super-ip", illustration + "." + extension))) {
        failures.push("011 missing packaged Core Identity graphic: " + illustration + "." + extension);
      }
    }
  }

}
if (failures.length) {
  console.error(`Publication validation failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
  process.exit(1);
}

console.log(`Publication validation passed (${htmlFiles.length} pages, ${bilingualPages.length} bilingual pages).`);
