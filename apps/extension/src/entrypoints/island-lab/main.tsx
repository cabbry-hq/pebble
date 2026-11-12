import "~/lib/use-chrome";
import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?inline";
import { useEffect, useState, type CSSProperties } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "@/components/island/Island";
import { TipCard, UpgradeCard } from "@/components/island/tips";
import { styleChoice, type IslandController } from "@/components/island/use-island";
import { DATASETS, fixture, styleFixture, TIP_VIEWS, tipFixture, VIEWS, type Dataset, type ViewName } from "./fixtures";
// Dev-only (dropped from production builds in wxt.config.ts): the real Island,
// in a shadow root like on a site, fed fixture states behind a Demo / Worst
// case toggle. Open chrome-extension://<id>/island-lab.html in a dev build.
import islandCss from "@/components/island/island.css?inline";

type Params = { view: ViewName; data: Dataset; dark: boolean; rtl: boolean };

function readParams(): Params {
  const q = new URLSearchParams(location.search);
  const view = q.get("view") as ViewName;
  const data = q.get("data") as Dataset;
  return {
    view: VIEWS.includes(view) ? view : "rewrites",
    data: DATASETS.includes(data) ? data : "demo",
    dark: q.get("theme") === "dark",
    rtl: q.get("dir") === "rtl",
  };
}

function writeParams(p: Params) {
  const q = new URLSearchParams({ view: p.view, data: p.data });
  if (p.dark) q.set("theme", "dark");
  if (p.rtl) q.set("dir", "rtl");
  history.replaceState(null, "", `?${q}`);
}

const FIELD: CSSProperties = {
  position: "absolute",
  top: 64,
  left: 24,
  width: "min(640px, calc(100vw - 48px))",
  height: 120,
  boxSizing: "border-box",
  padding: "12px 16px",
  border: "2px solid #888",
  borderRadius: 12,
  font: "16px/24px system-ui, sans-serif",
};

function Lab() {
  // The toggles reload the page, so the Lab reads its params once.
  const [p] = useState(readParams);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    document.documentElement.dir = p.rtl ? "rtl" : "ltr";
    document.body.style.background = p.dark ? "#16171a" : "#f5f5f4";
    document.body.style.color = p.dark ? "#eee" : "#111";
  }, [p.dark, p.rtl]);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("resize", bump);
    return () => window.removeEventListener("resize", bump);
  }, []);

  const state = fixture(p.view, p.data);
  const { styles: stored, styleId: firstStyle } = styleFixture(p.data);
  const styles = stored.map(styleChoice);
  const [styleId, setStyleId] = useState(firstStyle);
  const controller: IslandController = {
    state,
    anchor: () => {
      const el = document.querySelector("pebble-island")?.shadowRoot?.getElementById("field");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: p.rtl ? r.right - 120 : r.left + 16, top: r.top + 12, height: 24 };
    },
    anchorTick: tick,
    onViewportChange: () => () => {},
    enabled: true,
    highlightChanges: true,
    chargeKey: "Alt",
    learnable: false,
    noKeys: false,
    preferAbove: false,
    history: [],
    styles,
    styleId,
    cycleStyle(delta) {
      const at = Math.max(
        0,
        styles.findIndex((st) => st.id === styleId),
      );
      setStyleId(styles[(at + delta + styles.length) % styles.length]?.id);
    },
    setStyle: setStyleId,
    styleMenu() {},
    openStyles() {},
    next() {},
    previous() {},
    pick() {},
    acceptHighlighted() {},
    leavePickMode() {},
    dismiss() {},
    learn() {},
    submitInstruction() {},
    cancelComposer() {},
    backToRewrites() {},
    refine() {},
    moveRewrite() {},
    applyRewrite: async () => true,
    openSettings() {},
  };
  const original =
    "original" in state ? state.original : "word" in state && typeof state.word === "object" ? state.word.word : "";

  return (
    <>
      <div id="field" style={{ ...FIELD, background: p.dark ? "#1f2024" : "#fff" }}>
        {original.split("\n")[0]}
      </div>
      <div
        className={p.dark ? "dark" : undefined}
        style={{ display: "contents", colorScheme: p.dark ? "dark" : "light" }}
      >
        {/* Keyed per fixture: a fresh Island, like each real session. */}
        {p.view === "upgrade" ? (
          <UpgradeCard key={p.data} tip={tipFixture(p.view, p.data)} onClose={() => {}} onThen={() => {}} />
        ) : TIP_VIEWS.includes(p.view) ? (
          <TipCard
            key={`${p.view}-${p.data}`}
            tip={tipFixture(p.view, p.data)}
            onTake={() => {}}
            onDecline={() => {}}
            onTurnOff={() => {}}
          />
        ) : (
          <Island key={`${p.view}-${p.data}`} controller={controller} />
        )}
      </div>
    </>
  );
}

function Toggles() {
  const [p, setP] = useState(readParams);
  useEffect(() => {
    const id = setInterval(() => setP(readParams()), 200);
    return () => clearInterval(id);
  }, []);
  const go = (patch: Partial<Params>) => {
    writeParams({ ...p, ...patch });
    location.reload();
  };
  const seg = (active: boolean): CSSProperties => ({
    border: 0,
    borderRadius: 6,
    padding: "4px 8px",
    font: "12px system-ui, sans-serif",
    background: active ? "#fff" : "transparent",
    color: "#222",
    boxShadow: active ? "0 1px 2px rgba(0,0,0,.2)" : "none",
    cursor: "pointer",
  });
  const track: CSSProperties = {
    display: "flex",
    gap: 2,
    padding: 3,
    background: "#ddd",
    borderRadius: 8,
    flexWrap: "wrap",
  };
  return (
    <div
      dir="ltr"
      style={{
        position: "fixed",
        bottom: 12,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        maxWidth: "calc(100vw - 24px)",
      }}
    >
      <div style={track}>
        {VIEWS.map((v) => (
          <button key={v} type="button" style={seg(v === p.view)} onClick={() => go({ view: v })}>
            {v}
          </button>
        ))}
      </div>
      <div style={track}>
        {DATASETS.map((d) => (
          <button key={d} type="button" style={seg(d === p.data)} onClick={() => go({ data: d })}>
            {{ demo: "Demo data", worst: "Worst case", empty: "Empty", one: "One" }[d]}
          </button>
        ))}
        <button type="button" style={seg(p.dark)} onClick={() => go({ dark: !p.dark })}>
          Dark
        </button>
        <button type="button" style={seg(p.rtl)} onClick={() => go({ rtl: !p.rtl })}>
          RTL
        </button>
      </div>
    </div>
  );
}

// Same font trick as the content script: @font-face is ignored in a shadow root.
try {
  const bytes = Uint8Array.from(atob(geistFont.slice(geistFont.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  const face = new FontFace("Pebble Geist", bytes, { weight: "100 900" });
  document.fonts.add(face);
  void face.load();
} catch {
  // System font.
}

const host = document.createElement("pebble-island");
document.documentElement.append(host);
const shadow = host.attachShadow({ mode: "open" });
const style = document.createElement("style");
style.textContent = islandCss.replaceAll(":root", ":host");
const mount = document.createElement("div");
shadow.append(style, mount);
ReactDOM.createRoot(mount).render(<Lab />);
ReactDOM.createRoot(document.getElementById("root")!).render(<Toggles />);
