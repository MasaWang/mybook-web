import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const caseCards = JSON.parse(readFileSync(new URL("../src/lib/super-ip-case-cards.json", import.meta.url), "utf8"));
const previewWidths = [480, 768, 1280];
const webpOptions = { quality: 84, effort: 5, smartSubsample: true };

async function makePreviews(asset, filename, published) {
  const { width, height } = await sharp(asset).metadata();
  if (!width || !height) throw new Error("Could not read original dimensions: " + filename);
  const prefix = filename.slice(0, filename.lastIndexOf("."));
  const widths = [...new Set(previewWidths.map((size) => Math.min(size, width)))];
  const variants = [];
  for (const w of widths) {
    const file = prefix + "-" + w + ".webp";
    await sharp(asset).resize({ width: w }).webp(webpOptions).toFile(fileURLToPath(new URL(file, published)));
    variants.push({ file, width: w });
  }
  const crop = caseCards[filename]?.crop;
  const mobile = crop ? { file: prefix + "-art.webp", width: crop.width, height: crop.height } : undefined;
  if (crop && mobile) {
    await sharp(asset).extract(crop).webp(webpOptions).toFile(fileURLToPath(new URL(mobile.file, published)));
  }
  return { width, height, variants, mobile };
}

const booksDirectory = new URL("../src/books/", import.meta.url);
const contentDirectory = new URL("../src/content-source/", import.meta.url);
const stamp = new URL("../src/content-source/source.json", import.meta.url);
const manifests = readdirSync(booksDirectory)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(readFileSync(new URL(name, booksDirectory), "utf8")));
const revisions = [];
const publicMedia = new URL("../public/manuscript-media/", import.meta.url);
rmSync(publicMedia, { recursive: true, force: true });

rmSync(contentDirectory, { recursive: true, force: true });

for (const manifest of manifests) {
  const temporary = mkdtempSync(join(tmpdir(), `oceanai-${manifest.slug}-`));
  const repository = process.env.MYBOOK_REPOSITORY ?? manifest.source.repository;
  const ref = process.env.MYBOOK_REF ?? manifest.source.ref;

  try {
    const revisionToFetch = manifest.source.revision ?? ref;
    execFileSync("git", ["-C", temporary, "init", "--quiet"], { stdio: "inherit" });
    execFileSync("git", ["-C", temporary, "fetch", "--quiet", "--depth", "1", "--", repository, revisionToFetch], { stdio: "inherit" });
    execFileSync("git", ["-C", temporary, "checkout", "--quiet", "--detach", "FETCH_HEAD"], { stdio: "inherit" });
    const source = join(temporary, manifest.source.directory);
    if (!existsSync(source)) throw new Error(`${manifest.slug} 找不到來源目錄：${manifest.source.directory}`);
    if (manifest.source.format === "edition-011") {
      const name = "OceanAI-011-web.md";
      const sourceText = readFileSync(join(source, name), "utf8");
      const files = [...sourceText.matchAll(/!\[[^\]\n]*\]\(media\/([A-Za-z0-9_-]+\.(?:png|jpe?g|webp))\)/giu)]
        .map((match) => match[1]);
      if (files.length !== 20 || new Set(files).size !== 20 || !files.some((file) => file.endsWith("oceanai-creative-dna-white.png"))) throw new Error(`${manifest.slug}: expected 20 distinct image references including Creative DNA`);
      const generated = new URL(`${manifest.slug}/`, contentDirectory);
      const published = new URL(`${manifest.slug}/`, publicMedia);
      const images = {};
      for (const filename of files) {
        const asset = join(source, "media", filename);
        cpSync(asset, new URL(`media/${filename}`, generated));
        cpSync(asset, new URL(filename, published));
        images[filename] = await makePreviews(asset, filename, published);
      }
      cpSync(join(source, name), new URL(name, generated));
      writeFileSync(new URL("media.json", generated), JSON.stringify(images));
    } else {
      cpSync(source, new URL(`${manifest.slug}/`, contentDirectory), { recursive: true });
    }

    const revision = execFileSync("git", ["-C", temporary, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (manifest.source.revision && revision !== manifest.source.revision) {
      throw new Error(`${manifest.slug} 來源 revision 不符：預期 ${manifest.source.revision}，實際 ${revision}`);
    }
    revisions.push({ book: manifest.slug, repository, ref, revision });
    process.stdout.write(`Synced ${manifest.title} at ${revision.slice(0, 12)}\n`);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

writeFileSync(stamp, `${JSON.stringify({ books: revisions }, null, 2)}\n`);
