export type ServiceCategory =
  | "aadhaar"
  | "bank"
  | "upi"
  | "email"
  | "govt"
  | "insurance"
  | "broker"
  | "education"
  | "shopping"
  | "utility"
  | "other";

export type OldSimStatus = "active" | "inactive";

export type AccountStatus =
  | "old_sim"
  | "waiting"
  | "verified"
  | "confirmed_by_user"
  | "unresolved";

export type ConfidenceLevel = "high" | "medium" | "low";

export type ExclusionReason =
  | "previous_owner"
  | "phishing"
  | "marketing"
  | "personal";

export type RouteVerification = "official" | "reported" | "general";

export interface SmsMessage {
  id: string;
  sender: string;
  date: string; // ISO date string
  body: string;
  isIncoming?: boolean;
}

export interface ExcludedMessage {
  messageId: string;
  reason: ExclusionReason;
}

export interface RouteEntry {
  service: string;
  aliases?: string[];
  category: ServiceCategory;
  activeSimRoute: string;
  inactiveSimRoute: string;
  needsOldSim: boolean;
  dependsOnEmail?: boolean;
  sourceUrl: string;
  sourceLabel: string;
  checkedOn: string;
  verification: RouteVerification;
  allowedSenders?: string[];
}

export interface AccountRecord {
  id: string;
  service: string;
  category: ServiceCategory;
  evidenceIds: string[];
  confidence: ConfidenceLevel;
  reason: string;
  status: AccountStatus;
  route?: RouteEntry;
  verificationReason?: string;
  verifiedMessageId?: string;
}

export interface PlanStep {
  accountId: string;
  action: string;
  needsOldSim: boolean;
  dependsOn: string[];
  dueDate: string; // YYYY-MM-DD
  reason: string;
}

export interface DraftMessage {
  id: string;
  accountId: string;
  channel: "email" | "branch_letter" | "sms" | "in_app";
  language: "en" | "hi";
  body: string;
  createdAt: string;
}

export interface DeadlineItem {
  id: string;
  accountId: string;
  title: string;
  date: string; // YYYY-MM-DD
}

export interface PendingQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface UnresolvedItem {
  accountId: string;
  reason: string;
}

export interface TraceEvent {
  id: string;
  timestamp: string;
  turn: number;
  kind:
    | "model"
    | "tool_call"
    | "tool_result"
    | "validation_error"
    | "user_action"
    | "system";
  toolName?: string;
  summary: string;
  detail?: string;
  ok: boolean;
}

export interface CaseState {
  caseId: string;
  ownerName: string;
  oldNumberLast2: string;
  newNumberLast2: string;
  oldSimStatus: OldSimStatus;
  daysUntilOldSimEnds: number;
  createdAt: string;
  planCreatedAt: string | null;
  isSample: boolean;
  messages: SmsMessage[];
  excludedMessages: ExcludedMessage[];
  accounts: AccountRecord[];
  plan: PlanStep[];
  drafts: DraftMessage[];
  deadlines: DeadlineItem[];
  pendingQuestion: PendingQuestion | null;
  agentStatus:
    | "idle"
    | "running"
    | "waiting_for_user"
    | "finished"
    | "error";
  turnCount: number;
  finishSummary: string | null;
  unresolvedItems: UnresolvedItem[];
  trace: TraceEvent[];
  demoMessageCursor: number;
  recordedMode: boolean;
}

export interface MaskingStats {
  totalRaw: number;
  afterPreFilter: number;
  droppedPersonal: number;
  maskedOtps: number;
  maskedIds: number;
  maskedEmails: number;
  maskedPhones: number;
  maskedAmounts: number;
  maskedUrls: number;
}

export interface ParsedPreview {
  rawCount: number;
  messages: SmsMessage[];
  stats: MaskingStats;
  sampleRows: Array<{
    sender: string;
    date: string;
    maskedBody: string;
  }>;
}
