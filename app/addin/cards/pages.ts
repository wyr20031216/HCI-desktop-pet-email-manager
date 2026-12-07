import type { Action, Classification, Field } from "../../shared/types.ts";
import type {
  Candidate,
  CommonCardsContext,
  MailResultContext,
  MailView,
  PageHandle,
  Task,
  TaskDraft,
  TaskDue,
  TaskStatus,
  TaskStoragePort,
} from "./contracts.ts";
import {
  dueToMillis,
  formatDue,
  formatReminder,
  interpretDueRaw,
  localDateKey,
  zonedDateTimeToMillis,
} from "./dates.ts";
import {
  evidenceIsHighlightable,
  locateEvidence,
  type EvidenceLocation,
} from "./evidence.ts";
import { refreshReminders } from "./reminders.ts";
import {
  changeTaskStatus,
  confirmTask,
  createTaskDraft,
  ensureManualCandidate,
  validateTask,
} from "./task-service.ts";

const CLASSIFICATION_LABELS: Record<Classification, string> = {
  action_required: "需要行动",
  info_only: "仅供知悉",
  needs_review: "待核对",
};

const CHECK_LABELS = {
  located: "已定位",
  unverified: "待核对",
  missing: "缺失",
} as const;

const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: "待办",
  waiting: "等待中",
  completed: "已完成",
};

type ElementOptions = {
  className?: string;
  text?: string;
  type?: string;
  hidden?: boolean;
  id?: string;
};

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.hidden) node.hidden = true;
  if (options.id) node.id = options.id;
  if (options.type && "type" in node) node.setAttribute("type", options.type);
  return node;
}

function button(text: string, className = "cards-button", type = "button"): HTMLButtonElement {
  return element("button", { text, className, type });
}

function setStatus(
  node: HTMLElement,
  message: string,
  tone: "info" | "success" | "error" = "info",
): void {
  node.className = `cards-status cards-status-${tone}`;
  node.textContent = message;
  node.hidden = false;
}

function classificationBadge(value: Classification): HTMLElement {
  return element("span", {
    className: `cards-badge cards-badge-${value}`,
    text: CLASSIFICATION_LABELS[value],
  });
}

function checkBadge(check: Field["check"]): HTMLElement {
  return element("span", {
    className: `cards-check cards-check-${check}`,
    text: CHECK_LABELS[check],
  });
}

function highlightedParagraph(location: EvidenceLocation): HTMLElement {
  const paragraph = element("p", { className: "cards-evidence-text" });
  const text = location.paragraphText ?? "";
  if (!evidenceIsHighlightable(location) || location.start === null || location.end === null) {
    paragraph.textContent = text;
    return paragraph;
  }
  paragraph.append(
    document.createTextNode(text.slice(0, location.start)),
    element("mark", { text: text.slice(location.start, location.end) }),
    document.createTextNode(text.slice(location.end)),
  );
  return paragraph;
}

function showEvidence(
  host: HTMLElement,
  field: Field,
  label: string,
  mail: MailView,
  context: MailResultContext,
  trigger: HTMLButtonElement,
): void {
  host.querySelector(".cards-evidence")?.remove();
  const location = locateEvidence(field, mail.paragraphs);
  context.onEvidence?.(location);

  const panel = element("section", {
    className: "cards-evidence",
    id: `evidence-${crypto.randomUUID()}`,
  });
  panel.tabIndex = -1;
  panel.setAttribute("aria-label", `${label}证据`);
  const title = element("h4", { text: `${label}证据` });
  const summary = element("p", { className: "cards-evidence-summary", text: location.message });
  panel.append(title, summary);
  if (location.paragraphId) {
    panel.append(element("p", { className: "cards-evidence-meta", text: `段落 ${location.paragraphId}` }));
  }
  if (location.paragraphText) panel.append(highlightedParagraph(location));
  const close = button("返回字段");
  close.onclick = () => {
    panel.remove();
    trigger.setAttribute("aria-expanded", "false");
    trigger.focus();
  };
  panel.append(close);
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close.click();
    }
  });
  trigger.setAttribute("aria-expanded", "true");
  host.append(panel);
  title.tabIndex = -1;
  title.focus();
}

