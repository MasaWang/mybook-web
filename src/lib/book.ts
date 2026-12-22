import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { marked } from "marked";
import { getSuperIpUnits } from "./super-ip";

const projectRoot = process.cwd();
const booksRoot = join(projectRoot, "src/books");
const contentRoot = join(projectRoot, "src/content-source");

export type ReadingMode = "en" | "zh" | "bilingual";

export type BookManifest = {
  slug: string;
  title: string;
  titleEn: string;
  subtitle: string;
  subtitleEn: string;
  coreQuestion: string;
  coreQuestionEn: string;
  author: string;
  description: string;
  descriptionEn: string;
  languageLabel: string;
  partCount: number;
  defaultReadingMode: ReadingMode;
  publication: { status: string; statusLabel: string; statusLabelEn: string; version: string; updated: string };
  source: { repository: string; ref: string; revision?: string; directory: string; format?: "edition-011" };
};

export type ReadingUnit = {
  slug: string;
  title: string;
  part: string;
  label: string;
  minutes: number;
  hasBilingualContent: boolean;
  content: { introHtml: string; enHtml: string; zhHtml: string };
};

export type SourceRevision = { book: string; repository: string; ref: string; revision: string };

export function splitBilingualLabel(value: string) {
  const [en, ...zh] = value.split("｜");
  if (zh.length) return { en: en.trim(), zh: zh.join("｜").trim() };
  if (value.trim() === "前言") return { en: "Front Matter", zh: "前言" };
  const part = value.match(/^(Part\s+[IVX]+)\s*·\s*(.+)$/u);
  if (part && /[\u3400-\u9fff]/u.test(part[2])) return { en: part[1], zh: `${part[1]} · ${part[2]}` };
  return /[\u3400-\u9fff]/u.test(value) ? { en: "", zh: value.trim() } : { en: value.trim(), zh: "" };
}

const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
const editorialEmoji = /\p{Extended_Pictographic}\uFE0F?/gu;

export function getBookManifests(): BookManifest[] {
  return readdirSync(booksRoot)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(booksRoot, name), "utf8")) as BookManifest)
    .sort((a, b) => Number(b.slug === "wisdom-sea") - Number(a.slug === "wisdom-sea") || a.title.localeCompare(b.title, "zh-Hant"));
}

export function getBookManifest(slug: string) {
  return getBookManifests().find((book) => book.slug === slug);
}

export function getSourceRevision(bookSlug: string): SourceRevision | undefined {
  const source = JSON.parse(readFileSync(join(contentRoot, "source.json"), "utf8")) as { books: SourceRevision[] };
  return source.books.find((book) => book.book === bookSlug);
}

function filesBelow(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(path) : path.endsWith(".md") ? [path] : [];
  });
}

function normalizePublicText(value: string) {
  return value
    .replace(/OceanAl/g, "OceanAI")
    .replace(/[A-Za-z0-9\u3400-\u9fff.–-]+(?:_[A-Za-z0-9\u3400-\u9fff.–-]+)+\.md/gu, (filename) =>
      filename.replace(/\.md$/i, "").replace(/_/g, " "),
    )
    .replace(/\.md\b/g, "Markdown");
}

function cleanTitle(value: string) {
  return normalizePublicText(value)
    .replace(/[*_`]/g, "")
    .replace(editorialEmoji, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function readingUnitTitle(markdown: string, fallback: string) {
  const headings = [...markdown.matchAll(/^#\s+(.+)$/gm)].map((match) => cleanTitle(match[1]));
  const primary = headings[0] || cleanTitle(fallback);
  if (primary.includes("｜")) return primary;
  const traditionalChinese = headings.slice(1).find((heading) => /[\u3400-\u9fff]/u.test(heading));
  return traditionalChinese ? `${primary}｜${traditionalChinese}` : primary;
}

function cleanMarkdownHeading(line: string) {
  const heading = line.match(/^(#{1,6}\s+)(.+)$/);
  return heading ? `${heading[1]}${cleanTitle(heading[2])}` : line;
}

function prepareMarkdown(markdown: string) {
  let prepared = markdown.replace(/^#\s+.+?\n+/, "");
  prepared = prepared.replace(
    /^---\s*\n(?=[\s\S]{0,900}?\b(?:title|author|version|language|description):)[\s\S]*?\n---\s*\n/,
    "",
  );
  prepared = normalizePublicText(prepared.replace(/\\([#*_`>\[\]-])/g, "$1")).replace(editorialEmoji, "");
  return prepared
    .split("\n")
    .filter((line) => !/^[📘📗]\s*《?.+\.md[》』]?\s*$/u.test(line.trim()))
    .map(cleanMarkdownHeading)
    .join("\n")
    .trim();
}

