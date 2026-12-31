/**
 * Text widths without a browser, taken from the advance widths in
 * special-gothic.woff2 (characters 32 to 126, in thousandths of the font
 * size). The layout reserves room for every label, so it needs to know their
 * size before anything is drawn, and tests can check for collisions.
 */
const NAME = [
  145, 205, 323, 540, 426, 593, 484, 167, 238, 238, 342, 356, 185, 291, 189,
  275, 490, 273, 432, 455, 448, 447, 468, 391, 475, 465, 201, 201, 340, 359,
  340, 402, 597, 487, 471, 470, 480, 420, 402, 485, 490, 217, 320, 450, 394,
  633, 472, 499, 455, 503, 472, 443, 419, 486, 475, 701, 466, 450, 399, 238,
  275, 238, 364, 323, 368, 417, 447, 411, 447, 416, 284, 442, 437, 206, 206,
  411, 206, 641, 436, 437, 447, 447, 308, 385, 304, 433, 421, 608, 393, 404,
  359, 278, 201, 278, 361,
];
const TEXT = [
  220, 224, 326, 672, 553, 782, 615, 179, 272, 272, 433, 443, 187, 352, 208,
  356, 654, 325, 550, 577, 614, 570, 604, 497, 588, 592, 208, 219, 447, 449,
  447, 475, 797, 653, 628, 680, 684, 567, 506, 709, 684, 242, 386, 613, 509,
  807, 668, 724, 604, 724, 620, 591, 596, 655, 629, 901, 596, 599, 563, 289,
  356, 289, 450, 435, 366, 495, 549, 512, 549, 513, 311, 532, 532, 219, 219,
  470, 219, 813, 532, 536, 549, 548, 358, 444, 344, 532, 489, 689, 456, 486,
  435, 329, 228, 329, 464,
];

const FACES = {
  /** Condensed semibold, used for names. */
  name: { widths: NAME, other: 500, factor: 0.99 },
  /** Regular width, used for the second line. */
  text: { widths: TEXT, other: 720, factor: 1 },
  /** The same in semibold, used on signs. */
  bold: { widths: TEXT, other: 760, factor: 1.05 },
};
export type Face = keyof typeof FACES;

export const textWidth = (text: string, size: number, face: Face): number => {
  const { widths, other, factor } = FACES[face];
  let sum = 0;
  for (const char of text) sum += widths[char.charCodeAt(0) - 32] ?? other;
  return (sum / 1000) * size * factor;
};

/** Cuts long names in the middle, where they differ least. */
export const shorten = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.6);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
};

/** Cuts a text until it is no wider than `width`. */
export const fit = (
  text: string,
  width: number,
  size: number,
  face: Face
): string => {
  let short = text;
  for (
    let max = text.length - 1;
    max > 3 && textWidth(short, size, face) > width;
    max -= 1
  )
    short = shorten(text, max);
  return short;
};
