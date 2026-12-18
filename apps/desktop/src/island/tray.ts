import { defaultWindowIcon } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { TrayIcon } from "@tauri-apps/api/tray";
import { DISCORD_URL } from "@/components/discord-link";
import { isLinux, isMac } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { onField, openLink } from "~/native";
import type { IslandStore } from "./store";
import { desktopOn, PAUSE_MS, pausedUntil } from "./switch";
import black from "./tray-black.png?url";
import white from "./tray-white.png?url";
import { startUpdates, type Updates } from "./update";

const TRAY_ID = "pebble";

const bytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

/**
 * Pebble's mark in one colour, as the icons beside it are: an outlined tile
 * with the pebble inside. A Mac takes it as a template, black on clear, which
 * macOS tints to match the menu bar. On Linux it's white on GNOME's dark top
 * bar, and on Plasma's panel whichever of white or black shows on its colour
 * scheme. Windows shows the app's icon, as its tray does.
 */
async function trayIcon(off: boolean) {
  // A fade that fails leaves the plain icon: better than none.
  const shade = (url: string) => (off ? faded(url).catch(() => bytes(url)) : bytes(url));
  if (isMac) return { icon: await shade(black), iconAsTemplate: true };
  if (isLinux) return { icon: await shade((await invoke<boolean>("light_panel")) ? black : white) };
  return { icon: (await defaultWindowIcon()) ?? undefined };
}

/** How much of the icon shows while Pebble is off. */
const OFF_OPACITY = 0.35;

/**
 * The icon faded, for while Pebble is off: GNOME's top bar shows no tooltip,
 * so the icon is the one sign of it there. Windows keeps the app's icon and
 * its tooltip.
 */
async function faded(url: string) {
  const image = await createImageBitmap(await (await fetch(url)).blob());
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) return bytes(url);
  context.globalAlpha = OFF_OPACITY;
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : bytes(url);
}

/** The app the writer was last in, which the menu can turn Pebble off for. */
interface LastApp {
  exe: string;
  name: string;
}

/** Everything the menu shows, so it's rebuilt only when one of them changes. */
function describe(store: IslandStore, app: LastApp | null, update: string | null) {
  const { prefs, styles } = store.get();
  return {
    on: prefs.on,
    pausedUntil: prefs.pausedUntil,
    paid: prefs.paid,
    app,
    appOff: app ? prefs.offIn.includes(app.exe) : false,
    styles: styles.map((s) => ({ id: s.id, name: s.name })),
    styleId: styles.find((s) => s.id === prefs.defaultStyleId)?.id ?? styles[0]?.id,
    /** A new version downloaded and waiting for a restart. */
    update,
  };
}
type View = ReturnType<typeof describe>;

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function tooltip(v: View) {
  if (!v.on) return "Pebble (off)";
  if (v.pausedUntil) return `Pebble (paused until ${clock(v.pausedUntil)})`;
  return "Pebble";
}

async function toggleApp(app: LastApp) {
  const off = await settings.disabledSites.getValue();
  if (off.includes(app.exe)) return settings.disabledSites.setValue(off.filter((exe) => exe !== app.exe));
  await rememberApp(app);
  await settings.disabledSites.setValue([...off, app.exe]);
}

/**
 * Settings lists apps by the name people know them by (where Pebble is off,
 * the Styles per app): each app written in is kept with its name, once.
 */
async function rememberApp(app: LastApp) {
  const names = await settings.appNames.getValue();
  if (names[app.exe] !== app.name) await settings.appNames.setValue({ ...names, [app.exe]: app.name });
}

const openSettings = (path?: string) => void invoke("open_page", { page: "settings", path }).catch(() => {});

/** A built menu and everything in it, each held by Rust until closed. */
interface Built {
  menu: Menu;
  parts: { close(): Promise<void> }[];
}

