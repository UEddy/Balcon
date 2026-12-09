import { useState } from "react";
import { COPY } from "../copy";

const W = COPY.withYourWill;

/** Settings: how Balcon sits next to a will, with a sentence the owner can copy into it. */
export function WithYourWill({ index }: { index: number }) {
  const [copied, setCopied] = useState(false);
  const sentence = W.sentence(index);
  return (
    <section className="setting">
      <h2>{W.title}</h2>
      <p className="muted">{W.intro}</p>
      <blockquote className="drafted">{sentence}</blockquote>
      <button
        className="secondary"
        onClick={() =>
          void navigator.clipboard.writeText(sentence).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {W.copy}
      </button>
      {copied && <p className="muted">{W.copied}</p>}
    </section>
  );
}
