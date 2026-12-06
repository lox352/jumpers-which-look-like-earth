import type { CardWords } from "./card";

/*
 * Links to designs that show the design where they are posted. The design
 * is kept after the # in the site's address, which nothing reading a link
 * for a preview ever sees; so Copy link sends the design's card to the link
 * maker (share/), which keeps it and gives back a link of its own, whose
 * preview is the card, and which sends a person on to the design. Where the
 * link maker cannot be reached, the link is the site's own, as it was.
 */

/** Where links are made: the site's own link maker, or, while the site is worked on, one named for the purpose. */
const maker = (): string | undefined => {
  const named = import.meta.env.VITE_SHARE as string | undefined;
  if (named) return named;
  return location.hostname === "jumpers.whichlooklike.earth" ? "https://share.whichlooklike.earth" : undefined;
};

/**
 * A link to the design that shows its card: the link maker's, or `plain`,
 * the site's own, if there is none, no card, or no answer in a few seconds.
 */
export const linkWithCard = async (plain: string, design: string, words: CardWords, card: Promise<Blob | undefined>): Promise<string> => {
  const origin = maker();
  if (!origin) return plain;
  try {
    const drawn = await card;
    if (!drawn) return plain;
    const form = new FormData();
    form.set("design", design);
    form.set("title", words.title);
    form.set("about", words.about);
    form.set("card", drawn, "card.jpg");
    const reply = await fetch(`${origin}/cards`, { method: "POST", body: form, signal: AbortSignal.timeout(8000) });
    if (!reply.ok) return plain;
    const { url } = (await reply.json()) as { url?: unknown };
    return typeof url === "string" && url.startsWith(`${origin}/`) ? url : plain;
  } catch {
    return plain;
  }
};

/**
 * Puts a link that takes a moment to make on the clipboard, and gives it
 * back. Handed over as it is promised, where the browser can take it so,
 * as the click that asked for it only lets the page write to the clipboard
 * for a moment after; if it cannot be written at all, it throws, and the
 * link can be shown to be copied by hand.
 */
export const copyWhenMade = async (link: Promise<string>): Promise<string> => {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": link.then((text) => new Blob([text], { type: "text/plain" })) })]);
      return link;
    } catch {
      // Then as text, below, once it is made.
    }
  }
  const text = await link;
  await navigator.clipboard.writeText(text);
  return text;
};
