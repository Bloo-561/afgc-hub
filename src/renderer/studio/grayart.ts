// src/renderer/studio/grayart.ts
//
// "Black-and-white character art": every character picture in a finished
// graphic (tagged data-art="1" by the kit) is swapped for a grey copy. The
// copies are real grey pictures, not a filter, so Affinity shows them the same.
import { grayscale } from '../upcoming/colors';

const done = new Map<string, string>();
const working = new Map<string, Promise<string>>();
const ART_RE = /(<image\b[^>]*?data-art="1"[^>]*?xlink:href=")([^"]+)(")/g;

/** The graphic with grey art where a grey copy is ready, and the pictures still to convert. */
export function swapGray(svg: string): { svg: string; missing: string[] } {
  const missing = new Set<string>();
  const out = svg.replace(ART_RE, (m, a: string, url: string, b: string) => {
    const g = done.get(url);
    if (g) return `${a}${g}${b}`;
    missing.add(url);
    return m;
  });
  return { svg: out, missing: [...missing] };
}

/** Makes the grey copies (each picture once). */
export async function prepareGray(urls: string[]): Promise<void> {
  await Promise.all(
    urls.map((u) => {
      if (done.has(u)) return Promise.resolve(done.get(u)!);
      let p = working.get(u);
      if (!p) {
        p = grayscale(u, 1600)
          .catch(() => u)
          .then((g) => {
            done.set(u, g);
            working.delete(u);
            return g;
          });
        working.set(u, p);
      }
      return p;
    })
  );
}

/** A whole graphic in black and white (waits for the copies; for saving). */
export async function grayGraphic(svg: string): Promise<string> {
  const first = swapGray(svg);
  if (!first.missing.length) return first.svg;
  await prepareGray(first.missing);
  return swapGray(svg).svg;
}
