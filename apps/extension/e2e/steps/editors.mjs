import { BENCH, bundleFixture, island, log, page, shot, sw, wait, want } from "../harness.mjs";

// Steps: draft, slate (and Slate as Discord runs it, learning the selection late).
//
// A Rewrite (or a spelling Candidate) picked in a real editor: Draft.js as X's
// post composer runs it, Slate as Discord's message box does
// (e2e/fixtures/editors.jsx). After each write the editor's own model must
// hold exactly the new text, and a few more keystrokes must land after it,
// nothing reverted or doubled. The model is
// stubbed in the background (an OpenRouter reply), so no account is needed.

const squash = (t) => t.replace(/\s+/g, " ").trim();

/** Answers every OpenRouter request in the background with `rewrites`. */
const stubModel = (rewrites) =>
  sw.evaluate(async (rewrites) => {
    self.realFetch ??= self.fetch;
    self.fetch = async (url, init) => {
      const href = url instanceof Request ? url.url : url.toString();
      if (!href.includes("openrouter.ai")) return self.realFetch(url, init);
      const chunk = (delta, finish) =>
        `data: ${JSON.stringify({ id: "stub", object: "chat.completion.chunk", created: 0, model: "stub/model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const body = `${chunk({ role: "assistant", content: JSON.stringify({ rewrites }) }, null)}${chunk({}, "stop")}data: [DONE]\n\n`;
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    };
    await chrome.storage.local.set({ provider: "openrouter", openrouterKey: "sk-stub", openrouterModel: "stub/model" });
  }, rewrites);

const unstubModel = () =>
  sw.evaluate(async () => {
    if (self.realFetch) self.fetch = self.realFetch;
    await chrome.storage.local.remove(["openrouterKey", "openrouterModel"]);
    await chrome.storage.local.set({ provider: "chatgpt", writingMode: "replace" });
  });

const listed = async (label) => {
  for (let t = 0; t < 12000; t += 200) {
    await wait(200);
    if ((await island())?.text.includes("to refine")) return;
  }
  throw new Error(`${label}: the Rewrites never showed (${(await island())?.text})`);
};

/** Ask for Rewrites: a Charge on the box's text, or an Instruction from the Composer. */
const ask = async (label, instruction) => {
  await page.keyboard.down("Alt");
  if (!instruction) {
    await wait(1300);
    await page.keyboard.up("Alt");
    return listed(label);
  }
  await wait(40);
  await page.keyboard.up("Alt");
  const focused = () =>
    page.evaluate(() => document.querySelector("pebble-island")?.shadowRoot?.activeElement?.tagName === "TEXTAREA");
  for (let t = 0; t < 3000 && !(await focused()); t += 50) await wait(50);
  await page.keyboard.type(instruction, { delay: 5 });
  await page.keyboard.press("Enter");
  return listed(label);
};

/** Select `word` inside the editor, as a writer's drag would. */
const selectWord = (field, word) =>
  page.evaluate(
    ([field, word]) => {
      const walker = document.createTreeWalker(document.querySelector(field), NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const at = n.data.indexOf(word);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(n, at);
        range.setEnd(n, at + word.length);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        return;
      }
    },
    [field, word],
  );

const ONE = "Hello there, my good friend.";
const MULTI = "First paragraph here.\n\nSecond paragraph here.\nThird line.";
const CASES = [
  { name: "whole", typed: "hello there my good friend", rewrite: ONE, expect: ONE },
  { name: "whole, paragraphs", typed: "hello there my good friend", rewrite: MULTI, expect: MULTI },
  { name: "selection", typed: "alpha beta gamma", select: "beta", rewrite: "BETA two", expect: "alpha BETA two gamma" },
  { name: "empty box, Instruction", typed: "", instruction: "write a greeting", rewrite: ONE, expect: ONE },
  { name: "insert", mode: "insert", typed: "hello there", rewrite: "Fresh words.", expect: "hello there Fresh words." },
  {
    name: "empty box, insert",
    mode: "insert",
    typed: "",
    instruction: "write a greeting",
    rewrite: ONE,
    expect: ONE,
  },
  // A spelling Candidate: Slate never sees a word typed over by execCommand.
  { name: "spelling Candidate", typed: "I think becuase", candidate: "because", expect: "I think because" },
  // The caret left inside the word (Draft.js renders its old selection back): it ends after it.
  {
    name: "Candidate, caret in the word",
    typed: "I think teh cat",
    left: 6,
    candidate: "the",
    expect: "I think the cat",
    caret: 11,
  },
  // The page renders the pasted state late (X, busy): the box must not be written twice.
  { name: "whole, late render", lag: 80, typed: "hello there my good friend", rewrite: MULTI, expect: MULTI },
];

/** Ask for the case's Rewrite and pick it with its number. */
async function pickRewrite(label, field, c) {
  await sw.evaluate((mode) => chrome.storage.local.set({ writingMode: mode }), c.mode ?? "replace");
  await stubModel([c.rewrite]);
  if (c.select) await selectWord(field, c.select);
  await page.keyboard.press("Escape");
  await wait(150);
  await ask(label, c.instruction);
  await wait(300);
  if (c.lag) await page.evaluate((ms) => (window.draftLag = ms), c.lag);
  await page.keyboard.press("1");
  await wait(1500);
  await page.evaluate(() => (window.draftLag = 0));
}

/** Pick the spelling Candidate `word` for the word just typed. */
async function pickCandidate(label, word) {
  const offered = async () => (await island())?.text.includes(word);
  for (let t = 0; t < 3000; t += 100) {
    if (await offered()) break;
    await wait(100);
  }
  if (!(await offered())) throw new Error(`${label}: no Candidate ${word} (${(await island())?.text})`);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await wait(800);
}

/** Where the caret is, counted in the editor's text. */
const caretAt = (field) =>
  page.evaluate((field) => {
    const sel = getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return null;
    const before = document.createRange();
    before.setStart(document.querySelector(field), 0);
    before.setEnd(sel.anchorNode, sel.anchorOffset);
    return before.toString().length;
  }, field);

async function editor(name, field, { late = false } = {}) {
  await page.goto(BENCH);
  await page.addScriptTag({ path: bundleFixture("editors") });
  // Slate as Discord runs it (see slateLate in e2e/fixtures/editors.jsx).
  if (late) await page.evaluate(() => window.slateLate());
  // A fresh editor for each case, so one that breaks it doesn't fail the rest.
  const mount = async () => {
    await page.evaluate((name) => (window.unmountEditor(), window.mountEditor(name)), name);
    await page.waitForSelector(field);
  };
  const state = async () => ({
    model: await page.evaluate(() => window.editorText()),
    dom: await page.evaluate((field) => document.querySelector(field)?.innerText ?? null, field),
  });
  const failures = [];
  const errors = [];
  const onError = (e) => errors.push(e.message);
  page.on("pageerror", onError);
  for (const c of CASES) {
    const label = `${name}${late ? " (late selection)" : ""}, ${c.name}`;
    if (c.lag && name !== "draft") continue;
    await mount();
    await page.click(field, { timeout: 5000 });
    await page.keyboard.type(c.typed, { delay: c.candidate ? 40 : 10 });
    // The caret moves into the word once its Mark shows, which opens the help for it.
    if (c.left) await wait(1500);
    for (let i = 0; i < (c.left ?? 0); i++) await page.keyboard.press("ArrowLeft");
    await wait(300);
    await (c.candidate ? pickCandidate(label, c.candidate) : pickRewrite(label, field, c));
    const written = await state();
    const caret = c.caret === undefined ? undefined : await caretAt(field);
    if (written.dom === null) {
      failures.push(`${label}: the editor is gone after the write (${errors.splice(0).join("; ")})`);
      continue;
    }
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" XY", { delay: 30 });
    await wait(400);
    const typed = await state();
    log(`${label}:`, JSON.stringify(written.model), "→ typed:", JSON.stringify(typed.model));
    const wrong = [];
    if (caret !== c.caret) wrong.push(`the caret is at ${caret}, not after the word (${c.caret})`);
    if (written.model !== c.expect) wrong.push(`model holds ${JSON.stringify(written.model)}`);
    if (squash(written.dom ?? "") !== squash(c.expect)) wrong.push(`box shows ${JSON.stringify(written.dom)}`);
    if (typed.model !== `${c.expect} XY`) wrong.push(`after typing, model holds ${JSON.stringify(typed.model)}`);
    if (squash(typed.dom ?? "") !== squash(`${c.expect} XY`))
      wrong.push(`after typing, box shows ${JSON.stringify(typed.dom)}`);
    if (wrong.length) {
      await shot(`editors-${name}-${c.name.replace(/\W+/g, "-")}`);
      failures.push(`${label}: ${wrong.join("; ")}`);
    }
  }
  page.off("pageerror", onError);
  await page.evaluate(() => window.unmountEditor());
  await unstubModel();
  if (failures.length) throw new Error(`Writing in ${name}:\n  ${failures.join("\n  ")}`);
}

if (want("draft")) await editor("draft", ".public-DraftEditor-content");
if (want("slate")) {
  await editor("slate", "#slate");
  await editor("slate", "#slate", { late: true });
}
