import type { Agent } from "../agents";
import { docRect, rendered } from "../dom";
import { click } from "../overlay";
import { tween, type Token } from "../time";
import { move } from "./move";

type Line = { x0: number; y0: number; x1: number; y1: number };

/**
 * Draws a line kept in an element's `--p` custom property, which its CSS reads as
 * `transform: scaleX(var(--p, 1))` on a pseudo-element: 0 is undrawn, 1 is whole. The
 * cursor clicks at (x0, y0) and rides the line's end to (x1, y1) as --p runs from 0 to 1,
 * then the element gets `.on`, which keeps it drawn. A line its CSS doesn't show at this
 * width (`display: none` on the pseudo-element) is just marked drawn.
 */
export async function draw(
  a: Agent,
  el: HTMLElement,
  T: Token,
  { x0, y0, x1, y1 }: Line,
  pseudo = "::before",
): Promise<void> {
  if (!rendered(el) || getComputedStyle(el, pseudo).display === "none") {
    el.classList.add("on");
    return;
  }

  await move(a, x0, y0, T, 240);
  click(a);
  try {
    await tween(380, T, (e) => {
      el.style.setProperty("--p", String(e));
      a.set(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e);
    });
    el.classList.add("on");
  } finally {
    // Drawn or stopped, the inline --p goes, leaving the markup as the server sent it.
    el.style.removeProperty("--p");
    if (!el.getAttribute("style")) el.removeAttribute("style");
  }
}

/** Draws the divider along the top of each row in a table: every `[data-p]`, in order. */
export async function lines(a: Agent, table: Element, T: Token): Promise<void> {
  for (const row of table.querySelectorAll<HTMLElement>("[data-p]")) {
    const r = docRect(row);
    await draw(a, row, T, { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y });
  }
}
