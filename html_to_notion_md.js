// html_to_notion_md.js — converts raw_content.json to Notion Markdown pages
// Outputs: notion_pages.json with { page_id, title, content } per day

const fs = require("fs");

const data = JSON.parse(fs.readFileSync("raw_content.json", "utf8"));

// Mapping: module index -> existing Notion page ID (from parent page fetch)
const PAGE_IDS = [
  "36d9a0538043816f9866d5c758ee283b", // Introduction
  "36d9a053804381c4ad04f0747181c24c", // Day 01
  "36d9a0538043818bbd78c8bd7e56cad9", // Day 02
  "36d9a05380438147b355cf78d0a25979", // Day 03
  "36d9a0538043814a932dd4c6d210292b", // Day 04
  "36d9a053804381e2b467c4e87f7299f6", // Day 05
  "36d9a0538043816abfbaf6688228afa5", // Day 06
  "36d9a05380438135ba51c0727fe4f2d7", // Day 07
  "36d9a053804381bf8116f705edb8babc", // Day 08
  "36d9a0538043816daa6edc1f6dab81fb", // Day 09
  "36d9a053804381b0ae5ecfe7866de17b", // Day 10
  "36d9a05380438136ab17c9249608422d", // Day 11
  "36d9a05380438120bcc2d2dbdfd4f697", // Day 12
  "36d9a05380438157b9f6e98cc08eb4b3", // Day 13
  "36d9a053804381dfa552e21d4b199c90", // Day 14
  "36d9a05380438105abfecb1d1cc94b94", // Day 15
  "36d9a053804381409bb2c9b6fb703422", // Day 16
  "36d9a0538043814e9a91cac416a70eeb", // Day 17
  "36d9a053804381638ff0e165a6454596", // Day 18
  "36d9a0538043811cae82fe6ee434e4d7", // Day 19
  "36d9a053804381938069c9ed2698d3ee", // Day 20
  "36d9a05380438156ac20dbcaa36a8420", // Day 21
  "36d9a053804381b7b7d2e9662a74c9b0", // Day 22
  "36d9a05380438181bfe0fc8e2d7a584b", // Day 23
  "36d9a053804381b3af99c2bf08f99543", // Day 24
  "36d9a05380438123a0c4eb5a13d69263", // Day 25
  "36d9a053804381d1a42de90db0e92101", // Day 26
  "36d9a0538043816f822aef4f31096c79", // Day 27
  "36d9a053804381a78de0c61c1daef87a", // Day 28
  "36d9a053804381269e04fb9fdb9af33f", // Day 29
  "36d9a0538043814d82e0e02148a1e5c2", // Day 30
  "36d9a053804381a8b47fc6a62ea6b02a", // Day 31
  "36d9a053804381fc9060c4cc2706f9e8", // Day 32
  "36d9a05380438176b93bff889b3611a1", // Day 33
  "36d9a0538043812aa5ead629d58aadd3", // Day 34
  "36d9a0538043819f8120e0dfe761488f", // Day 35
];

