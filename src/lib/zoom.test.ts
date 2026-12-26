import { contained, MAX_SCALE, SQUEEZE, within as held, zoomAt as zoomed, type Place } from './zoom';

// toEqual tells -0 from 0; the screen does not
const flat = <A extends unknown[]>(f: (...args: A) => Place) => (...args: A): Place => {
  const p = f(...args);
  return { scale: p.scale, x: p.x + 0, y: p.y + 0 };
};
const within = flat(held);
const zoomAt = flat(zoomed);

const screen = { width: 400, height: 800 };
const wide = { width: 2000, height: 1000 }; // fits as 400 x 200
const tall = { width: 1000, height: 2000 }; // fits as 400 x 800, the whole screen
const rest = { scale: 1, x: 0, y: 0 };

test('contained', () => {
  expect(contained(wide, screen)).toEqual({ width: 400, height: 200 });
  expect(contained({ width: 40, height: 80 }, screen)).toEqual(screen); // a small picture grows to fit
  expect(contained(null, screen)).toEqual(screen);
  expect(contained({ width: 0, height: 0 }, screen)).toEqual(screen);
});

test('within', () => {
  expect(within({ scale: 1, x: 50, y: -50 }, tall, screen)).toEqual({ scale: 1, x: 0, y: 0 });
  expect(within({ scale: 2, x: 500, y: -900 }, tall, screen)).toEqual({ scale: 2, x: 200, y: -400 });
  expect(within({ scale: 2, x: 150, y: -300 }, tall, screen)).toEqual({ scale: 2, x: 150, y: -300 });
  // twice a 200 high picture still fits the height, so it moves sideways only
  expect(within({ scale: 2, x: 150, y: 90 }, wide, screen)).toEqual({ scale: 2, x: 150, y: 0 });
});

test('zoomAt keeps the point under the fingers', () => {
  expect(zoomAt(rest, 2, { x: 200, y: 400 }, tall, screen)).toEqual({ scale: 2, x: 0, y: 0 });
  const point = { x: 300, y: 300 };
  const once = zoomAt(rest, 2, point, tall, screen);
  expect(once).toEqual({ scale: 2, x: -100, y: 100 });
  // the same part of the picture is under it after a second step
  const twice = zoomAt(once, 4, point, tall, screen);
  const under = (p: typeof once) => [(100 - p.x) / p.scale, (-100 - p.y) / p.scale];
  expect(under(twice)).toEqual(under(once));
});

test('zoomAt stays between its limits', () => {
  expect(zoomAt(rest, 9, { x: 200, y: 400 }, tall, screen).scale).toBe(MAX_SCALE);
  // squeezed under 1 it is centred, ready to spring back
  expect(zoomAt({ scale: 1.2, x: 40, y: 0 }, 0.1, { x: 0, y: 0 }, tall, screen)).toEqual({ scale: SQUEEZE, x: 0, y: 0 });
});
