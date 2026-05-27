// scrape_skool_v2.js — extracts videoLink from __NEXT_DATA__ per lesson, captures full content
const { chromium } = require("playwright");
const fs = require("fs");

const args = process.argv.slice(2);
const get = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };

const SKOOL_URL = get("--url") || process.env.SKOOL_URL;
const EMAIL = get("--email") || process.env.SKOOL_EMAIL;
const PASSWORD = get("--password") || process.env.SKOOL_PASSWORD;
const OUT = get("--out") || "raw_content.json";

const urlMatch = SKOOL_URL.match(/skool\.com\/([^\/]+)\/classroom\/([^?]+)/);
const GROUP_SLUG = urlMatch?.[1];
const COURSE_NAME = urlMatch?.[2];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function cleanTitle(t) { return (t || "Untitled").replace(/^[\p{Emoji}‍\s]+/u, "").trim(); }

async function login(page) {
  console.log("→ Logging in...");
  await page.goto("https://www.skool.com/login", { waitUntil: "domcontentloaded", timeout: 60000 });
  await sleep(2000);
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/skool\.com\/(?!login)/, { timeout: 30000 });
  console.log("✓ Logged in");
  await sleep(1500);
}

// Walk the course tree from __NEXT_DATA__, build a map of lessonId -> {title, videoLink}
function buildLessonMetaMap(courseNode, map = {}) {
  const meta = courseNode.course?.metadata || {};
  const id = courseNode.course?.id;
  if (id) {
    map[id] = {
      title: cleanTitle(meta.title || ""),
      videoLink: meta.videoLink || null,
      videoThumbnail: meta.videoThumbnail || null,
      description: meta.desc || "",
    };
  }
  for (const child of courseNode.children || []) {
    buildLessonMetaMap(child, map);
  }
  return map;
}

