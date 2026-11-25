import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { createRoot } from "react-dom/client";

// base-ui's modal Dialog for the modal e2e step (bundled by e2e/modal-fixtures.mjs).

function Fixture() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen} modal>
      <Dialog.Portal>
        <Dialog.Backdrop style={{ position: "fixed", inset: 0, background: "rgb(0 0 0 / 0.2)" }} />
        <Dialog.Popup
          id="bpopup"
          style={{
            position: "fixed",
            left: 120,
            top: 90,
            width: 560,
            padding: 12,
            background: "#fff",
            borderRadius: 16,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <Dialog.Title style={{ margin: 0, fontSize: 15 }}>New post</Dialog.Title>
          <textarea id="bta" rows={3} />
          <Dialog.Close>Close</Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

let root = null;
let el = null;
window.mountBaseUiDialog = () => {
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  root.render(<Fixture />);
};
window.unmountBaseUiDialog = () => {
  root?.unmount();
  el?.remove();
};
