import type { CSSProperties, ReactNode } from "react";

/**
 * Flat cut-paper illustrations, drawn for Balcon. Three colours only, each a
 * theme token: ink (.i), paper (.p, the colour behind the drawing, used to cut
 * shapes out of ink) and brass (.b). In the dark theme ink and paper swap, so every drawing
 * works in both. Each drawing is built from .pc groups, the cut-out pieces;
 * on the landing page the whole drawing slides in once as its section enters.
 */

function Piece({ n, children }: { n: number; children: ReactNode }) {
  return (
    <g className="pc" style={{ "--p": n } as CSSProperties}>
      {children}
    </g>
  );
}

function Frame({ className, children, small }: { className?: string; children: ReactNode; small?: boolean }) {
  return (
    <svg
      className={`illo${small ? " illo-small" : ""}${className ? ` ${className}` : ""}`}
      viewBox="0 0 200 160"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const HEAD = "M46 160 L50 129 C33 119 25 98 27 73 C30 36 58 11 97 12 C133 13 156 37 158 66 L173 93 L160 97 L163 109 C163 117 157 121 148 121 L137 121 L135 160 Z";

/** 01: a head in profile, holding a drawer, a bank card, a phone and a key. */
export function IlloMind() {
  return (
    <Frame>
      <Piece n={0}>
        <path
          className="i"
          d={HEAD}
        />
      </Piece>
      <Piece n={1}>
        <rect className="p" x="50" y="40" width="46" height="26" rx="1.5" />
        <rect className="i" x="65" y="51" width="16" height="4" rx="2" />
      </Piece>
      <Piece n={2}>
        <rect className="b" x="103" y="44" width="36" height="23" rx="3" transform="rotate(-6 121 55)" />
        <rect className="i" x="103" y="49" width="36" height="5" transform="rotate(-6 121 55)" />
      </Piece>
      <Piece n={3}>
        <rect className="p" x="60" y="73" width="22" height="38" rx="4" />
        <rect className="i" x="64" y="78" width="14" height="24" rx="1" />
        <circle className="p" cx="71" cy="106" r="1.8" />
      </Piece>
      <Piece n={4}>
        <circle className="b" cx="102" cy="90" r="9" />
        <circle className="i" cx="102" cy="90" r="3.2" />
        <path className="b" d="M109 87.5 H140 V92.5 H136 V99 H131 V92.5 H127 V97 H122 V92.5 H109 Z" />
      </Piece>
    </Frame>
  );
}

/** 02: two people face each other, and a valuable passes between them on a brass thread. */
export function IlloPassOn() {
  return (
    <Frame>
      <Piece n={0}>
        <path className="i" d={HEAD} transform="translate(-25 48) scale(0.7)" />
      </Piece>
      <Piece n={1}>
        <path className="i" d={HEAD} transform="translate(214 64) scale(-0.6 0.6)" />
      </Piece>
      <Piece n={2}>
        <path className="bl dash" d="M66 62 C72 22 132 20 142 70" />
        <g transform="rotate(8 104 30)">
          <rect className="b" x="91" y="18" width="26" height="24" rx="3" />
          <rect className="i" x="91" y="24" width="26" height="4" />
          <circle className="p" cx="104" cy="35" r="2.6" />
        </g>
      </Piece>
    </Frame>
  );
}

/** 03: a hand taps a phone and a small brass check appears. */
export function IlloCheckIn() {
  return (
    <Frame>
      <Piece n={0}>
        <rect className="i" x="58" y="14" width="72" height="132" rx="12" />
        <rect className="p" x="65" y="27" width="58" height="100" rx="3" />
        <rect className="p" x="84" y="19" width="20" height="3" rx="1.5" />
      </Piece>
      <Piece n={1}>
        <circle className="b" cx="94" cy="62" r="17" />
        <path className="ck" d="M86 62.5 L92 68.5 L103 56" />
      </Piece>
      <Piece n={2}>
        <path className="line" d="M74 99 L68 93 M80 92 L78 84 M87 97 L94 91" />
        <path
          className="i cut"
          d="M92 104 C90 98 96 94 101 97 L140 122 L146 108 C148 102 156 101 159 107 L176 140 L184 160 L124 160 L127 148 Z"
        />
      </Piece>
    </Frame>
  );
}

/** 04: a sealed envelope passes from one hand to another. */
export function IlloHandover() {
  return (
    <Frame>
      <Piece n={0}>
        <path className="i" d="M0 98 L34 92 L40 84 C44 79 52 80 54 86 L66 86 L66 106 L40 112 L0 116 Z" />
      </Piece>
      <Piece n={1}>
        <g transform="rotate(-4 100 84)">
          <rect className="p edge" x="60" y="58" width="80" height="52" rx="2" />
          <path className="line" d="M61 59 L100 88 L139 59" />
          <circle className="b" cx="100" cy="88" r="9" />
          <circle className="p" cx="100" cy="88" r="3.5" />
        </g>
      </Piece>
      <Piece n={2}>
        <path className="i" d="M200 106 L166 104 L150 116 C144 120 136 116 138 110 L146 98 L134 96 C128 95 128 88 134 87 L160 86 L200 82 Z" />
      </Piece>
      <Piece n={3}>
        <path className="line dash" d="M70 40 H96 M106 40 H132" />
      </Piece>
    </Frame>
  );
}

/** 05: a seal stamped on a document. */
export function IlloSeal() {
  const scallop = Array.from({ length: 32 }, (_, k) => {
    const a = (k / 32) * Math.PI * 2;
    const r = k % 2 ? 19 : 23;
    return `${(124 + r * Math.cos(a)).toFixed(1)},${(112 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  return (
    <Frame>
      <Piece n={0}>
        <g transform="rotate(-6 92 92)">
          <rect className="i" x="44" y="40" width="96" height="112" rx="2" />
          <rect className="p" x="56" y="56" width="58" height="5" />
          <rect className="p" x="56" y="70" width="72" height="4" />
          <rect className="p" x="56" y="81" width="66" height="4" />
          <rect className="p" x="56" y="92" width="44" height="4" />
        </g>
      </Piece>
      <Piece n={2}>
        <path className="b" d="M114 126 L106 154 L114 149 L119 157 L124 130 Z M132 128 L140 154 L132 150 L126 157 L122 130 Z" />
        <polygon className="b" points={scallop} />
        <circle className="ring" cx="124" cy="112" r="13" />
      </Piece>
      <Piece n={1}>
        <circle className="i" cx="150" cy="18" r="9" />
        <rect className="i" x="146" y="24" width="8" height="18" />
        <path className="i" d="M134 42 H166 L170 54 H130 Z" />
        <path className="line" d="M126 64 L120 70 M150 62 V70 M172 64 L178 70" />
      </Piece>
    </Frame>
  );
}

/** 07: a desk with a folder and a pen. */
export function IlloDesk() {
  return (
    <Frame>
      <Piece n={0}>
        <rect className="i" x="8" y="112" width="184" height="10" />
        <rect className="i" x="20" y="122" width="8" height="38" />
        <rect className="i" x="172" y="122" width="8" height="38" />
        <rect className="i" x="120" y="122" width="44" height="26" />
        <rect className="p" x="136" y="132" width="12" height="3" rx="1.5" />
      </Piece>
      <Piece n={1}>
        <rect className="p edge" x="44" y="62" width="62" height="40" transform="rotate(-4 75 82)" />
        <path className="b" d="M36 74 H64 L70 81 H124 V112 H36 Z" />
        <rect className="i" x="36" y="88" width="88" height="3" />
      </Piece>
      <Piece n={2}>
        <g transform="rotate(-14 160 98)">
          <rect className="i" x="134" y="94" width="48" height="8" rx="2" />
          <path className="b" d="M182 94 L194 98 L182 102 Z" />
          <rect className="b" x="140" y="94" width="4" height="8" />
        </g>
      </Piece>
    </Frame>
  );
}

/** Chooser card: a drawer locked with a brass key. */
export function IlloProtect() {
  return (
    <Frame small>
      <Piece n={0}>
        <rect className="i" x="40" y="44" width="120" height="84" rx="4" />
        <rect className="p" x="52" y="58" width="96" height="28" rx="2" />
        <rect className="p" x="52" y="94" width="96" height="22" rx="2" />
        <rect className="i" x="88" y="69" width="24" height="6" rx="3" />
      </Piece>
      <Piece n={1}>
        <circle className="b" cx="134" cy="104" r="12" />
        <circle className="p" cx="134" cy="104" r="4.5" />
        <path className="b" d="M144 101 H186 V107 H180 V116 H174 V107 H168 V113 H162 V107 H144 Z" />
      </Piece>
    </Frame>
  );
}

/** Chooser card: a sealed envelope. */
export function IlloLeftToMe() {
  return (
    <Frame small>
      <Piece n={0}>
        <rect className="i" x="36" y="40" width="128" height="84" rx="4" />
        <path className="p" d="M40 44 L100 92 L160 44 L160 50 L100 98 L40 50 Z" />
      </Piece>
      <Piece n={1}>
        <circle className="b" cx="100" cy="94" r="15" />
        <circle className="i" cx="100" cy="94" r="5.5" />
      </Piece>
    </Frame>
  );
}
