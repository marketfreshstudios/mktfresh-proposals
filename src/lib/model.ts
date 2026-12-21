import type { HeaderFooterSettings, TemplateBands } from "./page-bands";
import type { Cover } from "./cover";
import type { BlockStyle } from "./block-style";
import type { Columns } from "./columns";
import type { StyleOverrides, ResolvedStyles } from "./proposal-styles";
import type { WorkspaceSettings } from "./workspace";
import { z } from "zod";
export const StripePlanSchema = z.object({
  name: z.string().max(300),
  amount: z.number().int(),
  currency: z.string().max(10),
  interval: z.string().max(20),
  interval_count: z.number().int().positive(),
  status: z.string().max(40),
});
export type StripePlan = z.infer<typeof StripePlanSchema>;
export const ClientSchema = z.object({
  id: z.string().uuid(),
  company: z.string().min(1).max(200),
  first_name: z.string().max(100),
  last_name: z.string().max(100),
  title: z.string().max(200).optional(),
  email: z.email(),
  billing_email: z
    .email()
    .max(254)
    .or(z.literal("").transform(() => null))
    .nullable()
    .optional(),
  phone: z.string().max(80).default(""),
  address: z.record(z.string(), z.string()).default({}),
  notes: z.string().max(10000).default(""),
  qbo_customer_id: z.string().nullable().default(null),
  stripe_customer_id: z.string().nullable().default(null),
  /** What this client pays for in Stripe, as of stripe_synced_at. Written
   * only by the Stripe client sync; client saves keep the stored value. */
  stripe_plans: z.array(StripePlanSchema).optional(),
  stripe_synced_at: z.string().optional(),
});
export type Client = z.infer<typeof ClientSchema> & {
  archived_at?: string | null;
};
const cents = z.number().int().min(0).max(100000000);
export const ScheduleSchema = z.object({
  after_paid_invoices: z.number().int().positive(),
  then: z.object({ amount: cents, lookup_key: z.string().min(1) }),
});
export const SublineSchema = z.object({
  oiot_kickoff: z.literal(true).optional(),
  id: z.string().uuid(),
  label: z.string().max(200).optional(),
  amount: cents,
  list_amount: cents.nullable().default(null),
  /** The product's price varies by proposal; list_amount is its lowest price. */
  list_floor: z.literal(true).optional(),
  interval: z.enum(["one_time", "month", "year"]),
  qty: z.number().int().min(1).max(10000),
  stripe_lookup_key: z.string().nullable().default(null),
  qbo_item_ref: z.string().nullable().default(null),
});
export type Subline = z.infer<typeof SublineSchema>;
const CatalogQuoteConditionSchema = z
  .object({
    kind: z.literal("catalog_item"),
    id: z.uuid(),
  })
  .strict();
