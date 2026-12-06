import { useEffect, useState } from "react";
import { toDataURL } from "qrcode";
import { COPY } from "../copy";
import type { WalletStore } from "./store";

/** The ID app pairing: our own QR code of the concordiumidapp:// link, and the same link to tap on a phone. */
export function IdAppPairing({
  wallet,
  link,
  texts = { alt: COPY.idAppQrAlt, scan: COPY.idAppScan, open: COPY.idAppOpen },
}: {
  wallet: WalletStore;
  link: string;
  texts?: { alt: string; scan: string; open: string };
}) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    setSrc(undefined);
    void toDataURL(link, { errorCorrectionLevel: "M", margin: 2, width: 240 }).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [link]);
  return (
    <div>
      {src ? <img className="qr" src={src} width={240} height={240} alt={texts.alt} /> : <p>{COPY.idAppQrDrawing}</p>}
      <p>{texts.scan}</p>
      <p>
        <a href={link}>{texts.open}</a> <button onClick={() => wallet.cancelConnect()}>{COPY.cancel}</button>
      </p>
    </div>
  );
}