function fieldCard(
  field: Field,
  label: string,
  mail: MailView,
  context: MailResultContext,
  host: HTMLElement,
): HTMLElement {
  const card = element("div", { className: "cards-field" });
  const heading = element("div", { className: "cards-field-heading" });
  heading.append(
    element("span", { className: "cards-field-label", text: label }),
    checkBadge(field.check),
  );
  const value =
    field.value?.trim() ||
    (field.check === "missing" ? "未注明" : "未识别，请人工核对");
  const valueNode = element("strong", {
    className: field.value ? "cards-field-value" : "cards-field-value cards-field-empty",
    text: value,
  });
  card.append(heading, valueNode);
  if (field.evidence || field.check !== "missing") {
    const evidenceButton = button(`查看${label}证据`, "cards-link-button");
    evidenceButton.setAttribute("aria-expanded", "false");
    evidenceButton.onclick = () => showEvidence(card, field, label, mail, context, evidenceButton);
    card.append(evidenceButton);
  }
  host.append(card);
  return card;
}

function localDateTimeInputValue(millis: number | null, timeZone: string): string {
  if (millis === null) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(millis))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function parseLocalDateTime(value: string, timeZone: string): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  return zonedDateTimeToMillis(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    timeZone,
  );
}

interface TaskEditorOptions {
  draft: TaskDraft;
  now: number;
  timeZone: string;
  rawDue?: string | null;
  save: (draft: TaskDraft, now: number) => Promise<Task>;
  onSaved: (task: Task) => void | Promise<void>;
  onCancel: () => void;
}

