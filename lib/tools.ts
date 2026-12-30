import { Type, type FunctionDeclaration } from "@google/genai";
import { ZodError } from "zod";
import { lookupRoute } from "./routes";
import {
  findDoneClaim,
  findUnfinishedWork,
  mayStillRetry,
  mergePlan,
  NOT_FINISHED_PREFIX,
} from "./runChecks";
import {
  AskUserArgsSchema,
  CreateDeadlineArgsSchema,
  DraftRequestArgsSchema,
  ExcludeMessagesArgsSchema,
  FinishArgsSchema,
  LookupChangeRouteArgsSchema,
  RecordAccountArgsSchema,
  SearchMessagesArgsSchema,
  SetPlanArgsSchema,
  VerifyChangeArgsSchema,
} from "./schemas";
import type { AccountRecord, CaseState, TraceEvent } from "./types";
import {
  GIVE_UP_SIM_STEP_ID,
  validatePlan,
  validateVerifyChange,
} from "./validator";

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_messages",
    description:
      "Search or paginate SMS messages in the current case. Use limit up to 60 to read batches efficiently.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Optional case-insensitive substring to match in message body or sender.",
        },
        sender: {
          type: Type.STRING,
          description: "Optional sender substring filter (e.g., SBI, UIDAI).",
        },
        afterId: {
          type: Type.STRING,
          description: "Optional message ID to paginate after.",
        },
        limit: {
          type: Type.INTEGER,
          description: "Maximum messages to return (1-60). Default 20.",
        },
      },
    },
  },
  {
    name: "record_account",
    description:
      "Record a discovered account tied to the old number. Every evidenceId must exist in the messages and not be excluded.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        service: { type: Type.STRING },
        category: {
          type: Type.STRING,
          enum: [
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
          ],
        },
        evidenceIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        confidence: {
          type: Type.STRING,
          enum: ["high", "medium", "low"],
        },
        reason: {
          type: Type.STRING,
          description: "Short plain-language reason why this account is linked.",
        },
      },
      required: ["service", "category", "evidenceIds", "confidence", "reason"],
    },
  },
  {
    name: "exclude_messages",
    description:
      "Exclude messages belonging to a previous owner, phishing/prompt-injection, marketing, or personal chatter.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        messageIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        reason: {
          type: Type.STRING,
          enum: ["previous_owner", "phishing", "marketing", "personal"],
        },
      },
      required: ["messageIds", "reason"],
    },
  },
  {
    name: "lookup_change_route",
    description:
      "Look up verified procedure, route, source URL, and whether the old SIM is required for a service.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        service: { type: Type.STRING },
        category: {
          type: Type.STRING,
          enum: [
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
          ],
        },
        lineStatus: {
          type: Type.STRING,
          enum: ["active", "inactive"],
        },
      },
      required: ["service", "category", "lineStatus"],
    },
  },
  {
    name: "set_plan",
    description:
      "Set the ordered migration plan. If a plan already exists, you may send only the steps that changed; the rest are kept. Enforced by strict code rules: old-SIM feasibility, deadlines, dependency cycles, recovery email before dependents, and 'give_up_old_sim' last.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              accountId: { type: Type.STRING },
              action: { type: Type.STRING },
              needsOldSim: { type: Type.BOOLEAN },
              dependsOn: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              dueDate: {
                type: Type.STRING,
                description: "YYYY-MM-DD",
              },
              reason: { type: Type.STRING },
            },
            required: [
              "accountId",
              "action",
              "needsOldSim",
              "dependsOn",
              "dueDate",
              "reason",
            ],
          },
        },
      },
      required: ["steps"],
    },
  },
  {
    name: "draft_request",
    description:
      "Prepare a user-ready request draft (email, branch letter, SMS format, or in-app checklist) for an account. Never sends automatically. The user has not done anything yet, so only ask: never say a step was initiated, submitted, updated or completed.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        accountId: { type: Type.STRING },
        channel: {
          type: Type.STRING,
          enum: ["email", "branch_letter", "sms", "in_app"],
        },
        language: {
          type: Type.STRING,
          enum: ["en", "hi"],
        },
        body: { type: Type.STRING },
      },
      required: ["accountId", "channel", "language", "body"],
    },
  },
  {
    name: "create_deadline",
    description:
      "Create a calendar deadline item for a migration step or SIM cutoff. accountId is always required. For the SIM cutoff, use accountId 'give_up_old_sim'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        accountId: { type: Type.STRING },
        title: { type: Type.STRING },
        date: { type: Type.STRING, description: "YYYY-MM-DD" },
      },
      required: ["accountId", "title", "date"],
    },
  },
  {
    name: "ask_user",
    description:
      "Ask the user a multiple-choice question ONLY when their answer changes the migration plan or when verification is uncertain.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        question: { type: Type.STRING },
        options: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ["question", "options"],
    },
  },
  {
    name: "verify_change",
    description:
      "Verify or reject an incoming post-plan message as proof of mobile number change. Subject to strict code verification checks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        accountId: { type: Type.STRING },
        messageId: { type: Type.STRING },
        verdict: {
          type: Type.STRING,
          enum: ["verified", "failed", "suspicious", "uncertain"],
        },
        reason: { type: Type.STRING },
      },
      required: ["accountId", "messageId", "verdict", "reason"],
    },
  },
  {
    name: "finish",
    description:
      "Complete the current agent run with a plain-language summary and any unresolved items.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        unresolved: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              accountId: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ["accountId", "reason"],
          },
        },
      },
      required: ["summary", "unresolved"],
    },
  },
];

