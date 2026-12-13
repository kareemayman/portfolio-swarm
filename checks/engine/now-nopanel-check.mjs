// Slice check: the Right now script when GitHub couldn't be reached and the page has no
// panel. Runs the real script (transpiled into the harness) on markup without the panel.
import { checker, openHarness } from "./harness.mjs";

const { check, failed } = checker();
const card = (key) => `<li data-b="box" class="card"><span data-b="text">${key}</span><p data-b="text"><b>Lead.</b> The rest of the text.</p></li>`;

const { browser, page, errors } = await openHarness({
  repo: process.argv[2],
  htmlClass: "js",
  css: `
    body { margin: 0 } main { padding: 80px 0 0 120px }
    ul { list-style: none; display: grid; grid-template-columns: repeat(3, 240px); gap: 16px; padding: 0 }
    .card { padding: 16px; border: 1px solid var(--line); background: var(--s1) }
    .js [data-b="text"]:not(.on) { opacity: 0 }
    .js [data-b="box"]:not(.on) { border-color: transparent !important; background: transparent !important }`,
  body: `<main><section id="now"><h2 data-b="text">Right now<small>updated Nov 2026</small></h2>
    <div><ul>${["Learning", "Building", "Shipping"].map(card).join("")}</ul></div></section></main>`,
  imports: `
    import { createAgents } from "/js/agents";
    import { Runner } from "/js/runner";
    import { now } from "/js/sections/Now.swarm";
    window.S = { Runner, now, layer: document.getElementById("swarm") };
    window.A = createAgents(S.layer);
    A.forEach((a, i) => a.set(900 + i * 40, 500));`,
});

const r = await page.evaluate(async () => {
  const section = document.getElementById("now");
  const fe = A.find((a) => a.key === "fe");
  const start = { x: fe.x, y: fe.y };
  let feBusy = false;
  const typedBy = {};
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (!n.classList?.contains("swarm-caret")) return;
    const el = n.parentElement.closest("[data-b='text']");
    const key = el.tagName === "H2" ? "heading" : el.closest("li").firstElementChild.textContent;
    (typedBy[key] ??= new Set()).add(n.style.getPropertyValue("--c"));
  }))).observe(section, { subtree: true, childList: true });
  const tick = () => { feBusy ||= fe.busy; if (!done) requestAnimationFrame(tick); };
  let done = false;
  requestAnimationFrame(tick);
  const R = new S.Runner({ layer: S.layer, agents: A });
  R.add("now", { name: "right now", roots: [section], script: S.now });
  R.start();
  await new Promise((res) => { const w = () => (R.status.done ? res() : setTimeout(w, 50)); w(); });
  done = true;
  return {
    built: [...section.querySelectorAll("[data-b]")].every((e) => e.classList.contains("on")),
    typedBy: Object.fromEntries(Object.entries(typedBy).map(([k, v]) => [k, [...v].join()])),
    feMoved: fe.x !== start.x || fe.y !== start.y,
    feBusy,
  };
});
check("with no panel, the section still builds in full, with no errors", r.built && errors.length === 0, JSON.stringify({ built: r.built, errors }));
check("ai types the heading, Learning and Building; backend goes straight to Shipping", r.typedBy.heading === "var(--ai)" && r.typedBy.Learning === "var(--ai)" && r.typedBy.Building === "var(--ai)" && r.typedBy.Shipping === "var(--be)", JSON.stringify(r.typedBy));
check("frontend sits it out: never busy, never moved", !r.feBusy && !r.feMoved, JSON.stringify({ feBusy: r.feBusy, feMoved: r.feMoved }));

await browser.close();
console.log(failed() ? `\n${failed()} failed` : "\nall passed");
process.exit(failed() ? 1 : 0);