function createTaskEditor(options: TaskEditorOptions): HTMLElement {
  const form = element("form", { className: "cards-task-editor" });
  const uid = crypto.randomUUID();
  const titleId = `task-title-${uid}`;
  const ownerId = `task-owner-${uid}`;
  const dueKindId = `task-due-kind-${uid}`;
  const dateId = `task-date-${uid}`;
  const datetimeId = `task-datetime-${uid}`;
  const reminderId = `task-reminder-${uid}`;

  form.append(element("h4", { text: options.draft.source === "manual" ? "手动添加任务" : "确认待办" }));
  const intro = element("p", {
    className: "cards-editor-intro",
    text:
      options.draft.source === "manual"
        ? "人工填写的字段不会显示为 AI 证据。"
        : "已确认由你负责。请核对字段并设置截止与提醒。",
  });
  form.append(intro);
  if (options.rawDue) {
    form.append(
      element("p", {
        className: "cards-editor-raw",
        text: `邮件原话：${options.rawDue}`,
      }),
    );
  }

  const issueSummary = element("div", {
    className: "cards-validation",
    hidden: true,
  });
  issueSummary.setAttribute("role", "alert");
  issueSummary.tabIndex = -1;
  form.append(issueSummary);

  const titleLabel = element("label", { text: "任务标题", className: "cards-form-field" });
  titleLabel.htmlFor = titleId;
  const title = element("input", { id: titleId, className: "cards-input", type: "text" });
  title.value = options.draft.title;
  title.required = true;
  titleLabel.append(title);
  form.append(titleLabel);

  const ownerLabel = element("label", { text: "负责人", className: "cards-form-field" });
  ownerLabel.htmlFor = ownerId;
  const owner = element("input", { id: ownerId, className: "cards-input", type: "text" });
  owner.value = options.draft.owner ?? "";
  owner.placeholder = "未填写时显示为“我”";
  ownerLabel.append(owner);
  form.append(ownerLabel);

  const dueKindLabel = element("label", { text: "截止方式", className: "cards-form-field" });
  dueKindLabel.htmlFor = dueKindId;
  const dueKind = element("select", { id: dueKindId, className: "cards-input" }) as HTMLSelectElement;
  dueKind.append(
    new Option("无截止时间", "none"),
    new Option("仅日期", "date"),
    new Option("具体时间", "datetime"),
  );
  dueKind.value = options.draft.due.precision === "none" ? "none" : options.draft.due.precision;
  dueKindLabel.append(dueKind);
  form.append(dueKindLabel);

  const dateLabel = element("label", { text: "截止日期", className: "cards-form-field" });
  dateLabel.htmlFor = dateId;
  const date = element("input", { id: dateId, className: "cards-input", type: "date" });
  date.value = options.draft.due.precision === "date" ? options.draft.due.value : "";
  dateLabel.append(date);

  const datetimeLabel = element("label", { text: "截止时间", className: "cards-form-field" });
  datetimeLabel.htmlFor = datetimeId;
  const datetime = element("input", {
    id: datetimeId,
    className: "cards-input",
    type: "datetime-local",
  });
  datetime.value = options.draft.due.precision === "datetime" ? options.draft.due.value : "";
  datetimeLabel.append(datetime);
  form.append(dateLabel, datetimeLabel);

  const reminderLabel = element("label", { text: "提醒时间", className: "cards-form-field" });
  reminderLabel.htmlFor = reminderId;
  const reminder = element("input", {
    id: reminderId,
    className: "cards-input",
    type: "datetime-local",
  });
  reminder.value = localDateTimeInputValue(options.draft.reminderAt, options.timeZone);
  reminderLabel.append(reminder);
  form.append(reminderLabel);

  const confirmRow = element("label", { className: "cards-confirm-row", hidden: true });
  const confirm = element("input", { type: "checkbox" });
  confirmRow.append(
    confirm,
    " 我确认提醒晚于截止时间，仍要保留该提醒。",
  );
  form.append(confirmRow);

  const actions = element("div", { className: "cards-form-actions" });
  const save = button("保存任务", "cards-button cards-button-primary");
  save.type = "submit";
  const cancel = button("取消");
  cancel.onclick = options.onCancel;
  actions.append(save, cancel);
  form.append(actions);

  function updateDueVisibility(): void {
    dateLabel.hidden = dueKind.value !== "date";
    datetimeLabel.hidden = dueKind.value !== "datetime";
  }
  dueKind.onchange = updateDueVisibility;
  updateDueVisibility();

  function readDraft(): TaskDraft {
    let due: TaskDue;
    if (dueKind.value === "date") {
      due = { precision: "date", value: date.value, timeZone: options.timeZone };
    } else if (dueKind.value === "datetime") {
      due = { precision: "datetime", value: datetime.value, timeZone: options.timeZone };
    } else {
      due = { precision: "none" };
    }
    return {
      ...options.draft,
      title: title.value,
      owner: owner.value || null,
      ownership: "self",
      due,
      reminderAt: parseLocalDateTime(reminder.value, options.timeZone),
      confirmReminderAfterDue: confirm.checked,
    };
  }

  function renderValidation(draft: TaskDraft, focus = false): boolean {
    const validation = validateTask(draft, options.now);
    issueSummary.replaceChildren();
    issueSummary.hidden = validation.issues.length === 0;
    if (validation.issues.length) {
      const heading = element("strong", { text: "请检查以下内容：" });
      const list = element("ul");
      for (const issue of validation.issues) {
        list.append(
          element("li", {
            className: `cards-issue-${issue.severity}`,
            text: issue.message,
          }),
        );
      }
      issueSummary.append(heading, list);
      if (validation.suggestedReminderAt !== null) {
        const suggested = button(
          `改用建议时间 ${formatReminder(validation.suggestedReminderAt, options.timeZone)}`,
          "cards-link-button",
        );
        suggested.onclick = () => {
          reminder.value = localDateTimeInputValue(validation.suggestedReminderAt, options.timeZone);
          confirm.checked = false;
          renderValidation(readDraft(), false);
        };
        issueSummary.append(suggested);
      }
    }
    confirmRow.hidden = !validation.requiresConfirmation;
    if (validation.requiresConfirmation) save.textContent = "再次确认并保存";
    else save.textContent = "保存任务";
    if (focus && validation.issues.length) issueSummary.focus();
    return validation.valid && !validation.requiresConfirmation;
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    const draft = readDraft();
    if (!renderValidation(draft, true)) return;
    save.disabled = true;
    cancel.disabled = true;
    try {
      const task = await options.save(draft, options.now);
      await options.onSaved(task);
    } catch (error) {
      const message = error instanceof Error ? error.message : "保存失败，请重试。";
      issueSummary.hidden = false;
      issueSummary.replaceChildren(element("strong", { text: message }));
      issueSummary.focus();
    } finally {
      save.disabled = false;
      cancel.disabled = false;
    }
  };

  queueMicrotask(() => title.focus());
  return form;
}

function candidateForDraft(
  draft: TaskDraft,
  mail: MailView,
  actionId: string,
): Candidate {
  return {
    candidateId: draft.candidateId,
    mailKey: mail.mailKey,
    actionId,
    action: {
      value: draft.title.trim() || null,
      evidence: null,
      check: draft.title.trim() ? "unverified" : "missing",
    },
    owner: {
      value: draft.owner?.trim() || null,
      evidence: null,
      check: draft.owner?.trim() ? "unverified" : "missing",
    },
    dueRaw: {
      value:
        draft.due.precision === "none"
          ? null
          : draft.due.value,
      evidence: null,
      check: draft.due.precision === "none" ? "missing" : "unverified",
    },
  };
}

