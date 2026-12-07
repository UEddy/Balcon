import { forwardRef, useImperativeHandle, useRef } from "react";
import { COPY } from "../copy";

const S = COPY.shortcuts;

export interface ShortcutsHelpHandle {
  open(): void;
}

/** The list of keyboard shortcuts, in a native modal dialog (a sheet on phones). */
export const ShortcutsHelp = forwardRef<ShortcutsHelpHandle>(function ShortcutsHelp(_props, ref) {
  const dialog = useRef<HTMLDialogElement>(null);
  useImperativeHandle(ref, () => ({
    open: () => {
      if (!dialog.current?.open) dialog.current?.showModal();
    },
  }));
  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="shortcuts-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <div className="sheet-panel">
        <span className="chooser-grip" aria-hidden="true" />
        <h2 id="shortcuts-title">{S.title}</h2>
        <dl className="keys">
          {S.keys.map((k) => (
            <div key={k.k}>
              <dt>
                <kbd>{k.k}</kbd>
              </dt>
              <dd>{k.t}</dd>
            </div>
          ))}
        </dl>
        <form method="dialog">
          <button className="secondary">{S.close}</button>
        </form>
      </div>
    </dialog>
  );
});
