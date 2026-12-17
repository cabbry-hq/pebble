// Pebble's KWin script, loaded by Pebble's input method on KDE Plasma
// (`window.rs`): tells it which window is active, where it is, on which
// screen, and which windows sit in front of it. Nothing else is read, and it
// goes only to Pebble's input method on this computer.

let last = "";
const watched = new Set();

function rect(g) {
  return { x: g.x, y: g.y, width: g.width, height: g.height };
}

function describe(w) {
  if (!w) return null;
  const order = workspace.stackingOrder;
  const above = [];
  for (let i = order.indexOf(w) + 1; i < order.length; i++) {
    const o = order[i];
    if (o.minimized || o.deleted || o.inputMethod || !o.onCurrentDesktop || o.opacity === 0) continue;
    above.push({ pid: o.pid, frame: rect(o.frameGeometry) });
  }
  const output = w.output;
  // Pebble's input panel, which KWin puts just under the caret.
  const panel = workspace.windowList().find((o) => o.inputMethod && !o.deleted);
  // KWin's JavaScript has no object spread.
  const screen = output ? rect(output.geometry) : null;
  if (screen) {
    screen.index = workspace.screens.indexOf(output);
    screen.scale = output.devicePixelRatio || 1;
  }
  return {
    id: String(w.internalId),
    pid: w.pid,
    ids: [w.desktopFileName, w.resourceClass, w.resourceName],
    caption: w.caption,
    client: rect(w.clientGeometry),
    frame: rect(w.frameGeometry),
    minimized: w.minimized,
    output: screen,
    above,
    panel: panel ? rect(panel.frameGeometry) : null,
  };
}

function send() {
  const json = JSON.stringify(describe(workspace.activeWindow));
  if (json === last) return;
  last = json;
  callDBus("com.cabbry.Pebble.Shell", "/com/cabbry/Pebble/KWin", "com.cabbry.Pebble.KWin", "Window", json);
}

function watch(w) {
  if (!w || watched.has(w)) return;
  watched.add(w);
  for (const signal of [w.frameGeometryChanged, w.captionChanged, w.minimizedChanged, w.outputChanged]) {
    if (signal) signal.connect(send);
  }
  if (w.closed)
    w.closed.connect(() => {
      watched.delete(w);
      send();
    });
}

for (const w of workspace.windowList()) watch(w);
workspace.windowAdded.connect((w) => {
  watch(w);
  send();
});
// Not every KWin has every signal; switching desktops also activates a window.
for (const signal of [workspace.windowActivated, workspace.stackingOrderChanged, workspace.currentDesktopChanged]) {
  if (signal) signal.connect(send);
}
// Asked again by the input method (a restart of it, or of Pebble).
send();
