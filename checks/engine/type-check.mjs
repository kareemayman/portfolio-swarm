// Slice check: type. Text empties and is typed back in behind a caret the cursor follows.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checker, openHarness } from "./harness.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "shots");
const { check, failed } = checker();
const near = (v, want, tol) => Math.abs(v - want) <= tol;

const LONG =
  "Made the Tseppas store 70% faster, built its checkout, gift cards and Saudi localization, and started its move to Next.js 14. Built a no-code theme builder for the Meetus dashboard, used by staff every day.";

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `${process.env.WITHOUT_FLOW_ROOT ? "body { display: block }" : ""}
    .js [data-b="text"]:not(.on) { visibility: hidden }  /* handoff build state, ships with the runner */
    main { position: relative; width: 640px; margin: 40px 0 0 100px }
    p { margin: 0 0 14px }
    .name { font: 800 56px/1.1 var(--f-display); margin: 0 0 14px }
    .name.draft { font-family: var(--f-draft); font-weight: 400; letter-spacing: 0 }
    kbd { font-family: var(--f-mono); font-size: .85em; border: 1px solid var(--line); border-radius: 4px; padding: 0 4px }`,
  body: `<main>
    <h1 class="name" id="name" data-b="text">Kareem Ayman</h1>
    <p id="lede" data-b="text">I build web products, from the <b>interface</b> to the API and the data. Press <kbd>/</kbd> to ask my agent.</p>
    <p id="below">The paragraph after it, which must not move.</p>
    <p id="long" data-b="text">${LONG}</p>
    <p>Some text with <span id="inline" data-b="text">an inline part</span> inside a line.</p>
    <span id="label" data-b="text" style="display:inline-block">See my work</span>
    <span id="gone" data-b="text" style="display:none">not laid out</span>
  </main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { type } from "/js/actions/type";
    import { ABORT, setSpeed } from "/js/time";
    window.S = { createAgents, type, ABORT, setSpeed, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(1000 + i * 40, 650));

    // Runs type and logs, at every cursor update: the cursor, the caret, the visible text,
    // the element's size locks and height, and where the next paragraph sits.
    window.recorded = async (agent, el, opts, T = { dead: false }) => {
      S.layer.querySelectorAll(".sel").forEach((e) => e.remove());
      const log = { frames: [], html: el.innerHTML, full: el.textContent };
      const set = agent.set;
      agent.set = (x, y) => {
        set(x, y);
        const c = el.querySelector(".swarm-caret");
        const cr = c?.getBoundingClientRect();
        // Where the cursor is drawn, not just the numbers it was given.
        const svg = agent.el.querySelector("svg").getBoundingClientRect();
        log.frames.push({ x, y, t: performance.now(), text: el.textContent, tip: { x: svg.left + 3 + scrollX, y: svg.top + 2 + scrollY },
          caret: cr && { x: cr.right + scrollX + 3, y: cr.bottom + scrollY - 3, color: getComputedStyle(c).backgroundColor, hidden: c.getAttribute("aria-hidden") },
          h: el.getBoundingClientRect().height, below: below.getBoundingClientRect().top,
          minH: el.style.minHeight, minW: el.style.minWidth, font: getComputedStyle(el).fontFamily });
      };
      const mo = new MutationObserver(() => { if (log.onAt == null && el.classList.contains("on")) log.onAt = performance.now(); });
      mo.observe(el, { attributes: true, attributeFilter: ["class"] });
      const r = el.getBoundingClientRect();
      log.rect = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
      log.h0 = r.height;
      log.below0 = below.getBoundingClientRect().top;
      try {
        await S.type(agent, el, T, opts);
        log.outcome = "done";
      } catch (e) {
        log.outcome = e === S.ABORT ? "abort" : String(e);
      }
      log.end = performance.now();
      agent.set = set;
      mo.disconnect();
      const sel = S.layer.querySelector(".sel");
      log.after = { html: el.innerHTML === log.html, on: el.classList.contains("on"), minH: el.style.minHeight, minW: el.style.minWidth,
        carets: document.querySelectorAll(".swarm-caret").length, sel: !!sel, selFading: !!sel?.classList.contains("fade-out"),
        draft: el.classList.contains("draft") };
      if (sel) {
        const s = getComputedStyle(sel);
        const sr = sel.getBoundingClientRect();
        const er = el.getBoundingClientRect();
        log.drawn = { dl: sr.left - er.left, dt: sr.top - er.top, dw: sr.width - er.width, dh: sr.height - er.height };
        log.sel = { l: parseFloat(sel.style.left), t: parseFloat(sel.style.top), w: parseFloat(sel.style.width), h: parseFloat(sel.style.height),
          tab: sel.querySelector("span").textContent, border: s.borderTopColor, agent: getComputedStyle(agent.el.querySelector("path")).fill };
      }
      return log;
    };`,
});

