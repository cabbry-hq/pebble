import { createHashHistory, createRouter } from "@tanstack/react-router";
import { PageError, PageNotFound, PagePending } from "./boundaries";
import { routeTree } from "./routeTree.gen";

export const router = createRouter({
  routeTree,
  // A chrome-extension:// page has no server to answer /words: the path lives in the hash.
  history: createHashHistory(),
  // Hovering or focusing a nav link fetches that page's chunk and runs its loader.
  defaultPreload: "intent",
  defaultPendingComponent: PagePending,
  defaultErrorComponent: PageError,
  defaultNotFoundComponent: PageNotFound,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface StaticDataRouteOption {
    /** The page's name in the tab title. */
    title?: string;
  }
}
