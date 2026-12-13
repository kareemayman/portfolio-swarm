import type { Agent } from "../agents";
import { docRect, rendered } from "../dom";
import { click } from "../overlay";
import { sleep, type Token } from "../time";
import { move } from "./move";

/** Pops chips in one by one: the cursor hops to each and clicks it, and it gets `.on`. */
export async function chips(a: Agent, els: Iterable<Element>, T: Token): Promise<void> {
  for (const chip of els) {
    if (!rendered(chip)) {
      chip.classList.add("on");
      continue;
    }
    const r = docRect(chip);
    await move(a, r.x + r.w / 2, r.y + r.h / 2, T, 190);
    click(a);
    chip.classList.add("on");
    await sleep(50, T);
  }
}
