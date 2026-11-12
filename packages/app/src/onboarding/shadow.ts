import { useEffect, useState } from "react";
import { loadIslandFont } from "@/components/island/IslandApp";
import islandCss from "@/components/island/island.css?inline";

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

/**
 * A shadow mount that lives as long as the calling component. An inert one is
 * for show: clicks and focus pass it by, and it stays out of the reading order.
 */
export function useShadowMount(tag: string, { inert = false } = {}): ShadowMount | null {
  const [mounted, setMounted] = useState<ShadowMount | null>(null);
  useEffect(() => {
    const m = createShadowMount(tag);
    m.host.inert = inert;
    setMounted(m);
    return () => {
      m.host.remove();
      setMounted(null);
    };
  }, [tag, inert]);
  return mounted;
}
