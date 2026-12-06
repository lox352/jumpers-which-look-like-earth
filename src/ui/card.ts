import { constructions, sizes } from "../design/grade";
import { defaultName } from "./projects";
import type { Snapshot } from "./Stage";
import type { Design } from "./state";

/*
 * A design's card: the picture a link to it shows wherever it is posted -
 * the jumper from in front and from behind, side by side on the site's
 * paper, under a stripe of its four yarns, with the site's name in the
 * corner. The link maker draws each design's as its link is read (share/),
 * from every jumper's shape drawn ahead of time by this very code
 * (share/bake): drawCard is the card's layout, and cardWords what a link's
 * preview says under it.
 */

export const CARD = { width: 1200, height: 630 } as const;

/** What a card's link says under it: the jumper's name, and a line about it. */
export interface CardWords {
  title: string;
  about: string;
}

/** Its yarns by name, where they have names: a yarn not named is called by its colour, which says nothing. */
const yarnWords = (d: Design) => {
  if (d.yarnNames.some((name) => !name || name.startsWith("#"))) return "four yarns";
  const [ocean, land, ice, desert] = d.yarnNames;
  return `${ocean}, ${land}, ${ice} and ${desert}`;
};

export const cardWords = (d: Design): CardWords => {
  const construction = constructions.find((one) => one.id === d.construction)?.label.toLowerCase() ?? "";
  const size = sizes.find((one) => one.id === d.size)?.label ?? d.size.toUpperCase();
  const knitted = d.direction === "bottom-up" ? "from the hem up" : "from the neck down";
  return {
    title: defaultName(d),
    about: `A ${construction} jumper with the whole Earth knitted round it, in ${yarnWords(d)}: size ${size}, knitted ${knitted}.`,
  };
};

const PAPER = "#f3efe7";
const CARD_LIGHT = "#fbf9f4";
const INK = "#1c1b18";
const INK_2 = "#4c4a44";
const MUTED = "#7a766c";
const SERIF = '"Instrument Serif", Georgia, serif';
const SANS = '"Instrument Sans Variable", "Instrument Sans", system-ui, sans-serif';
/** The stripe's yarns, in its order and shares, as the page's own: ocean, land, desert, ice. */
const STRIPE = [
  { yarn: 0, share: 3 },
  { yarn: 1, share: 2 },
  { yarn: 3, share: 1 },
  { yarn: 2, share: 1 },
];

/** The card, as a JPEG: undefined if the jumper is not drawn yet, or the browser cannot make one. */
export const drawCard = async (snapshot: Snapshot | undefined, yarns: readonly string[]): Promise<Blob | undefined> => {
  if (!snapshot) return undefined;
  const { width, height } = CARD;
  const half = width / 2;
  const stripe = 10;
  const front = snapshot(half, height - stripe - 40, 0);
  const back = snapshot(half, height - stripe - 40, Math.PI);
  if (!front || !back) return undefined;
  await Promise.all([document.fonts.load(`30px ${SERIF}`), document.fonts.load(`italic 30px ${SERIF}`), document.fonts.load(`600 13px ${SANS}`)]).catch(() => undefined);

  const card = document.createElement("canvas");
  card.width = width;
  card.height = height;
  const pen = card.getContext("2d");
  if (!pen) return undefined;
  // The page's ground, a little lighter behind each side of the jumper.
  pen.fillStyle = PAPER;
  pen.fillRect(0, 0, width, height);
  for (const x of [half / 2, half + half / 2]) {
    const glow = pen.createRadialGradient(x, height * 0.48, 0, x, height * 0.48, height * 0.62);
    glow.addColorStop(0, CARD_LIGHT);
    glow.addColorStop(1, PAPER);
    pen.fillStyle = glow;
    pen.fillRect(x - half / 2, stripe, half, height - stripe);
  }
  // Its yarns along the top, as the page has them.
  const shares = STRIPE.reduce((sum, one) => sum + one.share, 0);
  let at = 0;
  for (const { yarn, share } of STRIPE) {
    const w = (width * share) / shares;
    pen.fillStyle = yarns[yarn];
    pen.fillRect(Math.round(at), 0, Math.ceil(w), stripe);
    at += w;
  }
  pen.drawImage(front, 0, stripe + 20);
  pen.drawImage(back, half, stripe + 20);

  // Which side is which, small, under each.
  pen.font = `600 13px ${SANS}`;
  pen.fillStyle = MUTED;
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  if ("letterSpacing" in pen) pen.letterSpacing = "1.5px";
  pen.fillText("FRONT", half / 2, height - 16);
  pen.fillText("BACK", half + half / 2, height - 16);
  if ("letterSpacing" in pen) pen.letterSpacing = "0px";

  // The site's name, in the corner, as its masthead sets it.
  pen.textAlign = "left";
  pen.textBaseline = "alphabetic";
  const words: { text: string; font: string; colour: string }[] = [
    { text: "Jumpers ", font: `32px ${SERIF}`, colour: INK },
    { text: "which look like ", font: `italic 32px ${SERIF}`, colour: INK_2 },
    { text: "Earth", font: `32px ${SERIF}`, colour: INK },
  ];
  let x = 32;
  for (const word of words) {
    pen.font = word.font;
    pen.fillStyle = word.colour;
    pen.fillText(word.text, x, 58);
    x += pen.measureText(word.text).width;
  }

  return new Promise((resolve) => card.toBlob((blob) => resolve(blob ?? undefined), "image/jpeg", 0.88));
};
