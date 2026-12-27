import { z } from "zod";

export const ServiceCategorySchema = z.enum([
  "aadhaar",
  "bank",
  "upi",
  "email",
  "govt",
  "insurance",
  "broker",
  "education",
  "shopping",
  "utility",
  "other",
]);

export const OldSimStatusSchema = z.enum(["active", "inactive"]);

export const AccountStatusSchema = z.enum([
  "old_sim",
  "waiting",
  "verified",
  "confirmed_by_user",
  "unresolved",
]);

export const ConfidenceLevelSchema = z.enum(["high", "medium", "low"]);

export const ExclusionReasonSchema = z.enum([
  "previous_owner",
  "phishing",
  "marketing",
  "personal",
]);

export const SmsMessageSchema = z.object({
  id: z.string().min(1),
  sender: z.string().min(1),
  date: z.string().min(1),
  body: z.string().min(1),
  isIncoming: z.boolean().optional(),
});

export const ExcludedMessageSchema = z.object({
  messageId: z.string().min(1),
  reason: ExclusionReasonSchema,
});

export const RouteEntrySchema = z.object({
  service: z.string(),
  aliases: z.array(z.string()).optional(),
  category: ServiceCategorySchema,
  activeSimRoute: z.string(),
  inactiveSimRoute: z.string(),
  needsOldSim: z.boolean(),
  dependsOnEmail: z.boolean().optional(),
  sourceUrl: z.string(),
  sourceLabel: z.string(),
  checkedOn: z.string(),
  verification: z.enum(["official", "reported", "general"]),
  allowedSenders: z.array(z.string()).optional(),
});

export const AccountRecordSchema = z.object({
  id: z.string().min(1),
  service: z.string().min(1),
  category: ServiceCategorySchema,
  evidenceIds: z.array(z.string()),
  confidence: ConfidenceLevelSchema,
  reason: z.string(),
  status: AccountStatusSchema,
  route: RouteEntrySchema.optional(),
  verificationReason: z.string().optional(),
  verifiedMessageId: z.string().optional(),
});

export const PlanStepSchema = z.object({
  accountId: z.string().min(1),
  action: z.string().min(1),
  needsOldSim: z.boolean(),
  dependsOn: z.array(z.string()),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dueDate must be YYYY-MM-DD"),
  reason: z.string().min(1),
});

export const DraftMessageSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  channel: z.enum(["email", "branch_letter", "sms", "in_app"]),
  language: z.enum(["en", "hi"]),
  body: z.string().min(1),
  createdAt: z.string(),
});

export const DeadlineItemSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  title: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const PendingQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(2),
});

export const UnresolvedItemSchema = z.object({
  accountId: z.string().min(1),
  reason: z.string().min(1),
});

export const TraceEventSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  turn: z.number().int().nonnegative(),
  kind: z.enum([
    "model",
    "tool_call",
    "tool_result",
    "validation_error",
    "user_action",
    "system",
  ]),
  toolName: z.string().optional(),
  summary: z.string(),
  detail: z.string().optional(),
  ok: z.boolean(),
});

export const CaseStateSchema = z.object({
  caseId: z.string().min(1),
  ownerName: z.string().min(1),
  oldNumberLast2: z.string().length(2),
  newNumberLast2: z.string().length(2),
  oldSimStatus: OldSimStatusSchema,
  daysUntilOldSimEnds: z.number().int().min(0).max(365),
  createdAt: z.string(),
  planCreatedAt: z.string().nullable(),
  isSample: z.boolean(),
  messages: z.array(SmsMessageSchema).max(500),
  excludedMessages: z.array(ExcludedMessageSchema),
  accounts: z.array(AccountRecordSchema),
  plan: z.array(PlanStepSchema),
  drafts: z.array(DraftMessageSchema),
  deadlines: z.array(DeadlineItemSchema),
  pendingQuestion: PendingQuestionSchema.nullable(),
  agentStatus: z.enum([
    "idle",
    "running",
    "waiting_for_user",
    "finished",
    "error",
  ]),
  turnCount: z.number().int().nonnegative().max(20),
  finishSummary: z.string().nullable(),
  unresolvedItems: z.array(UnresolvedItemSchema),
  trace: z.array(TraceEventSchema),
  demoMessageCursor: z.number().int().nonnegative(),
  recordedMode: z.boolean(),
});

// Tool Argument Schemas (strictly validated on every tool call)
export const SearchMessagesArgsSchema = z.object({
  query: z.string().optional(),
  sender: z.string().optional(),
  afterId: z.string().optional(),
  limit: z.number().int().min(1).max(60).default(20),
});

export const RecordAccountArgsSchema = z.object({
  service: z.string().min(1),
  category: ServiceCategorySchema,
  evidenceIds: z.array(z.string().min(1)).min(1),
  confidence: ConfidenceLevelSchema,
  reason: z.string().min(1),
});

export const ExcludeMessagesArgsSchema = z.object({
  messageIds: z.array(z.string().min(1)).min(1),
  reason: ExclusionReasonSchema,
});

export const LookupChangeRouteArgsSchema = z.object({
  service: z.string().min(1),
  category: ServiceCategorySchema,
  lineStatus: OldSimStatusSchema,
});

export const SetPlanArgsSchema = z.object({
  steps: z.array(PlanStepSchema).min(1),
});

export const DraftRequestArgsSchema = z.object({
  accountId: z.string().min(1),
  channel: z.enum(["email", "branch_letter", "sms", "in_app"]),
  language: z.enum(["en", "hi"]).default("en"),
  body: z.string().min(10),
});

export const CreateDeadlineArgsSchema = z.object({
  accountId: z.string().min(1),
  title: z.string().min(2),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const AskUserArgsSchema = z.object({
  question: z.string().min(5),
  options: z.array(z.string().min(1)).min(2).max(5),
});

export const VerifyChangeArgsSchema = z.object({
  accountId: z.string().min(1),
  messageId: z.string().min(1),
  verdict: z.enum(["verified", "failed", "suspicious", "uncertain"]),
  reason: z.string().min(3),
});

export const FinishArgsSchema = z.object({
  summary: z.string().min(5),
  unresolved: z.array(UnresolvedItemSchema).default([]),
});

export const AgentStepRequestSchema = z.object({
  caseState: CaseStateSchema,
  history: z.array(z.unknown()).max(40),
  userAnswer: z.string().optional(),
  instructionHint: z.string().max(8000).optional(),
});
