import { HotkeysProvider, type CustomHotkeys } from "@tanstack/react-hotkeys";
import { useCallback, useEffect, useState } from "react";
import { appHotkeys } from "@/lib/hotkeys";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { PAGES, Shell, type PageId } from "./layout";
import { AiPage } from "./pages/ai";
import { GeneralPage } from "./pages/general";
import { KeyboardPage } from "./pages/keyboard";
import { WordsPage } from "./pages/words";

const pageFromHash = (): PageId => {
  const id = location.hash.slice(1);
  return PAGES.some((p) => p.id === id) ? (id as PageId) : "general";
};

export default function App() {
  const [custom, setCustom] = useStored(settings.customHotkeys);
  const [page, setPage] = useState<PageId>(pageFromHash);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next: PageId) => {
    history.replaceState(null, "", `#${next}`);
    setPage(next);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const label = PAGES.find((p) => p.id === page)?.label;
    document.title = `${label} · Dyslexia settings`;
  }, [page]);

  return (
    <HotkeysProvider
      appHotkeys={appHotkeys}
      customHotkeys={custom as CustomHotkeys | undefined}
      onCustomHotkeysChange={(next) => setCustom(next as Record<string, unknown>)}
    >
      <Shell page={page} onNavigate={navigate}>
        {page === "general" && <GeneralPage />}
        {page === "ai" && <AiPage onNavigate={navigate} />}
        {page === "keyboard" && <KeyboardPage />}
        {page === "words" && <WordsPage />}
      </Shell>
    </HotkeysProvider>
  );
}