function openEditorForAction(
  card: HTMLElement,
  action: Action,
  mail: MailView,
  context: MailResultContext,
  now: number,
  manual = false,
): void {
  card.querySelector(".cards-task-editor")?.remove();
  const candidateId = manual
    ? `manual:${mail.mailKey}:${crypto.randomUUID()}`
    : JSON.stringify([
        mail.mailKey,
        context.result.bodyVersion,
        context.result.selectionHash,
        action.actionId,
      ]);
  const interpreted = manual
    ? { due: { precision: "none" as const }, raw: null }
    : interpretDueRaw(action.dueRaw.value, mail.sentAt, mail.timeZone);
  const draft = manual
    ? ({
        candidateId,
        title: "",
        owner: "我",
        ownership: "self",
        due: { precision: "none" },
        reminderAt: null,
        confirmReminderAfterDue: false,
        source: "manual",
      } satisfies TaskDraft)
    : createTaskDraft(
        { ...action, candidateId },
        {
          ownership: "self",
          due: interpreted.due,
          source: "analysis",
        },
      );

  const editor = createTaskEditor({
    draft,
    now,
    timeZone: mail.timeZone,
    rawDue: interpreted.raw,
    save: async (value, savedAt) => {
      if (manual) {
        const candidate = candidateForDraft(value, mail, action.actionId);
        if (context.ensureCandidate) await context.ensureCandidate(candidate, mail);
        else await ensureManualCandidate(candidate, mail, context.storage);
      }
      return confirmTask(value, context.storage, savedAt);
    },
    onSaved: (task) => {
      const status = element("p", {
        className: "cards-status cards-status-success",
        text: `任务已保存：${task.title}`,
      });
      editor.replaceWith(status);
      context.onTaskConfirmed?.(task);
      status.tabIndex = -1;
      status.focus();
    },
    onCancel: () => editor.remove(),
  });
  card.append(editor);
}