export const QuoteConditionSchema = z.union([
  CatalogQuoteConditionSchema,
  z.object({ kind: z.literal("quote_item"), id: z.uuid() }).strict(),
]);
export const ItemSchema = z.object({
  id: z.string().uuid(),
  sublines: z.array(SublineSchema).max(20).optional(),
  display_name: z.string().trim().min(1).max(200).optional(),
  quote_show_when: CatalogQuoteConditionSchema.optional(),
  sku: z.string().regex(/^[a-z0-9_-]+$/),
  name: z.string().min(1).max(200),
  description: z.string().max(10000).default(""),
  amount: cents,
  interval: z.enum(["one_time", "month", "year"]),
  stripe_lookup_key: z.string().nullable().default(null),
  qbo_item_ref: z.string().nullable().default(null),
  active: z.boolean().default(true),
  legacy: z.boolean().default(false),
  /** Owner, 30 Nov: the price is set per proposal; amount is the lowest price. */
  variable_price: z.boolean().default(false),
  min_term_months: z.number().int().positive().nullable().default(null),
  schedule: ScheduleSchema.nullable().default(null),
  plan_terms: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .nullable()
    .default(null),
});
export const QuoteItemSchema = z
  .object({
    oiot_purchase_price: cents.optional(),
    oiot_build: z.literal(true).optional(),
    show_when: QuoteConditionSchema.optional(),
    choice_group_required: z.boolean().optional(),
    choice_group_label: z.string().trim().min(1).max(80).optional(),
    choice_group_placeholder: z.literal(true).optional(),
    id: z.string().uuid(),
    order: z.number().int().nonnegative(),
    name: z.string().min(1).max(200),
    description: z.string().max(10000).default(""),
    source: z.enum(["catalog", "custom"]),
    pricing_item_id: z.string().uuid().nullable().default(null),
    custom_family_id: z.string().uuid().nullable().default(null),
    sublines: z.array(SublineSchema).max(20),
    optional: z.boolean(),
    default_selected: z.boolean(),
    selected: z.boolean().optional(),
    choice_group_id: z.string().uuid().nullable().default(null),
    min_term_months: z.number().int().positive().nullable().default(null),
    schedule: ScheduleSchema.nullable().default(null),
    plan_terms: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .nullable()
      .default(null),
    ai_entered: z.boolean().optional(),
    price_review: z.record(z.string(), z.enum(["keep", "list"])).optional(),
    /** Recurring charges staff bill themselves: left out of Stripe. */
    bill_manually: z.literal(true).optional(),
  })
  .refine(
    (item) =>
      item.sublines.length > 0 ||
      item.oiot_build ||
      item.choice_group_placeholder,
    {
      message: "Add at least one priced line",
      path: ["sublines"],
    },
  )
  .refine((item) => !item.choice_group_label || !!item.choice_group_id, {
    message: "Group names belong to choice groups",
    path: ["choice_group_label"],
  })
  .refine(
    (item) =>
      !item.choice_group_placeholder ||
      (!!item.choice_group_id &&
        item.id === item.choice_group_id &&
        item.optional &&
        !item.default_selected &&
        !item.selected &&
        item.source === "custom" &&
        !item.pricing_item_id &&
        !item.custom_family_id &&
        !item.sublines.length &&
        !item.schedule &&
        !item.oiot_build),
    {
      message:
        "An empty choice group cannot contain a priced or selectable item",
      path: ["choice_group_placeholder"],
    },
  )
  .refine(
    (item) =>
      !item.oiot_build ||
      (item.optional &&
        !!item.choice_group_id &&
        item.sublines.length <= 1 &&
        item.sublines.every(
          (line) => line.interval === "one_time" && line.oiot_kickoff,
        )),
    {
      message: "The unpriced Build choice can hold at most one kickoff line",
      path: ["oiot_build"],
    },
  );
