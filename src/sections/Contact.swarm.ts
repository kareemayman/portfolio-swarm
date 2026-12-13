import { box } from "@/swarm/actions/box";
import { chips } from "@/swarm/actions/chips";
import { move } from "@/swarm/actions/move";
import { type, typeAll, typePh } from "@/swarm/actions/type";
import type { Agent } from "@/swarm/agents";
import { docRect, pick } from "@/swarm/dom";
import { click } from "@/swarm/overlay";
import { track, type Script } from "@/swarm/runner";
import { sleep } from "@/swarm/time";

/**
 * Contact and the agent console, the last section. ai types the heading, the big line and
 * the intro. backend frames the console, types its header and welcome lines, then its
 * input's placeholder and the Run button. frontend pops the suggestions in, types the
 * email, then frames and labels each contact button. Then all three gather around the
 * console's input, click together, and hold there a moment.
 */
export const ask: Script = async (T, { fe, be, ai }, [section]) => {
  const agentConsole = pick(section, "#console");
  const form = pick(agentConsole, "form");
  const email = pick(section, "code");
  const texts = (el: Element) => el.querySelectorAll<HTMLElement>('[data-b="text"]');

  await Promise.all([
    track(ai, T, async () => {
      await type(ai, pick(section, "h2"), T);
      await typeAll(ai, section.querySelectorAll<HTMLElement>(':scope > div > p[data-b="text"]'), T);
    }),
    track(be, T, async () => {
      await sleep(300, T);
      await box(be, agentConsole, T);
      await typeAll(be, texts(pick(agentConsole, ":scope > :first-child")), T);
      await typeAll(be, texts(pick(agentConsole, '[role="log"]')), T);
      await typePh(be, pick(form, "input") as HTMLInputElement, T);
      await type(be, pick(form, "button"), T);
    }),
    track(fe, T, async () => {
      await sleep(500, T);
      await chips(fe, section.querySelectorAll('[data-b="chip"]'), T);
      await type(fe, email, T);
      for (const button of email.parentElement!.querySelectorAll<HTMLElement>(':scope > [data-b="box"]')) {
        await box(fe, button, T);
        await type(fe, pick(button, '[data-b="text"]'), T);
      }
    }),
  ]);

  // Each agent is claimed again, so the idle follow leaves it alone, and all three click
  // once the last has arrived.
  const r = docRect(form);
  const spots: [Agent, number, number][] = [
    [fe, r.x + r.w * 0.3, r.y + r.h + 12],
    [be, r.x + r.w * 0.6, r.y - 8],
    [ai, r.x + r.w - 60, r.y + r.h + 6],
  ];
  const arrived = Promise.all(spots.map(([a, x, y]) => move(a, x, y, T)));
  await Promise.all(
    spots.map(([a]) =>
      track(a, T, async () => {
        await arrived;
        click(a);
        await sleep(600, T);
      }),
    ),
  );
};
