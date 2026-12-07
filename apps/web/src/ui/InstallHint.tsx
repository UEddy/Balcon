import { useEffect, useState } from "react";
import { COPY } from "../copy";

const T = COPY.install;
const KEY = "balcon-install-hint";
const PHONE = "(pointer: coarse) and (max-width: 820px)";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
}

/** Already opened from the home screen. */
function standalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** iPhone or iPad Safari, where adding to the home screen is in the Share menu. */
function iosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

/**
 * "Add Balcon to your home screen", on phones only, until dismissed (the
 * choice is remembered in this browser). Where the browser offers its own
 * install prompt, the button opens it; on iOS Safari it explains the Share menu.
 */
export function InstallHint() {
  const [show, setShow] = useState(() => {
    try {
      return window.matchMedia(PHONE).matches && !standalone() && !localStorage.getItem(KEY);
    } catch {
      return false;
    }
  });
  const [prompt, setPrompt] = useState<InstallPrompt>();

  useEffect(() => {
    if (!show) return;
    const keep = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const installed = () => setShow(false);
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", installed);
    };
  }, [show]);

  if (!show) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, "dismissed");
    } catch {
      // Storage blocked: hide for this visit only.
    }
    setShow(false);
  };

  return (
    <aside className="install-hint" aria-label={T.title}>
      <img src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div>
        <p className="install-title">{T.title}</p>
        {prompt ? (
          <button className="secondary" onClick={() => void prompt.prompt().then(dismiss, dismiss)}>
            {T.button}
          </button>
        ) : (
          <p className="install-how">{iosSafari() ? T.ios : T.other}</p>
        )}
      </div>
      <button className="link install-close" onClick={dismiss}>
        {T.dismiss}
      </button>
    </aside>
  );
}
