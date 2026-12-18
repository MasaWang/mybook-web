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
  const expectedUnits = ["opening", ...Array.from({ length: 7 }, (_, index) => "chapter-" + (index + 1)), "closing"];
  const shelf = getHtml(outputRoot);
  if (!/\/books\/wisdom-sea\//u.test(shelf) || !/\/books\/oceanai-super-ip\//u.test(shelf)) failures.push("Bookshelf must link to both books");
  const contents = getHtml(superIp, "contents");
  for (const unit of expectedUnits) {
    if (!contents.includes('/read/' + unit + '/"')) failures.push("010 contents omits " + unit);
  }
  const imageRefs = [];
  let tables = 0;
  for (const unit of expectedUnits) {
    const html = getHtml(superIp, "read", unit);
    for (const [section] of html.matchAll(/<section[^>]+data-language="(?:en|zh)"[^>]*>[\s\S]*?<\/section>/gu)) {
      const expected = [...section.matchAll(/src="[^"]*\/manuscript-media\/oceanai-super-ip\/([A-Za-z0-9._-]+)"/gu)].map((match) => match[1]);
      for (const image of expected) if (!existsSync(join(outputRoot, "manuscript-media", "oceanai-super-ip", image))) failures.push("010 image missing in build: " + image);
      imageRefs.push(...expected);
      tables += [...section.matchAll(/<table>/gu)].length;
    }
  }
  if (imageRefs.length !== 40 || new Set(imageRefs).size !== 20 || imageRefs.filter((image) => image === "oceanai-creative-dna-white.png").length !== 2) failures.push("010 must render all 20 images, including Creative DNA, in both languages");
  if (tables !== 10) failures.push("010 must render 5 editable content tables in each language");
}
if (failures.length) {
  console.error(`Publication validation failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
  process.exit(1);
}

console.log(`Publication validation passed (${htmlFiles.length} pages, ${bilingualPages.length} bilingual pages).`);