function renderMailResult(root: HTMLElement, context: MailResultContext): void {
  const { result, mail } = context;
  const now = context.now?.() ?? Date.now();
  root.replaceChildren();

  const header = element("div", { className: "cards-heading" });
  header.append(
    element("p", { className: "cards-eyebrow", text: "AI 分析结果" }),
    element("h2", { text: mail.subject || "当前邮件" }),
    element("p", {
      className: "cards-muted",
      text: `${mail.sender} · ${result.modelVersion} · ${result.templateVersion}`,
    }),
  );
  root.append(header);

  const classification = element("section", { className: "cards-classification" });
  classification.append(
    element("div", { className: "cards-section-title" }),
    classificationBadge(result.classification.value),
  );
  const classTitle = classification.querySelector(".cards-section-title") as HTMLElement;
  classTitle.textContent = "分类判断";
  classification.append(
    element("p", {
      text: result.classification.reason.value ?? "未提供分类原因。",
    }),
  );
  const reasons = [result.classification.reason];
  if (context.compactEvidence && result.classification.value === "action_required") {
    for (const { action } of result.actions) {
      const evidence = action.evidence;
      if (action.check === "located" && evidence && !reasons.some(({ evidence: previous, check }) =>
        check === "located" && previous?.paragraphId === evidence.paragraphId &&
        previous.start != null && evidence.start != null && previous.end != null && evidence.end != null &&
        previous.start <= evidence.start && previous.end >= evidence.end)) {
        reasons.push(action);
      }
    }
  }
  const reasonLinks = element("div", { className: "cards-inline-actions" });
  for (const [index, field] of reasons.entries()) {
    const label = context.compactEvidence ? `分类依据 ${index + 1}` : "查看分类依据";
    const trigger = button(label, "cards-link-button");
    trigger.setAttribute("aria-expanded", "false");
    trigger.onclick = () => {
      for (const other of reasonLinks.querySelectorAll("button")) other.setAttribute("aria-expanded", "false");
      showEvidence(classification, field, "分类", mail, context, trigger);
    };
    reasonLinks.append(trigger);
  }
  classification.append(reasonLinks);
  root.append(classification);

  if (!context.compactEvidence) {
    const summary = element("section", { className: "cards-summary" });
    summary.append(element("h3", { text: "AI 摘要" }));
    for (const item of result.summary) {
      const row = element("div", { className: "cards-summary-item" });
      row.append(element("p", { text: item.text.value ?? "摘要内容缺失" }));
      const evidence = button("查看摘要证据", "cards-link-button");
      evidence.onclick = () =>
        showEvidence(row, item.text, "摘要", mail, context, evidence);
      row.append(evidence);
      summary.append(row);
    }
    if (!result.summary.length) summary.append(element("p", { text: "本次分析没有摘要。" }));
    root.append(summary);
  }

  const actions = element("section", { className: "cards-actions" });
  const actionsHeader = element("div", { className: "cards-actions-heading" });
  actionsHeader.append(
    element("h3", { text: `候选事项 · ${result.actions.length}` }),
    element("p", {
      className: "cards-muted",
      text: "引文只能证明原句存在，是否属于你仍需人工确认。",
    }),
  );
  actions.append(actionsHeader);

  for (const [index, action] of result.actions.entries()) {
    const card = element("article", { className: "cards-action-card" });
    const top = element("div", { className: "cards-action-top" });
    top.append(
      element("span", { className: "cards-action-number", text: `事项 ${index + 1}` }),
      element("h4", { text: action.action.value ?? "未识别动作" }),
    );
    card.append(top);

    const fields = element("div", { className: "cards-fields" });
    fieldCard(action.action, "动作", mail, context, fields);
    fieldCard(action.owner, "负责人", mail, context, fields);
    fieldCard(action.dueRaw, "期限", mail, context, fields);
    card.append(fields);

    if (result.classification.value === "action_required") {
      const ownership = element("fieldset", { className: "cards-ownership" });
      ownership.append(element("legend", { text: "这项任务由你负责吗？" }));
      const decisions = element("div", { className: "cards-inline-actions" });
      const mine = button("由我负责", "cards-button cards-button-primary");
      mine.onclick = () => openEditorForAction(card, action, mail, context, now);
      const edit = button("修改字段");
      edit.onclick = () => openEditorForAction(card, action, mail, context, now);
      const irrelevant = button("与我无关");
      irrelevant.onclick = () => {
        card.querySelector(".cards-task-editor")?.remove();
        decisions.replaceChildren(
          element("p", {
            className: "cards-status cards-status-info",
            text: "已标记为与我无关；未创建本地任务，也未修改服务器邮件。",
          }),
        );
      };
      decisions.append(mine, edit, irrelevant);
      ownership.append(decisions);
      card.append(ownership);
    } else {
      const actionRow = element("div", { className: "cards-inline-actions" });
      const create = button("创建本地任务", "cards-button cards-button-primary");
      create.onclick = () => openEditorForAction(card, action, mail, context, now);
      actionRow.append(create);
      card.append(actionRow);
    }
    actions.append(card);
  }
  if (!result.actions.length) {
    actions.append(
      element("p", {
        className: "cards-empty",
        text: "这封邮件没有识别出候选事项，你仍可手动补录。",
      }),
    );
  }

  const manualAction: Action = {
    actionId: "manual-entry",
    action: { value: null, evidence: null, check: "missing" },
    owner: { value: null, evidence: null, check: "missing" },
    dueRaw: { value: null, evidence: null, check: "missing" },
  };
  const manual = element("section", { className: "cards-manual" });
  const manualButton = button("手动补录事项", "cards-button");
  manualButton.onclick = () => {
    const card = element("article", { className: "cards-action-card" });
    manual.append(card);
    openEditorForAction(card, manualAction, mail, context, now, true);
  };
  manual.append(
    element("h3", { text: "漏提事项？" }),
    element("p", {
      className: "cards-muted",
      text: "人工补充的标题、负责人和期限会标记为用户填写。",
    }),
    manualButton,
  );
  root.append(actions, manual);
}

export function mountMailResult(
  container: HTMLElement,
  context: MailResultContext,
): PageHandle {
  const root = element("section", { className: "cards-page cards-mail-result" });
  container.replaceChildren(root);
  let disposed = false;

  function render(): void {
    if (!disposed) renderMailResult(root, context);
  }
  render();
  return {
    ready: Promise.resolve(),
    refresh: async () => render(),
    dispose() {
      disposed = true;
      root.replaceChildren();
    },
  };
}

function taskTimeZone(task: Task): string {
  return task.due.precision === "none" ? "Asia/Shanghai" : task.due.timeZone;
}

function taskDueDay(task: Task): string | null {
  if (task.due.precision === "none") return null;
  if (task.due.precision === "date") return task.due.value;
  const millis = dueToMillis(task.due);
  return millis === null ? null : localDateKey(millis, task.due.timeZone);
}

