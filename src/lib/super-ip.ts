import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";
import type { ReadingUnit } from "./book";
import originalCaseCards from "./super-ip-case-cards.json";

const units = [
  ["foreword", "Continuous Creation", "持續創造"],
  ["prologue", "Prologue", "序言"],
  ["opening", "A Question for OceanAI", "從一個問題開始"],
  ["chapter-1", "The Nature of Super IP", "超級 IP 的本質"],
  ["chapter-2", "OceanAI’s Open Future", "OceanAI 開放的未來", "OceanAI Super IP", "OceanAI 超級 IP"],
  ["chapter-3", "Intellectual Creation", "思想創造"],
  ["chapter-4", "Engineering Creation", "工程創造"],
  ["chapter-5", "Product Creation", "產品創造"],
  ["chapter-6", "Cultural Creation", "文化創造"],
  ["chapter-7", "The Continuity of Creation", "創造的延續"],
  ["closing", "An Open Future", "開放的未來"],
] as const;
type Language = "en" | "zh";
type ImageVariant = { file: string; width: number };
type EditionImage = {
  width: number;
  height: number;
  variants: ImageVariant[];
  mobile?: ImageVariant & { height: number };
};
type CaseCopy = Record<Language, { title: string; text: string }>;
const caseCards: Record<string, CaseCopy> = originalCaseCards;
const zhNumbers = ["一", "二", "三", "四", "五", "六", "七"];

function localizedTable(block: string, mode: Language) {
  return block.split("\n").map((line, index) => {
    if (index === 1) return line;
    const cells = line.slice(1, -1).split(/(?<!\\)\|/u);
    return "| " + cells.map((cell) => {
      const value = cell.trim();
      const bilingual = value.match(/^(.+?)<br\s*\/?>\s*(.+)$/iu)
        ?? (index === 0 ? value.match(/^(.+?)\s+([\u3400-\u9fff].+)$/u) : null);
      if (!bilingual) throw new Error("011: unexpected unpaired table label: " + value);
      return mode === "en" ? bilingual[1] : bilingual[2];
    }).join(" | ") + " |";
  }).join("\n");
}

// The visual edition must never mask substantive edits to the pinned table.
const identityHeading = "| Identity Dimension<br>身份維度 | Fundamental Question<br>根本問題 |";
const approvedIdentityTable = `| Identity Dimension<br>身份維度 | Fundamental Question<br>根本問題 |
| --- | --- |
| Intellectual Identity<br>思想身份 | How do we understand the world?<br>我們如何理解世界？ |
| Ethical Identity<br>價值身份 | What do we believe is worth pursuing?<br>我們認為什麼值得追求？ |
| Creative Identity<br>創造身份 | How and what do we create?<br>我們如何創造，又創造什麼？ |
| Cultural Identity<br>文化身份 | What shared meaning do we bring into people's lives?<br>我們為人類生活帶來什麼共同意義？ |`;

// Web companion to the pinned chapter. The diagram must not silently outlive a change to the table.
const storyElementsTable = `| Element<br>要素 | Role<br>核心作用 |
| --- | --- |
| Attention<br>流量與注意力 | Makes the IP visible<br>使人看見 |
| Personality<br>人格 | Creates an emotional connection<br>使人產生情感 |
| Philosophy<br>思想 | Gives people something to identify with<br>使人產生認同 |
| Narrative<br>故事 | Helps people understand and remember<br>使人理解與記憶 |
| Product<br>產品 | Lets people experience the value firsthand<br>使價值得以體驗 |
| Culture<br>文化 | Turns identification into a shared consciousness<br>使認同成為共同意識 |
| System<br>系統 | Keeps generating value<br>使價值持續生成 |`;