const typingMs = (log) => log.end - log.onAt;

// ---------- a paragraph with nested markup ----------
{
  const log = await page.evaluate(() => recorded(A[0], lede));
  const typing = log.frames.filter((f) => f.caret);
  const r = log.rect;
  check("type finishes", log.outcome === "done", log.outcome);
  check("the markup comes back exactly, <b> and <kbd> included, with no caret left", log.after.html && log.after.carets === 0, JSON.stringify(log.after));
  check("the visible text is always a growing prefix of the full text", typing.every((f, i) => log.full.startsWith(f.text) && (!i || f.text.length >= typing[i - 1].text.length)) && typing[0].text === "" && typing.at(-1).text === log.full,
    `${typing.length} frames, first "${typing[0].text}", last ${typing.at(-1).text.length}/${log.full.length}`);
  check("it types inside the <b>: one frame shows part of 'interface'", typing.some((f) => /from the inte?r?f?a?c?$/.test(f.text) && !f.text.endsWith("from the ")));
  // The cursor glides after the caret (GLIDE_MS), so it trails it a little and catches up
  // within a few frames, even after the jump to the next line.
  const gap = typing.map((f) => Math.hypot(f.x - f.caret.x, f.y - f.caret.y));
  const runs = gap.reduce((a, g) => (g > 25 ? [...a.slice(0, -1), (a.at(-1) ?? 0) + 1] : [...a, 0]), [0]);
  const rows = new Set(typing.map((f) => Math.round(f.caret.y))).size;
  check("the cursor glides after the caret, close behind, and catches up within a few frames of the line break", rows >= 2 && gap.filter((g) => g <= 25).length >= gap.length * 0.8 && Math.max(...runs) <= 6, `${rows} caret rows; within 25px in ${gap.filter((g) => g <= 25).length}/${gap.length} frames; longest run behind ${Math.max(...runs)} frames`);
  const drawnOff = typing.filter((f) => !(near(f.tip.x, f.x, 0.5) && near(f.tip.y, f.y, 0.5)));
  check("drawn: the cursor's tip is on screen exactly where the engine puts it", drawnOff.length === 0, `${drawnOff.length} off: ${JSON.stringify(drawnOff[0]?.tip)} vs ${JSON.stringify(drawnOff[0] && { x: drawnOff[0].x, y: drawnOff[0].y })}`);
  const d = log.drawn;
  check("drawn: the outline appears 4px around the element on screen", near(d.dl, -4, 0.5) && near(d.dt, -4, 0.5) && near(d.dw, 8, 0.5) && near(d.dh, 8, 0.5), JSON.stringify(d));
  check("nothing moves: the paragraph keeps its height and the next one stays put", log.frames.every((f) => near(f.h, log.h0, 0.01) && near(f.below, log.below0, 0.01)), `h ${log.h0}, below ${log.below0}`);
  check("the size is locked while typing", typing.every((f) => f.minH === `${log.h0}px` && f.minW === `${r.w}px`), `${typing[0].minH} × ${typing[0].minW}`);
  check("and unlocked after", log.after.minH === "" && log.after.minW === "", JSON.stringify(log.after));
  check("the caret is in the agent's color and hidden from screen readers", typing[0].caret.color === log.sel.agent && typing[0].caret.hidden === "true", typing[0].caret.color);
  check("the outline surrounds the element by 4px with the agent's name on its tab", near(log.sel.l, r.x - 4, 0.01) && near(log.sel.t, r.y - 4, 0.01) && near(log.sel.w, r.w + 8, 0.01) && near(log.sel.h, r.h + 8, 0.01) && log.sel.tab === "frontend" && log.sel.border === log.sel.agent, JSON.stringify(log.sel));
  check("the element is built and the outline fades out", log.after.on && log.after.selFading, JSON.stringify(log.after));
  const want = Math.min(650, (log.full.length / 120) * 1000);
  check(`${log.full.length} characters take ${Math.round(want)}ms (120 a second, at most 650)`, typingMs(log) >= want - 2 && typingMs(log) <= want + 45, `${Math.round(typingMs(log))}ms`);
  await page.waitForTimeout(450);
  check("the outline is removed once faded", (await page.evaluate(() => S.layer.querySelectorAll(".sel").length)) === 0);
}

