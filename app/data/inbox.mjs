const $ = (id) => document.getElementById(id);
const folders = { inbox: "收件箱", unread: "未读", starred: "星标", archive: "归档" };
const classifications = { action_required: "需行动", info_only: "仅供知悉", needs_review: "待核对" };
const senders = {
  course: { name: "课程组", initials: "课", color: "avatar-0" },
  exams: { name: "考试办公室", initials: "考", color: "avatar-2" },
  team: { name: "项目组", initials: "项", color: "avatar-1" },
};
const localKey = "mailpet-virtual-inbox-v1";
const dateFormats = new Map();
const mockUrl = "http://127.0.0.1:8787/api/v1/mail-analysis";
const navigatorButtons = [...document.querySelectorAll("[data-folder]")];

let inbox;
let selectedAccount;
let selectedId;
let folder = "inbox";
let query = "";
let mobileReading = false;
let analysisRequest;
let analysisResults = new Map();
let preferences = loadPreferences();

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function loadPreferences() {
  try {
    return new Map(JSON.parse(localStorage.getItem(localKey) ?? "[]"));
  } catch {
    return new Map();
  }
}

function updatePreferences(mail, changes) {
  preferences.set(key(mail), { ...flags(mail), ...changes });
  try { localStorage.setItem(localKey, JSON.stringify([...preferences])); } catch { /* The session state remains usable. */ }
}

function key(mail) {
  return JSON.stringify([mail.accountId, mail.mailId]);
}

function flags(mail) {
  return preferences.get(key(mail)) ?? { read: false, starred: false, archived: false };
}

function senderInfo(mail) {
  return senders[mail.sender.split("@")[0]] ?? { name: mail.sender, initials: mail.sender[0] ?? "邮", color: "avatar-0" };
}

function formattedDate(mail, full = false) {
  const cacheKey = `${mail.timeZone}:${full}`;
  if (!dateFormats.has(cacheKey)) {
    dateFormats.set(cacheKey, new Intl.DateTimeFormat("zh-CN", {
      timeZone: mail.timeZone, ...(full ? { year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false } : {}),
      month: "numeric", day: "numeric",
    }));
  }
  return dateFormats.get(cacheKey).format(new Date(mail.sentAt));
}

async function loadInbox() {
  const response = await fetch("./demo-inbox.json");
  if (!response.ok) throw new Error("无法加载虚拟收件箱");
  const data = await response.json();
  const mails = await Promise.all(data.mails.map(async (mail) => {
    const response = await fetch(`./fixtures/${encodeURIComponent(mail.fixtureId)}/${encodeURIComponent("原文.txt")}`);
    if (!response.ok) throw new Error(`无法加载《${mail.subject}》`);
    const body = (await response.text()).replace(/\r\n/g, "\n").trim();
    const paragraphs = body.split("\n").filter((text) => text.trim())
      .map((text, index) => ({ id: `P${index + 1}`, text }));
    return { ...mail, body, paragraphs };
  }));
  return { accounts: data.accounts, mails: mails.reverse().sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)) };
}

function accountMails() {
  return inbox.mails.filter((mail) => mail.accountId === selectedAccount.accountId);
}

function belongs(mail, folderName) {
  const state = flags(mail);
  if (folderName === "archive") return state.archived;
  if (state.archived) return false;
  return folderName === "inbox" || (folderName === "starred" ? state.starred : !state.read);
}

function visibleMails() {
  return accountMails().filter((mail) => belongs(mail, folder) &&
    [mail.subject, mail.sender, senderInfo(mail).name, mail.body]
      .some((value) => value.toLocaleLowerCase().includes(query)));
}

function selectedMail() {
  return accountMails().find((mail) => mail.mailId === selectedId);
}

function selectMail(mail, open = false) {
  const nextId = mail?.mailId;
  if (selectedId !== nextId) {
    analysisRequest?.controller.abort();
    analysisRequest = undefined;
  }
  selectedId = nextId;
  mobileReading = open;
  if (mail && open) updatePreferences(mail, { read: true });
}

function chooseAccount(accountId) {
  selectedAccount = inbox.accounts.find((account) => account.accountId === accountId);
  if (!selectedAccount) return;
  selectMail(undefined);
  analysisResults = new Map();
  folder = "inbox";
  $("query").value = "";
  query = "";
  $("account-avatar").textContent = selectedAccount.name[0];
  selectMail(visibleMails()[0]);
  render();
}