function storyExperience(table: string, lang: Language, base: string) {
  const description = lang === "en"
    ? "From Story to Experience: A story sparks interest, people try the product, their experience becomes a story of their own, and someone else hears it and wants to try."
    : "從故事到體驗：故事引起興趣，人們嘗試產品，體驗變成自己的故事，聽到的人也想試一試。";
  const open = lang === "en" ? "View original diagram" : "查看原圖";
  const heading = lang === "en" ? "Seven elements and what they do" : "七項要素與作用";
  const asset = base + "/editorial-diagrams/oceanai-super-ip/story-to-experience-" + lang;
  return '<div class="edition-story" data-story-lang="' + lang + '">' +
    '<figure class="edition-identity-figure edition-story-figure">' +
      '<a href="' + asset + '.png" aria-label="' + escapeHtml(open + ": " + description) + '">' +
        '<img src="' + asset + '.webp" width="1672" height="941" loading="lazy" decoding="async" alt="' + escapeHtml(description) + '">' +
        '<span class="edition-identity-original-label" aria-hidden="true">' + open + ' ↗</span>' +
      '</a></figure>' +
    '<div class="edition-story-table">' +
      '<h4 id="edition-story-table-' + lang + '">' + heading + '</h4>' +
      '<div class="edition-table" role="region" aria-labelledby="edition-story-table-' + lang + '">\n' + table + '</div>' +
    '</div>' +
  '</div>';
}

