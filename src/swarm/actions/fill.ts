import type { Agent } from "../agents";
import { docRect, rendered } from "../dom";
import { click, fadeOut, overlay } from "../overlay";
import { sleep, type Token } from "../time";
import { move } from "./move";

/**
 * Places media: the cursor points at the element, an outline tagged
 * "<agent> · placing image" (or another `label`) appears over it, the cursor clicks,
 * and the element gets `.on`, which fades and scales it in through the CSS.
 */
export async function fill(a: Agent, el: Element, T: Token, label = "placing image"): Promise<void> {
  if (!rendered(el)) {
    el.classList.add("on");
    return;
  }

  const r = docRect(el);
  await move(a, r.x + r.w * 0.5, r.y + r.h * 0.55, T);

  const sel = overlay(a, "sel");
  sel.style.left = `${r.x}px`;
  sel.style.top = `${r.y}px`;
  sel.style.width = `${r.w}px`;
  sel.style.height = `${r.h}px`;
  const tab = document.createElement("span");
  tab.textContent = `${a.label} · ${label}`;
  sel.append(tab);

  await sleep(260, T);
  click(a);
  el.classList.add("on");
  await sleep(220, T);
  fadeOut(sel);
}
