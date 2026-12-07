import type {
  Action,
  AnalysisResponse,
  Classification,
  Paragraph,
} from "../../shared/types.ts";
// The team has not published shared/task-api.ts yet. Type-only import keeps the
// implementation boundary intact while remaining structurally compatible.
import type {
  AccountStorage,
  Candidate,
  MailInput,
  MailRef,
  Reminder,
  Task,
  TaskDue,
  TaskInput,
  TaskStatus,
} from "../storage/storage-api.ts";

export type {
  AccountStorage,
  Action,
  AnalysisResponse,
  Candidate,
  Classification,
  MailInput,
  MailRef,
  Reminder,
  Task,
  TaskDue,
  TaskInput,
  TaskStatus,
};

export interface EvidenceParagraph extends Paragraph {
  /** Text that was actually sent to analysis, when it differs from the source. */
  sentText?: string;
}

export interface MailView {
  mailKey: string;
  subject: string;
  sender: string;
  sentAt: string | null;
  timeZone: string;
  locale?: string;
  paragraphs: readonly EvidenceParagraph[];
  projectTags?: readonly string[];
  analysisClassification?: Classification;
}

export type OwnershipDecision = "self" | "other" | "unconfirmed";
export type TaskDraftSource = "analysis" | "manual" | "user_edit";

export interface TaskDraft {
  candidateId: string;
  title: string;
  owner: string | null;
  ownership: OwnershipDecision;
  due: TaskDue;
  reminderAt: number | null;
  confirmReminderAfterDue: boolean;
  source: TaskDraftSource;
  previousStatus?: Exclude<TaskStatus, "completed">;
}

export interface TaskDraftEdits {
  title?: string;
  owner?: string | null;
  ownership?: OwnershipDecision;
  due?: TaskDue;
  reminderAt?: number | null;
  source?: TaskDraftSource;
  previousStatus?: Exclude<TaskStatus, "completed">;
}

export interface ValidationIssue {
  code: string;
  field: "title" | "owner" | "due" | "reminder" | "ownership";
  severity: "error" | "warning";
  message: string;
}

export interface TaskValidation {
  valid: boolean;
  requiresConfirmation: boolean;
  issues: readonly ValidationIssue[];
  suggestedReminderAt: number | null;
}

export type TaskStoragePort = Pick<
  AccountStorage,
  | "saveTask"
  | "getTasks"
  | "updateTask"
  | "getDueTasks"
  | "saveReminder"
  | "getReminders"
> &
  Partial<Pick<AccountStorage, "saveAnalysis" | "getMailSnapshot">>;

export type NavigateTarget = "mail" | "today" | "tasks";

export interface CommonCardsContext {
  storage: TaskStoragePort;
  now?: () => number;
  onNavigate?: (target: NavigateTarget, detail?: { taskId?: string; mailKey?: string }) => void;
  onTaskConfirmed?: (task: Task) => void;
  onTaskChanged?: (task: Task) => void;
  ensureCandidate?: (candidate: Candidate, mail: MailView) => Promise<void>;
  labels?: {
    taskSource?: (task: Task) => string;
  };
}

export interface MailResultContext extends CommonCardsContext {
  compactEvidence?: boolean;
  result: AnalysisResponse;
  mail: MailView;
  currentUserName?: string;
  onEvidence?: (location: import("./evidence.ts").EvidenceLocation) => void;
}

export interface PageHandle {
  ready: Promise<void>;
  refresh(): Promise<void>;
  dispose(): void;
}
