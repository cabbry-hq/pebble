import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";
import { chargeAndPick, stubModel, unstubModel } from "../stub.mjs";

// Steps: quoted.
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