function mailRow(mail) {
  const state = flags(mail);
  const sender = senderInfo(mail);
  const item = node("li");
  const button = node("button", `mail-row${state.read ? "" : " is-unread"}`);
  button.type = "button";
  button.dataset.mailId = mail.mailId;
  if (selectedId === mail.mailId) button.setAttribute("aria-current", "true");
  if (!state.read) button.setAttribute("aria-label", `未读，${mail.subject}，${sender.name}`);
  const avatar = node("span", `list-avatar ${sender.color}`, sender.initials);
  avatar.setAttribute("aria-hidden", "true");
  const content = node("span", "row-content");
  const meta = node("span", "mail-meta");
  if (!state.read) {
    const dot = node("span", "unread-dot");
    dot.setAttribute("aria-hidden", "true");
    meta.append(dot);
  }
  meta.append(node("span", "sender-label", sender.name));
  if (state.starred) {
    const star = node("span", "row-star", "★");
    star.setAttribute("aria-label", "已加星标");
    meta.append(star);
  }
  const date = node("time", "", formattedDate(mail));
  date.dateTime = mail.sentAt;
  meta.append(date);
  content.append(meta, node("span", "mail-subject", mail.subject), node("span", "mail-preview", mail.paragraphs[0]?.text ?? ""));
  button.append(avatar, content);
  item.append(button);
  return item;
}

function renderList() {
  const visible = visibleMails();
  const mails = accountMails();
  for (const button of navigatorButtons) {
    const name = button.dataset.folder;
    if (folder === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
    button.querySelector(".folder-count").textContent = mails.filter((mail) => belongs(mail, name)).length;
  }
  $("folder-title").textContent = folders[folder];
  $("folder-meta").textContent = `${selectedAccount.name} 的邮箱 · ${mails.filter((mail) => belongs(mail, "unread")).length} 封未读`;
  $("list-count").textContent = `${visible.length} 封`;
  $("mail-list").replaceChildren(...visible.map(mailRow));
  $("list-empty").hidden = visible.length > 0;
  $("list-empty").textContent = query ? "没有匹配的邮件。" : `${folders[folder]}暂无邮件。`;
}

function renderReader() {
  const mail = selectedMail();
  $("message").hidden = !mail;
  $("reader-empty").hidden = Boolean(mail);
  $("mail-layout").classList.toggle("is-reading", Boolean(mail && mobileReading));
  if (!mail) return;
  const state = flags(mail);
  const sender = senderInfo(mail);
  $("read-toggle").textContent = state.read ? "标为未读" : "标为已读";
  $("star-toggle").textContent = state.starred ? "取消星标" : "加星标";
  $("star-toggle").setAttribute("aria-pressed", String(state.starred));
  $("archive-toggle").textContent = state.archived ? "移回收件箱" : "归档";
  $("subject").textContent = mail.subject;
  $("sender-avatar").className = `sender-avatar ${sender.color}`;
  $("sender-avatar").textContent = sender.initials;
  $("sender").textContent = `${sender.name} <${mail.sender}>`;
  $("recipient").textContent = selectedAccount.name;
  $("date").dateTime = mail.sentAt;
  $("date").textContent = formattedDate(mail, true);
  renderBody(mail);
  renderAnalysis(mail);
}

function renderBody(mail, evidence) {
  const paragraphs = mail.paragraphs.map(({ id, text }) => {
    const p = node("p", "", text);
    if (id === evidence?.paragraphId) {
      p.replaceChildren(text.slice(0, evidence.start), node("mark", "", evidence.quote), text.slice(evidence.end));
    }
    return p;
  });
  $("body").replaceChildren(...paragraphs);
}

function render() {
  renderList();
  renderReader();
}

function addEvidence(container, evidence, mail) {
  const text = mail.paragraphs.find(({ id }) => id === evidence?.paragraphId)?.text;
  if (!evidence?.quote || text?.indexOf(evidence.quote) !== evidence.start ||
      text?.slice(evidence.start, evidence.end) !== evidence.quote ||
      text?.indexOf(evidence.quote, evidence.start + 1) !== -1) return;
  const button = node("button", "evidence-button", `原文：${evidence.quote}`);
  button.type = "button";
  button.addEventListener("click", () => {
    renderBody(mail, evidence);
    $("body").querySelector("mark")?.scrollIntoView({ block: "nearest" });
  });
  container.append(button);
}

function renderAnalysis(mail, announcement = "") {
  const state = analysisResults.get(key(mail));
  const pending = analysisRequest?.key === key(mail);
  $("analyze").disabled = pending;
  $("analyze").textContent = pending ? "分析中…" : state?.result ? "重新分析" : "分析邮件";
  $("analysis-status").hidden = !(pending || state?.error || announcement);
  $("analysis-status").textContent = pending ? "正在分析这封邮件…" : state?.error ?? announcement;
  $("analysis-status").classList.toggle("is-error", Boolean(state?.error));
  const output = $("analysis-result");
  output.hidden = !state?.result;
  output.replaceChildren();
  if (!state?.result) return;
  const result = state.result;
  output.className = "analysis-result";
  output.append(node("p", "", `分类：${classifications[result.classification.value]}`));
  for (const summary of result.summary) {
    if (!summary.text.value) continue;
    output.append(node("p", "", summary.text.value));
    if (summary.text.check === "located") addEvidence(output, summary.text.evidence, mail);
  }
  if (result.actions.length === 0) output.append(node("p", "", "未提取到待办事项。"));
  else {
    const tasks = node("ul");
    for (const item of result.actions) {
      const task = node("li", "", [item.action.value, item.owner.value, item.dueRaw.value].filter(Boolean).join(" · "));
      if (item.action.check === "located") addEvidence(task, item.action.evidence, mail);
      tasks.append(task);
    }
    output.append(tasks);
  }
}

async function hash(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function analyzeMail() {
  const mail = selectedMail();
  if (!mail || analysisRequest) return;
  const id = key(mail);
  const controller = new AbortController();
  analysisRequest = { key: id, controller };
  analysisResults.delete(id);
  renderAnalysis(mail);
  try {
    const [bodyVersion, selectionHash] = await Promise.all([
      hash(mail.body),
      hash(JSON.stringify(mail.paragraphs.map(({ id, text }) => [id, text]))),
    ]);
    const requestId = crypto.randomUUID();
    const response = await fetch(mockUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        requestId, bodyVersion, selectionHash, paragraphs: mail.paragraphs,
        locale: mail.locale, timeZone: mail.timeZone, sentAt: mail.sentAt,
      }),
    });
    if (!response.ok) {
      const { code } = await response.json();
      throw new Error(`分析请求失败（${code ?? response.status}）。请稍后重试。`);
    }
    const result = await response.json();
    if (result.requestId !== requestId || result.bodyVersion !== bodyVersion || result.selectionHash !== selectionHash) {
      throw new Error("返回结果与当前邮件不匹配。请重新分析。");
    }
    if (!controller.signal.aborted) analysisResults.set(id, { result });
  } catch (error) {
    if (!controller.signal.aborted) {
      const message = error instanceof TypeError
        ? "无法连接 Mock 分析服务。请先在 app/service 运行 node mock.mjs，然后重试。"
        : error instanceof SyntaxError ? "分析服务返回的内容无法读取。请重试。" : error.message;
      analysisResults.set(id, { error: message });
    }
  } finally {
    if (analysisRequest?.controller === controller) {
      analysisRequest = undefined;
      renderAnalysis(mail, analysisResults.get(id)?.result ? "分析完成。" : "");
    }
  }
}