function htmlToMd(html) {
  if (!html) return "";

  let md = html;

  // Headings
  md = md.replace(/<h1[^>]*>(.*?)<\/h1>/gi, (_, t) => `# ${stripInline(t)}\n\n`);
  md = md.replace(/<h2[^>]*>(.*?)<\/h2>/gi, (_, t) => `## ${stripInline(t)}\n\n`);
  md = md.replace(/<h3[^>]*>(.*?)<\/h3>/gi, (_, t) => `### ${stripInline(t)}\n\n`);
  md = md.replace(/<h4[^>]*>(.*?)<\/h4>/gi, (_, t) => `### ${stripInline(t)}\n\n`);

  // Convert list items before stripping ul/ol
  md = md.replace(/<li[^>]*>(.*?)<\/li>/gi, (_, t) => `- ${stripInline(t)}\n`);
  md = md.replace(/<\/ul>/gi, "\n");
  md = md.replace(/<ul[^>]*>/gi, "\n");
  md = md.replace(/<\/ol>/gi, "\n");
  md = md.replace(/<ol[^>]*>/gi, "\n");

  // Paragraphs
  md = md.replace(/<\/p>/gi, "\n\n");
  md = md.replace(/<p[^>]*>/gi, "");

  // Line breaks
  md = md.replace(/<br\s*\/?>/gi, "\n");

  // Horizontal rule
  md = md.replace(/<hr\s*\/?>/gi, "\n---\n");

  // Blockquote
  md = md.replace(/<blockquote[^>]*>(.*?)<\/blockquote>/gis, (_, t) => `> ${stripInline(t).trim()}\n\n`);

  // Code blocks
  md = md.replace(/<pre[^>]*><code[^>]*>(.*?)<\/code><\/pre>/gis, (_, t) => `\`\`\`\n${decodeHtmlEntities(t)}\n\`\`\`\n\n`);

  // Inline elements
  md = stripInline(md);

  // Clean up excess blank lines
  md = md.replace(/\n{3,}/g, "\n\n").trim();

  return md;
}

function stripInline(html) {
  if (!html) return "";
  let s = html;

  // Bold (handle nested)
  s = s.replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**");
  s = s.replace(/<b[^>]*>(.*?)<\/b>/gi, "**$1**");

  // Italic
  s = s.replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*");
  s = s.replace(/<i[^>]*>(.*?)<\/i>/gi, "*$1*");

  // Inline code
  s = s.replace(/<code[^>]*>(.*?)<\/code>/gi, "`$1`");

  // Links
  s = s.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi, "[$2]($1)");

  // Images
  s = s.replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']*)["'][^>]*\/?>/gi, "![$2]($1)");
  s = s.replace(/<img[^>]*src=["']([^"']+)["'][^>]*\/?>/gi, "![]($1)");

  // Strip remaining tags
  s = s.replace(/<[^>]+>/g, "");

  // Decode HTML entities
  s = decodeHtmlEntities(s);

  return s;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, "/");
}

function buildPageContent(mod) {
  const lines = [];
  const date = new Date().toISOString().split("T")[0];

  lines.push(`> 📌 Scraped from Skool — ${date}\n`);

  mod.lessons.forEach((lesson, idx) => {
    const isResources = lesson.title.toLowerCase().includes("resource");

    if (idx > 0) lines.push("---\n");

    lines.push(`## ${lesson.title}\n`);

    // Video embed — use bare URL on its own line (Notion renders as embed)
    if (lesson.video_url && !isResources) {
      lines.push(`${lesson.video_url}\n`);
    }

    // Transcript toggle (if present)
    if (lesson.transcript && lesson.transcript.length > 20) {
      lines.push(`> 📝 Transcript\n`);
      // Split into 2000-char chunks for Notion block limits
      const text = lesson.transcript;
      const chunks = [];
      let pos = 0;
      while (pos < text.length) {
        chunks.push(text.slice(pos, pos + 1800));
        pos += 1800;
      }
      chunks.forEach(c => lines.push(`${c}\n\n`));
    }

    // Body content
    if (lesson.body_html && lesson.body_html.length > 5) {
      const md = htmlToMd(lesson.body_html);
      lines.push(md + "\n");
    }

    // Attachments
    if (lesson.attachments && lesson.attachments.length > 0) {
      lines.push("**Attachments**\n");
      lesson.attachments.forEach(a => {
        lines.push(`- [${a.name}](${a.url})\n`);
      });
    }
  });

  return lines.join("\n");
}

const pages = data.modules.map((mod, i) => ({
  page_id: PAGE_IDS[i],
  module_title: mod.title,
  content: buildPageContent(mod),
}));

fs.writeFileSync("notion_pages.json", JSON.stringify(pages, null, 2), "utf8");

console.log(`Generated ${pages.length} pages`);
// Print Day 01 as sample
console.log("\n=== Day 01 sample ===");
console.log(pages[1].content.slice(0, 1500));
