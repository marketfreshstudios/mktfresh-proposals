"use client";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import type { SendingDomainSetup } from "../lib/sending-domain-schema";
import { api, post, Banner, Button, Field } from "./ui";

type State = {
  domain: string;
  setup: SendingDomainSetup | null;
  /** Whether the plan covers an own domain. */
  allowed?: boolean;
};

const statusLabel = {
  verified: "Verified",
  waiting: "Waiting for DNS",
  failed: "Check failed",
  paused: "Not on your plan",
} as const;

function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="round-icon sending-domain-copy"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? (
        <Check size={16} aria-hidden="true" />
      ) : (
        <Copy size={16} aria-hidden="true" />
      )}
    </button>
  );
}

/** Workspace › Email sending: the workspace's own, verified email domain. */
export function SendingDomainSetupPanel({ owner }: { owner: boolean }) {
  const [state, setState] = useState<State>();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<"add" | "check" | "remove">();
  const [error, setError] = useState("");
  useEffect(() => {
    api<State>("/api/sending-domain")
      .then(setState)
      .catch((e) => setError((e as Error).message));
  }, []);
  const run = async (kind: "add" | "check" | "remove") => {
    setBusy(kind);
    setError("");
    try {
      setState(
        kind === "add"
          ? await post<State>("/api/sending-domain", { domain: input })
          : kind === "check"
            ? await post<State>("/api/sending-domain/check")
            : await api<State>("/api/sending-domain", { method: "DELETE" }),
      );
      if (kind !== "check") setInput("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };
  if (!state)
    return error ? (
      <Banner tone="danger" title="Couldn't load your sending domain">
        {error}
      </Banner>
    ) : null;

  const setup = state.setup;
  const allowed = state.allowed !== false;
  const verified = setup?.status ?? (state.domain ? "verified" : null);
  // A verified domain the plan no longer covers keeps its setup but isn't used.
  const status =
    verified === "verified" && !allowed && !state.domain ? "paused" : verified;
  const billingLink = owner && (
    <a className="btn" href="/billing">
      Go to Billing
    </a>
  );
  const domain = setup?.domain ?? state.domain;
  return (
    <section className="sending-domain" aria-labelledby="sending-domain-title">
      <h3 id="sending-domain-title">Your own sending domain</h3>
      {error && (
        <Banner tone="danger" title="Couldn't update the domain">
          {error}
        </Banner>
      )}
      {!status ? (
        <>
          <p className="muted">
            Proposals send from Yeswell&rsquo;s address with the sender&rsquo;s
            name and your company on them. Replies go to the sender.
            {allowed &&
              " To send from your own domain, add it here and copy the records it shows to your DNS host."}
          </p>
          {!allowed ? (
            <>
              <p className="muted">
                Your plan doesn&rsquo;t include your own domain. Add it in
                Billing to use one.
              </p>
              {billingLink}
            </>
          ) : (
            owner && (
              <form
                className="sending-domain-add"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run("add");
                }}
              >
                <Field label="Domain">
                  <input
                    value={input}
                    required
                    maxLength={253}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="yourstudio.com"
                    onChange={(e) => setInput(e.target.value)}
                  />
                </Field>
                <Button type="submit" busy={busy === "add"}>
                  Add domain
                </Button>
              </form>
            )
          )}
        </>
      ) : (
        <>
          <div className="sending-domain-head">
            <strong>{domain}</strong>
            <span className="sending-domain-status" data-status={status}>
              {status === "verified" && <Check aria-hidden />}
              {statusLabel[status]}
            </span>
          </div>
          <p className="muted">
            {status === "paused"
              ? "Your plan doesn't include your own domain, so proposals send through Yeswell. Add it in Billing to switch this domain back on. Your DNS records stay as they are."
              : status === "verified"
                ? "Proposals send from this domain."
                : status === "failed"
                  ? "The records didn't match. Check them at your DNS host, then check again. Proposals send through Yeswell until the domain is verified."
                  : "Add these records at your DNS host, then check. DNS changes can take a few hours. Proposals send through Yeswell until the domain is verified."}
          </p>
          {setup && setup.status !== "verified" && (
            <div className="sending-domain-records">
              <table role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      Type
                    </th>
                    <th scope="col" role="columnheader">
                      Name
                    </th>
                    <th scope="col" role="columnheader">
                      Value
                    </th>
                    <th scope="col" role="columnheader">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {setup.records.map((r, i) => (
                    <tr key={i} role="row">
                      <td role="cell" data-label="Type">
                        {r.type}
                        {r.priority !== undefined && ` ${r.priority}`}
                      </td>
                      <td role="cell" data-label="Name">
                        <span className="sending-domain-value">
                          <code>{r.name}</code>
                          <CopyValue value={r.name} label={`${r.type} name`} />
                        </span>
                      </td>
                      <td role="cell" data-label="Value">
                        <span className="sending-domain-value">
                          <code>{r.value}</code>
                          <CopyValue
                            value={r.value}
                            label={`${r.type} value`}
                          />
                        </span>
                      </td>
                      <td role="cell" data-label="Status">
                        {r.status === "verified" ? "Found" : "Not found"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {owner && (
            <div className="sending-domain-actions">
              {status === "paused" && billingLink}
              {setup && setup.status !== "verified" && (
                <Button busy={busy === "check"} onClick={() => run("check")}>
                  Check now
                </Button>
              )}
              <Button
                variant="ghost"
                busy={busy === "remove"}
                onClick={() => run("remove")}
              >
                Remove domain
              </Button>
            </div>
          )}
        </>
      )}
      {!owner && (
        <p className="muted">
          Only a super admin can change the sending domain.
        </p>
      )}
    </section>
  );
}