function identityDiagram(table: string, lang: Language, base: string) {
  const title = lang === "en" ? "Core Identity" : "核心身份";
  const open = lang === "en" ? "View original diagram" : "查看原圖";
  const asset = base + "/editorial-diagrams/oceanai-super-ip/core-identity-" + lang;
  return '<div class="edition-identity" data-identity-lang="' + lang + '">' +
    '<div class="edition-identity-source edition-table" role="region" aria-label="' + title + '">\n' + table + '</div>' +
    '<figure class="edition-identity-figure">' +
      '<a href="' + asset + '.png" aria-label="' + open + ': ' + title + '">' +
        '<img src="' + asset + '.webp" width="1672" height="941" loading="lazy" decoding="async" alt="' + title + '">' +
        '<span class="edition-identity-original-label" aria-hidden="true">' + open + ' ↗</span>' +
      '</a></figure>' +
  '</div>';
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function editionFigure(dir: string, file: string, image: EditionImage, label: string, lang: Language) {
  const { width, height, variants, mobile } = image;
  const desktop = variants.map((variant) => dir + variant.file + " " + variant.width + "w").join(", ");
  const fallback = variants.find((variant) => variant.width >= 768) ?? variants.at(-1);
  if (!fallback) throw new Error("011: no generated preview for " + file);
  const viewFull = lang === "en" ? "View original image" : "查看原圖";
  const caption = mobile ? caseCards[file]?.[lang] : undefined;
  const mobileSource = mobile
    ? '<source media="(max-width: 600px)" srcset="' + dir + mobile.file + '" width="' + mobile.width + '" height="' + mobile.height + '">'
    : "";
  return "<figure" + (mobile
    ? ' class="edition-figure edition-figure--case" style="--edition-case-ratio:' + mobile.width + '/' + mobile.height + '"'
    : ' class="edition-figure"') + '>' +
    '<a class="edition-figure-original" href="' + dir + file + '" aria-label="' + escapeHtml(viewFull + ": " + label) + '">' +
    '<picture>' + mobileSource +
    '<img src="' + dir + fallback.file + '" srcset="' + desktop + '" sizes="(max-width: 808px) calc(100vw - 40px), 768px" width="' + width + '" height="' + height +
    '" alt="' + escapeHtml(label) + '" loading="lazy" decoding="async"></picture>' +
    '<span class="edition-figure-original-label" aria-hidden="true">' + viewFull + ' ↗</span></a>' +
    (caption ? '<figcaption class="edition-case-caption"><strong>' + escapeHtml(caption.title) + '</strong><span>' +
      escapeHtml(caption.text) + "</span></figcaption>" : "") + "</figure>";
}

export function getSuperIpUnits(sourceRoot: string, bookSlug: string, base: string): ReadingUnit[] {
  const source = readFileSync(join(sourceRoot, "OceanAI-011-web.md"), "utf8").replace(/\r\n/g, "\n").trim();
  const images = JSON.parse(readFileSync(join(sourceRoot, "media.json"), "utf8")) as Record<string, EditionImage>;
  const mediaDir = base + "/manuscript-media/" + bookSlug + "/";
  const blocks = source.split(/\n[ \t]*\n/u).map((block) => block.trim()).filter(Boolean);
  const identityTables = blocks.filter((block) => block.startsWith(identityHeading));
  if (identityTables.length !== 1 || identityTables[0] !== approvedIdentityTable) {
    throw new Error("011: Core Identity source table must match the approved diagram");
  }
  if (blocks.filter((block) => block === storyElementsTable).length !== 1) {
    throw new Error("011: seven elements source table must match Chapter 1 diagram placement");
  }
  const starts = units.map(([, en, zh]) => {
    const expected = "## " + en + "｜" + zh;
    const start = blocks.indexOf(expected);
    if (start < 0 || blocks.lastIndexOf(expected) !== start) throw new Error("011: missing or duplicate heading " + expected);
    return start;
  });
  if (starts.some((start, index) => index > 0 && start <= starts[index - 1])) throw new Error("011: chapter order changed");
  return units.map((item, index) => {
    const [slug, en, zh] = item;
    const readTitleEn = item.length === 5 ? item[3] : en;
    const readTitleZh = item.length === 5 ? item[4] : zh;
    const chapterNumber = Number(slug.replace("chapter-", ""));
    const title = (chapterNumber ? "Chapter " + chapterNumber + ": " : "") + readTitleEn + "｜" +
      (chapterNumber ? "第" + zhNumbers[chapterNumber - 1] + "章：" : "") + readTitleZh;
    const contents: Record<Language, string[]> = { en: [], zh: [] };
    let proseIndex = 0;
    let previewMarkupDeltaZh = 0;
    // The print contents between the declaration and prologue have their own web route.
    const end = slug === "foreword" ? blocks.indexOf("## Contents｜目錄") : (starts[index + 1] ?? blocks.length);
    if (end <= starts[index] || (slug === "foreword" && end >= starts[index + 1])) {
      throw new Error("011: missing or misplaced contents");
    }
    const input = blocks.slice(starts[index] + (item.length === 5 ? 0 : 1), end);
    for (const [blockIndex, block] of input.entries()) {
      const heading = block.match(/^(#{2,6} )([^｜\n]+)｜([^\n]+)$/u);
      const image = block.match(/^!\[([^\]\n]+)\]\(media\/([A-Za-z0-9_-]+\.(?:png|jpe?g|webp))\)$/iu);
      if (image) {
        if (!existsSync(join(sourceRoot, "media", image[2]))) throw new Error("011: missing image " + image[2]);
        const alt = image[1].split("｜");
        const metadata = images[image[2]];
        if (!metadata) throw new Error("011: missing preview metadata for " + image[2]);
        for (const lang of ["en", "zh"] as const) {
          const label = alt[lang === "zh" ? 1 : 0] ?? alt[0];
          const figure = editionFigure(mediaDir, image[2], metadata, label, lang);
          contents[lang].push(figure);
          if (lang === "zh") {
            // Keep the existing reading-time estimate when only figure markup changes.
            const previous = '<figure class="edition-figure"><img src="' + mediaDir + image[2] +
              '" alt="' + escapeHtml(label) + '" loading="lazy" decoding="async"></figure>';
            previewMarkupDeltaZh += figure.length - previous.length;
          }
        }
      } else if (heading || block === "---") {
        if (proseIndex % 2) throw new Error("011: unpaired paragraph before divider in " + slug);
        if (heading) {
          contents.en.push(heading[1] + heading[2]);
          const sectionNumber = slug === "chapter-7" ? heading[2].match(/^7\.\d+\s+/u)?.[0] ?? "" : "";
          contents.zh.push(heading[1] + sectionNumber + heading[3]);
        } else if (blockIndex !== input.length - 1) {
          contents.en.push(block);
          contents.zh.push(block);
        }
      } else if (block.startsWith("|") && block.endsWith("|")) {
        if (slug === "chapter-1" && block === storyElementsTable) {
          for (const lang of ["en", "zh"] as const) {
            const html = marked.parse(localizedTable(block, lang)) as string;
            const story = storyExperience(html, lang, base);
            contents[lang].push(story);
            if (lang === "zh") {
              const previous = '<div class="edition-table" tabindex="0" role="region" aria-label="表格">\n' + html + "</div>";
              previewMarkupDeltaZh += story.length - previous.length;
            }
          }
        } else if (slug === "chapter-2" && block === approvedIdentityTable) {
          for (const lang of ["en", "zh"] as const) {
            const html = marked.parse(localizedTable(block, lang)) as string;
            const figure = identityDiagram(html, lang, base);
            contents[lang].push(figure);
            if (lang === "zh") {
              const previous = '<div class="edition-table" tabindex="0" role="region" aria-label="表格">\n' + html + "</div>";
              previewMarkupDeltaZh += figure.length - previous.length;
            }
          }
        } else {
          contents.en.push('<div class="edition-table" tabindex="0" role="region" aria-label="Table">\n' + marked.parse(localizedTable(block, "en")) + "</div>");
          contents.zh.push('<div class="edition-table" tabindex="0" role="region" aria-label="表格">\n' + marked.parse(localizedTable(block, "zh")) + "</div>");
        }
      } else {
        if (/!\[|<\/?[a-z]|^#{1,6} /iu.test(block)) throw new Error("011: unexpected markup in " + slug);
        const lang = proseIndex++ % 2 ? "zh" : "en";
        if (lang === "zh" && !/[\u3400-\u9fff]/u.test(block)) throw new Error("011: expected Chinese paragraph in " + slug);
        if (lang === "en" && /^[*_>\s]*[\u3400-\u9fff]/u.test(block)) throw new Error("011: expected English paragraph in " + slug);
        contents[lang].push(block);
      }
    }
    if (proseIndex === 0 || proseIndex % 2) throw new Error("011: unexpected paragraph count in " + slug);
    if (slug === "chapter-1") {
      // Website sequence: the original paragraph belongs between the illustration and the table.
      const original = "一個故事也許讓我們想試試一件產品。用過之後，我們也有了自己的故事可以說。";
      const closing = "有了這些可以分享的體驗，原先各自的感受才有機會變成共同的認同，也讓下一次創造有了起點。";
      const figureEnd = '</a></figure>';
      const figureIndex = contents.zh.findIndex((block) => block.startsWith('<div class="edition-story" data-story-lang="zh">'));
      const story = contents.zh[figureIndex];
      if (!story || !story.includes(figureEnd) || contents.zh[figureIndex + 1] !== original ||
          contents.zh.filter((block) => block === original).length !== 1) {
        throw new Error("011: unexpected Chapter 1 Chinese story paragraph placement");
      }
      const paragraph = (marked.parse(original) as string).trim();
      contents.zh[figureIndex] = story.replace(figureEnd, figureEnd + paragraph);
      contents.zh[figureIndex + 1] = closing;
      previewMarkupDeltaZh += paragraph.length + closing.length - original.length;

      const originalEn = "A story may draw us to a product. What we experience when we use it can give us a story of our own to tell.";
      const figureIndexEn = contents.en.findIndex((block) => block.startsWith('<div class="edition-story" data-story-lang="en">'));
      const storyEn = contents.en[figureIndexEn];
      if (!storyEn || !storyEn.includes(figureEnd) || contents.en[figureIndexEn + 1] !== originalEn ||
          contents.en.filter((block) => block === originalEn).length !== 1) {
        throw new Error("011: unexpected Chapter 1 English story paragraph placement");
      }
      const paragraphEn = (marked.parse(originalEn) as string).trim();
      contents.en[figureIndexEn] = storyEn.replace(figureEnd, figureEnd + paragraphEn);
      contents.en.splice(figureIndexEn + 1, 1);
    }
    return {
      slug, title, label: title,
      part: slug === "foreword" || slug === "opening" || slug === "prologue" ? "Front Matter｜書首" : slug === "closing" ? "Back Matter｜書末" : "Chapters｜章節",
      minutes: Math.max(1, Math.ceil((contents.zh.join("").length - previewMarkupDeltaZh) / 450)),
      hasBilingualContent: true,
      content: { introHtml: "", enHtml: marked.parse(contents.en.join("\n\n")) as string, zhHtml: marked.parse(contents.zh.join("\n\n")) as string },
    };
  });
}