async function getCourseStructure(page) {
  console.log("→ Loading course structure...");
  await page.goto(SKOOL_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
  await sleep(2000);
  const nextData = await page.evaluate(() => {
    const el = document.getElementById("__NEXT_DATA__");
    return el ? JSON.parse(el.textContent) : null;
  });
  if (!nextData?.props?.pageProps?.course) throw new Error("Could not read course structure");
  const courseNode = nextData.props.pageProps.course;
  const communityName = nextData.props.pageProps.settings?.pageTitle?.split("·")?.pop()?.trim() || "Claude Club";
  const lessonMeta = buildLessonMetaMap(courseNode);
  return { courseNode, communityName, lessonMeta };
}

async function scrapeLesson(page, lessonId, metaFromTree, index, total) {
  const url = `https://www.skool.com/${GROUP_SLUG}/classroom/${COURSE_NAME}?md=${lessonId}`;
  const fallbackTitle = metaFromTree?.title || "Untitled";
  console.log(`    [${index}/${total}] ${fallbackTitle}`);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await sleep(1800);

      // Title from <title> tag
      const rawTitle = await page.title();
      const title = cleanTitle(rawTitle.split(" - ")[0]) || fallbackTitle;

      // Body — full HTML from tiptap editor
      const bodyHtml = await page.$eval(".tiptap.ProseMirror", (el) => el.innerHTML).catch(() => "");

      // Video URL: prefer the one from __NEXT_DATA__ lesson metadata (most reliable)
      // as a fallback try to extract from page content
      let videoUrl = metaFromTree?.videoLink || null;

      // If not in metadata, try to extract from page content
      if (!videoUrl) {
        const pageContent = await page.content();
        const patterns = [
          /https?:\/\/(?:www\.)?youtube\.com\/(?:embed\/|watch\?v=)([\w-]+)/,
          /https?:\/\/youtu\.be\/([\w-]+)/,
          /https?:\/\/(?:player\.)?vimeo\.com\/(?:video\/)?([\d]+)/,
          /https?:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([\w]+)/,
          /https?:\/\/(?:[\w]+\.)?wistia\.com\/medias\/([\w]+)/,
        ];
        for (const pat of patterns) {
          const m = pageContent.match(pat);
          if (m) { videoUrl = m[0]; break; }
        }
      }

      // Detect platform
      let videoPlatform = null;
      if (videoUrl) {
        if (/youtube\.com|youtu\.be/.test(videoUrl)) videoPlatform = "youtube";
        else if (/vimeo\.com/.test(videoUrl)) videoPlatform = "vimeo";
        else if (/loom\.com/.test(videoUrl)) videoPlatform = "loom";
        else if (/wistia\.com|wi\.st/.test(videoUrl)) videoPlatform = "wistia";
        else videoPlatform = "other";
      }

      // For Wistia: extract the embed URL properly
      if (videoPlatform === "wistia" && videoUrl) {
        const wistiaId = videoUrl.match(/medias\/([\w]+)/)?.[1];
        if (wistiaId) videoUrl = `https://fast.wistia.com/embed/iframe/${wistiaId}`;
      }

      // Transcript: try Wistia, Loom
      const loom = await page.$$eval(".transcription-word", (els) => els.map((e) => e.textContent).join(" ")).catch(() => "");
      const wistia = await page.$$eval(".wistia_transcript_content p", (els) => els.map((e) => e.textContent).join("\n")).catch(() => "");
      const transcript = loom.length > 20 ? loom : wistia.length > 20 ? wistia : null;

      // Attachments
      const attachments = await page.$$eval(
        "a[href$='.pdf'], a[href*='download'], [class*='attachment'] a",
        (links) => links.map((a) => ({ name: a.textContent.trim() || a.href.split("/").pop(), url: a.href }))
      ).catch(() => []);

      return {
        title,
        body_html: bodyHtml,
        video_url: videoUrl,
        video_platform: videoPlatform,
        video_thumbnail: metaFromTree?.videoThumbnail || null,
        transcript,
        attachments,
        source_url: url,
      };
    } catch (err) {
      if (attempt === 3) {
        console.warn(`    ⚠ Failed: ${err.message}`);
        return { title: fallbackTitle, error: err.message, body_html: "", video_url: metaFromTree?.videoLink || null, transcript: null, attachments: [], source_url: url };
      }
      await sleep(5000);
    }
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true, args: ["--ignore-certificate-errors"] });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();

  try {
    await login(page);
    const { courseNode, communityName, lessonMeta } = await getCourseStructure(page);
    const courseMeta = courseNode.course?.metadata || {};
    console.log(`\n→ Course: ${courseMeta.title}`);
    console.log(`  Lesson metadata map: ${Object.keys(lessonMeta).length} entries`);

    // Print a few videoLinks to verify
    let shown = 0;
    for (const [id, m] of Object.entries(lessonMeta)) {
      if (m.videoLink) { console.log(`    ${m.title}: ${m.videoLink}`); shown++; if (shown >= 5) break; }
    }

    const rootChildren = courseNode.children || [];
    const modules = [];
    const introNodes = [];

    for (const child of rootChildren) {
      const childId = child.course?.id;
      const grandchildren = child.children || [];
      if (grandchildren.length === 0) {
        introNodes.push({ id: childId, meta: lessonMeta[childId] || {} });
      } else {
        const childMeta = lessonMeta[childId] || {};
        modules.push({
          title: cleanTitle(childMeta.title || child.course?.metadata?.title || ""),
          description: childMeta.description || "",
          lessonNodes: grandchildren.map((gc) => ({ id: gc.course?.id, meta: lessonMeta[gc.course?.id] || {} })),
        });
      }
    }

    const totalLessons = introNodes.length + modules.reduce((s, m) => s + m.lessonNodes.length, 0);
    let counter = 0;

    // Scrape intro
    const introLessons = [];
    for (const node of introNodes) {
      counter++;
      introLessons.push(await scrapeLesson(page, node.id, node.meta, counter, totalLessons));
      await sleep(1000);
    }
    if (introLessons.length > 0) modules.unshift({ title: "Introduction", description: "", lessons: introLessons });

    // Scrape modules
    for (const mod of modules) {
      if (mod.lessons) continue;
      const lessons = [];
      console.log(`\n  Module: ${mod.title}`);
      for (const node of mod.lessonNodes) {
        counter++;
        lessons.push(await scrapeLesson(page, node.id, node.meta, counter, totalLessons));
        await sleep(1000);
      }
      mod.lessons = lessons;
      delete mod.lessonNodes;
    }

    const output = {
      community: communityName,
      course_title: courseMeta.title,
      source_url: SKOOL_URL,
      scraped_at: new Date().toISOString(),
      modules,
      community_posts: [],
    };

    fs.writeFileSync(OUT, JSON.stringify(output, null, 2), "utf8");
    console.log(`\n✅ Done — ${modules.length} modules, ${modules.reduce((s, m) => s + (m.lessons?.length || 0), 0)} lessons`);
    console.log(`   Output: ${OUT}`);
  } catch (err) {
    console.error(`\n❌ ${err.message}`);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main();
