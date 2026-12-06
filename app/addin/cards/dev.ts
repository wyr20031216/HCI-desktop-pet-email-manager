import type {
  AnalysisResponse,
  Candidate,
  EvidenceParagraph,
  MailView,
  PageHandle,
} from "./contracts.ts";
import { MemoryTaskStorage } from "./memory-storage.ts";
import { mountMailResult, mountTasks, mountToday } from "./pages.ts";

const endpointResponse = await fetch("/runtime.json");
if (!endpointResponse.ok) throw new Error("无法读取 mock 服务地址。");
const { endpoint } = (await endpointResponse.json()) as { endpoint: string };

const storage = new MemoryTaskStorage();

function requiredElement<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`开发页缺少节点：${selector}`);
  return node;
}

const content = requiredElement<HTMLElement>("#content");
const devStatus = requiredElement<HTMLElement>("#dev-status");
const taskCount = requiredElement<HTMLElement>("#task-count");
const navButtons = {
  mail: requiredElement<HTMLButtonElement>("#nav-mail"),
  today: requiredElement<HTMLButtonElement>("#nav-today"),
  tasks: requiredElement<HTMLButtonElement>("#nav-tasks"),
};

let mounted: PageHandle | null = null;
let lastResult: AnalysisResponse | null = null;
let lastMail: MailView | null = null;

function setStatus(message: string, error = false): void {
  devStatus.textContent = message;
  devStatus.className = error ? "dev-error" : "";
}

