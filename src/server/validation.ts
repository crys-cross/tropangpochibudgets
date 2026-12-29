import "server-only";
import { z } from "zod";
import { isCalendarDate } from "@/shared/dates";
import { MAX_BATCH_ITEMS } from "@/shared/dto";
import { parseMinorString } from "@/shared/money";
import { isUuid } from "./http";

const minorAmount = (label: string) =>
  z.string({ error: `${label} is required.` }).refine((v) => parseMinorString(v) !== null, {
    message: `${label} must be a positive amount within the app limit.`,
  });

// Plain text only: strip control characters other than newlines/tabs, normalize line endings.
const plainText = (s: string) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

const common = {
  requesterId: z.uuid("Unknown requester.").optional(),
  payName: z
    .string({ error: "Give this request a name." })
    .transform(plainText)
    .pipe(z.string().trim().min(1, "Give this request a name.").max(120, "Keep the name to 120 characters or fewer.")),
  description: z
    .string()
    .transform(plainText)
    .pipe(z.string().trim().max(2000, "Keep the description to 2,000 characters or fewer."))
    .default(""),
  dueDate: z.string({ error: "Choose a due date." }).refine(isCalendarDate, "Choose a real calendar date."),
  totalAmountMinor: minorAmount("Total amount"),
};

export const createRequestSchema = z.discriminatedUnion("splitMode", [
  z.strictObject({
    ...common,
    splitMode: z.literal("even"),
    participantIds: z
      .array(z.uuid("Unknown participant."))
      .min(1, "Choose at least one person.")
      .max(100, "Choose at most 100 people."),
  }),
  z.strictObject({
    ...common,
    splitMode: z.literal("custom"),
    allocations: z
      .array(z.strictObject({ userId: z.uuid("Unknown participant."), amountMinor: minorAmount("Each share") }))
      .min(1, "Choose at least one person.")
      .max(100, "Choose at most 100 people."),
  }),
]);
export type CreateRequestInput = z.infer<typeof createRequestSchema>;

export const editRequestSchema = z.strictObject({
  revision: z.int().nonnegative(),
  paidMinor: z.string().regex(/^\d+$/),
  changes: z.union([createRequestSchema, z.strictObject({ payName: common.payName, description: common.description })]),
});
export type EditRequestInput = z.infer<typeof editRequestSchema>;

export const recordPaymentSchema = z.strictObject({ amountMinor: minorAmount("Payment amount") });

export const recordBatchSchema = z.strictObject({
  ownerId: z.uuid("Unknown person.").transform((v) => v.toLowerCase()),
  items: z
    .array(
      z.strictObject({
        allocationId: z
          .string({ error: "Unknown share." })
          .refine(isUuid, "Unknown share.")
          .transform((v) => v.toLowerCase()),
        amountMinor: minorAmount("Payment amount"),
        expectedRemainingMinor: minorAmount("Reviewed balance"),
      }),
    )
    .min(1, "Choose at least one share.")
    .max(MAX_BATCH_ITEMS, `Choose at most ${MAX_BATCH_ITEMS} shares at once.`)
    .refine((items) => new Set(items.map((i) => i.allocationId)).size === items.length, {
      message: "Each share can appear only once.",
    }),
});

export const createGroupSchema = z.strictObject({
  name: z
    .string({ error: "Give the group a name." })
    .transform((s) => plainText(s).replace(/\s+/g, " "))
    .pipe(z.string().trim().min(1, "Give the group a name.").max(60, "Keep the name to 60 characters or fewer.")),
});

export const inviteSchema = z.strictObject({ loginName: z.string().max(200).transform(normalizeLoginName) });

export const loginSchema = z.strictObject({
  loginName: z.string().max(200),
  password: z.string().max(1024),
  remember: z.boolean().optional(),
});

export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().max(1024),
  newPassword: z.string().max(1024),
});

/** Login names: trim + lowercase, then a documented ASCII format. */
export const LOGIN_NAME_RE = /^[a-z0-9._-]{3,64}$/;
export function normalizeLoginName(raw: string) {
  return raw.trim().toLowerCase();
}
