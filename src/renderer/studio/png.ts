// src/renderer/studio/png.ts
//
// Draws a finished SVG onto a canvas and returns a PNG data URL.

export async function svgToPng(svg: string, width = 1920, height = 1080): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The graphic could not be drawn.'));
      img.src = url;
    });
    try {
      await img.decode();
    } catch {
      /* already decoded */
    }
    // A moment for the embedded fonts.
    await new Promise((r) => setTimeout(r, 150));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas to draw on.');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
