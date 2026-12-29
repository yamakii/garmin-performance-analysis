// Open every page of the running Web app and write down what looks broken.
//
// Started by web-look.sh, which also builds the data and runs the app.
// usage: node sweep.mjs <base-url> <out-dir> [<runs.tsv>]
//   runs.tsv: the "name<TAB>activity_id" lines that scenario_db.py prints.
//
// Writes a full-page PNG per page and width, and findings.json. A finding is a
// fact the page shows by itself (an API error, an exception, content wider than
// the screen, an unformatted value); how a page reads is for whoever looks at
// the PNGs. Exits 0 whatever it finds, 1 when a page could not be opened.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const [base, out, runsFile] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const pages = [
  ["home", "/"],
  ["activities", "/activities"],
  ["activities-all", "/activities?range=all"],
  ["condition", "/condition"],
  ["performance", "/performance"],
  ["goal", "/goal"],
  ["plan", "/plan"],
  ["weekly-reviews", "/weekly-reviews"],
  ["weekly-notes", "/weekly-notes"],
];
if (runsFile && existsSync(runsFile)) {
  for (const line of readFileSync(runsFile, "utf8").trim().split("\n")) {
    const [name, id] = line.split("\t");
    if (id) pages.push([`run-${name}`, `/activities/${id}`]);
  }
}

const findings = [];
let unopened = 0;
const browser = await chromium.launch();

/** The page of every week that has a coach's note. */
async function notePages() {
  const response = await fetch(`${base}/api/trends/narration/weeks`);
  if (!response.ok) return []; // the page itself reports the API error
  const weeks = await response.json();
  return weeks.map(({ period_start: start }, index) => [
    `note-${index + 1}`,
    `/weekly-notes/${start}`,
  ]);
}

/** Every review page the list links to. */
async function reviewPages() {
  const page = await browser.newPage();
  await page.goto(`${base}/weekly-reviews`, { waitUntil: "networkidle" });
  const links = await page
    .locator('a[href^="/weekly-reviews/"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  await page.close();
  return [...new Set(links)].map((href, index) => [`review-${index + 1}`, href]);
}

async function open([name, path], width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const note = (kind, detail) =>
    findings.push({ page: name, path, width, kind, detail: String(detail) });
  page.on("pageerror", (error) => note("exception", error));
  page.on("console", (message) => {
    // Failed requests are reported once, as "api".
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      note("console", message.text());
    }
  });
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith("/api/") || response.status() < 400) return;
    // 404 is this endpoint's answer for "no write-up yet".
    if (response.status() === 404 && pathname === "/api/trends/narration") return;
    note("api", `${response.status()} ${pathname}`);
  });
  // Map tiles come from outside and are not what is being checked.
  await page.route((url) => url.origin !== new URL(base).origin, (route) => route.abort());
  try {
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 30000 });
    // Folded parts break as easily as open ones.
    await page
      .locator("details:not([open])")
      .evaluateAll((nodes) => nodes.forEach((node) => (node.open = true)));
    // The same, for the parts that a button opens and only then loads.
    const closed = page.locator('main button[aria-expanded="false"]');
    for (let left = await closed.count(); left > 0; left -= 1) await closed.first().click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const seen = await page.evaluate(() => {
      const text = document.body.innerText;
      const bad = text.match(/.{0,20}(NaN|undefined|Infinity|\[object|Invalid Date|\bnull\b).{0,20}/g);
      const limit = document.documentElement.clientWidth;
      const wide = document.documentElement.scrollWidth > limit + 1;
      return { bad: bad ?? [], wide, scroll: document.documentElement.scrollWidth, limit, length: (document.querySelector("main")?.innerText ?? "").trim().length };
    });
    for (const text of new Set(seen.bad)) note("text", text);
    if (seen.wide) note("overflow", `${seen.scroll} > ${seen.limit}`);
    if (seen.length < 15) note("blank", `${seen.length} characters in main`);
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
  } catch (error) {
    unopened += 1;
    note("unopened", error);
  }
  await page.close();
}

const jobs = [...pages, ...(await reviewPages()), ...(await notePages())].flatMap((entry) =>
  [390, 1280].map((width) => [entry, width]),
);
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await open(...job);
  }),
);
await browser.close();

writeFileSync(`${out}/findings.json`, JSON.stringify(findings, null, 2));
for (const item of findings) {
  console.log([item.page, item.width, item.kind, item.detail].join("\t"));
}
console.log(`${findings.length} findings, screenshots in ${out}`);
process.exit(unopened ? 1 : 0);