function promoteOpeningSectionHeadings(markdown: string) {
  return markdown.replace(
    /(^---\s*$\n+)(?!\s*#)([^\n]+)(?=\n{2,})/gmu,
    (_match, rule: string, heading: string) => `${rule}## ${heading.trim()}`,
  );
}

function headingWithSectionNumber(english: string, chinese: string) {
  const number = english.match(/^(\d+(?:\.\d+)+)\b/)?.[1];
  if (!number || chinese.startsWith(`${number} `) || chinese.startsWith(`${number}｜`)) return chinese;
  return `${number} ${chinese}`;
}

function markPreface(html: string) {
  const heading = html.search(/<h[1-6]\b/);
  if (heading <= 0) return html;
  return html.slice(0, heading).replace(/<p>/, '<p class="chapter-preface">') + html.slice(heading);
}

function stripEditorialScaffold(markdown: string) {
  if (!/^#{2,3}\s+英文版\s*$/m.test(markdown)) return markdown;
  const start = markdown.search(/^##\s+(?:(?:Chapter )?Opening｜|\d+\.\d+\s)|^###\s+英文版\s*$/m);
  const sliced = start >= 0 ? markdown.slice(start) : markdown;
  return sliced
    .split("\n")
    .filter((line) => line.trim() !== "---" && !/^>\s/.test(line))
    .join("\n");
}

function splitLanguages(markdown: string) {
  const sections: Record<"intro" | "en" | "zh", string[]> = { intro: [], en: [], zh: [] };
  let current: keyof typeof sections = "intro";
  const hasExplicitLanguageMarkers = /^#{2,3}\s+(?:\*\*)?(?:EN|ZH|英文版|繁體中文版|English Version|Chinese Version|English Source(?:｜American English)?|Traditional Chinese(?:｜繁體中文(?:等值稿)?)?)(?:\*\*)?\s*$/imu.test(markdown);

  for (const line of markdown.split("\n")) {
    const marker = line.match(/^#{2,3}\s+(?:\*\*)?(EN|ZH|英文版|繁體中文版|English Version|Chinese Version|English Source(?:｜American English)?|Traditional Chinese(?:｜繁體中文(?:等值稿)?)?)(?:\*\*)?\s*$/i)?.[1]?.toLowerCase();
    if (marker === "en" || marker === "英文版" || marker === "english version" || marker?.startsWith("english source")) {
      current = "en";
      continue;
    }
    if (marker === "zh" || marker === "繁體中文版" || marker === "chinese version" || marker?.startsWith("traditional chinese")) {
      current = "zh";
      continue;
    }
    if (current === "en" && /^#\s+[^\n]*[\u3400-\u9fff][^\n]*$/u.test(line)) {
      current = "zh";
      continue;
    }
    const bilingualHeading = line.match(/^(#{1,6}\s+)([^｜]+)｜(.+)$/u);
    if (bilingualHeading) {
      const marks = bilingualHeading[1];
      const english = bilingualHeading[2].trim();
      const chinese = headingWithSectionNumber(english, bilingualHeading[3].trim());
      if (hasExplicitLanguageMarkers) {
        sections.en.push(`${marks}${english}`);
        sections.zh.push(`${marks}${chinese}`);
      } else if (current === "zh") {
        sections.zh.push(`${marks}${chinese}`);
      } else if (current === "en") {
        sections.en.push(`${marks}${english}`);
      } else {
        sections.en.push(`${marks}${english}`);
        current = "en";
      }
      continue;
    }
    sections[current].push(line);
  }

  return {
    introHtml: marked.parse(sections.intro.join("\n").trim()) as string,
    enHtml: markPreface(marked.parse(sections.en.join("\n").trim()) as string),
    zhHtml: markPreface(marked.parse(sections.zh.join("\n").trim()) as string),
    hasBilingualContent: sections.en.some((line) => line.trim()) && sections.zh.some((line) => line.trim()),
  };
}

function chapterNumberFromHeading(line: string) {
  return Number(line.match(/^##\s+(?:\*\*)?(?:[^\p{L}\p{N}#*]+\s*)?Chapter\s+(\d+)\s*[·｜|]/iu)?.[1] ?? 0);
}

function splitCombinedPart(markdown: string) {
  const lines = markdown.split("\n");
  const starts = lines.flatMap((line, index) => {
    const chapter = chapterNumberFromHeading(line);
    return chapter ? [{ chapter, index }] : [];
  });
  const lastStart = new Map<number, number>();
  for (const start of starts) lastStart.set(start.chapter, start.index);
  const selected = [...lastStart].map(([chapter, index]) => ({ chapter, index })).sort((a, b) => a.index - b.index);
  return selected.map((start, index) => ({
    chapter: start.chapter,
    markdown: lines.slice(
      start.index,
      lines.findIndex((line, lineIndex) => lineIndex > start.index && /^##\s/.test(line)) > start.index
        ? lines.findIndex((line, lineIndex) => lineIndex > start.index && /^##\s/.test(line))
        : selected[index + 1]?.index ?? lines.length,
    ).join("\n"),
  }));
}

function separateOpeningLanguages(markdown: string) {
  const splitAt = markdown.search(/^#\s+開篇\s*$/m);
  if (splitAt < 0) return markdown;
  const english = markdown.slice(0, splitAt).replace(/^>.*\n?/gm, "").replace(/^---\s*\n?/gm, "").trim();
  const chinese = markdown
    .slice(splitAt)
    .replace(/^(#{1,6}\s+)[^｜\n]+｜(.+)$/gm, "$1$2")
    .split("\n")
    .reduce<{ lines: string[]; previous: string }>((state, line) => {
      const heading = line.match(/^#{1,6}\s+(.+)$/)?.[1]?.replace(/^[IVX]+\.\s+/, "");
      if (heading) {
        if (heading === state.previous) return state;
        state.previous = heading;
      } else if (line.trim()) state.previous = "";
      state.lines.push(line);
      return state;
    }, { lines: [], previous: "" })
    .lines.join("\n")
    .trim();
  return `### 英文版\n\n${english}\n\n### 繁體中文版\n\n${chinese}\n`;
}

function makeUnit(markdown: string, fallback: string, slug: string, part: string, label: string): ReadingUnit {
  const preparedMarkdown = prepareMarkdown(markdown);
  const displayMarkdown = slug === "opening"
    ? separateOpeningLanguages(promoteOpeningSectionHeadings(preparedMarkdown))
    : stripEditorialScaffold(preparedMarkdown);
  const languages = splitLanguages(displayMarkdown);
  const words = displayMarkdown.replace(/[#>*_`\[\]()|-]/g, "").length;
  return {
    slug,
    title: readingUnitTitle(markdown.replace(/^##/, "#"), fallback),
    part,
    label: cleanTitle(label),
    minutes: Math.max(1, Math.ceil(words / 450)),
    hasBilingualContent: languages.hasBilingualContent,
    content: { introHtml: languages.introHtml, enHtml: languages.enHtml, zhHtml: languages.zhHtml },
  };
}

function makeSlug(sourceRoot: string, path: string) {
  const rel = relative(sourceRoot, path);
  if (basename(path) === "01_Opening_開篇.md") return "opening";
  if (basename(path) === "02_Preface_前言.md") return "preface";
  const flatPart = !rel.includes("/") ? rel.match(/^Part_([IVX]+)_/) : null;
  if (flatPart) return `part-${roman[flatPart[1]]}`;
  const part = rel.match(/Part_([IVX]+)/)?.[1];
  const chapter = basename(path).match(/^(\d+)/)?.[1];
  return chapter === "00" ? `part-${roman[part ?? ""]}` : `chapter-${Number(chapter)}`;
}

function partLabel(sourceRoot: string, path: string) {
  if (["01_Opening_開篇.md", "02_Preface_前言.md"].includes(basename(path))) return "Front Matter｜書首";
  const sourceName = basename(dirname(path)) === basename(sourceRoot) ? basename(path) : basename(dirname(path));
  const match = sourceName.match(/^Part_([IVX]+)_(.+?)(?:\.md)?$/);
  return match ? `Part ${match[1]} · ${cleanTitle(match[2].replace(/_/g, " "))}` : "附錄";
}


function indexedBookUnits(sourceRoot: string): ReadingUnit[] | undefined {
  const indexes = readdirSync(sourceRoot).filter((name) => /^README_全書後審候選_.+\.md$/u.test(name));
  if (!indexes.length) return undefined;
  if (indexes.length !== 1) throw new Error("Expected exactly one manuscript index");
  const index = readFileSync(join(sourceRoot, indexes[0]), "utf8");
  const partCodes = ["I", "II", "III", "IV", "V", "VI"];
  let group = -1;
  let part = "";
  const units: ReadingUnit[] = [];
  for (const line of index.split(/\r?\n/u)) {
    const heading = line.match(/^## ([^｜]+)｜(.+)$/u);
    if (heading) {
      group++;
      const code = partCodes[group - 1];
      if (group > 0 && !code) throw new Error("Unexpected additional manuscript part");
      part = code ? "Part " + code + " · " + heading[1] + "｜" + heading[2] : "Front Matter｜書首";
      continue;
    }
    const entry = line.match(/^-\s+(?:(\d+)\.\s+)?\[[^\]]+\]\(\.\/([^)\s]+\.md)\)$/u);
    if (!entry) continue;
    const filename = decodeURIComponent(entry[2]);
    if (filename !== basename(filename) || /[/\\]/u.test(filename)) throw new Error("Invalid manuscript path");
    const chapter = Number(entry[1]);
    const slug = group === 0 && filename === "00_Prologue_序言.md" ? "prologue"
      : group === 0 && /^00_Opening_/u.test(filename) ? "opening"
      : group === 0 && /^01_Preface_/u.test(filename) ? "preface"
      : chapter >= 1 && chapter <= 24 && group === Math.ceil(chapter / 4)
        && filename.startsWith("CH" + entry[1] + "_") ? "chapter-" + chapter : "";
    if (!slug) throw new Error("Unexpected manuscript index entry: " + filename);
    units.push(indexedBookUnit(readFileSync(join(sourceRoot, filename), "utf8"), slug, part));
  }
  const expected = ["prologue", "opening", "preface", ...Array.from({ length: 24 }, (_, i) => "chapter-" + (i + 1))];
  if (units.map(({ slug }) => slug).join(",") !== expected.join(",")) throw new Error("Manuscript index must select the front matter and all 24 chapters in order");
  return units;
}


type NoteLanguage = "en" | "zh";
type ChapterNote = Record<NoteLanguage, string>;

function readChapterNotes(markdown: string, slug: string) {
  const source = markdown.replace(/\r\n/g, "\n");
  const start = source.search(/^\[\^\d+-\d+\]:/m);
  const notes = new Map<string, ChapterNote>();
  if (start < 0) return { body: source, notes };
  for (const block of source.slice(start).trimEnd().split(/\n{2,}(?=\[\^\d+-\d+\]:)/)) {
    const definition = block.match(/^\[\^(\d+-\d+)\]:[ \t]+([^\n]+)\n(?:[ \t]*\n)* {4}([^\n]+)$/u);
    if (!definition || notes.has(definition[1])) throw new Error(slug + ": bad or duplicate bilingual note");
    notes.set(definition[1], { en: definition[2], zh: definition[3] });
  }
  return { body: source.slice(0, start), notes };
}

function renderAnnotatedChapter(sections: string[], language: NoteLanguage, notes: Map<string, ChapterNote>, slug: string) {
  const ids = [...notes.keys()];
  const counts = new Map<string, number>();
  const source = sections.map(cleanMarkdownHeading).join("\n\n").replace(/\[\^(\d+-\d+)\]/g, (_, id: string) => {
    const number = ids.indexOf(id) + 1;
    if (!number) throw new Error(slug + ": unknown note " + id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
    const label = (language === "en" ? "Note " : "注釋 ") + number;
    return '<sup class="chapter-note-ref"><a role="doc-noteref" id="note-ref-' + id + '-' + language + '" href="#note-' + id + '-' + language + '" aria-label="' + label + '">' + number + '</a></sup>';
  });
  if (ids.some((id) => counts.get(id) !== 1)) throw new Error(slug + ": each note must be referenced once per language");
  const html = markPreface(marked.parse(source) as string).replace(/<h2>(\d+)\.(\d+)(?=\s)/g, (_match, chapter: string, section: string) =>
    '<span id="section-' + chapter + '-' + section + '-' + language + '" class="note-section-anchor" aria-hidden="true"></span><h2>' + chapter + '.' + section);
  if (!ids.length) return html;
  const entries = ids.map((id) => {
    const note = notes.get(id)![language]
      .replace(/\(\.\/Bibliography_[^\s)]+\.md#([\w-]+)\)/g, (_match, key: string) =>
        '(../../bibliography/?lang=' + language + '#bibliography-' + key + '-' + language + ')')
      .replace(/\(\.\/CH(\d+)_([^\s)]+)\.md#(\d+)-[^\s)]+\)/g, (_all, chapter: string, _file: string, numeric: string) => {
        const n = String(Number(chapter));
        const section = numeric.startsWith(n) ? numeric.slice(n.length) : "";
        if (!section) throw new Error(slug + ": unrecognized cross-reference " + numeric);
        return '(../chapter-' + n + '/?lang=' + language + '#section-' + n + '-' + section + '-' + language + ')';
      });
    const label = language === "en" ? "Back to the text" : "返回正文";
    return '<li id="note-' + id + '-' + language + '">' + marked.parseInline(note) + ' <a role="doc-backlink" class="chapter-note-back" href="#note-ref-' + id + '-' + language + '" aria-label="' + label + '">' + (language === 'en' ? 'Back' : '返回') + '</a></li>';
  });
  const heading = language === "en" ? "Notes" : "注釋";
  return html + '<div class="chapter-notes footnotes" role="region" aria-label="' + heading + '"><h2>' + heading + '</h2><ol>' + entries.join("") + '</ol></div>';
}

export function getBookBibliography(bookSlug: string): { enHtml: string; zhHtml: string } | undefined {
  const root = join(contentRoot, bookSlug);
  const filename = readdirSync(root).find((name) => name === "Bibliography_參考文獻.md");
  if (!filename) return undefined;
  const entries = readFileSync(join(root, filename), "utf8").replace(/\r\n/g, "\n").split(/^### /m).slice(1);
  if (!entries.length) throw new Error(bookSlug + ": empty bibliography");
  const keys = new Set<string>();
  const result: Record<NoteLanguage, string[]> = { en: [], zh: [] };
  for (const entry of entries) {
    const blocks = entry.trim().split(/\n{2,}/);
    const key = blocks[0]?.toLowerCase().replace(/ +/g, "-");
    if (blocks.length !== 3 || !key || !/^[a-z0-9-]+$/.test(key) || keys.has(key)) throw new Error(bookSlug + ": bad bibliography entry");
    keys.add(key);
    for (const [language, index] of [["en", 1], ["zh", 2]] as const) {
      result[language].push('<li id="bibliography-' + key + '-' + language + '">' + marked.parseInline(blocks[index]) + '</li>');
    }
  }
  return { enHtml: '<ol>' + result.en.join("") + '</ol>', zhHtml: '<ol>' + result.zh.join("") + '</ol>' };
}

function indexedBookUnit(markdown: string, slug: string, part: string): ReadingUnit {
  const { body, notes } = readChapterNotes(markdown, slug);
  const blocks = body.trim().split(/\r?\n[ \t]*\r?\n/u).map((x) => x.trim()).filter((x) =>
    x && !/^(?:> \*\*(?:Status｜狀態|Source｜來源)：\*\*|\*Bilingual manuscript candidate\b|\*\*Part [IVX]+[ :—]|Independent candidate based on the author-approved manuscript\b|依作者已批准內容的正文 v0\.3 整理，為獨立候選。)/u.test(x)
  );
  const titleRegex = /^(?:# (.+)|\*\*(Chapter \d+:[^\n]+)\*\*)$/u;
  const title1 = blocks[0]?.match(titleRegex);
  if (!title1) throw new Error(slug + ": missing manuscript title");
  blocks.shift();
  const secondary = blocks[0]?.match(/^# (第.+章[｜：].+|前言)$/u)?.[1];
  if (secondary) blocks.shift();
  const titleZhStart = blocks.findIndex((x) => /^# (?:第.+章[｜：].+|前言)$/u.test(x));
  const en: string[] = [], zh: string[] = [];
  if (titleZhStart >= 0) {
    en.push(...blocks.slice(0, titleZhStart));
    zh.push(...blocks.slice(titleZhStart + 1));
  } else {
    let language: "en" | "zh" | undefined;
    let paired = 0;
    for (const block of blocks) {
      const section = block.match(/^(##+ )([^｜\n]+)｜([^\n]+)$/u);
      if (section) {
        if (paired % 2) throw new Error(slug + ": unpaired bilingual paragraph");
        paired = 0;
        language = undefined;
        en.push(section[1] + section[2]);
        zh.push(section[1] + headingWithSectionNumber(section[2], section[3]));
      } else if (block === "### English" || block === "### 繁體中文") {
        language = block === "### English" ? "en" : "zh";
      } else {
        (language === "en" ? en : language === "zh" ? zh : paired++ % 2 ? zh : en).push(block);
      }
    }
    if (paired % 2) throw new Error(slug + ": unpaired bilingual paragraph");
  }
  const number = Number(slug.match(/^chapter-(\d+)$/u)?.[1]);
  const expected = slug === "prologue" ? 0 : slug === "opening" ? 3 : 5;
  const validSections = (parts: string[]) => {
    if (!number) return parts.filter((x) => /^## /u.test(x)).length === expected;
    const actual = parts.flatMap((x) => x.match(/^## (\d+\.\d+)(?:\s|｜)/u)?.[1] ?? []);
    return actual.join(",") === Array.from({ length: 5 }, (_, i) => number + "." + (i + 1)).join(",");
  };
  if (!validSections(en) || !validSections(zh)) throw new Error(slug + ": missing or misplaced bilingual sections");
  const firstTitle = title1[1] ?? title1[2];
  const chineseTitle = secondary ?? (titleZhStart >= 0 ? blocks[titleZhStart].slice(2) : "");
  const title = cleanTitle(firstTitle.includes("｜") ? firstTitle : firstTitle + "｜" + chineseTitle.replace(/^(第[^｜：]+章)｜/u, "$1："));
  const render = (sections: string[], language: NoteLanguage) => renderAnnotatedChapter(sections, language, notes, slug);
  return {
    slug, title, part, label: title,
    minutes: Math.max(1, Math.ceil(body.trimEnd().length / 450)),
    hasBilingualContent: true,
    content: { introHtml: "", enHtml: render(en, "en"), zhHtml: render(zh, "zh") },
  };
}

export function getBookUnits(bookSlug: string): ReadingUnit[] {
  const sourceRoot = join(contentRoot, bookSlug);
  if (getBookManifest(bookSlug)?.source.format === "edition-011") {
    return getSuperIpUnits(sourceRoot, bookSlug, import.meta.env.BASE_URL.replace(/\/$/, ""));
  }
  const indexed = indexedBookUnits(sourceRoot);
  if (indexed) return indexed;
  const candidates = filesBelow(sourceRoot)
    .filter((path) => {
      const rel = relative(sourceRoot, path);
      if (/^(?:cursor文檔|舊稿材料)[\\/]/.test(rel)) return false;
      if (/^Part_0[\\/]/.test(rel) && basename(path) !== "01_Opening_開篇.md") return false;
      if (/00_章首\.md$/.test(rel)) return false;
      if (!/(?:^|\/)(?:\d{2}_.+|Part_[IVX]+_.+)\.md$/.test(rel)) return false;
      return !/[\\/]完整版\.md$/.test(path) && !/[\\/]README\.md$/.test(path) && !/[\\/](?:00_)?Contents_目錄\.md$/.test(path);
    })
    .flatMap((sourcePath) => {
      const markdown = readFileSync(sourcePath, "utf8");
      const fallback = basename(sourcePath, ".md").replace(/^\d+_/, "").replace(/_/g, " ");
      if (/^Part_[VIX]+_.+\.md$/.test(basename(sourcePath))) {
        return splitCombinedPart(markdown).map(({ chapter, markdown: chapterMarkdown }) =>
          makeUnit(
            chapterMarkdown.replace(/^##/, "#"),
            `Chapter ${chapter}`,
            `chapter-${chapter}`,
            chapter <= 24 ? "Part V · 未來與延續篇" : "Part VI · 哲學核心模組",
            `Chapter ${chapter}`,
          ),
        );
      }
      return [makeUnit(
        markdown,
        fallback,
        makeSlug(sourceRoot, sourcePath),
        partLabel(sourceRoot, sourcePath),
        basename(sourcePath, ".md").replace(/^\d+_/, ""),
      )];
    });
  const unique = new Map<string, ReadingUnit>();
  for (const unit of candidates) {
    const existing = unique.get(unit.slug);
    if (!existing || unit.minutes > existing.minutes) unique.set(unit.slug, unit);
  }
  return [...unique.values()].sort((a, b) => {
      const partStarts: Record<number, number> = { 1: 0.5, 2: 5.5, 3: 10.5, 4: 15.5, 5: 20.5, 6: 24.5 };
      const number = (unit: ReadingUnit) => unit.slug === "opening" ? -1 : unit.slug === "preface" ? 0 : unit.slug.startsWith("part-") ? partStarts[Number(unit.slug.slice(5))] ?? 99 : Number(unit.slug.slice(8));
      return number(a) - number(b);
  });
}

export type ContentsChapter = {
  number: string;
  zhNumber: string;
  en: string;
  zh: string;
  slug?: string;
};

export type ContentsPart = {
  code: string;
  en: string;
  zhCode: string;
  zh: string;
  chapters: ContentsChapter[];
};

function splitBilingualName(value: string) {
  const [head, ...rest] = value.split(/[—–－-]+/u).map((part) => part.trim()).filter(Boolean);
  return { head: head ?? value.trim(), rest: rest.join("—") };
}

export function getBookContents(bookSlug: string): ContentsPart[] | undefined {
  const sourceRoot = join(contentRoot, bookSlug);
  const contentsPath = filesBelow(sourceRoot).find((path) => /Contents_目錄\.md$/u.test(basename(path)));
  if (!contentsPath) return undefined;
  const parts: ContentsPart[] = [];
  let current: ContentsPart | undefined;
  for (const line of readFileSync(contentsPath, "utf8").split("\n")) {
    const part = line.match(/^##\s+Part\s+([IVX]+)\s+[—–-]\s+(.+?)｜\s*(.+?)\s*$/u);
    if (part) {
      const zh = splitBilingualName(part[3]);
      current = { code: `Part ${part[1]}`, en: part[2].trim(), zhCode: zh.head, zh: zh.rest, chapters: [] };
      parts.push(current);
      continue;
    }
    const chapter = line.match(/^###\s+Chapter\s+(\d+)\s+[—–-]\s+(.+?)｜\s*(.+?)\s*$/u);
    if (!chapter || !current) continue;
    const zh = splitBilingualName(chapter[3]);
    current.chapters.push({
      number: chapter[1].padStart(2, "0"),
      zhNumber: /^第.+章$/u.test(zh.head) ? zh.head : `第${chapter[1]}章`,
      en: chapter[2].trim(),
      zh: zh.rest || chapter[3].trim(),
      slug: undefined,
    });
  }
  if (!parts.length) return undefined;
  const readable = new Map(
    getBookUnits(bookSlug).flatMap((unit) => {
      const number = unit.slug.match(/^chapter-(\d+)$/u)?.[1];
      return number ? [[number.padStart(2, "0"), unit.slug] as const] : [];
    }),
  );
  for (const part of parts) {
    for (const chapter of part.chapters) chapter.slug = readable.get(chapter.number);
  }
  return parts;
}
