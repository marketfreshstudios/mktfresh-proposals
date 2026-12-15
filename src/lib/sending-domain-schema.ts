import { z } from "zod";

export const DomainRecordSchema = z
  .object({
    type: z.string().max(20),
    name: z.string().max(300),
    value: z.string().max(2000),
    priority: z.number().int().optional(),
    status: z.string().max(40),
  })
  .strict();
export type DomainRecord = z.infer<typeof DomainRecordSchema>;

export const SendingDomainSetupSchema = z
  .object({
    domain: z.string().max(253),
    resend_id: z.string().max(100),
    status: z.enum(["waiting", "verified", "failed"]),
    records: z.array(DomainRecordSchema).max(20),
    checked_at: z.string().max(40),
  })
  .strict();
export type SendingDomainSetup = z.infer<typeof SendingDomainSetupSchema>;
