import { createFileRoute, redirect } from "@tanstack/react-router";
import { stylesSearch } from "./ai";

/** Styles live at the bottom of AI rewrites; links from the popup, tips and the Island still say `/styles`. */
export const Route = createFileRoute("/styles")({
  validateSearch: stylesSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/ai", search, replace: true });
  },
});
