import {
  finalOiotClause,
  oiotItem,
  oiotPlanDetails,
  oiotPlan,
  oiotKickoff,
  oiotKickoffField,
  oiotKickoffRequired,
  oiotPurchasePriceField,
  oiotPurchasePriceRequired,
} from "./oiot";
import { businessState, businessStateError } from "./business-state";
import { authoringErrors } from "./authoring-guidance";
import { BillingLineSchema, type Item, type Proposal } from "./model";
import {
  quoteSublines,
  cloneQuote,
  validateItems,
  listPriceDiffers,
} from "./quote-model";
import {
  validateQuoteConditions,
  choiceRequired,
  choiceGroups,
  choiceGroupLabel,
} from "./quote-options";
import { qboItemMapping } from "./qbo-mapping";
import { pendingSections } from "./ai-review";
import { renderBlocks, resolveLabel, variables } from "./presentation";

/** Section titles may contain fields such as {{workspace.name}}; show values. */
function sectionLabels(p: Proposal, titles: string[]) {
  let map: Record<string, string> = {};
  try {
    map = variables(p);
  } catch {
    // Keep the titles as written if the field map can't be built.
  }
  return titles.map((title) => resolveLabel(title, map));
}

/** One shared readiness result for the editor, send endpoint and MCP. */
export function readiness(
  p: Proposal,
  catalog: Item[],
  now = new Date(),
  confirmAiReview = false,
  quickbooks?: {
    connected: boolean;
    realm?: string;
    defaultItem?: string | null;
  },
) {
  const errors: string[] = [
      ...(p.status === "draft" && !businessState(p.workspace_settings)
        ? [businessStateError]
        : []),
      ...authoringErrors(p),
    ],
    warnings: string[] = [];
  if (p.archived_at) errors.push("Unarchive this proposal before sending");
  if (p.valid_until && Date.parse(p.valid_until) <= now.getTime())
    errors.push("Proposal expired");
  if (!p.valid_until && /proposal\.valid_until/.test(JSON.stringify(p.content)))
    warnings.push(
      "Valid until is used in the text but this proposal never expires — use {{proposal.validity}} instead",
    );
  const pending = pendingSections(p);
  if (pending.length && !confirmAiReview)
    errors.push(
      `Confirm review of AI changes before sending: ${sectionLabels(p, pending).join(", ")}`,
    );
  try {
    validateItems(p.quote);
    validateQuoteConditions(p.quote, true);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "Invalid quote items");
  }
  for (const group of choiceGroups(p.quote).values()) {
    if (group.filter((item) => !item.choice_group_placeholder).length < 2) {
      errors.push(`Add at least two options to ${choiceGroupLabel(group[0])}`);
      continue;
    }
    if (
      group.some((item) => item.choice_group_required === true) &&
      !group.some((item) => item.default_selected)
    )
      errors.push(
        `${group[0].name}: choose a default for the required choice group`,
      );
  }
  const builds = p.quote.filter((item) => item.oiot_build);
  const plans = p.quote.filter((item) => oiotPlanDetails(item, catalog));
  const offers = builds.length
    ? builds
    : p.quote.filter((item) => oiotItem(item, p.content, catalog));
  if (offers.length > 1)
    errors.push(`Offer only one ${oiotPlan.name} Build choice`);
  if (offers.length === 1) {
    const offer = offers[0];
    const kickoff = oiotKickoff(offer);
    if (offer.oiot_build) {
      if (!choiceRequired(offer))
        errors.push(`Require a Build choice when offering ${oiotPlan.name}.`);
      const group = plans[0]?.choice_group_id;
      if (
        !group ||
        group === offer.choice_group_id ||
        p.quote.some(
          (item) => item.choice_group_id === group && !plans.includes(item),
        ) ||
        plans.some(
          (item) =>
            item.choice_group_id !== group ||
            !choiceRequired(item) ||
            item.show_when?.kind !== "quote_item" ||
            item.show_when.id !== offer.id,
        ) ||
        plans.filter((item) => item.default_selected).length !== 1
      )
        errors.push(
          `Add a required ${oiotPlan.name} care group with a default plan.`,
        );
      for (const item of plans) {
        const plan = oiotPlanDetails(item, catalog)!;
        const monthly =
          item.sublines.length === 1 ? item.sublines[0] : undefined;
        const product = catalog.find(
          (product) => product.id === item.pricing_item_id,
        );
        const catalogLine = product?.sublines?.find(
          (line) => line.interval === "month",
        );
        const stepDown = catalog.find(
          (product) => product.stripe_lookup_key === plan.stepDownLookup,
        );
        if (
          monthly?.interval !== "month" ||
          monthly.qty !== 1 ||
          monthly.stripe_lookup_key !== plan.lookup ||
          !product?.active ||
          product.legacy ||
          monthly.amount !== (catalogLine?.amount ?? product.amount) ||
          item.schedule?.after_paid_invoices !== oiotPlan.paidPayments ||
          item.schedule.then.lookup_key !== plan.stepDownLookup ||
          item.schedule.then.amount !== stepDown?.amount ||
          !stepDown.active ||
          stepDown.legacy ||
          stepDown.interval !== "month"
        )
          errors.push(
            `Refresh ${plan.name} from the catalog and confirm its 30-payment step-down.`,
          );
      }
    } else if (
      p.content.some((block) => block.clauses?.some(finalOiotClause)) &&
      (offer.schedule?.after_paid_invoices !== oiotPlan.paidPayments ||
        offer.schedule.then.amount !== oiotPlan.stepDownAmount)
    ) {
      errors.push(
        `Configure the ${oiotPlan.paidPayments}-payment step-down in Studio Products, then re-add ${oiotPlan.name}`,
      );
    }
    if (!kickoff) errors.push(oiotKickoffRequired);
    if (offer.oiot_purchase_price === undefined)
      errors.push(oiotPurchasePriceRequired);
    if (
      kickoff &&
      offer.oiot_purchase_price !== undefined &&
      offer.oiot_purchase_price !==
        kickoff.amount * kickoff.qty + oiotPlan.creditDifference
    )
      errors.push(oiotPlan.priceError);
  }
  for (const i of cloneQuote(p.quote)) {
    if (
      i.choice_group_id &&
      choiceRequired(i) &&
      !cloneQuote(p.quote).some(
        (v) => v.choice_group_id === i.choice_group_id && v.default_selected,
      )
    )
      warnings.push(
        `${i.name}: choice group has no default; client must choose`,
      );
    for (const s of i.sublines)
      if (
        (i.ai_entered || p.ai_unreviewed) &&
        listPriceDiffers(s) &&
        !i.price_review?.[s.id]
      )
        errors.push(`${i.name}: review AI price with Use list price or Keep`);
  }
  for (const block of p.content) {
    if (block.type === "contract") {
      if (block.contract_edited)
        warnings.push("Contract edited for this proposal");
      for (const c of block.clauses ?? [])
        if (c.draft)
          warnings.push(
            `Contract clause ${c.heading.match(/^[0-9.]+/)?.[0] ?? c.heading} is draft wording`,
          );
    }
  }
  if (!p.content.some((b) => b.type === "pricing_table"))
    errors.push("Add a pricing table");
  if (p.content.filter((b) => b.type === "pricing_table").length > 1)
    errors.push("Only one pricing table per proposal");
  if (!p.quote.length) errors.push("Quote required");
  if (new Set(p.quote.map((l) => l.id)).size !== p.quote.length)
    errors.push("Duplicate line IDs");
  for (const role of ["client", "company"])
    if (
      p.content.filter((b) => b.type === "signature_block" && b.role === role)
        .length !== 1
    )
      errors.push(`Exactly one ${role} signature block required`);
  const allLines = quoteSublines(p.quote, false, true);
  if (
    quickbooks &&
    !quickbooks.connected &&
    allLines.some((line) => line.interval === "one_time")
  )
    warnings.push(
      "QuickBooks is not connected. Connect the sandbox in Studio before one-time billing.",
    );
  for (const raw of allLines) {
    const parsed = BillingLineSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push(`${raw.name}: invalid quote line`);
      continue;
    }
    const l = parsed.data;
    const item = catalog.find((i) => i.id === l.pricing_item_id);
    if (!l.optional && !l.selected)
      errors.push(`${l.name}: required items must be selected`);
    if (
      item?.legacy ||
      catalog.some(
        (i) =>
          i.legacy &&
          i.stripe_lookup_key &&
          i.stripe_lookup_key === l.stripe_lookup_key,
      )
    ) {
      errors.push(`${l.name}: legacy lookup key cannot be sent`);
      warnings.push(`${l.name}: legacy lookup key`);
    }
    if (item && !item.active && !item.legacy)
      errors.push(`${l.name}: inactive product`);
    if (listPriceDiffers(l))
      warnings.push(
        l.list_floor
          ? `${l.name}: below the lowest price`
          : `${l.name}: amount differs from list`,
      );
    if (!l.pricing_item_id)
      warnings.push(`${l.name}: custom — check scope and price`);
    if (
      l.interval === "one_time" &&
      (quickbooks
        ? !qboItemMapping(l, catalog, quickbooks.defaultItem, quickbooks.realm)
        : !l.qbo_item_ref && !p.workspace_settings?.qbo_custom_item_ref)
    )
      warnings.push(
        quickbooks
          ? `${l.name}: Choose a QuickBooks item or a workspace default.`
          : `${l.name}: Invoice manually if QuickBooks is not connected or mapped`,
      );

    if (l.interval !== "one_time") {
      if (l.bill_manually)
        warnings.push(`${l.name}: bill this manually; Stripe won't charge it`);
      // Custom lines bill under a category (Custom Services by default);
      // a catalog product needs its Stripe price.
      else if (l.pricing_item_id && !l.stripe_lookup_key)
        errors.push(
          `${l.name}: catalog product has no Stripe price. Map it, or set it to Bill manually.`,
        );
      if (
        l.stripe_lookup_key &&
        !catalog.some((i) => i.stripe_lookup_key === l.stripe_lookup_key)
      )
        warnings.push(`${l.name}: unknown lookup key`);
    }
    const t = l.plan_terms;
    if (
      t &&
      [t.kickoff_qbo, t.payoff_months, t.build_credit_mo, t.full_price].every(
        (v) => typeof v === "number",
      ) &&
      Number(t.kickoff_qbo) +
        Number(t.payoff_months) * Number(t.build_credit_mo) !==
        t.full_price
    )
      warnings.push(
        `${l.name}: kickoff plus build credits differs from full price`,
      );
  }
  try {
    renderBlocks(p.content, p.quote, variables(p), p.currency);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Invalid proposal content";
    if (message === `Unresolved variable: ${oiotKickoffField}`) {
      if (!errors.includes(oiotKickoffRequired))
        errors.push(oiotKickoffRequired);
    } else if (message === `Unresolved variable: ${oiotPurchasePriceField}`) {
      if (!errors.includes(oiotPurchasePriceRequired))
        errors.push(oiotPurchasePriceRequired);
    } else if (
      ![
        "Unresolved variable: workspace.state",
        "Unresolved variable: business.state",
      ].includes(message)
    ) {
      errors.push(message);
    } else if (!errors.includes(businessStateError)) {
      errors.push(businessStateError);
    }
  }
  return { ready: !errors.length, errors, warnings };
}
