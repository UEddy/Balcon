import { useId, useRef } from "react";
import { COPY } from "../copy";
import { IlloLeftToMe, IlloProtect } from "./Illustrations";

const C = COPY.chooser;

function Arrow() {
  return (
    <svg className="choice-arrow" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M4 10 H15 M10.5 5.5 L15 10 L10.5 14.5" />
    </svg>
  );
}
const CLOSE_MS = 200;

/**
 * The one "Get started" button, and the chooser it opens: a bottom sheet on
 * phones, a centred panel on wider screens. It is a native modal dialog, so
 * the page behind is inert (focus stays inside), screen readers announce it by
 * its title, and Escape closes it; a tap outside closes it too, and focus goes
 * back to the button. It slides and fades for 200 ms, not at all under
 * prefers-reduced-motion.
 */
export function GetStarted({ className = "button" }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const closing = useRef(0);

  const open = () => {
    const d = dialog.current;
    if (!d || d.open) return;
    window.clearTimeout(closing.current);
    d.removeAttribute("data-closing");
    d.showModal();
    d.querySelector<HTMLElement>(".choice")?.focus();
  };

  const close = () => {
    const d = dialog.current;
    if (!d || !d.open || d.hasAttribute("data-closing")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      d.close();
      return;
    }
    d.setAttribute("data-closing", "");
    closing.current = window.setTimeout(() => {
      d.removeAttribute("data-closing");
      d.close();
    }, CLOSE_MS);
  };

  return (
    <>
      <button ref={button} type="button" className={className} aria-haspopup="dialog" onClick={open}>
        {C.open}
      </button>
      <dialog
        ref={dialog}
        className="chooser"
        aria-labelledby={titleId}
        onCancel={(e) => {
          // Escape: play the closing motion instead of vanishing.
          e.preventDefault();
          close();
        }}
        onClose={() => button.current?.focus()}
        onClick={(e) => {
          // A click on the dialog box itself is a click on the backdrop.
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="chooser-panel">
          <span className="chooser-grip" aria-hidden="true" />
          <div className="chooser-head">
            <h2 id={titleId}>{C.title}</h2>
            <button type="button" className="chooser-close" aria-label={C.close} onClick={close}>
              <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M5 5 L15 15 M15 5 L5 15" />
              </svg>
            </button>
          </div>
          <div className="choices">
            <a className="choice" href="/app">
              <span className="choice-art">
                <IlloProtect />
              </span>
              <span className="choice-text">
                <span className="choice-tag">{C.owner.tag}</span>
                <span className="choice-title">{C.owner.title}</span>
                <span className="choice-body">{C.owner.body}</span>
              </span>
              <Arrow />
            </a>
            <a className="choice" href="/heir">
              <span className="choice-art">
                <IlloLeftToMe />
              </span>
              <span className="choice-text">
                <span className="choice-tag">{C.heir.tag}</span>
                <span className="choice-title">{C.heir.title}</span>
                <span className="choice-body">{C.heir.body}</span>
              </span>
              <Arrow />
            </a>
          </div>
        </div>
      </dialog>
    </>
  );
}
