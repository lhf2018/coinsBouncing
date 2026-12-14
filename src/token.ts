export const tokenFont = '800 22px system-ui';

let context: CanvasRenderingContext2D;

export function tokenRadius(text: string) {
  context ??= document.createElement('canvas').getContext('2d')!;
  context.font = tokenFont;
  const bounds = context.measureText(text);
  const width = bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight;
  const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
  // Use resting glyph size so the bounce animation cannot deflect nearby coins.
  return (Math.hypot(width, height) / 2 + 1) / 30;
}
