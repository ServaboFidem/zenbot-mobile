// Gathers items and hands them over together, at most once every `ms`: stream tokens arrive far faster than the
// screen is worth redrawing.
export function makeBatcher<T>(flush: (items: T[]) => void, ms = 80) {
  let held: T[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    held = [];
  };
  const now = () => {
    const items = held;
    cancel();
    if (items.length) flush(items);
  };
  return {
    add(item: T) {
      held.push(item);
      timer ??= setTimeout(now, ms);
    },
    now,
    cancel,
  };
}