export type QuoteItem = z.infer<typeof QuoteItemSchema>;
export type Item = z.infer<typeof ItemSchema>;
export const BillingLineSchema = ItemSchema.omit({
  sublines: true,
  quote_show_when: true,
  display_name: true,
  active: true,
  legacy: true,
  sku: true,
  variable_price: true,
}).extend({
  pricing_item_id: z.string().uuid().nullable().default(null),
  custom_family_id: z.string().uuid().nullable().default(null),
  list_amount: cents.nullable().default(null),
  list_floor: z.literal(true).optional(),
  bill_manually: z.literal(true).optional(),
  group: z.string().max(200).nullable().default(null),
  qty: z.number().int().min(1).max(10000),
  optional: z.boolean(),
  selected: z.boolean(),
});
export type BillingLine = z.infer<typeof BillingLineSchema>;
export type Quote = QuoteItem[];
export const QuoteSchema = z.array(QuoteItemSchema).max(100);
export const ContractClauseSchema = z.object({
  id: z.string().min(1).max(200),
  heading: z.string().min(1).max(300),
  body: z.string().max(30000),
  body_format: z.literal("oiot_run_in").optional(),
  show_when: z
    .union([
      z.object({ kind: z.literal("item_selected"), pricing_item_id: z.uuid() }),
      z.object({ kind: z.literal("oiot_plan_selected") }).strict(),
    ])
    .nullable(),
  draft: z.boolean().optional(),
});
export type Block = {
  style?: BlockStyle;
  columns?: Columns;
  saved_block_id?: string;
  saved_block_version?: number;
  saved_block_position?: number;
  saved_block_length?: number;
  saved_block_instance?: string;
  saved_block_hash?: string;
  type:
    | "heading"
    | "paragraph"
    | "image"
    | "pricing_table"
    | "signature_block"
    | "page_break"
    | "variable"
    | "columns"
    | "contract";
  text?: string;
  level?: 1 | 2 | 3;
  rich_heading?: boolean;
  content?: RichText;
  src?: string;
  alt?: string;
  width_percent?: number;
  align?: "left" | "center" | "right";
  role?: "client" | "company";
  path?: string;
  id?: string;
  ai_review?: { source: string; reviewed: boolean; style_flags?: string[] };
  clauses?: z.infer<typeof ContractClauseSchema>[];
  contract_edited?: boolean;
};
export type SavedBlock = {
  id: string;
  name: string;
  block: Block;
  type?: "group";
  blocks?: Block[];
  version?: number;
  revision?: string;
  connector_restore_event_id?: string;
  used_in?: {
    template_count?: number;
    draft_count?: number;
    templates: { id: string; name: string; edited: boolean }[];
    drafts: { id: string; title: string; status: string; owner: string }[];
  };
};
export type RichText = {
  type: string;
  text?: string;
  content?: RichText[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  attrs?: {
    path?: string;
    src?: string;
    alt?: string;
    height?: number;
  } & import("./divider").DividerStyle;
};
export type Template = {
  sample?: boolean;
  description?: string;
  starter_key?: string;
  revision?: string;
  connector_created?: boolean;
  connector_restore_event_id?: string;
  source_starter_key?: string;
  source_starter_name?: string;
  starter_edited?: boolean;
  starter_order?: number;
  signature_heading_defaulted?: boolean;
  header_footer?: TemplateBands;
  cover?: Cover;
  pagination?: import("./page-plan").PagePlan;
  style_overrides?: StyleOverrides;
  id: string;
  name: string;
  content: Block[];
  default_quote: {
    pricing_item_id: string;
    qty: number;
    optional: boolean;
    selected: boolean;
  }[];
  active: boolean;
  default_items?: QuoteItem[];
};
export const SignatureSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.email(),
    title: z.string().max(200).default(""),
    consent: z.literal(true),
    kind: z.enum(["typed", "drawn"]),
    typed_name: z.string().trim().max(200).optional(),
    image: z.string().max(500000).optional(),
    revision: z.number().int().nonnegative(),
    reviewed_hash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .superRefine((v, c) => {
    if (v.kind === "typed" && !v.typed_name)
      c.addIssue({ code: "custom", message: "Typed name required" });
    if (
      v.kind === "drawn" &&
      !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v.image ?? "")
    )
      c.addIssue({ code: "custom", message: "PNG signature required" });
  });
export type SignatureInput = z.infer<typeof SignatureSchema>;
export const CounterSignatureSchema = z.object({
  revision: z.number().int().nonnegative(),
  reviewed_hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  consent: z.literal(true),
  signatory_version: z.string(),
  authorization: z.boolean().optional(),
  authorization_text: z.string().max(1000).optional(),
});
export type Actor = {
  connector_id?: string;
  on_behalf_of_user_id?: string;
  on_behalf_of_name?: string;
  staff_name?: string;
  staff_email?: string;
  staff_role?: "owner" | "member";
  workspace_id?: string;
  actor: string;
  ip: string;
  user_agent: string;
};
export type Signer = Omit<SignatureInput, "consent" | "revision"> &
  Actor & {
    role: "client" | "company";
    signed_at: string;
    consent_text: string;
    consent_at: string;
    signature_image_path?: string;
    company?: string;
    signatory_user_id?: string;
    applied_by?: { user_id: string; name: string; email: string };
    authorization_text?: string;
    application_statement?: string;
  };
