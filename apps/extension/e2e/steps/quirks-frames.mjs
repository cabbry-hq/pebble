import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: frames.
//
// To-do 11 in docs/grammarly-site-quirks.md: editors that write in a
// same-origin iframe (TinyMCE, CKEditor 4, Gutenberg's canvas, Wix). Pebble's
// content script runs in the frame too, and draws its Marks and Island there.

if (want("frames")) {
  const site = await sitePage(
    "https://frames.pebble.test/",
    `<p style="height:120px">An editor below, as TinyMCE and CKEditor 4 build theirs.</p>
    <div style="margin-left:90px">
      <iframe id="blank" style="width:520px;height:120px;border:1px solid #ccc"></iframe>
      <iframe id="srcdoc" style="width:520px;height:120px;border:1px solid #ccc"
        srcdoc="<body contenteditable='true' style='font:16px system-ui;margin:12px'></body>"></iframe>
    </div>
    <script>
      // An about:blank frame written into by script and turned into an editor, as TinyMCE does.
      const doc = document.getElementById("blank").contentDocument;
      doc.open();
      doc.write("<!doctype html><html><body style='font:16px system-ui;margin:12px'></body></html>");
      doc.close();
      doc.designMode = "on";
    </script>`,
    "frames",
  );
  const errors = [];
  site.page.on("pageerror", (e) => e.stack?.includes("chrome-extension://") && errors.push(e.message));
  for (const id of ["blank", "srcdoc"]) {
    const frame = (await site.page.$(`#${id}`)).contentFrame();
    const inFrame = await frame;
    await site.page.frameLocator(`#${id}`).locator("body").click();
    await wait(900); // Pebble mounts in the frame once a Field there has focus.
    await site.page.keyboard.type("We go becuase", { delay: 20 });
    // The Mark, in the frame's own viewport, against where the word is.
    const placed = async () =>
      inFrame.evaluate(() => {
        const box = document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector(".pebble-marks .content > div")
          ?.firstElementChild?.getBoundingClientRect();
        const text = document.body.firstChild;
        const at = text?.textContent?.indexOf("becuase") ?? -1;
        if (!box || at < 0) return null;
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + "becuase".length);
        const word = range.getBoundingClientRect();
        return {
          dx: Math.round(box.x - word.x),
          dy: Math.round(box.y - word.y),
          w: Math.round(box.width - word.width),
        };
      });
    const mark = await site.until(placed, 4000);
    log(`frames ${id}:`, JSON.stringify(mark));
    expect(
      !!mark && Math.abs(mark.dx) <= 3 && Math.abs(mark.dy) <= 3 && Math.abs(mark.w) <= 4,
      `frames ${id}`,
      "a Mark should sit on the misspelled word",
    );
    const offered = await site.until(
      () =>
        inFrame.evaluate(() =>
          [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll("[role=option]") ?? [])].some(
            (o) => o.textContent.includes("because"),
          ),
        ),
      4000,
    );
    expect(offered, `frames ${id}`, "Candidates should show in the frame");
    await site.page
      .frameLocator(`#${id}`)
      .locator("pebble-island [role=option]")
      .filter({ hasText: /because/ })
      .first()
      .click();
    const fixed = await site.until(
      async () => (await inFrame.evaluate(() => document.body.innerText.trim())) === "We go because",
      2000,
    );
    log(`frames ${id} after the pick:`, JSON.stringify(await inFrame.evaluate(() => document.body.innerText.trim())));
    expect(fixed, `frames ${id}`, "the pick should fix the word");
  }
  expect(!errors.length, "frames", `Pebble threw: ${errors.join("; ")}`);
  await site.close();
}