function slugifyAccountId(service: string): string {
  const base = service
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `acc-${base || "service"}`;
}

function makeTrace(
  turn: number,
  kind: TraceEvent["kind"],
  summary: string,
  ok: boolean,
  toolName?: string,
  detail?: string
): TraceEvent {
  return {
    id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    turn,
    kind,
    toolName,
    summary,
    detail,
    ok,
  };
}

export interface ToolExecOutput {
  state: CaseState;
  result: Record<string, unknown>;
  traceEvents: TraceEvent[];
  stopLoop?: boolean;
}

export function executeToolCall(
  toolName: string,
  rawArgs: unknown,
  inputState: CaseState,
  turn: number
): ToolExecOutput {
  // Deep clone mutable arrays/objects cleanly
  const state: CaseState = {
    ...inputState,
    excludedMessages: [...inputState.excludedMessages],
    accounts: inputState.accounts.map((a) => ({ ...a, evidenceIds: [...a.evidenceIds] })),
    plan: inputState.plan.map((p) => ({ ...p, dependsOn: [...p.dependsOn] })),
    drafts: [...inputState.drafts],
    deadlines: [...inputState.deadlines],
    unresolvedItems: [...inputState.unresolvedItems],
    trace: [...inputState.trace],
  };

  const traceEvents: TraceEvent[] = [];

  try {
    switch (toolName) {
      case "search_messages": {
        const args = SearchMessagesArgsSchema.parse(rawArgs || {});
        const excludedMap = new Map(
          state.excludedMessages.map((e) => [e.messageId, e.reason])
        );

        let list = state.messages;
        if (args.afterId) {
          const idx = list.findIndex((m) => m.id === args.afterId);
          if (idx >= 0) {
            list = list.slice(idx + 1);
          }
        }
        if (args.sender) {
          const s = args.sender.toLowerCase();
          list = list.filter((m) => m.sender.toLowerCase().includes(s));
        }
        if (args.query) {
          const q = args.query.toLowerCase();
          list = list.filter(
            (m) =>
              m.body.toLowerCase().includes(q) ||
              m.sender.toLowerCase().includes(q)
          );
        }

        const slice = list.slice(0, args.limit);
        const label = args.sender
          ? `sender '${args.sender}'`
          : args.query
            ? `'${args.query}'`
            : "inbox";
        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Checked ${slice.length} messages (${label})`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            totalMatching: list.length,
            returnedCount: slice.length,
            hasMore: list.length > slice.length,
            messages: slice.map((m) => ({
              ...m,
              excludedReason: excludedMap.get(m.id) ?? null,
            })),
          },
        };
      }

      case "record_account": {
        const args = RecordAccountArgsSchema.parse(rawArgs);
        const msgIds = new Set(state.messages.map((m) => m.id));
        const excludedIds = new Set(
          state.excludedMessages.map((e) => e.messageId)
        );

        const missingIds = args.evidenceIds.filter((id) => !msgIds.has(id));
        if (missingIds.length > 0) {
          const msg = `Rejected record_account for '${args.service}': missing or invented evidence IDs (${missingIds.join(", ")}).`;
          traceEvents.push(
            makeTrace(turn, "validation_error", msg, false, toolName)
          );
          return {
            state,
            traceEvents,
            result: { ok: false, error: msg },
          };
        }

        const usedExcluded = args.evidenceIds.filter((id) =>
          excludedIds.has(id)
        );
        if (usedExcluded.length > 0) {
          const msg = `Rejected record_account for '${args.service}': evidence IDs (${usedExcluded.join(", ")}) were excluded.`;
          traceEvents.push(
            makeTrace(turn, "validation_error", msg, false, toolName)
          );
          return {
            state,
            traceEvents,
            result: { ok: false, error: msg },
          };
        }

        const accountId = slugifyAccountId(args.service);
        const existingIdx = state.accounts.findIndex(
          (a) =>
            a.id === accountId ||
            a.service.toLowerCase() === args.service.toLowerCase()
        );
        const routeLookup = lookupRoute(
          args.service,
          args.category,
          state.oldSimStatus
        );

        if (existingIdx >= 0) {
          const existing = state.accounts[existingIdx]!;
          const mergedIds = Array.from(
            new Set([...existing.evidenceIds, ...args.evidenceIds])
          );
          state.accounts[existingIdx] = {
            ...existing,
            service: args.service,
            category: args.category,
            evidenceIds: mergedIds,
            confidence: args.confidence,
            reason: args.reason,
            route: routeLookup.route,
          };
        } else {
          const newAcc: AccountRecord = {
            id: accountId,
            service: args.service,
            category: args.category,
            evidenceIds: Array.from(new Set(args.evidenceIds)),
            confidence: args.confidence,
            reason: args.reason,
            status: args.confidence === "low" ? "unresolved" : "old_sim",
            route: routeLookup.route,
          };
          state.accounts.push(newAcc);
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Recorded ${args.service} (${args.confidence} confidence, ${args.evidenceIds.length} SMS)`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            accountId,
            service: args.service,
            confidence: args.confidence,
          },
        };
      }

      case "exclude_messages": {
        const args = ExcludeMessagesArgsSchema.parse(rawArgs);
        const msgIds = new Set(state.messages.map((m) => m.id));
        const unknown = args.messageIds.filter((id) => !msgIds.has(id));
        if (unknown.length > 0) {
          const err = `Unknown messageIds in exclude_messages: ${unknown.join(", ")}`;
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return { state, traceEvents, result: { ok: false, error: err } };
        }

        const existingMap = new Map(
          state.excludedMessages.map((e) => [e.messageId, e.reason])
        );
        for (const id of args.messageIds) {
          existingMap.set(id, args.reason);
        }
        state.excludedMessages = Array.from(existingMap.entries()).map(
          ([messageId, reason]) => ({ messageId, reason })
        );

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Excluded ${args.messageIds.length} ${args.messageIds.length === 1 ? "message" : "messages"} (${args.reason})`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            excludedCount: args.messageIds.length,
            reason: args.reason,
          },
        };
      }

      case "lookup_change_route": {
        const args = LookupChangeRouteArgsSchema.parse(rawArgs);
        const found = lookupRoute(args.service, args.category, args.lineStatus);

        // Attach to matching recorded account if present
        const acc = state.accounts.find(
          (a) =>
            a.service.toLowerCase() === args.service.toLowerCase() ||
            a.id === slugifyAccountId(args.service)
        );
        if (acc) {
          acc.route = found.route;
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Checked route for ${args.service} (${found.route.verification})`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            service: found.route.service,
            needsOldSim: args.lineStatus === "active" && found.route.needsOldSim,
            dependsOnEmail: Boolean(found.route.dependsOnEmail),
            recommendedStep: found.recommendedStep,
            sourceUrl: found.route.sourceUrl,
            checkedOn: found.route.checkedOn,
            verification: found.route.verification,
            dotTraiNote: found.dotTraiNote,
          },
        };
      }

      case "set_plan": {
        const args = SetPlanArgsSchema.parse(rawArgs);
        const steps = mergePlan(state.plan, args.steps);
        const validation = validatePlan(steps, state);
        if (!validation.valid) {
          const summary = `Plan rejected: ${validation.violations[0]}`;
          traceEvents.push(
            makeTrace(
              turn,
              "validation_error",
              summary,
              false,
              toolName,
              validation.violations.join("\n")
            )
          );
          return {
            state,
            traceEvents,
            result: {
              ok: false,
              error: "Plan violated code-enforced rules.",
              violations: validation.violations,
            },
          };
        }

        state.plan = steps;
        // Saved deadlines follow the plan, so the calendar never shows old dates.
        state.deadlines = state.deadlines.map((d) => {
          const planned = steps.find((s) => s.accountId === d.accountId);
          return planned ? { ...d, title: planned.action, date: planned.dueDate } : d;
        });
        if (!state.planCreatedAt) {
          state.planCreatedAt = new Date().toISOString();
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Saved migration plan (${steps.length} steps)`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            stepCount: steps.length,
            planCreatedAt: state.planCreatedAt,
          },
        };
      }

      case "draft_request": {
        const args = DraftRequestArgsSchema.parse(rawArgs);
        const acc = state.accounts.find((a) => a.id === args.accountId);
        if (!acc) {
          const err = `Cannot draft request: accountId '${args.accountId}' not found.`;
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return { state, traceEvents, result: { ok: false, error: err } };
        }

        // Guard against embedding raw OTP/PIN/Aadhaar
        if (/\b\d{12}\b/.test(args.body)) {
          const err =
            "Draft rejected: do not include a 12-digit Aadhaar or full sensitive ID number in drafts.";
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return { state, traceEvents, result: { ok: false, error: err } };
        }

        const claim = findDoneClaim(args.body);
        if (claim) {
          traceEvents.push(
            makeTrace(
              turn,
              "validation_error",
              `Draft for ${acc.service} rejected: it says something is done that nobody has done.`,
              false,
              toolName,
              claim
            )
          );
          return {
            state,
            traceEvents,
            result: {
              ok: false,
              error: `The user has not done anything yet. Rewrite this sentence as a request: "${claim}"`,
            },
          };
        }

        const existingDraftIdx = state.drafts.findIndex(
          (d) => d.accountId === args.accountId && d.channel === args.channel
        );
        const draftId =
          existingDraftIdx >= 0
            ? state.drafts[existingDraftIdx]!.id
            : `draft-${args.accountId}-${args.channel}`;
        const draftObj = {
          id: draftId,
          accountId: args.accountId,
          channel: args.channel,
          language: args.language,
          body: args.body,
          createdAt: new Date().toISOString(),
        };

        if (existingDraftIdx >= 0) {
          state.drafts[existingDraftIdx] = draftObj;
        } else {
          state.drafts.push(draftObj);
        }

        if (acc.status === "old_sim") {
          acc.status = "waiting";
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Drafted ${args.channel.replace("_", " ")} for ${acc.service}`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: { ok: true, draftId, accountStatus: acc.status },
        };
      }

      case "create_deadline": {
        const args = CreateDeadlineArgsSchema.parse(rawArgs);
        const validAccount =
          args.accountId === GIVE_UP_SIM_STEP_ID ||
          state.accounts.some((a) => a.id === args.accountId);
        if (!validAccount) {
          const err = `Cannot create deadline: unknown accountId '${args.accountId}'.`;
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return { state, traceEvents, result: { ok: false, error: err } };
        }

        const existingIdx = state.deadlines.findIndex(
          (d) => d.accountId === args.accountId
        );
        const id =
          existingIdx >= 0
            ? state.deadlines[existingIdx]!.id
            : `dl-${args.accountId}`;
        const item = {
          id,
          accountId: args.accountId,
          title: args.title,
          date: args.date,
        };
        if (existingIdx >= 0) {
          state.deadlines[existingIdx] = item;
        } else {
          state.deadlines.push(item);
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Scheduled '${args.title}' for ${args.date}`,
            true,
            toolName
          )
        );

        return { state, traceEvents, result: { ok: true, deadlineId: id } };
      }

      case "ask_user": {
        const args = AskUserArgsSchema.parse(rawArgs);
        state.pendingQuestion = {
          id: `q-${Date.now()}`,
          question: args.question,
          options: args.options,
        };
        state.agentStatus = "waiting_for_user";

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `Asked user: ${args.question}`,
            true,
            toolName
          )
        );

        return {
          state,
          traceEvents,
          stopLoop: true,
          result: {
            ok: true,
            waitingForUser: true,
            question: args.question,
          },
        };
      }

      case "verify_change": {
        const args = VerifyChangeArgsSchema.parse(rawArgs);
        const check = validateVerifyChange(args, state);

        if (!check.allowed) {
          const summary = `Verification rejected: ${check.reasons[0]}`;
          traceEvents.push(
            makeTrace(
              turn,
              "validation_error",
              summary,
              false,
              toolName,
              check.reasons.join("\n")
            )
          );
          return {
            state,
            traceEvents,
            result: {
              ok: false,
              rejected: true,
              reasons: check.reasons,
            },
          };
        }

        const acc = state.accounts.find((a) => a.id === args.accountId)!;
        if (check.resultingStatus) {
          acc.status = check.resultingStatus;
        }
        // A fake or unclear message says nothing about the account itself.
        if (args.verdict === "verified" || args.verdict === "failed") {
          acc.verificationReason = args.reason;
        }
        if (args.verdict === "verified") {
          acc.verifiedMessageId = args.messageId;
        }
        if (args.verdict === "suspicious") {
          if (
            !state.excludedMessages.some((e) => e.messageId === args.messageId)
          ) {
            state.excludedMessages.push({
              messageId: args.messageId,
              reason: "phishing",
            });
          }
        }

        traceEvents.push(
          makeTrace(
            turn,
            "tool_result",
            `${acc.service}: ${args.verdict} (${args.reason})`,
            args.verdict !== "failed",
            toolName
          )
        );

        return {
          state,
          traceEvents,
          result: {
            ok: true,
            accountId: acc.id,
            newStatus: acc.status,
            verdict: args.verdict,
          },
        };
      }

      case "finish": {
        const args = FinishArgsSchema.parse(rawArgs);
        const unresolvedIds = new Set(args.unresolved.map((u) => u.accountId));

        // Ensure all confirmed accounts are either in plan or explicitly unresolved
        const missing = state.accounts.filter(
          (a) =>
            a.confidence !== "low" &&
            a.status !== "unresolved" &&
            !unresolvedIds.has(a.id) &&
            !state.plan.some((p) => p.accountId === a.id)
        );

        if (missing.length > 0) {
          const err = `Cannot finish yet: confirmed accounts (${missing.map((m) => m.id).join(", ")}) have neither a plan step nor an unresolved reason.`;
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return { state, traceEvents, result: { ok: false, error: err } };
        }

        const unfinished = findUnfinishedWork(state);
        if (unfinished.length > 0 && mayStillRetry(state)) {
          const err = `${NOT_FINISHED_PREFIX} ${unfinished.join(" ")}`;
          traceEvents.push(
            makeTrace(turn, "validation_error", err, false, toolName)
          );
          return {
            state,
            traceEvents,
            result: {
              ok: false,
              error: `${err} Fix this first, then call finish again. Do not say it was done unless it was.`,
            },
          };
        }
        const summary = [args.summary, ...unfinished].join(" ");

        const trulyUnresolved = args.unresolved.filter(
          (u) => !state.plan.some((p) => p.accountId === u.accountId)
        );

        // Update any explicitly unresolved accounts
        for (const u of trulyUnresolved) {
          const acc = state.accounts.find((a) => a.id === u.accountId);
          if (acc && acc.status !== "verified" && acc.status !== "confirmed_by_user") {
            acc.status = "unresolved";
            acc.verificationReason = u.reason;
          }
        }

        state.finishSummary = summary;
        state.unresolvedItems = trulyUnresolved;
        state.agentStatus = "finished";

        traceEvents.push(
          makeTrace(turn, "tool_result", `Case run finished: ${summary}`, true, toolName)
        );

        return {
          state,
          traceEvents,
          stopLoop: true,
          result: { ok: true, finished: true },
        };
      }

      default: {
        const err = `Unknown tool '${toolName}'.`;
        traceEvents.push(
          makeTrace(turn, "validation_error", err, false, toolName)
        );
        return { state, traceEvents, result: { ok: false, error: err } };
      }
    }
  } catch (error) {
    const badFields =
      error instanceof ZodError
        ? Array.from(new Set(error.issues.map((i) => i.path.join(".") || "arguments")))
        : [];
    const errMsg =
      badFields.length > 0
        ? `missing or invalid ${badFields.join(", ")}`
        : "invalid arguments";
    traceEvents.push(
      makeTrace(
        turn,
        "validation_error",
        `${toolName} was not run: ${errMsg}.`,
        false,
        toolName
      )
    );
    return {
      state,
      traceEvents,
      result: { ok: false, error: `${toolName} was not run: ${errMsg}. Send it again with every required field.` },
    };
  }
}
