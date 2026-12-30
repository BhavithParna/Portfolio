// Screenshot harness for the /home About section.
//   node site/scripts/about-shots.mjs <baseUrl> <outDir>
// Writes PNGs and report.txt. Missing data-phase/data-step is reported as "none".
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/%20/g, " ")), "../..");
const require = createRequire(path.join(ROOT, ".work/tools/package.json"));
const { chromium } = require("playwright-core");

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const out = path.resolve(process.argv[3] ?? path.join(ROOT, ".work/shots/about/harness"));
fs.mkdirSync(out, { recursive: true });

const PROGRESS = [0.07, 0.21, 0.31, 0.4, 0.5, 0.65, 0.79, 0.93];
const URL_ = `${base}/home`;
const SLOT_LINES = ".ab-slot .ab-line, .ab-slot [data-line]"; // visible line elements in the slot
const VPS = [
  { name: "1440", width: 1440, height: 900, mobile: false },
  { name: "390", width: 390, height: 844, mobile: true },
];
const PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = [];
const say = (s) => {
  report.push(s);
  console.log(s);
};

let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"],
  });
} catch (e) {
  say(`bundled chromium failed (${String(e).split("\n")[0]}); using system Chrome`);
  browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"],
  });
}

async function newCtx(vp, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    ...(vp.mobile ? { hasTouch: true, isMobile: true, userAgent: PHONE_UA } : {}),
    ...opts,
  });
  // Fonts: fetch through node so headless chrome gets them; failures yield empty css.
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, async (route) => {
    try {
      const r = await fetch(route.request().url(), {
        headers: { "user-agent": route.request().headers()["user-agent"] ?? "" },
      });
      await route.fulfill({
        status: r.status,
        headers: { "content-type": r.headers.get("content-type") ?? "text/css", "access-control-allow-origin": "*" },
        body: Buffer.from(await r.arrayBuffer()),
      });
    } catch {
      await route.fulfill({ status: 200, contentType: "text/css", body: "" });
    }
  });
  return ctx;
}

