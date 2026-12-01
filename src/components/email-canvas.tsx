"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { renderEmailBody } from "../lib/email-template-content";
import type { RichText } from "../lib/model";

/** Scope the real mail stylesheet; preview width replaces the mail viewport. */
function mailStyles(document: Document) {
  const styles = new CSSStyleSheet();
  styles.replaceSync(
    [...document.querySelectorAll("style")]
      .map((s) => s.textContent)
      .join("\n"),
  );
  const visit = (rules: CSSRuleList, dark = false): string =>
    [...rules]
      .map((rule) => {
        if (rule instanceof CSSStyleRule) {
          const scope = `.email-rendered${dark ? '[data-dark="true"]' : ""}`;
          const selectors = rule.selectorText.split(",").flatMap((selector) => {
            const value = selector.trim();
            if (value === ":root" || value === "body") return [scope];
            return [
              `${scope} ${value}`,
              ...(document.body.matches(value) ? [scope] : []),
            ];
          });
          return `${selectors.join(",")}{${rule.style.cssText}}`;
        }
        if (rule instanceof CSSMediaRule) {
          if (rule.conditionText.includes("prefers-color-scheme"))
            return visit(rule.cssRules, true);
          return `@container email-preview ${rule.conditionText.replace(/^screen and /, "")} {${visit(rule.cssRules, dark)}}`;
        }
        return "";
      })
      .join("\n");
  return visit(styles.cssRules);
}
export function EmailCanvas({
  html,
  renderKey,
  body,
  values,
  dark,
  bodyEditor,
  buttonEditor,
  caption,
  bodyFrame,
  title,
  titleMode = "field",
  titleFrame,
  signatureNote,
}: {
  html: string;
  renderKey: string;
  body: RichText;
  values: Record<string, string>;
  dark: boolean;
  bodyEditor: ReactNode;
  buttonEditor: ReactNode;
  caption: string;
  bodyFrame: React.RefObject<HTMLElement | null>;
  /** Shown in place of the heading when it is the proposal title. */
  title?: ReactNode;
  /** edit: the heading is an editor, or an Add title slot when removed.
      field: show `title` only when the heading is the proposal title. */
  titleMode?: "edit" | "field";
  titleFrame?: React.RefObject<HTMLElement | null>;
  /** Shown under the sender's signature, which is edited in Account. */
  signatureNote?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null),
    latest = useRef({ html, body, values });
  latest.current = { html, body, values };
  const [targets, setTargets] = useState<{
    body: HTMLDivElement;
    button: HTMLSpanElement;
    caption: HTMLParagraphElement;
    title: HTMLSpanElement | null;
    signature: HTMLParagraphElement | null;
  } | null>(null);
  const stable = useRef<typeof targets>(null);
  useLayoutEffect(() => {
    const { html, body, values } = latest.current;
    const parsed = new DOMParser().parseFromString(html, "text/html"),
      wrap = document.createElement("div");
    wrap.className = `email-rendered editor-paper ${parsed.body.className}`;
    wrap.dataset.dark = String(dark);
    wrap.style.cssText = parsed.body.getAttribute("style") ?? "";
    wrap.innerHTML = parsed.body.innerHTML;
    // The editor already has a main landmark. The sent document has its own.
    wrap.querySelector(".email-content")?.removeAttribute("role");
    wrap.querySelectorAll("a").forEach((link) => {
      link.dataset.previewHref = link.getAttribute("href") ?? "";
      link.removeAttribute("href");
    });
    const content = wrap.querySelector<HTMLElement>(".email-body"),
      cta = wrap.querySelector<HTMLElement>(".email-cta");
    if (!content || !cta) return;
    const nodes = stable.current ?? {
      body: document.createElement("div"),
      button: document.createElement("span"),
      caption: document.createElement("p"),
      title: null,
      signature: null,
    };
    const signature = wrap.querySelector<HTMLElement>(".email-signature");
    if (signature) {
      nodes.signature ??= document.createElement("p");
      nodes.signature.className = "email-signature-note email-muted";
      nodes.signature.dataset.editorChrome = "";
      signature.after(nodes.signature);
    } else nodes.signature = null;
    const heading = wrap.querySelector<HTMLElement>(".email-title");
    if (titleMode === "edit") {
      nodes.title ??= document.createElement("span");
      if (heading) {
        nodes.title.className = "email-title-edit block-frame";
        delete nodes.title.dataset.editorChrome;
        heading.replaceChildren(nodes.title);
        if (titleFrame) titleFrame.current = heading;
      } else {
        // Removed: an Add title slot sits where the heading was.
        nodes.title.className = "email-title-slot";
        nodes.title.dataset.editorChrome = "";
        content.before(nodes.title);
        if (titleFrame) titleFrame.current = null;
      }
    } else if (
      // The heading is the proposal title: show it as a field, like the subject.
      heading &&
      values["proposal.title"] &&
      heading.textContent?.trim() === values["proposal.title"].trim()
    ) {
      nodes.title ??= document.createElement("span");
      heading.replaceChildren(nodes.title);
    } else nodes.title = null;
    nodes.body.className = "email-editor-body block-frame";
    nodes.body.dataset.blockId = "email-body";
    nodes.body.setAttribute("data-history-block", "email-body");
    nodes.button.className = "email-button-edit";
    nodes.caption.className = "email-button-caption email-muted";
    nodes.caption.dataset.editorChrome = "";
    // The renderer may append receipt/job facts. Only the authored prefix is editable.
    const authored = new DOMParser().parseFromString(
      renderEmailBody(body, values).html,
      "text/html",
    );
    for (let n = 0; n < authored.body.childNodes.length; n++)
      content.firstChild?.remove();
    content.prepend(nodes.body);
    cta.replaceChildren(nodes.button);
    cta.closest("table")?.after(nodes.caption);
    const style = document.createElement("style");
    style.textContent = mailStyles(parsed);
    host.current?.replaceChildren(style, wrap);
    stable.current = nodes;
    bodyFrame.current = nodes.body;
    setTargets({ ...nodes });
    return () => {
      bodyFrame.current = null;
    };
  }, [renderKey]);
  useLayoutEffect(() => {
    host.current
      ?.querySelector<HTMLElement>(".email-rendered")
      ?.setAttribute("data-dark", String(dark));
  }, [dark, targets]);
  // Title size, weight and alignment change in place, so the open edit bar
  // keeps its anchor instead of the whole preview being rebuilt.
  useLayoutEffect(() => {
    const live = host.current?.querySelector<HTMLElement>(".email-title");
    const next = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector(".email-title");
    if (!live || !next) return;
    live.setAttribute("style", next.getAttribute("style") ?? "");
    live.className = next.className;
  }, [html, targets]);
  return (
    <>
      <div
        className="email-real-renderer"
        ref={host}
        role="document"
        aria-label="Email preview"
      />
      {targets && (
        <>
          {createPortal(bodyEditor, targets.body)}
          {createPortal(buttonEditor, targets.button)}
          {createPortal(caption, targets.caption)}
          {targets.title && title && createPortal(title, targets.title)}
          {targets.signature &&
            signatureNote &&
            createPortal(signatureNote, targets.signature)}
        </>
      )}
    </>
  );
}
