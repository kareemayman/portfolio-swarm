import type { Agent } from "../agents";
import { docRect, rendered } from "../dom";
import { click, fadeOut, overlay } from "../overlay";
import { sleep, type Token } from "../time";
import { move } from "./move";

// The colors on offer, as tokens. A tag's own color (its inline --c) is one of them.
const SWATCHES = ["var(--fe)", "var(--be)", "var(--ai)", "var(--ok)", "var(--ink)"];

/**
 * Colors a tag. The cursor clicks it and it appears in grey, a row of swatches opens
 * under it, the cursor picks the tag's own color, and the tag eases into it (through its
 * own CSS transition). The color is the tag's inline `--c`, set by the server; the
 * `swarm-unpicked` class hides it until the pick.
 */
export async function tag(a: Agent, el: HTMLElement, T: Token): Promise<void> {
  if (!rendered(el)) {
    el.classList.add("on");
    return;
  }

  const r = docRect(el);
  await move(a, r.x + r.w / 2, r.y + r.h / 2, T);
  click(a);
  el.classList.add("on", "swarm-unpicked");

  try {
    const picker = overlay(a, "pop");
    picker.style.left = `${r.x}px`;
    picker.style.top = `${r.y + r.h + 8}px`;
    const row = document.createElement("div");
    row.className = "sw";
    picker.append(row);
    const swatches = SWATCHES.map((color) => {
      const swatch = document.createElement("i");
      swatch.style.background = color;
      row.append(swatch);
      return swatch;
    });
    const own = SWATCHES.indexOf(el.style.getPropertyValue("--c").trim());
    const target = swatches[Math.max(0, own)];

    await sleep(120, T);
    const s = docRect(target);
    await move(a, s.x + s.w / 2, s.y + s.h / 2, T, 300);
    target.classList.add("hi");
    click(a);
    el.classList.remove("swarm-unpicked");
    await sleep(200, T);
    fadeOut(picker);
  } finally {
    // Picked or stopped, the tag ends in its own color.
    el.classList.remove("swarm-unpicked");
  }
}
