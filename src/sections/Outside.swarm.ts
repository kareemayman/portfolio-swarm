import { box } from "@/swarm/actions/box";
import { fill } from "@/swarm/actions/fill";
import { type, typeAll } from "@/swarm/actions/type";
import { pick } from "@/swarm/dom";
import { track, type Script } from "@/swarm/runner";
import { sleep } from "@/swarm/time";

/**
 * Outside work: backend types the heading. frontend builds the music card: its frame,
 * the waveform placed, its number, title and text typed, then the play button framed and
 * labelled. ai builds the competitive programming card a beat later.
 */
export const outside: Script = async (T, { fe, be, ai }, [section]) => {
  const [music, programming] = section.querySelectorAll<HTMLElement>('div[data-b="box"]');
  await Promise.all([
    track(be, T, () => type(be, pick(section, "h2"), T)),
    track(fe, T, async () => {
      await box(fe, music, T);
      await fill(fe, pick(music, '[data-b="fill"]'), T, "placing waveform");
      await typeAll(fe, words(music), T);
      const play = pick(music, 'button[data-b="box"]');
      await box(fe, play, T);
      await type(fe, pick(play, '[data-b="text"]'), T);
    }),
    track(ai, T, async () => {
      await sleep(250, T);
      await box(ai, programming, T);
      await typeAll(ai, words(programming), T);
    }),
  ]);
};

/** A card's own lines: its number, title and text, not the play button's label. */
const words = (card: HTMLElement) => card.querySelectorAll<HTMLElement>(':scope > [data-b="text"]');