function connectControls() {
  $("account").addEventListener("change", (event) => chooseAccount(event.target.value));
  $("query").addEventListener("input", (event) => {
    query = event.target.value.trim().toLocaleLowerCase();
    mobileReading = false;
    const visible = visibleMails();
    if (!visible.some((mail) => mail.mailId === selectedId)) selectMail(visible[0]);
    render();
  });
  for (const button of navigatorButtons) {
    button.addEventListener("click", () => {
      folder = button.dataset.folder;
      selectMail(visibleMails()[0]);
      render();
    });
  }
  $("mail-list").addEventListener("click", (event) => {
    const id = event.target.closest("[data-mail-id]")?.dataset.mailId;
    const mail = accountMails().find((entry) => entry.mailId === id);
    if (!mail) return;
    selectMail(mail, true);
    render();
    $("subject").focus();
  });
  $("back").addEventListener("click", () => {
    mobileReading = false;
    renderReader();
    [...$("mail-list").querySelectorAll("button")].find((button) => button.dataset.mailId === selectedId)?.focus();
  });
  $("read-toggle").addEventListener("click", () => {
    const mail = selectedMail();
    updatePreferences(mail, { read: !flags(mail).read });
    render();
  });
  $("star-toggle").addEventListener("click", () => {
    const mail = selectedMail();
    updatePreferences(mail, { starred: !flags(mail).starred });
    render();
  });
  $("archive-toggle").addEventListener("click", () => {
    const mail = selectedMail();
    updatePreferences(mail, { archived: !flags(mail).archived });
    if (!belongs(mail, folder)) selectMail(visibleMails()[0]);
    render();
    $("mail-list").querySelector("button")?.focus();
  });
  $("analyze").addEventListener("click", analyzeMail);
}

try {
  inbox = await loadInbox();
  $("account").replaceChildren(...inbox.accounts.map((account) => {
    const option = node("option", "", account.name);
    option.value = account.accountId;
    return option;
  }));
  $("account").disabled = false;
  $("query").disabled = false;
  connectControls();
  chooseAccount(inbox.accounts[0].accountId);
} catch (error) {
  $("folder-meta").textContent = "邮箱加载失败";
  $("list-empty").textContent = location.protocol === "file:"
    ? "请通过本地开发服务打开邮箱，命令见 app/data/README.md。"
    : `${error.message}。刷新页面可重试。`;
}
