/**
 * ID app test flow, separate from React so it can be tested: ask the backend
 * for an anchored V1 request, have the ID app answer it, and send the answer
 * back for the backend to verify.
 */
export type IdTestStep =
  | { step: "idle" }
  | { step: "anchoring" }
  | { step: "waiting-for-app"; anchorTx: string }
  | { step: "verifying"; anchorTx: string }
  | { step: "done"; anchorTx: string; report: IdTestReport }
  | { step: "failed"; message: string };

export interface IdTestReport {
  ok: boolean;
  error?: string;
  credentials?: {
    kind: string;
    account?: string;
    validFrom?: string;
    validTo?: string;
    validThisMonth?: boolean;
    revealed: Record<string, string>;
  }[];
}

export interface IdTestDeps {
  post(path: string, body: unknown): Promise<{ status: number; body: unknown }>;
  connectionId(): string;
  requestPresentationV1(request: unknown): Promise<unknown>;
}

const errorOf = (body: unknown) => (body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : "unexpected answer");

export async function runIdTest(deps: IdTestDeps, onStep: (s: IdTestStep) => void): Promise<IdTestStep> {
  const finish = (s: IdTestStep) => {
    onStep(s);
    return s;
  };
  try {
    onStep({ step: "anchoring" });
    const started = await deps.post("/api/idtest/request", { connectionId: deps.connectionId(), attribute: "idDocNo" });
    if (started.status !== 200) return finish({ step: "failed", message: `Backend refused the request: ${errorOf(started.body)}` });
    const { testId, request, anchorTx } = started.body as { testId: string; request: unknown; anchorTx: string };
    onStep({ step: "waiting-for-app", anchorTx });
    const presentation = await deps.requestPresentationV1(request);
    onStep({ step: "verifying", anchorTx });
    const checked = await deps.post("/api/idtest/verify", { testId, presentation });
    if (checked.status !== 200) return finish({ step: "failed", message: `Backend could not check the answer: ${errorOf(checked.body)}` });
    return finish({ step: "done", anchorTx, report: checked.body as IdTestReport });
  } catch (e) {
    return finish({ step: "failed", message: e instanceof Error ? e.message : String(e) });
  }
}

/** Same-origin JSON POST: Vercel rewrites /api/* to the backend. */
export async function postJson(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let parsed: unknown = null;
  try {
    parsed = await r.json();
  } catch {
    parsed = { error: `HTTP ${r.status}` };
  }
  return { status: r.status, body: parsed };
}
