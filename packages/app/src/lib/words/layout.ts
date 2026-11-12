/**
 * The writer's keyboard, so a slipped finger costs less than a random wrong
 * letter. Chrome's Keyboard API (`navigator.keyboard.getLayoutMap()`) works in
 * pages and content scripts but not in the service worker, so the content
 * script reads it and sends it with each `words:analyze`.
 */

/** The physical letter keys row by row, from the Q, A and Z positions. */
const ROWS = [
  ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"],
  ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon"],
  ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"],
];

interface KeyboardApi {
  getLayoutMap(): Promise<ReadonlyMap<string, string>>;
}

let rows: Promise<string[] | undefined> | null = null;

/**
 * What each letter row types, as three strings ("qwertyuiop", …), or
 * undefined where the API is missing or refused (Firefox, Safari, a
 * cross-origin frame). Read once per page.
 */
export function keyboardRows(): Promise<string[] | undefined> {
  rows ??= (async () => {
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardApi }).keyboard;
    if (!keyboard?.getLayoutMap) return undefined;
    const map = await keyboard.getLayoutMap();
    // A key the layout doesn't report holds a space, so the others keep their place.
    return ROWS.map((row) => row.map((code) => map.get(code)?.[0] ?? " ").join(""));
  })().catch(() => undefined);
  return rows;
}
