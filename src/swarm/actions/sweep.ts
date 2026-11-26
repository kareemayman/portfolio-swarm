import type { Agent } from "../agents";
import { docRect, rendered } from "../dom";
import { tween, type Token } from "../time";
import { move } from "./move";

/**
 * Sweeps rows in, one at a time: the cursor moves to a row's left edge and rides across
 * it, and the row is uncovered from the left up to the cursor, through an inline
 * `clip-path`. The row then keeps `.on`.
 */
export async function sweep(a: Agent, rows: Iterable<HTMLElement>, T: Token): Promise<void> {
  for (const row of rows) {
    if (!rendered(row)) {
      row.classList.add("on");
      continue;
    }

    const r = docRect(row);
    const y = r.y + r.h / 2;
    await move(a, r.x, y, T, 160);

    // Kept to put back exactly: the server may have set an inline style (a row's --c).
    const style = row.getAttribute("style");
    row.style.clipPath = "inset(0 100% 0 0)";
    row.classList.add("on");
    try {
      await tween(300, T, (e) => {
        row.style.clipPath = `inset(0 ${100 - 100 * e}% 0 0)`;
        a.set(r.x + r.w * e, y);
      });
    } finally {
      // Swept or stopped, the row ends uncovered, with its markup as the server sent it.
      // The attribute is written back before it is removed: Chrome copies inline style
      // changes into it lazily, and removing it before that leaves an empty one behind.
      row.setAttribute("style", style ?? "");
      if (style === null) row.removeAttribute("style");
    }
  }
}