export type Audit = Actor & {
  id: string;
  type: string;
  created_at: string;
  metadata: Record<string, unknown>;
};
export type Version = {
  header_footer?: HeaderFooterSettings;
  cover?: Cover;
  pagination?: import("./page-plan").PagePlan;
  resolved_styles?: ResolvedStyles;
  id: string;
  version_no: number;
  content: Block[];
  quote: Quote;
  variables_resolved: Record<string, string>;
  content_hash: string;
  created_at: string;
  frozen: boolean;
};
export type FileRecord = {
  id: string;
  kind: "render" | "sealed" | "import" | "signature";
  storage_path: string;
  sha256: string;
  bytes: number;
  created_at: string;
  body_sha256?: string;
  version_hash?: string;
  stage?: string;
};
export type BillingLink = {
  provider: "qbo" | "stripe";
  status: "pending" | "succeeded" | "failed" | "needs_review";
  external_customer_id?: string;
  external_object_id?: string;
  last_error?: string;
  attempts: number;
  metadata?: Record<string, unknown>;
};
export type Job = {
  id: string;
  kind: "email" | "pdf" | "billing" | "stripe_webhook";
  payload: Record<string, unknown>;
  status: "pending" | "running" | "done" | "failed";
  attempts: number;
  available_at: string;
  lease_until?: string;
  last_error?: string;
};
export type Proposal = {
  signature_heading_defaulted?: boolean;
  header_footer?: HeaderFooterSettings;
  cover?: Cover;
  published_state?: import("./editor-publication").PublishedState;
  live_blockers?: string[];
  unpublished_work?: import("./editor-publication").EditorialWork;
  pagination?: import("./page-plan").PagePlan;
  style_overrides?: StyleOverrides;
  template_style_overrides?: StyleOverrides;
  archived_at?: string | null;
  archived_by?: string;
  marked_won_by?: string;
  marked_lost_by?: string;
  /** Owner 15 Dec: billing handled outside Yeswell. `key` is the billing
   * state it was resolved for, so a new failure shows up again. */
  billing_resolved?: { at: string; by: string; key: string };
  /** Read-only list summary; full evidence is loaded on the record. */
  version_count?: number;
  creation_warnings?: string[];
  delivery_method?: "email" | "manual";
  automatic_reminders?: boolean;
  owner?: import("./proposal-owner").ProposalOwner;
  sender?: import("./email-identity").ProposalSender;
  notification_emails?: string[];
  workspace_id?: string;
  workspace_settings?: WorkspaceSettings;
  id: string;
  revision: number;
  client: Client;
  template_id: string | null;
  title: string;
  status:
    | "draft"
    | "sent"
    | "viewed"
    | "signed_by_client"
    | "completed"
    | "declined"
    | "expired"
    | "archived";
  token: string | null;
  password_hash: string | null;
  valid_until: string | null;
  currency: string;
  source: "native" | "proposify_import";
  brief?: string;
  ai_unreviewed?: boolean;
  ai_connector?: string;
  origin?: { source: "playbook"; source_version: string };
  proposify_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  first_viewed_at: string | null;
  client_signed_at: string | null;
  completed_at: string | null;
  content: Block[];
  quote: Quote;
  versions: Version[];
  signers: Signer[];
  events: Audit[];
  files: FileRecord[];
  billing_links: BillingLink[];
  jobs: Job[];
  search_text: string;
};
export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
/**
 * The message an outside client (AI connector, OAuth) may see: our own
 * messages and input checks, never internal errors such as database or type
 * errors (security check 2026-12, finding 7). Internal errors are logged.
 */
export function clientErrorMessage(e: unknown, fallback: string) {
  if (e instanceof AppError) return e.message;
  if (e instanceof z.ZodError)
    return e.issues
      .slice(0, 5)
      .map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message)
      .join("; ");
  console.error(e);
  return fallback;
}
export function check(
  condition: unknown,
  message: string,
  status = 400,
): asserts condition {
  if (!condition) throw new AppError(status, message);
}
/** Shown when someone signed in to the workspace tries to act on a client
 * link. The client signs, chooses and asks from their own browser. */
export const TEAM_VIEWER_MESSAGE =
  "You’re signed in to this workspace, so you can view this proposal but not sign or respond for the client.";
