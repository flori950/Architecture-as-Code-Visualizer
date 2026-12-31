import fontUrl from './fonts/special-gothic.woff2?url';

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const SVG = 'http://www.w3.org/2000/svg';

/**
 * The map on screen as a file of its own. It carries its font along and
 * leaves out what only makes sense on the page: trains and click areas.
 */
export const svgOf = async (
  map: SVGSVGElement,
  ground: string
): Promise<string> => {
  const response = await fetch(fontUrl);
  if (!response.ok) throw new Error('The font did not load.');
  const font = await dataUrl(
    new Blob([await response.arrayBuffer()], { type: 'font/woff2' })
  );
  const copy = map.cloneNode(true) as SVGSVGElement;
  for (const node of copy.querySelectorAll('.train, .hit')) node.remove();
  for (const node of [copy, ...copy.querySelectorAll('.stop, text')])
    for (const { name } of [...node.attributes])
      if (/^(role|tabindex|aria-.*|data-.*)$/.test(name))
        node.removeAttribute(name);

  const title = document.createElementNS(SVG, 'title');
  title.textContent = map.getAttribute('aria-label');
  const style = document.createElementNS(SVG, 'style');
  style.textContent = `@font-face{font-family:'Special Gothic';src:url(${font}) format('woff2');font-weight:400 700;font-stretch:75% 125%}text{font-family:'Special Gothic','Helvetica Neue',Arial,sans-serif}.bold,.name{font-weight:600}.name{font-stretch:77%;letter-spacing:-.01em}`;
  const back = document.createElementNS(SVG, 'rect');
  back.setAttribute('width', '100%');
  back.setAttribute('height', '100%');
  back.setAttribute('fill', ground);
  copy.prepend(title, style, back);
  return new XMLSerializer().serializeToString(copy);
};

/** Phones refuse canvases with more pixels than this. */
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8000;

export const pngOf = async (
  svg: string,
  width: number,
  height: number
): Promise<Blob> => {
  const image = new Image();
  image.src = await dataUrl(new Blob([svg], { type: 'image/svg+xml' }));
  await image.decode();
  const scale = Math.min(
    2,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height))
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser has no canvas.');
  // Safari only knows the font inside a picture some moments after loading
  // it, so everything is drawn twice.
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  await new Promise(resolve => setTimeout(resolve, 200));
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      blob =>
        blob ? resolve(blob) : reject(new Error('No picture came out.')),
      'image/png'
    )
  );
};

export const save = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Some browsers only start reading after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
