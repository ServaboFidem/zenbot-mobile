// Where a zoomed picture sits on the screen. Pure, so it tests without a phone; each function is a worklet too, as the
// viewer calls it from its gestures, off the JavaScript thread.

export const MAX_SCALE = 5;
export const TAP_SCALE = 2.5;
/** How small a pinch may squeeze the picture before it is let go and springs back to 1. */
export const SQUEEZE = 0.6;

export interface Size { width: number; height: number }
/** The picture's scale about the screen's centre, and how far it is moved from there. */
export interface Place { scale: number; x: number; y: number }

/** The size of a picture fitted whole into the screen; the screen's own until the picture's size is known. */
export function contained(picture: Size | null, screen: Size): Size {
  'worklet';
  if (!picture?.width || !picture.height) return screen;
  const fit = Math.min(screen.width / picture.width, screen.height / picture.height);
  return { width: picture.width * fit, height: picture.height * fit };
}

/** The same place, moved back so that no edge of the picture comes inside the screen's. A side that fits is centred. */
export function within(place: Place, picture: Size | null, screen: Size): Place {
  'worklet';
  const fitted = contained(picture, screen);
  const maxX = Math.max(0, (fitted.width * place.scale - screen.width) / 2);
  const maxY = Math.max(0, (fitted.height * place.scale - screen.height) / 2);
  return {
    scale: place.scale,
    x: Math.min(maxX, Math.max(-maxX, place.x)),
    y: Math.min(maxY, Math.max(-maxY, place.y)),
  };
}

/** The picture scaled to `scale`, with what is under `point` (from the screen's top left) staying under it. */
export function zoomAt(place: Place, scale: number, point: { x: number; y: number }, picture: Size | null, screen: Size): Place {
  'worklet';
  const next = Math.min(MAX_SCALE, Math.max(SQUEEZE, scale));
  const by = next / place.scale;
  const px = point.x - screen.width / 2;
  const py = point.y - screen.height / 2;
  return within({ scale: next, x: px - by * (px - place.x), y: py - by * (py - place.y) }, picture, screen);
}