function taskMeta(task: Task): HTMLElement {
  const meta = element("div", { className: "cards-task-meta" });
  const status = element("span", {
    className: `cards-task-status cards-task-status-${task.status}`,
    text: STATUS_LABELS[task.status],
  });
  meta.append(
    status,
    element("span", { text: `负责人：${task.owner ?? "我"}` }),
    element("span", { text: `截止：${formatDue(task.due)}` }),
    element("span", { text: `提醒：${formatReminder(task.reminderAt, taskTimeZone(task))}` }),
  );
  if (task.status === "completed") {
    meta.append(element("span", { text: "完成期间提醒已暂停" }));
  }
  return meta;
}

async function updateStatusAndAnnounce(
  task: Task,
  next: TaskStatus,
  storage: TaskStoragePort,
  statusNode: HTMLElement,
  after: () => Promise<void>,
  onChanged?: (task: Task) => void,
): Promise<void> {
  try {
    const updated = await changeTaskStatus(task.taskId, next, storage);
    onChanged?.(updated);
    setStatus(statusNode, `已更新为${STATUS_LABELS[next]}。`, "success");
    await after();
  } catch (error) {
    setStatus(
      statusNode,
      error instanceof Error ? error.message : "任务状态更新失败。",
      "error",
    );
    statusNode.focus();
  }
}

function appendTaskActions(
  host: HTMLElement,
  task: Task,
  storage: TaskStoragePort,
  statusNode: HTMLElement,
  refresh: () => Promise<void>,
  onChanged?: (task: Task) => void,
): void {
  const actions = element("div", { className: "cards-inline-actions" });
  if (task.status === "completed") {
    const restore = button("撤销完成", "cards-button cards-button-primary");
    restore.onclick = () =>
      void updateStatusAndAnnounce(
        task,
        task.previousStatus ?? "pending",
        storage,
        statusNode,
        refresh,
        onChanged,
      );
    actions.append(restore);
  } else {
    if (task.status === "pending") {
      const wait = button("标记等待中");
      wait.onclick = () =>
        void updateStatusAndAnnounce(task, "waiting", storage, statusNode, refresh, onChanged);
      actions.append(wait);
    } else {
      const resume = button("条件已满足，恢复待办");
      resume.onclick = () =>
        void updateStatusAndAnnounce(task, "pending", storage, statusNode, refresh, onChanged);
      actions.append(resume);
    }
    const complete = button("完成", "cards-button cards-button-primary");
    complete.onclick = () =>
      void updateStatusAndAnnounce(task, "completed", storage, statusNode, refresh, onChanged);
    actions.append(complete);
  }
  host.append(actions);
}

export function mountToday(
  container: HTMLElement,
  context: CommonCardsContext,
): PageHandle {
  const root = element("section", { className: "cards-page cards-today" });
  container.replaceChildren(root);
  let disposed = false;
  const onWake = () => {
    if (document.visibilityState === "visible") void load();
  };

  function openTasks(): void {
    context.onNavigate?.("tasks");
  }

  async function load(): Promise<void> {
    if (disposed) return;
    root.setAttribute("aria-busy", "true");
    root.replaceChildren(element("p", { className: "cards-status", text: "正在刷新今日任务…" }));
    try {
      const now = context.now?.() ?? Date.now();
      const refreshed = await refreshReminders(now, context.storage);
      const tasks = await context.storage.getTasks();
      if (disposed) return;
      const todayKey = localDateKey(now, "Asia/Shanghai");
      const open = tasks.filter((task) => task.status !== "completed");
      const dueToday = open.filter((task) => taskDueDay(task) === todayKey);
      const reminderIds = new Set(refreshed.dueTasks.map((task) => task.taskId));
      const reminders = tasks.filter((task) => reminderIds.has(task.taskId));
      const status = element("div", { className: "cards-status" });
      status.setAttribute("aria-live", "polite");
      status.hidden = true;

      root.replaceChildren();
      const header = element("div", { className: "cards-heading" });
      header.append(
        element("p", { className: "cards-eyebrow", text: "今日" }),
        element("h2", { text: "今天需要处理什么" }),
        element("p", {
          className: "cards-muted",
          text: refreshed.reminders.length
            ? `本次刷新发现 ${refreshed.reminders.length} 条到期提醒。`
            : "没有新的到期提醒。",
        }),
      );
      root.append(header, status);

      const stats = element("div", { className: "cards-stats" });
      const stat = (value: number, label: string) => {
        const item = element("div", { className: "cards-stat" });
        item.append(
          element("strong", { text: String(value) }),
          element("span", { text: label }),
        );
        return item;
      };
      stats.append(
        stat(open.length, "未完成"),
        stat(dueToday.length, "今日截止"),
        stat(reminders.length, "到期提醒"),
        stat(open.filter((task) => task.status === "waiting").length, "等待中"),
      );
      root.append(stats);

      const sections: Array<[string, Task[]]> = [
        ["到期提醒", reminders],
        ["今日截止", dueToday],
        ["待处理任务", open],
      ];
      for (const [title, values] of sections) {
        const section = element("section", { className: "cards-task-section" });
        section.append(element("h3", { text: `${title} · ${values.length}` }));
        if (!values.length) {
          section.append(element("p", { className: "cards-empty", text: "此分组暂无任务。" }));
        }
        for (const task of values) {
          const card = element("article", { className: "cards-task-card" });
          card.append(element("h4", { text: task.title }), taskMeta(task));
          appendTaskActions(
            card,
            task,
            context.storage,
            status,
            load,
            context.onTaskChanged,
          );
          section.append(card);
        }
        root.append(section);
      }
      const all = button("查看全部任务", "cards-button cards-button-primary");
      all.onclick = openTasks;
      root.append(all);
    } catch (error) {
      root.replaceChildren(
        element("h2", { text: "今日任务加载失败" }),
        element("p", {
          className: "cards-status cards-status-error",
          text: error instanceof Error ? error.message : "请稍后重试。",
        }),
      );
    } finally {
      root.removeAttribute("aria-busy");
    }
  }

  const ready = load();
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  return {
    ready,
    refresh: load,
    dispose() {
      disposed = true;
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      root.replaceChildren();
    },
  };
}