function setNav(view: "mail" | "today" | "tasks"): void {
  for (const [name, button] of Object.entries(navButtons)) {
    if (name === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function disposeCurrent(): void {
  mounted?.dispose();
  mounted = null;
}

async function updateTaskCount(): Promise<void> {
  taskCount.textContent = String((await storage.getTasks()).length);
}

const commonContext = {
  storage,
  now: () => Date.now(),
  onNavigate(target: "mail" | "today" | "tasks") {
    void showPage(target);
  },
  labels: {
    taskSource: (task: { candidateId: string }) =>
      task.candidateId.startsWith("manual:") ? "人工补录" : "邮件分析",
  },
  onTaskConfirmed() {
    void updateTaskCount();
  },
  onTaskChanged() {
    void updateTaskCount();
  },
  ensureCandidate: async (candidate: Candidate, mail: MailView) => {
    await storage.saveAnalysis(
      {
        mailKey: mail.mailKey,
        sender: mail.sender,
        subject: mail.subject,
        projectTags: mail.projectTags ?? [],
        analysisClassification: mail.analysisClassification ?? "needs_review",
      },
      [candidate],
    );
  },
};

async function showPage(view: "mail" | "today" | "tasks"): Promise<void> {
  disposeCurrent();
  setNav(view);
  content.replaceChildren();
  if (view === "mail") {
    if (!lastResult || !lastMail) {
      content.append(
        Object.assign(document.createElement("h2"), { textContent: "选择一封开发样本" }),
        Object.assign(document.createElement("p"), {
          className: "dev-note",
          textContent: "点击页面上方按钮，开发页会向真实 mock 服务发送分析请求。",
        }),
      );
      return;
    }
    mounted = mountMailResult(content, {
      ...commonContext,
      result: lastResult,
      mail: lastMail,
      currentUserName: "Alice",
    });
  } else if (view === "today") {
    mounted = mountToday(content, commonContext);
  } else {
    mounted = mountTasks(content, commonContext);
  }
  await mounted.ready;
  await updateTaskCount();
}

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

function readMail(source: string, metadata: Omit<MailView, "paragraphs">): MailView {
  const body = source.replace(/\r\n?/g, "\n");
  const paragraphs: Array<EvidenceParagraph & { selected: boolean }> = [];
  let quotedTail = false;
  for (const match of body.matchAll(/[^\n]+/g)) {
    const text = match[0];
    if (!text.trim()) continue;
    if (/^\s*(?:--\s*$|旧通知[：:]|[-—]+\s*(?:原始邮件|Original Message))/i.test(text)) {
      quotedTail = true;
    }
    paragraphs.push({
      id: `P${paragraphs.length + 1}`,
      text,
      sentText: text,
      selected: !quotedTail && !/^\s*>/.test(text),
    });
  }
  return { ...metadata, paragraphs };
}

async function analyze(
  sample: "fixture-0" | "demo-multiple",
  subject: string,
  sentAt: string,
  fault?: string,
): Promise<void> {
  setStatus("正在读取样本并调用 mock 分析服务…");
  const response = await fetch(`/fixture/${sample}`);
  if (!response.ok) throw new Error("无法读取 fixture。");
  const source = await response.text();
  const mailKey = `virtual:dev-${sample}`;
  const mail = readMail(source, {
    mailKey,
    subject,
    sender: "course-team@example.test",
    sentAt,
    timeZone: "Asia/Shanghai",
    locale: "zh-CN",
    projectTags: [],
    analysisClassification: "action_required",
  });
  const selected = mail.paragraphs
    .filter((paragraph): paragraph is EvidenceParagraph & { selected: boolean } =>
      "selected" in paragraph && paragraph.selected === true,
    )
    .map((paragraph) => ({ id: paragraph.id, text: paragraph.sentText ?? paragraph.text }));
  if (!selected.length) throw new Error("样本没有可发送段落。");
  const [bodyVersion, selectionHash] = await Promise.all([
    digest(source.replace(/\r\n?/g, "\n")),
    digest(JSON.stringify(selected.map((paragraph) => [paragraph.id, paragraph.text]))),
  ]);
  const requestId = crypto.randomUUID();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer dev-token",
  };
  if (fault) headers["X-Fault"] = fault;
  const analyzed = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      requestId,
      bodyVersion,
      selectionHash,
      paragraphs: selected,
      locale: "zh-CN",
      timeZone: "Asia/Shanghai",
      sentAt,
    }),
  });
  if (!analyzed.ok) {
    const body = (await analyzed.json()) as { message?: string; code?: string };
    throw new Error(`分析失败（${analyzed.status}）：${body.message ?? body.code ?? "未知错误"}`);
  }
  const result = (await analyzed.json()) as AnalysisResponse;
  if (
    result.requestId !== requestId ||
    result.bodyVersion !== bodyVersion ||
    result.selectionHash !== selectionHash
  ) {
    throw new Error("mock 返回的关联字段与请求不一致。");
  }
  await storage.saveAnalysis(
    {
      mailKey,
      sender: mail.sender,
      subject: mail.subject,
      projectTags: mail.projectTags ?? [],
      analysisClassification: result.classification.value,
    },
    result.actions.map((action) => ({
      ...action,
      mailKey,
      candidateId: JSON.stringify([mailKey, bodyVersion, selectionHash, action.actionId]),
    })),
  );
  lastResult = result;
  lastMail = mail;
  await showPage("mail");
  setStatus(`已加载 ${sample}，分类：${result.classification.value}。`);
}

function handleFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : "未知错误";
  setStatus(message, true);
  content.replaceChildren(
    Object.assign(document.createElement("h2"), { textContent: "加载失败" }),
    Object.assign(document.createElement("p"), {
      className: "dev-error",
      textContent: message,
    }),
  );
}

document.querySelector<HTMLButtonElement>("#load-fixture-0")!.onclick = () => {
  void analyze(
    "fixture-0",
    "初稿提交提醒",
    "2026-12-04T09:00:00+08:00",
  ).catch(handleFailure);
};
document.querySelector<HTMLButtonElement>("#load-multiple")!.onclick = () => {
  void analyze(
    "demo-multiple",
    "小组演示准备",
    "2026-12-07T09:00:00+08:00",
  ).catch(handleFailure);
};
document.querySelector<HTMLButtonElement>("#load-bad-quote")!.onclick = () => {
  void analyze(
    "fixture-0",
    "引文待核对示例",
    "2026-12-04T09:00:00+08:00",
    "bad_quote",
  ).catch(handleFailure);
};
navButtons.mail.onclick = () => void showPage("mail");
navButtons.today.onclick = () => void showPage("today");
navButtons.tasks.onclick = () => void showPage("tasks");

void showPage("mail")
  .then(() => setStatus("已连接本地 mock，请选择一封开发样本。"))
  .catch(handleFailure);
