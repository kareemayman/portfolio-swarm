import type { Agent } from "../agents";
import { docRect, pick, rendered } from "../dom";
import { fadeOut, overlay } from "../overlay";
import { tween, type Token } from "../time";
import { move } from "./move";
import { type } from "./type";

/**
 * Counts a number up from zero. The cursor points at it, an outline tagged
 * "<agent> · count" appears, and the digits run up to the value, eased out, over 0.7s
 * plus 1ms per unit (at most 0.5s more). The number is the text of the element's
 * `[data-v]` child, so a unit beside it (`<small>%</small>`) stays as it is. "~4" counts
 * with its "~" kept; anything that isn't a plain number, like "2019–now", is typed instead.
 *
 * The element gets `.on` as counting starts. If the token dies, the exact text is back
 * before the next paint.
 */
export async function count(a: Agent, el: HTMLElement, T: Token): Promise<void> {
  if (!rendered(el)) {
    el.classList.add("on");
    return;
  }

  const value = pick(el, "[data-v]");
  const target = value.textContent ?? "";
  const num = parseFloat(target.replace(/[^0-9.]/g, ""));
  if (!/^[\d,.]+%?$/.test(target.replace(/[~+]/g, "")) || !Number.isFinite(num)) {
    await type(a, el, T);
    return;
  }

  const r = docRect(el);
  await move(a, r.x + 10, r.y + r.h / 2, T);

  const sel = overlay(a, "sel");
  sel.style.left = `${r.x - 4}px`;
  sel.style.top = `${r.y - 4}px`;
  sel.style.width = `${r.w + 8}px`;
  sel.style.height = `${r.h + 8}px`;
  const tab = document.createElement("span");
  tab.textContent = `${a.label} · count`;
  sel.append(tab);

  // Whatever comes before and after the digits, such as "~" or "+", stays put.
  const before = target.match(/^[^0-9]*/)?.[0] ?? "";
  const after = target.match(/[^0-9]*$/)?.[0] ?? "";
  const commas = target.includes(",");

  const show = (e: number) => {
    const n = Math.round(num * e);
    value.textContent = before + (commas ? n.toLocaleString("en-US") : String(n)) + after;
  };
  // Zero first, so the number never shows its final value before it counts.
  show(0);
  el.classList.add("on");
  try {
    await tween(700 + Math.min(500, num), T, show);
  } finally {
    value.textContent = target;
    fadeOut(sel);
  }
}
