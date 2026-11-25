import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";
import { chargeAndPick, stubModel, unstubModel } from "../stub.mjs";

// Steps: quoted, let-go, fullscreen, quiet.
//
// To-do 1 in docs/grammarly-site-quirks.md: a reply's quoted thread and
// signature, code, and hidden text aren't the writer's prose. Marks leave them
// out, and a Rewrite of the whole Field stops before the quote and signature.

if (want("quoted")) {
  const site = await sitePage(
    "https://mail.google.com/mail/u/0/",
    `<div id="body" contenteditable="true" role="textbox" style="min-height:240px"><div dir="ltr">I recieve teh letter<br clear="all"><div><br></div><span class="gmail_signature_prefix">-- </span><br><div dir="ltr" class="gmail_signature" data-smartmail="gmail_signature">Sam Recieve, teh signer</div></div><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On Mon, Sam wrote:<br></div><blockquote class="gmail_quote">We recieve teh parcel on Monday.</blockquote></div></div>`,
    "gmail",
  );
  await site.page.click("#body");
  await site.page.keyboard.press("Control+Home");
  await site.page.keyboard.press("End");
  const m = await site.settledMarks();
  const firstLine = await site.page.evaluate(() => document.querySelector("#body").getBoundingClientRect().y + 40);
  log("quoted gmail:", m.map((x) => `${x.kind}@${x.x},${x.y}`).join(" "));
  expect(m.length === 2 && m.every((x) => x.y < firstLine), "quoted gmail", "only the reply's two typos get Marks");

  // A Rewrite of the whole Field takes the reply and leaves the rest as it was.
  const tail = () =>
    site.page.evaluate(() => {
      const body = document.querySelector("#body");
      return [".gmail_signature", "div.gmail_quote"].map((s) => body.querySelector(s)?.textContent).join(" | ");
    });
  const before = await tail();
  await stubModel(["I received the letter."]);
  await chargeAndPick(site, "quoted gmail");
  const reply = await site.page.evaluate(() => document.querySelector("#body").innerText.split("\n")[0]);
  const after = await tail();
  log("quoted rewrite:", JSON.stringify(reply), "| tail kept:", after === before);
  expect(reply === "I received the letter.", "quoted rewrite", `the reply should be rewritten (got ${reply})`);
  expect(after === before, "quoted rewrite", `the signature and quote should stay (got ${after})`);
  await unstubModel();
  await site.close();

  // Code and hidden text, on any site.
  const any = await sitePage(
    "https://notes.pebble.test/",
    `<div id="note" contenteditable="true"><p>I recieve it.</p><pre>teh code recieve</pre><p>Run <code>tehcmd --recieve</code> now<span style="display:none"> recieve teh</span>.</p><p aria-hidden="true">teh hidden</p></div>`,
  );
  await any.page.click("#note");
  await any.page.keyboard.press("Control+End");
  const n = await any.settledMarks();
  log("quoted code and hidden:", n.length, "Marks");
  expect(n.length === 1, "quoted code and hidden", `only "recieve" in the first line gets a Mark (got ${n.length})`);
  await wait(100);
  await any.close();
}

if (want("let-go")) {
  // To-do 7: a Field locked (a chat box disabled while it sends), turned read-only, or in a
  // dialog fading out loses its Marks and the help open for one; typed in again, it gets them back.
  const site = await sitePage(
    "https://letgo.pebble.test/",
    `<textarea id="ta"></textarea><div id="ce" contenteditable="true"></div>
    <div id="dlg" role="dialog"><textarea id="dt"></textarea></div>`,
  );
  const typed = async (id) => {
    await site.page.click(`#${id}`);
    await site.page.keyboard.type("I recieve teh letter", { delay: 10 });
    return site.until(async () => (await site.marks()).length, 4000);
  };
  const cleared = () => site.until(async () => (await site.marks()).length === 0, 1500);
  /** Set a property (or the opacity) of the element with `id`, as the page's own script would. */
  const set = (id, prop, value) =>
    site.page.evaluate(
      ([id, prop, value]) => {
        const el = document.getElementById(id);
        if (prop === "opacity") el.style.opacity = value;
        else el[prop] = value;
      },
      [id, prop, value],
    );

  // Help open on a Mark (the caret in "recieve"), then the box turns read-only.
  await typed("ta");
  await site.page.keyboard.press("Control+Home");
  for (let i = 0; i < 4; i++) await site.page.keyboard.press("ArrowRight");
  const help = await site.until(() => site.island(), 3000);
  await set("ta", "readOnly", true);
  const gone = await cleared();
  const shut = await site.until(async () => (await site.island()) === null, 1500);
  log(
    "let-go read-only:",
    help ? "help was open," : "no help open,",
    gone ? "Marks cleared" : "Marks stayed",
    shut ? "help shut" : "help stayed",
  );
  expect(!!help && gone && shut, "let-go read-only", "the Marks and the open help should go");
  await set("ta", "readOnly", false);
  await site.page.keyboard.press("End");
  await site.page.keyboard.type(" again", { delay: 10 });
  const back = await site.until(async () => (await site.marks()).length, 4000);
  expect(back > 0, "let-go read-only", "typing again should bring the Marks back");

  // A rich-text box that stops being editable.
  await typed("ce");
  await set("ce", "contentEditable", "false");
  expect(await cleared(), "let-go not editable", "the Marks should go");

  // A dialog fading out before the page removes it: nothing on the box itself changes.
  await typed("dt");
  await set("dlg", "opacity", "0.05");
  expect(await cleared(), "let-go dialog fading", "the Marks should go");
  log("let-go not editable and dialog fading: Marks cleared");
  await site.close();
}

