import { COPY } from "../copy";
import { explorerModule, explorerTx } from "../explorer";
import { CONTRACT_RELEASE, MODULE_DEPLOY_TX, MODULE_REF, RUN } from "./run";

const J = COPY.judges;
const IDENTITY_SOURCE = "https://docs.concordium.com/en/mainnet/technical-reference/glossary.html";

/** Everything a judge needs to check Balcon, on one page. */
export function JudgesPage() {
  return (
    <main className="narrow">
      <h1>{J.title}</h1>
      {J.summary.map((s) => (
        <p key={s} className="lede">
          {s}
        </p>
      ))}

      <section>
        <h2>{J.contractTitle}</h2>
        <dl>
          <dt>{J.moduleRef}</dt>
          <dd>
            <a href={explorerModule(MODULE_REF)}>
              <code>{MODULE_REF}</code>
            </a>
          </dd>
          <dt>{J.deployTx}</dt>
          <dd>
            <a href={explorerTx(MODULE_DEPLOY_TX)}>
              <code>{MODULE_DEPLOY_TX}</code>
            </a>
          </dd>
          <dt>{J.release}</dt>
          <dd>
            <a href={CONTRACT_RELEASE}>contract-27e6696</a>
          </dd>
        </dl>
      </section>

      <section>
        <h2>{J.verifyTitle}</h2>
        <ol>
          {J.verify.map((v) => (
            <li key={v.title}>
              <strong>{v.title}.</strong> {v.body}
              {"cmd" in v && <pre>{v.cmd}</pre>}
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h2>{J.componentsTitle}</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {J.componentHead.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {J.components.map(([c, w]) => (
                <tr key={c}>
                  <td>{c}</td>
                  <td>{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>{J.timingsTitle}</h2>
        <p>{J.timings}</p>
      </section>

      <section>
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
                    <a href={explorerTx(r.tx)}>
                      <code>{r.tx}</code>
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>{J.limitsTitle}</h2>
        <ul>
          {J.limits.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </section>

      <section>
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