// ---------- lengths, locks and display types ----------
{
  const long = await page.evaluate(() => recorded(A[1], document.querySelector("#long")));
  check(`a long text (${long.full.length} chars) is capped at 650ms`, typingMs(long) >= 648 && typingMs(long) <= 695, `${Math.round(typingMs(long))}ms`);

  const label = await page.evaluate(() => recorded(A[2], document.querySelector("#label")));
  const lt = label.frames.filter((f) => f.caret);
  check("a short label (11 chars) takes 92ms", typingMs(label) >= 90 && typingMs(label) <= 140, `${Math.round(typingMs(label))}ms`);
  check("an inline-block keeps its width while empty", lt.every((f) => f.minW === `${label.rect.w}px`) && label.after.minW === "", lt[0].minW);

  const inline = await page.evaluate(() => recorded(A[0], document.querySelector("#inline")));
  check("an inline element gets no min-width (it would do nothing)", inline.outcome === "done" && inline.frames.every((f) => f.minW === "") && inline.after.html, JSON.stringify(inline.after));

  const gone = await page.evaluate(() => recorded(A[0], document.querySelector("#gone")));
  check("an element with no box is just marked built", gone.outcome === "done" && gone.after.on && !gone.after.sel && gone.frames.length === 0, JSON.stringify(gone.after));

  const fast = await page.evaluate(async () => {
    S.setSpeed(2);
    const log = await recorded(A[1], document.querySelector("#long"));
    S.setSpeed(1);
    return log.end - log.onAt;
  });
  check("at 2x the long text takes 325ms", fast >= 323 && fast <= 370, `${Math.round(fast)}ms`);
}

// ---------- draft and keep (the hero's name) ----------
{
  const log = await page.evaluate(() => recorded(A[0], document.querySelector("#name"), { draft: true, keep: true }));
  const typing = log.frames.filter((f) => f.caret);
  check("draft: typed in the draft font", typing.every((f) => /Times New Roman/.test(f.font)), typing[0].font);
  check("draft: no width lock, height locked", typing.every((f) => f.minW === "" && f.minH !== ""), `${typing[0].minH} / "${typing[0].minW}"`);
  check("keep: the draft class and the height lock stay for the font swap", log.outcome === "done" && log.after.draft && log.after.minH !== "" && log.after.html, JSON.stringify(log.after));
  await page.evaluate(() => {
    const el = document.querySelector("#name"); // a bare `name` is window.name, a string
    el.classList.remove("draft");
    el.style.minHeight = "";
  });
}

// ---------- stopping ----------
{
  const r = await page.evaluate(async () => {
    const T = { dead: false };
    const run = recorded(A[1], lede, undefined, T);
    await new Promise((resolve) => {
      const wait = () => (lede.querySelector(".swarm-caret") ? setTimeout(resolve, 300) : requestAnimationFrame(wait));
      wait();
    });
    const partial = lede.textContent.length;
    T.dead = true;
    // The next frame: the engine's frame callback runs first, then this one, then paint.
    const nextFrame = await new Promise((resolve) => requestAnimationFrame(() => resolve({ html: lede.innerHTML, carets: lede.querySelectorAll(".swarm-caret").length })));
    const log = await run;
    return { partial, full: log.full.length, outcome: log.outcome, restoredBeforePaint: nextFrame.html === log.html && nextFrame.carets === 0, after: log.after };
  });
  check("killed mid-typing: rejects with ABORT", r.outcome === "abort" && r.partial > 0 && r.partial < r.full, `stopped at ${r.partial}/${r.full}`);
  check("killed mid-typing: the full text and markup are back before the next paint", r.restoredBeforePaint, JSON.stringify(r));
  check("killed mid-typing: no caret, locks released, outline fading", r.after.carets === 0 && r.after.minH === "" && r.after.minW === "" && r.after.selFading, JSON.stringify(r.after));

  const dead = await page.evaluate(async () => {
    lede.classList.remove("on");
    const log = await recorded(A[1], lede, undefined, { dead: true });
    return { outcome: log.outcome, after: log.after };
  });
  check("a dead token: rejects, leaves the text, the locks and .on untouched", dead.outcome === "abort" && dead.after.html && !dead.after.on && dead.after.minH === "" && !dead.after.sel, JSON.stringify(dead));
  await page.evaluate(() => lede.classList.add("on"));
}

// ---------- pictures ----------
for (const theme of ["dark", "light"]) {
  await page.evaluate((t) => {
    S.layer.querySelectorAll(".sel, .ripple").forEach((e) => e.remove());
    document.documentElement.dataset.theme = t;
    A[0].set(160, 150);
    window.run = S.type(A[0], lede, { dead: false });
  }, theme);
  await page.waitForSelector("#lede .swarm-caret");
  await page.waitForTimeout(640);
  if (!process.env.WITHOUT_FLOW_ROOT) await page.screenshot({ path: join(out, `type-${theme}.png`), clip: { x: 90, y: 80, width: 680, height: 130 } });
  await page.evaluate(() => window.run);
}

check("no errors in the page", errors.length === 0, errors.join(" ; "));
await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