if (want("fullscreen")) {
  // To-do 12: an element going full screen after the Marks showed paints above them, unless
  // they're raised again. F9 takes the editor's box full screen, F10 another element.
  const site = await sitePage(
    "https://full.pebble.test/",
    `<div id="wrap" style="background:#fff;padding:40px"><div id="ed" contenteditable="true"></div></div>
    <div id="other" style="background:#eee;height:100px"></div>
    <script>
      document.addEventListener("keydown", (e) => {
        if (e.key === "F9") document.getElementById("wrap").requestFullscreen();
        if (e.key === "F10") document.getElementById("other").requestFullscreen();
      });
    </script>`,
  );
  /**
   * Whether the first Mark is painted on screen: its area screenshot with Pebble's layer
   * shown and hidden differs. (The page's hit test can't tell: during full screen it names
   * the full-screen element even over a popover painted above it.)
   */
  const painted = async () => {
    const box = await site.page.evaluate(() => {
      const b = document
        .querySelector("pebble-island")
        ?.shadowRoot?.querySelector(".pebble-marks .content > div")
        ?.firstElementChild?.getBoundingClientRect();
      return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.ceil(b.width), height: Math.ceil(b.height) };
    });
    if (!box) return null;
    const clip = { x: box.x, y: box.y, width: Math.max(box.width, 4), height: box.height + 6 };
    const layer = (v) =>
      site.page.evaluate((v) => {
        document.querySelector("pebble-island").shadowRoot.querySelector(".pebble-marks").style.visibility = v;
      }, v);
    const shown = await site.page.screenshot({ clip });
    await layer("hidden");
    const hidden = await site.page.screenshot({ clip });
    await layer("");
    return { on: !shown.equals(hidden), x: box.x, y: box.y };
  };
  await site.page.click("#ed");
  await site.page.keyboard.type("I recieve teh letter", { delay: 10 });
  await site.until(async () => (await site.marks()).length, 4000);
  await wait(500);
  const before = await painted();
  await site.page.keyboard.press("F9");
  await wait(800);
  const inFull = await site.page.evaluate(() => document.fullscreenElement?.id);
  const full = await site.until(async () => {
    const t = await painted();
    return t?.on && t;
  }, 2000);
  log("fullscreen in:", inFull, JSON.stringify(before), "→", JSON.stringify(full));
  expect(inFull === "wrap" && !!full, "fullscreen in", "the Marks should show above the full-screen editor");
  await site.page.evaluate(() => document.exitFullscreen());
  await wait(800);
  const after = await painted();
  log("fullscreen out:", JSON.stringify(before), "→", JSON.stringify(after));
  expect(
    !!after?.on && after.x === before?.x && after.y === before?.y,
    "fullscreen out",
    "the Marks should be back in place",
  );

  // Another element full screen covers the Field: its Marks go rather than float over it.
  await site.page.keyboard.press("F10");
  const gone = await site.until(async () => (await site.marks()).length === 0, 2000);
  log(
    "fullscreen other:",
    await site.page.evaluate(() => document.fullscreenElement?.id),
    gone ? "Marks cleared" : "Marks stayed",
  );
  expect(gone, "fullscreen other", "the Marks should go");
  await site.page.evaluate(() => document.exitFullscreen());
  await site.close();
}

if (want("quiet")) {
  // To-do 8: a site's own checker is hidden while Pebble Marks the box, and back once it lets
  // go. Gmail draws on `.ng` spans; Outlook through named CSS highlights. Each page here
  // carries the site's own rule, copied from it.
  const sites = [
    {
      url: "https://mail.google.com/mail/u/0/",
      html: `<style>.ng.G8OMXb { border-bottom: 2px dotted rgb(219, 55, 45); }</style>
        <div id="ed" contenteditable="true">I <span id="w" class="ng G8OMXb">recieve</span> it</div>`,
      drawn: () => getComputedStyle(document.getElementById("w")).borderBottomStyle !== "none",
    },
    {
      url: "https://outlook.live.com/mail/0/",
      html: `<style>::highlight(SpellingSquiggle-ms-editor) { text-decoration: #EB0000 wavy underline; }</style>
        <div id="ed" contenteditable="true">I <span id="w">recieve</span> it</div>
        <script>
          const r = new Range();
          r.selectNodeContents(document.getElementById("w"));
          CSS.highlights.set("SpellingSquiggle-ms-editor", new Highlight(r));
        </script>`,
      drawn: () =>
        getComputedStyle(document.getElementById("w"), "::highlight(SpellingSquiggle-ms-editor)").textDecorationLine !==
        "none",
    },
  ];
  for (const site of sites) {
    const label = `quiet ${new URL(site.url).hostname}`;
    const page = await sitePage(site.url, site.html, label);
    const drawn = () => page.page.evaluate(site.drawn);
    const before = await drawn();
    await page.page.click("#ed");
    await page.page.keyboard.press("End");
    await page.page.keyboard.type(" teh", { delay: 20 });
    await page.until(async () => (await page.marks()).length, 4000);
    const marking = await page.until(async () => !(await drawn()), 2000);
    // The box stops being editable: Pebble lets go, and the site's underline is back.
    await page.page.evaluate(() => (document.getElementById("ed").contentEditable = "false"));
    await page.until(async () => (await page.marks()).length === 0, 2000);
    const after = await page.until(() => drawn(), 2000);
    log(`${label}: site underline before ${before}, while Marking ${!marking}, after ${after}`);
    expect(before && marking && after, label, "the site's underline hides only while Pebble Marks the box");
    await page.close();
  }
}
