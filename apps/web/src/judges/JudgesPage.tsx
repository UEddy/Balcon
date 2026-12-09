import { COPY } from "../copy";
import { explorerModule, explorerTx } from "../explorer";
import { Hash } from "../ui/Hash";
import { LiveCheck } from "./LiveCheck";
import { COMPONENT_RUN, CONTRACT_RELEASE, CONTRACT_RELEASE_TAG, MODULE_DEPLOY_TX, MODULE_REF, RUN } from "./run";

const J = COPY.judges;
const IDENTITY_SOURCE = "https://docs.concordium.com/en/mainnet/technical-reference/glossary.html";


/** A command that wraps only at its spaces: each word stays whole, so "--module" never splits. */
function Command({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <pre className="cmd">
      {words.map((w, i) => (
        <span key={i}>
          <span className="nowrap">{w}</span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </pre>
  );
}

/** Everything a judge needs to check Balcon, on one page. */
export function JudgesPage() {
  return (
    <main className="narrow judges">
      <header className="j-head">
        <h1>{J.title}</h1>
        {J.summary.map((s) => (
          <p key={s} className="lede">
            {s}
          </p>
        ))}
      </header>

      <LiveCheck />

      <section className="j-misbehave">
        <h2>{J.misbehaveTitle}</h2>
        <p>{J.misbehaveLead}</p>
        <ul>
          {J.misbehave.map(([b, t]) => (
            <li key={b}>
              <strong>{b}</strong> {t}
            </li>
          ))}
        </ul>
      </section>

      <section className="j-contract">
        <h2>{J.contractTitle}</h2>
        <dl>
          <dt>{J.moduleRef}</dt>
          <dd>
            <Hash value={MODULE_REF} href={explorerModule(MODULE_REF)} label={COPY.copyHash.moduleRef} />
          </dd>
          <dt>{J.deployTx}</dt>
          <dd>
            <Hash value={MODULE_DEPLOY_TX} href={explorerTx(MODULE_DEPLOY_TX)} label={COPY.copyHash.deployTx} />
          </dd>
          <dt>{J.release}</dt>
          <dd>
            <a className="nowrap" href={CONTRACT_RELEASE}>{CONTRACT_RELEASE_TAG}</a>
          </dd>
        </dl>
      </section>

      <section className="j-verify">
        <h2>{J.verifyTitle}</h2>
        <ol>
          {J.verify.map((v) => (
            <li key={v.title}>
              <strong>{v.title}.</strong> {v.body}
              {"cmd" in v && <Command text={v.cmd} />}
            </li>
          ))}
        </ol>
      </section>

      <section className="j-components">
        <h2>{J.componentsTitle}</h2>
        <ul className="components">
          {J.components.map(([c, w], i) => {
            const steps = (COMPONENT_RUN[i] ?? []).map((ref) => ({ ref, tx: RUN.find((r) => r.ref === ref)?.tx }));
            return (
              <li key={c} className="component" tabIndex={steps.length ? 0 : undefined}>
                <strong>{c}</strong>
                <span>{w}</span>
                {steps.length > 0 && (
                  <div className="component-detail">
                    <span className="component-detail-label">{J.runDetail}</span>
                    <ul>
                      {steps.map((st) => (
                        <li key={st.ref}>
                          {J.runSteps[st.ref]}
                          {st.tx && (
                            <>
                              {" "}
                              <Hash value={st.tx} href={explorerTx(st.tx)} label={COPY.copyHash.tx} />
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="j-timings">
        <h2>{J.timingsTitle}</h2>
        <p>{J.timings}</p>
      </section>

      <section className="j-run">
        <h2>{J.runTitle}</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {J.runHead.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {RUN.map((r) => (
                <tr key={r.ref}>
                  <td>{J.runSteps[r.ref]}</td>
                  <td>
                    <Hash value={r.tx} href={explorerTx(r.tx)} label={COPY.copyHash.tx} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="limits" className="j-limits">
        <h2>{J.limitsTitle}</h2>
        <ul>
          {J.limits.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </section>

      <section className="j-identity">
        <h2>{J.identityTitle}</h2>
        <blockquote>{J.identityQuote}</blockquote>
        <p>
          <small>
            <a href={IDENTITY_SOURCE}>{J.identitySource}</a>
          </small>
        </p>
      </section>
    </main>
  );
}
