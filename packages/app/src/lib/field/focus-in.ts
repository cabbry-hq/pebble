/**
 * Every `focusin`, including focus moving between two boxes in one shadow
 * root. The document never hears that move: both ends retarget to the same
 * shadow host, and an event whose target and related target are one node
 * stops short of it. So each open shadow root focus has gone into is listened
 * to as well, and `fn` hears each move once, wherever it was heard first.
 * Returns a stop.
 */
export function listenFocusIn(fn: (e: FocusEvent) => void): () => void {
  const roots = new Set<ShadowRoot>();
  const heard = new WeakSet<Event>();
  const listen = (root: ShadowRoot) => {
    if (roots.has(root)) return;
    roots.add(root);
    root.addEventListener("focusin", onFocusIn, true);
  };
  const onFocusIn = (e: Event) => {
    if (heard.has(e)) return;
    heard.add(e);
    // The open roots on the way to what took focus (closed ones aren't in the path).
    for (const node of e.composedPath()) if (node instanceof ShadowRoot) listen(node);
    // A root whose component left the page needs no listener.
    for (const root of roots) {
      if (root.host.isConnected) continue;
      root.removeEventListener("focusin", onFocusIn, true);
      roots.delete(root);
    }
    fn(e as FocusEvent);
  };
  document.addEventListener("focusin", onFocusIn, true);
  // Focus may be in a shadow root already, gone there before this listened (Pebble mounts on first focus).
  for (let el = document.activeElement; el?.shadowRoot; el = el.shadowRoot.activeElement) listen(el.shadowRoot);
  return () => {
    document.removeEventListener("focusin", onFocusIn, true);
    for (const root of roots) root.removeEventListener("focusin", onFocusIn, true);
    roots.clear();
  };
}