let tag = "";
function watch(page) {
  page.on("console", (m) => {
    if (m.type() === "error") say(`[console error] ${tag}: ${m.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) say(`[http ${r.status()}] ${tag}: ${r.url()}`);
  });
  page.on("pageerror", (e) => say(`[page error] ${tag}: ${e}`));
}

async function load(page) {
  await page.goto(URL_, { waitUntil: "load", timeout: 60000 });
  await page.waitForSelector("#about", { state: "attached", timeout: 30000 });
  await sleep(1500);
}

// Section geometry in document coordinates.
const geom = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#about");
    const r = el.getBoundingClientRect();
    return {
      top: r.top + window.scrollY,
      height: r.height,
      vh: window.innerHeight,
      docH: document.documentElement.scrollHeight,
    };
  });

// Land at an absolute y: Lenis if present (immediate), else instant window.scrollTo; verify.
async function scrollToY(page, y) {
  for (let i = 0; i < 3; i++) {
    await page.evaluate((yy) => {
      const l = window.lenis ?? window.__lenis;
      if (l && typeof l.scrollTo === "function") l.scrollTo(yy, { immediate: true, force: true });
      window.scrollTo({ top: yy, behavior: "instant" });
    }, y);
    await sleep(500);
    const cur = await page.evaluate(() => window.scrollY);
    if (Math.abs(cur - y) <= 3) return cur;
  }
  return page.evaluate(() => window.scrollY);
}

async function scrollToProgress(page, p) {
  const g = await geom(page);
  const y = Math.round(g.top + p * (g.height - g.vh));
  const cur = await scrollToY(page, y);
  if (Math.abs(cur - y) > 3) say(`[warn] ${tag}: wanted scrollY ${y}, got ${cur}`);
  return y;
}

const state = (page) =>
  page.evaluate(() => {
    const s = document.querySelector(".ab-stage");
    return s
      ? `phase=${s.getAttribute("data-phase") ?? "none"} step=${s.getAttribute("data-step") ?? "none"}`
      : "phase=none step=none (no .ab-stage)";
  });

const clipped = (page) =>
  page.evaluate(() => {
    const root = document.querySelector(".ab, #about");
    if (!root) return "no .ab";
    const bad = [];
    root.querySelectorAll("*").forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
        const cs = getComputedStyle(el);
        if (cs.display === "inline") return;
        if (el.closest(".sr-only") || (cs.position === "absolute" && el.clientWidth <= 1)) return; // visually-hidden text is meant to clip
        bad.push(
          `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : ""}(${el.scrollWidth}>${el.clientWidth})`,
        );
      }
    });
    return bad.length ? `CLIPPED ${bad.slice(0, 6).join(", ")}` : "none";
  });

async function shot(page, file, label, extra = "") {
  await sleep(1400);
  await page.screenshot({ path: path.join(out, file) });
  say(
    `${file} | ${label} | ${await state(page)} | scrollY=${Math.round(await page.evaluate(() => window.scrollY))} | clipped: ${await clipped(page)}${extra ? " | " + extra : ""}`,
  );
}

const visibleLines = (page) =>
  page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)];
    if (!els.length) return -1;
    return els.filter((e) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      let o = 1;
      for (let n = e; n; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && o > 0.05;
    }).length;
  }, SLOT_LINES);

for (const vp of VPS) {
  // Main progress shots.
  {
    const ctx = await newCtx(vp);
    const page = await ctx.newPage();
    tag = vp.name;
    watch(page);
    await load(page);
    const g = await geom(page);
    say(
      `== ${vp.name}: section top=${Math.round(g.top)} height=${Math.round(g.height)} viewport=${g.vh} doc=${g.docH}`,
    );
    for (const p of PROGRESS) {
      await scrollToProgress(page, p);
      await shot(page, `${vp.name}-p${p.toFixed(2)}.png`, `progress ${p}`);
    }

    // Reload at 0.65 (Review Focus 1).
    const y = await scrollToProgress(page, 0.65);
    await sleep(600);
    await page.reload({ waitUntil: "load" });
    await sleep(2500);
    const after = await page.evaluate(() => window.scrollY);
    await shot(
      page,
      `${vp.name}-reload.png`,
      "reload at 0.65",
      `scrollY before reload ${y}, after ${Math.round(after)}`,
    );

    // Jump top -> bottom -> 0.21 (Review Focus 2).
    await scrollToY(page, 0);
    await sleep(700);
    await scrollToY(page, (await geom(page)).docH);
    await sleep(900);
    await scrollToProgress(page, 0.21);
    await shot(
      page,
      `${vp.name}-jump.png`,
      "jump top->bottom->0.21",
      `visible slot lines: ${await visibleLines(page)} (must be 1; -1 = no slot line elements found)`,
    );

    // Before / after screens.
    const g2 = await geom(page);
    await scrollToY(page, Math.max(0, g2.top - g2.vh));
    await shot(page, `${vp.name}-before.png`, "last hero screen (one viewport above About)");
    const ct = await page.evaluate(() => {
      const c = document.querySelector("#contact");
      return c ? c.getBoundingClientRect().top + window.scrollY : null;
    });
    if (ct == null) say(`${vp.name}-after.png | SKIPPED no #contact`);
    else {
      await scrollToY(page, ct);
      await shot(page, `${vp.name}-after.png`, "first Contact screen");
    }

    // Resize (Review Focus 3), desktop only.
    if (!vp.mobile) {
      await scrollToProgress(page, 0.4);
      await sleep(600);
      await page.setViewportSize({ width: 1024, height: 700 });
      await sleep(1500);
      await scrollToProgress(page, 0.4);
      await shot(page, "1440-resized.png", "resized to 1024x700 at 0.40");
    }
    await ctx.close();
  }

  // No portrait (Review Focus 4).
  {
    const ctx = await newCtx(vp);
    await ctx.route(/about-photo/, (r) => r.abort());
    const page = await ctx.newPage();
    tag = `${vp.name} noimage`;
    watch(page);
    await load(page);
    await scrollToProgress(page, 0.21);
    await shot(page, `${vp.name}-noimage.png`, "portrait blocked, progress 0.21");
    await ctx.close();
  }

  // Reduced motion, full section.
  {
    const ctx = await newCtx(vp, { reducedMotion: "reduce" });
    const page = await ctx.newPage();
    tag = `${vp.name} reduced`;
    watch(page);
    await load(page);
    const g = await geom(page);
    await scrollToY(page, g.top);
    await sleep(1200);
    const box = await page.evaluate(() => {
      const r = document.querySelector("#about").getBoundingClientRect();
      return { x: 0, y: r.top + window.scrollY, w: innerWidth, h: r.height };
    });
    // Reveal-on-scroll content: walk the section so anything observer-driven is shown, then capture.
    for (let y = box.y; y < box.y + box.h; y += g.vh * 0.6) {
      await scrollToY(page, y);
      await sleep(250);
    }
    await scrollToY(page, box.y);
    await sleep(1200);
    await page.screenshot({
      path: path.join(out, `${vp.name}-reduced.png`),
      fullPage: true,
      clip: { x: 0, y: box.y, width: box.w, height: box.h },
    });
    say(
      `${vp.name}-reduced.png | reduced motion, full section ${Math.round(box.h)}px | ${await state(page)} | clipped: ${await clipped(page)}`,
    );
    await ctx.close();
  }
}

await browser.close();
fs.writeFileSync(path.join(out, "report.txt"), report.join("\n") + "\n");
console.log(`\nwrote ${path.join(out, "report.txt")}`);