/** Build the menu for `v`. Every action ends with `redraw`, since Windows ticks a check item by itself. */
async function buildMenu(v: View, redraw: () => void, updates: Updates): Promise<Built> {
  const parts: Built["parts"] = [];
  const keep = <T extends { close(): Promise<void> }>(part: T) => (parts.push(part), part);
  const act = (work: () => unknown) => () => void Promise.resolve(work()).finally(redraw);
  const separator = async () => keep(await PredefinedMenuItem.new({ item: "Separator" }));
  const item = async (text: string, action: () => void) => keep(await MenuItem.new({ text, action }));
  const check = async (text: string, checked: boolean, work: () => unknown) =>
    keep(await CheckMenuItem.new({ text, checked, action: act(work) }));
  const items: (MenuItem | CheckMenuItem | PredefinedMenuItem | Submenu)[] = [
    await check("Pebble on", v.on, () => desktopOn.setValue(!v.on)),
  ];
  if (v.on)
    items.push(
      v.pausedUntil
        ? await item(
            `Resume (paused until ${clock(v.pausedUntil)})`,
            act(() => pausedUntil.setValue(0)),
          )
        : await item(
            "Pause for 1 hour",
            act(() => pausedUntil.setValue(Date.now() + PAUSE_MS)),
          ),
    );
  const app = v.app;
  if (app) items.push(await check(`Off in ${app.name}`, v.appOff, () => toggleApp(app)));
  items.push(await separator());
  if (v.styles.length) {
    const styles = [];
    for (const s of v.styles)
      styles.push(await check(s.name, s.id === v.styleId, () => settings.defaultStyleId.setValue(s.id)));
    items.push(keep(await Submenu.new({ text: "Style", items: styles })));
  }
  items.push(
    await item("Settings…", () => openSettings()),
    await item(v.paid ? "Pebble Pro" : "Upgrade to Pro…", () => openSettings("/pro")),
    await item(
      "Feedback on Discord…",
      () =>
        void openLink(DISCORD_URL).catch((error: unknown) => console.error("Pebble: couldn't open Discord:", error)),
    ),
    await separator(),
  );
  if (v.update) items.push(await item(`Restart to update to ${v.update}`, () => void updates.apply()));
  items.push(await item("Quit Pebble", () => void invoke("quit")));
  return { menu: keep(await Menu.new({ items })), parts };
}

/**
 * Pebble's icon by the clock, the one way to reach it while nothing is on
 * show: switch it off or pause it, turn it off for the app in use, pick the
 * Style, open Settings, say something on Discord, restart into an update, quit. The menu follows the
 * settings as they change. It also keeps each app's name as the writer types in it, for Settings.
 * Returns a stop.
 */
export function startTray(store: IslandStore): () => void {
  let app: LastApp | null = null;
  /** Names are saved one at a time, so two apps in quick succession both stay. */
  let remembering: Promise<unknown> = Promise.resolve();
  let shown = "";
  /** Whether the icon on show is the faded one. */
  let off = false;
  let stopped = false;
  // Builds run one at a time, in order: the menu ends on the newest settings.
  // The menu on show; the one before it is closed once replaced (each holds Windows menu handles).
  let built: Built | null = null;
  const updates = startUpdates(() => refresh());
  const redraw = () => {
    shown = "";
    refresh();
  };
  let queue: Promise<unknown> = (async () => {
    // A reloaded Island (in development) leaves the last one behind.
    await TrayIcon.removeById(TRAY_ID).catch(() => {});
    const v = describe(store, app, updates.ready());
    shown = JSON.stringify(v);
    off = !v.on;
    built = await buildMenu(v, redraw, updates);
    return TrayIcon.new({
      id: TRAY_ID,
      ...(await trayIcon(!v.on)),
      tooltip: tooltip(v),
      menu: built.menu,
      showMenuOnLeftClick: true,
    });
  })();
  const tray = queue as Promise<TrayIcon>;
  tray.catch((error: unknown) => console.error("Pebble: no tray icon:", error));
  function refresh() {
    queue = queue
      .then(async () => {
        const v = describe(store, app, updates.ready());
        const next = JSON.stringify(v);
        if (stopped || next === shown) return;
        shown = next;
        const t = await tray;
        const fresh = await buildMenu(v, redraw, updates);
        const old = built;
        built = fresh;
        await t.setMenu(fresh.menu);
        await t.setTooltip(tooltip(v));
        if (off !== !v.on) {
          off = !v.on;
          if (isLinux || isMac) await t.setIcon((await trayIcon(off)).icon ?? null);
        }
        await Promise.all((old?.parts ?? []).map((part) => part.close().catch(() => {})));
      })
      .catch((error: unknown) => console.warn("Pebble: the tray menu didn't update:", error));
  }
  const unsubscribe = store.subscribe(refresh);
  // Plasma's panel turns light or dark with the colour scheme; the icon follows.
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const recolour = () => {
    if (!isLinux || stopped) return;
    void tray
      .then(async (t) => t.setIcon((await trayIcon(off)).icon ?? null))
      .catch((error: unknown) => console.warn("Pebble: the tray icon didn't change:", error));
  };
  scheme.addEventListener("change", recolour);
  // Pebble's own windows and the taskbar report no field: the app before them stays.
  const unlisten = onField((event) => {
    const f = event.field;
    if (!f || f.app === app?.exe) return;
    app = { exe: f.app, name: f.appName };
    const seen = app;
    void (remembering = remembering.then(() => rememberApp(seen)).catch(() => {}));
    refresh();
  });
  return () => {
    stopped = true;
    scheme.removeEventListener("change", recolour);
    updates.stop();
    unsubscribe();
    void unlisten.then((stop) => stop());
    void tray
      .then(async (t) => {
        await t.close();
        await Promise.all((built?.parts ?? []).map((part) => part.close()));
      })
      .catch(() => {});
  };
}
