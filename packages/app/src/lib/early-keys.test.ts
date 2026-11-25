import { describe, expect, it } from "vitest";
import { guardKeys, listenKeys } from "./early-keys";

/**
 * A window stand-in: the tests need only its listeners. It has no phases, so
 * the capture flag is dropped (Node's EventTarget can't remove a listener
 * added with it).
 */
const fakeWindow = () => {
  const target = new EventTarget();
  return {
    addEventListener: (type: string, fn: EventListener) => target.addEventListener(type, fn),
    removeEventListener: (type: string, fn: EventListener) => target.removeEventListener(type, fn),
    dispatchEvent: (e: Event) => target.dispatchEvent(e),
  } as unknown as Window;
};
const key = (type: "keydown" | "keyup") => new Event(type, { cancelable: true }) as KeyboardEvent;

describe("guardKeys", () => {
  it("runs the handlers ahead of the page's listeners, which a claimed key never reaches", () => {
    const win = fakeWindow();
    guardKeys(win);
    const page: string[] = [];
    win.addEventListener("keydown", () => page.push("down"), true);
    win.addEventListener("keyup", () => page.push("up"), true);
    // Added after the page's listeners, as the Island is.
    listenKeys(
      win,
      (e) => e.stopImmediatePropagation(),
      () => {},
    );
    win.dispatchEvent(key("keydown"));
    win.dispatchEvent(key("keyup"));
    expect(page).toEqual(["up"]);
  });

  it("stops handing keys to a handler once it stops", () => {
    const win = fakeWindow();
    guardKeys(win);
    let heard = 0;
    const stop = listenKeys(
      win,
      () => heard++,
      () => heard++,
    );
    win.dispatchEvent(key("keydown"));
    stop();
    win.dispatchEvent(key("keyup"));
    expect(heard).toBe(1);
  });

  it("listens on its own where no guard is", () => {
    const win = fakeWindow();
    const heard: string[] = [];
    const stop = listenKeys(
      win,
      () => heard.push("down"),
      () => heard.push("up"),
    );
    win.dispatchEvent(key("keydown"));
    win.dispatchEvent(key("keyup"));
    stop();
    win.dispatchEvent(key("keydown"));
    expect(heard).toEqual(["down", "up"]);
  });
});
