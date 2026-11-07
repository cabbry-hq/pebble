import { useEffect, useState } from "react";
import { loadIslandFont } from "@/components/island/IslandApp";
import islandCss from "../content/style.css?inline";

export interface ShadowMount {
  host: HTMLElement;
  shadow: ShadowRoot;
  mount: HTMLElement;
}

/**
 * A shadow root carrying the Island's own stylesheet, the same isolation it
 * gets on a site, so the Island on this page is pixel for pixel the real one.
 */
export function createShadowMount(tag: string): ShadowMount {
  loadIslandFont();
  const host = document.createElement(tag);
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  // Tokens are written for :root; inside the shadow root they belong on :host.
  style.textContent = islandCss.replaceAll(":root", ":host");
  const mount = document.createElement("div");
  shadow.append(style, mount);
  return { host, shadow, mount };
}

/** A shadow mount that lives as long as the calling component. */
export function useShadowMount(tag: string): ShadowMount | null {
  const [mounted, setMounted] = useState<ShadowMount | null>(null);
  useEffect(() => {
    const m = createShadowMount(tag);
    setMounted(m);
    return () => {
      m.host.remove();
      setMounted(null);
    };
  }, [tag]);
  return mounted;
}
