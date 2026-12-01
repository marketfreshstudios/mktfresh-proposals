"use client";
import { useEffect, useRef, useState } from "react";
import type { RichText } from "../lib/model";
import { post } from "./ui";

/**
 * Owner, 30 Nov: show what the client will receive, the note, the signature
 * and the button, rendered by the same code that sends the email.
 */
export function SendEmailPreview({
  proposalId,
  subject,
  note,
  sender,
}: {
  proposalId: string;
  subject: string;
  note: RichText;
  sender: string;
}) {
  const [html, setHtml] = useState(""),
    [error, setError] = useState(""),
    [height, setHeight] = useState(480);
  const frame = useRef<HTMLIFrameElement>(null);
  const request = useRef(0);
  useEffect(() => {
    const id = ++request.current;
    const timer = window.setTimeout(() => {
      post<{ html: string }>("/api/email-templates/proposal_sent/preview", {
        proposal_id: proposalId,
        subject: subject || undefined,
        body: note,
        ...(sender ? { sender_id: sender } : {}),
      })
        .then((result) => {
          if (id !== request.current) return;
          setHtml(result.html);
          setError("");
        })
        .catch((e: Error) => {
          if (id === request.current) setError(e.message);
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [proposalId, subject, note, sender]);
  return (
    <section className="send-email-preview" aria-label="Email preview">
      <h3>What your client receives</h3>
      {error ? (
        <p className="muted" role="status">
          The preview isn&apos;t available right now. {error}
        </p>
      ) : html ? (
        <iframe
          ref={frame}
          title="Email preview"
          sandbox="allow-same-origin"
          srcDoc={lightOnly(html)}
          style={{ height, colorScheme: "light" }}
          onLoad={() => {
            const doc = frame.current?.contentDocument;
            if (!doc) return;
            // Links in the preview don't navigate.
            doc.addEventListener("click", (e) => e.preventDefault());
            setHeight(doc.documentElement.scrollHeight + 2);
          }}
        />
      ) : (
        <p className="muted" role="status">
          Preparing the preview…
        </p>
      )}
    </section>
  );
}

/** The Send preview always shows the light email, even when the app is dark. */
function lightOnly(html: string) {
  return html.replaceAll("@media(prefers-color-scheme:dark)", "@media not all");
}