function taskDraftForEdit(task: Task): TaskDraft {
  return {
    candidateId: task.candidateId,
    title: task.title,
    owner: task.owner,
    ownership: "self",
    due: task.due,
    reminderAt: task.reminderAt,
    confirmReminderAfterDue: false,
    source: "user_edit",
    previousStatus: task.previousStatus,
  };
}

function openTaskEdit(
  task: Task,
  card: HTMLElement,
  context: CommonCardsContext,
  refresh: () => Promise<void>,
): void {
  card.querySelector(".cards-task-editor")?.remove();
  const editor = createTaskEditor({
    draft: taskDraftForEdit(task),
    now: context.now?.() ?? Date.now(),
    timeZone: taskTimeZone(task),
    save: async (draft, _now) =>
      context.storage.updateTask(
        task.taskId,
        {
          title: draft.title.trim(),
          owner: draft.owner?.trim() || null,
          due: draft.due,
          reminderAt: draft.reminderAt,
        },
        task.revision,
      ),
    onSaved: (updated) => {
      context.onTaskChanged?.(updated);
      void refresh();
    },
    onCancel: () => editor.remove(),
  });
  card.append(editor);
}

export function mountTasks(
  container: HTMLElement,
  context: CommonCardsContext,
): PageHandle {
  const root = element("section", { className: "cards-page cards-tasks" });
  container.replaceChildren(root);
  let tasks: Task[] = [];
  let disposed = false;
  let search = "";
  let statusFilter: "all" | "open" | "waiting" | "completed" = "all";

  const header = element("div", { className: "cards-heading" });
  header.append(
    element("p", { className: "cards-eyebrow", text: "任务" }),
    element("h2", { text: "管理本地待办" }),
  );
  const controls = element("div", { className: "cards-task-controls" });
  const searchLabel = element("label", { text: "搜索任务", className: "cards-form-field" });
  const searchInput = element("input", {
    className: "cards-input",
    type: "search",
  });
  searchInput.placeholder = "标题、负责人或来源";
  searchLabel.append(searchInput);
  const filterLabel = element("label", { text: "状态", className: "cards-form-field" });
  const filter = element("select", { className: "cards-input" }) as HTMLSelectElement;
  filter.append(
    new Option("全部", "all"),
    new Option("未完成", "open"),
    new Option("等待中", "waiting"),
    new Option("已完成", "completed"),
  );
  filterLabel.append(filter);
  controls.append(searchLabel, filterLabel);
  const live = element("div", { className: "cards-status" });
  live.setAttribute("aria-live", "polite");
  live.hidden = true;
  const list = element("div", { className: "cards-task-list" });
  const manualSection = element("section", { className: "cards-manual" });
  const manual = button("新建本地任务", "cards-button cards-button-primary");
  manualSection.append(
    element("h3", { text: "没有对应的邮件事项？" }),
    element("p", {
      className: "cards-muted",
      text: "手动任务会保存在当前账号，不经过 AI，也不产生证据高亮。",
    }),
    manual,
  );
  root.append(header, controls, live, list, manualSection);

  function filtered(): Task[] {
    const needle = search.trim().toLocaleLowerCase();
    return tasks.filter((task) => {
      const matchesSearch =
        !needle ||
        task.title.toLocaleLowerCase().includes(needle) ||
        (task.owner ?? "").toLocaleLowerCase().includes(needle) ||
        (context.labels?.taskSource?.(task) ?? "").toLocaleLowerCase().includes(needle);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "open" && task.status !== "completed") ||
        (statusFilter === "waiting" && task.status === "waiting") ||
        (statusFilter === "completed" && task.status === "completed");
      return matchesSearch && matchesStatus;
    });
  }

  function renderList(): void {
    const values = filtered();
    list.replaceChildren(
      element("p", {
        className: "cards-result-count",
        text: `显示 ${values.length} / ${tasks.length} 条任务`,
      }),
    );
    if (!values.length) {
      const empty = element("div", { className: "cards-empty" });
      empty.append(element("p", { text: "没有符合当前筛选的任务。" }));
      const clear = button("清除搜索和筛选");
      clear.onclick = () => {
        search = "";
        statusFilter = "all";
        searchInput.value = "";
        filter.value = "all";
        renderList();
      };
      empty.append(clear);
      list.append(empty);
      return;
    }
    for (const task of values) {
      const card = element("article", { className: "cards-task-card" });
      const titleRow = element("div", { className: "cards-task-title-row" });
      titleRow.append(element("h3", { text: task.title }));
      if (context.labels?.taskSource) {
        titleRow.append(
          element("span", {
            className: "cards-source",
            text: context.labels.taskSource(task),
          }),
        );
      }
      const edit = button("修改任务", "cards-link-button");
      edit.onclick = () => openTaskEdit(task, card, context, load);
      titleRow.append(edit);
      card.append(titleRow, taskMeta(task));
      appendTaskActions(card, task, context.storage, live, load, context.onTaskChanged);
      list.append(card);
    }
  }

  async function load(): Promise<void> {
    if (disposed) return;
    root.setAttribute("aria-busy", "true");
    try {
      tasks = await context.storage.getTasks();
      if (!disposed) renderList();
    } catch (error) {
      setStatus(
        live,
        error instanceof Error ? error.message : "任务加载失败。",
        "error",
      );
    } finally {
      root.removeAttribute("aria-busy");
    }
  }

  searchInput.oninput = () => {
    search = searchInput.value;
    renderList();
  };
  filter.onchange = () => {
    statusFilter = filter.value as typeof statusFilter;
    renderList();
  };
  manual.onclick = () => {
    manualSection.querySelector(".cards-task-editor")?.remove();
    const candidateId = `manual:tasks:${crypto.randomUUID()}`;
    const manualMail: MailView = {
      mailKey: "manual:tasks",
      subject: "手动任务",
      sender: "用户补录",
      sentAt: new Date(context.now?.() ?? Date.now()).toISOString(),
      timeZone: "Asia/Shanghai",
      paragraphs: [],
      analysisClassification: "needs_review",
    };
    const draft: TaskDraft = {
      candidateId,
      title: "",
      owner: "我",
      ownership: "self",
      due: { precision: "none" },
      reminderAt: null,
      confirmReminderAfterDue: false,
      source: "manual",
    };
    const editor = createTaskEditor({
      draft,
      now: context.now?.() ?? Date.now(),
      timeZone: manualMail.timeZone,
      save: async (value, now) => {
        const action: Action = {
          actionId: "manual-entry",
          action: { value: value.title, evidence: null, check: "unverified" },
          owner: { value: value.owner, evidence: null, check: "unverified" },
          dueRaw: { value: null, evidence: null, check: "missing" },
        };
        const candidate = candidateForDraft(value, manualMail, action.actionId);
        if (context.ensureCandidate) await context.ensureCandidate(candidate, manualMail);
        else await ensureManualCandidate(candidate, manualMail, context.storage);
        return confirmTask(value, context.storage, now);
      },
      onSaved: async (task) => {
        editor.replaceWith(
          element("p", {
            className: "cards-status cards-status-success",
            text: `任务已保存：${task.title}`,
          }),
        );
        context.onTaskConfirmed?.(task);
        context.onTaskChanged?.(task);
        await load();
      },
      onCancel: () => editor.remove(),
    });
    manualSection.append(editor);
  };

  const ready = load();
  return {
    ready,
    refresh: load,
    dispose() {
      disposed = true;
      root.replaceChildren();
    },
  };
}
