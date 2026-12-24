/**
 * The browser's back, for a button that takes the reader out of a screen. The
 * step is made a moment after it is asked for, so a second press before that
 * would take one more and leave the screen behind it too: it is let go.
 */
let going = false;
export function backOnce(): void {
  if (going) return;
  going = true;
  const done = () => { going = false; window.clearTimeout(late); window.removeEventListener("popstate", done); };
  // A step that never comes does not keep the button dead.
  const late = window.setTimeout(done, 2000);
  window.addEventListener("popstate", done);
  history.back();
}
