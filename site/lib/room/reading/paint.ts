import { INK, PAGE_H, fontCss, type Page, type Theme } from "./layout";

/**
 * Draws a set page into a canvas: the paper (or the screen's glass) and, with `ink`, the type.
 * The page planes in the room show these as textures; at rest the type is laid over them as DOM
 * text instead (sharper than any texture), and the plane shows the blank paper.
 */

export type Gutter = "left" | "right" | "none";

const images = new Map<string, HTMLImageElement>();

/** An image for a page, loading; `onLoad` runs once it can be drawn. */
export function pageImage(src: string, onLoad: () => void): HTMLImageElement | null {
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.decoding = "async";
    img.src = src;
    images.set(src, img);
  }
  if (img.complete && img.naturalWidth) return img;
  img.addEventListener("load", onLoad, { once: true });
  return null;
}

/** A small fixed noise tile for the paper's tooth (made once). */
let tooth: HTMLCanvasElement | null = null;
function toothTile(): HTMLCanvasElement {
  if (tooth) return tooth;
  tooth = document.createElement("canvas");
  tooth.width = tooth.height = 128;
  const g = tooth.getContext("2d")!;
  const d = g.createImageData(128, 128);
  let s = 1337;
  for (let i = 0; i < d.data.length; i += 4) {
    s = (s * 16807) % 2147483647;
    const v = (s / 2147483647) * 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 10;
  }
  g.putImageData(d, 0, 0);
  return tooth;
}

export function paintPaper(g: CanvasRenderingContext2D, wpx: number, hpx: number, theme: Theme, gutter: Gutter): void {
  const c = INK[theme];
  g.fillStyle = c.paper;
  g.fillRect(0, 0, wpx, hpx);
  if (theme === "paper") {
    g.fillStyle = g.createPattern(toothTile(), "repeat")!;
    g.fillRect(0, 0, wpx, hpx);
    // the fold: a soft shade toward the spine, and a hint of light on the outer edge
    if (gutter !== "none") {
      const atLeft = gutter === "left";
      const gw = wpx * 0.16;
      const grad = g.createLinearGradient(atLeft ? 0 : wpx, 0, atLeft ? gw : wpx - gw, 0);
      grad.addColorStop(0, "rgba(70,48,25,0.26)");
      grad.addColorStop(0.35, "rgba(70,48,25,0.08)");
      grad.addColorStop(1, "rgba(70,48,25,0)");
      g.fillStyle = grad;
      g.fillRect(atLeft ? 0 : wpx - gw, 0, gw, hpx);
    }
    // edges age a little
    const v = g.createRadialGradient(
      wpx / 2,
      hpx / 2,
      Math.min(wpx, hpx) * 0.45,
      wpx / 2,
      hpx / 2,
      Math.max(wpx, hpx) * 0.75,
    );
    v.addColorStop(0, "rgba(90,60,30,0)");
    v.addColorStop(1, "rgba(90,60,30,0.10)");
    g.fillStyle = v;
    g.fillRect(0, 0, wpx, hpx);
  } else {
    const v = g.createRadialGradient(wpx / 2, hpx / 2, 0, wpx / 2, hpx / 2, Math.max(wpx, hpx) * 0.7);
    v.addColorStop(0, "rgba(60,120,95,0.10)");
    v.addColorStop(1, "rgba(0,0,0,0.25)");
    g.fillStyle = v;
    g.fillRect(0, 0, wpx, hpx);
  }
}

/**
 * Paints `pages` side by side (one, or two columns of a wide screen) at `scale` pixels per unit,
 * from x offset `ox` units. `repaint` is called when an image arrives later.
 */
export function paintInk(
  g: CanvasRenderingContext2D,
  page: Page,
  theme: Theme,
  scale: number,
  ox: number,
  repaint: () => void,
): void {
  const c = INK[theme];
  g.save();
  g.scale(scale, scale);
  g.translate(ox, 0);
  for (const b of page.boxes) {
    if (b.kind === "redact") {
      g.fillStyle = theme === "paper" ? "#17120e" : "#d9e6df";
      g.fillRect(b.x, b.y, b.w, b.h);
    } else if (b.kind === "image" && b.src) {
      const img = pageImage(b.src, repaint);
      if (img) {
        // cover fit
        const k = Math.max(b.w / (b.nw ?? img.naturalWidth), b.h / (b.nh ?? img.naturalHeight));
        const sw = b.w / k;
        const sh = b.h / k;
        const nw = b.nw ?? img.naturalWidth;
        const nh = b.nh ?? img.naturalHeight;
        const sx = ((nw - sw) / 2) * (img.naturalWidth / nw);
        const sy = ((nh - sh) / 2) * (img.naturalHeight / nh);
        g.drawImage(img, sx, sy, sw * (img.naturalWidth / nw), sh * (img.naturalHeight / nh), b.x, b.y, b.w, b.h);
        if (theme === "paper") {
          // printed on the page: a touch of the paper's warmth through it
          g.globalCompositeOperation = "multiply";
          g.fillStyle = "rgba(241,233,216,0.35)";
          g.fillRect(b.x, b.y, b.w, b.h);
          g.globalCompositeOperation = "source-over";
        }
      } else {
        g.fillStyle = theme === "paper" ? "rgba(80,60,40,0.12)" : "rgba(255,255,255,0.06)";
        g.fillRect(b.x, b.y, b.w, b.h);
      }
    }
  }
  g.textBaseline = "alphabetic";
  for (const r of page.runs) {
    g.font = fontCss(r.font, r.size);
    g.fillStyle = c[r.ink];
    g.fillText(r.text, r.x, r.base);
    if (r.href) {
      g.fillRect(r.x, r.base + r.size * 0.14, r.w, Math.max(1 / scale, r.size * 0.05));
    }
  }
  g.restore();
}

/** Pixel height of a page texture: enough for type to stay readable while the page moves. */
export const TEXTURE_PX = 1280;

export function pageCanvas(
  wUnits: number,
  hUnits = PAGE_H,
): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; scale: number } {
  const canvas = document.createElement("canvas");
  const scale = TEXTURE_PX / PAGE_H;
  canvas.width = Math.round(wUnits * scale);
  canvas.height = Math.round(hUnits * scale);
  return { canvas, g: canvas.getContext("2d")!, scale };
}
