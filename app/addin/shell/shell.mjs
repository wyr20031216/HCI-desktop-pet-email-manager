import { createAccess, prepareSelection, readMail } from "./access.mjs";
import { mountBatchPanel } from "./batch-panel.mjs";
import { createAccountManager, virtualMailKey } from "./account.mjs";
import { createMailboxState, mailIdentity } from "./mailbox-state.mjs";
import { mountMailResult, mountTasks, mountToday } from "../cards/pages.ts";
import { mountRules, mountValidation } from "../rules/pages.ts";
const $ = id => document.getElementById(id);
const views = ["今日", "邮件", "任务", "纠错与规则", "验证", "设置"];
function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
export function createStubPage(name) {
  return element("p", name + "页面待接入。");
}
export function mountApp({ views: pages = {}, mounts = {}, onNavigate } = {}) {
  const buttons = new Map();
  let mounted;
  function navigate(view, focus = true) {
    if (!buttons.has(view)) return;
    mounted?.dispose();
    mounted = undefined;
    for (const [name, button] of buttons) {
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    $("title").textContent = view;
    $("mail-page").hidden = view !== "邮件";
    $("other").hidden = view === "邮件";
    $("other").replaceChildren();
    if (mounts[view]) mounted = mounts[view]($("other"));
    else if (view !== "邮件") $("other").append(pages[view]?.() ?? createStubPage(view));
    onNavigate?.(view);
    if (focus) $("title").focus();
  }
  for (const view of views) {
    const button = element("button", view);
    button.onclick = () => navigate(view);
    buttons.set(view, button);
    $("nav").append(button);
  }
  navigate("邮件", false);
  return { navigate };
}

async function load(path, format) {
  const r = await fetch(path);
  if (!r.ok) throw new Error("无法读取虚拟邮箱数据，刷新页面可重试。");
  return r[format]();
}
async function start() {
  const [inbox, runtime] = await Promise.all([load("/inbox.json","json"), load("/runtime.json","json")]);
  const access = createAccess(runtime.endpoint);
  const recipient = runtime.mode === "bailian" ? "阿里云百炼" : "本地模拟分析服务";
  $("analysis-recipient").textContent = "接收方 · " + recipient;
  const mails = await Promise.all(inbox.mails.map(async meta => readMail(meta, await load("/mail/" + meta.fixtureId, "text"))));
  // The first paragraph matches fixture-0; the signature stays local by default.
  mails.unshift(readMail({ ...inbox.mails[0], mailId: "draft-reminder", subject: "初稿提交提醒" },
    "请组长提交初稿。\n--\n课程项目组"));
  const edits = new Map();
  mails.push(readMail({ ...inbox.mails[0], mailId: "followup-draft", subject: "初稿提交跟进" },
    "请组长提交初稿。\n> 上次讨论：先确认提交格式。"));
  const accounts = createAccountManager();
  const mailbox = createMailboxState();
  const analyses = new Map();
  let session;
  let resultPage;
  let activeView = "邮件";
  let preview;
  let uiRevision = 0;
  let readRevision = 0;
  const batchPanel = mountBatchPanel(mails, runtime.endpoint, async (mail, result, current, selection) => {
    await accounts.save(mail, result, current);
    if (!current() || mail.accountId !== session.id) return;
    analyses.set(mailIdentity(mail), { result, selection });
    if (mail === access.getCurrentMail()) {
      if (!resultPage) renderResult();
      await showSaved();
    }
  }, recipient);
  function disposeResult() {
    resultPage?.dispose();
    resultPage = undefined;
    $("result").replaceChildren();
  }
  function renderOriginal(mail, location) {
    $("original").replaceChildren(...mail.paragraphs.map(paragraph => {
      const p = element("p", paragraph.text);
      if (location?.state === "located" && location.paragraphId === paragraph.id) {
        p.replaceChildren(paragraph.text.slice(0, location.start),
          element("mark", paragraph.text.slice(location.start, location.end)), paragraph.text.slice(location.end));
      }
      return p;
    }));
  }
  function cardsContext() {
    return {
      storage: session.db,
      onNavigate(target) { navigate({ mail: "邮件", today: "今日", tasks: "任务" }[target]); },
    };
  }
  function renderResult() {
    disposeResult();
    const mail = access.getCurrentMail();
    if (!mail || activeView !== "邮件" || !preview) return;
    const entry = analyses.get(mailIdentity(mail));
    if (!entry || JSON.stringify(entry.selection.paragraphs) !== JSON.stringify(preview.paragraphs)) return;
    const sent = new Map(entry.selection.paragraphs.map(p => [p.id, p.text]));
    resultPage = mountMailResult($("result"), {
      ...cardsContext(),
      result: entry.result,
      currentUserName: $("account").selectedOptions[0].text,
      mail: {
        mailKey: virtualMailKey(mail.mailId), subject: mail.subject, sender: mail.sender,
        sentAt: mail.sentAt, timeZone: mail.timeZone, locale: mail.locale,
        analysisClassification: entry.result.classification.value,
        paragraphs: mail.paragraphs.map(({ id, text }) => ({ id, text, sentText: sent.get(id) })),
      },
      onEvidence(location) { renderOriginal(mail, location); },
    });
  }
  function matchingMails() {
    const query = $("mail-search").value.trim().toLocaleLowerCase();
    return mails.filter(mail => mail.accountId === session.id && mailbox.belongs(mail, $("folder").value) &&
      [mail.subject, mail.sender, mail.body].some(value => value.toLocaleLowerCase().includes(query)));
  }
  function renderList(matches = matchingMails()) {
    const current = access.getCurrentMail();
    $("list").replaceChildren(...matches.map(mail => {
      const button = element("button", mail.subject);
      const flags = mailbox.get(mail);
      button.type = "button";
      button.setAttribute("aria-current", String(mail === current));
      button.append(element("small", [flags.read ? "已读" : "未读", flags.starred ? "星标" : "", mail.sender].filter(Boolean).join(" · ")));
      button.onclick = () => {
        mailbox.update(mail, { read: true });
        openMail(mail);
        renderList();
        $("subject").focus();
      };
      return button;
    }));
    $("list-title").textContent = $("folder").selectedOptions[0].text;
    $("list-empty").hidden = matches.length > 0;
    $("list-empty").textContent = $("mail-search").value.trim() ? "没有匹配的邮件。" : "这个文件夹暂无邮件。";
  }
  function updateMailActions(mail) {
    const flags = mailbox.get(mail);
    $("read-toggle").textContent = flags.read ? "标为未读" : "标为已读";
    $("star-toggle").textContent = flags.starred ? "取消星标" : "加星标";
    $("star-toggle").setAttribute("aria-pressed", String(flags.starred));
    $("archive-toggle").textContent = flags.archived ? "移回收件箱" : "归档";
  }
  function showFolder() {
    const matches = matchingMails();
    if (!matches.includes(access.getCurrentMail())) openMail(matches[0]);
    renderList(matches);
  }
  async function showSaved() {
    const revision = ++readRevision;
    const mail = access.getCurrentMail();
    if (!mail || mail.accountId !== session?.id) return;
    try {
      const label = await accounts.savedLabel(session, mail.mailId);
      if (revision === readRevision) $("saved-classification").textContent = label;
    } catch {
      if (revision === readRevision) $("saved-classification").textContent = "读取本地分类失败，请重新打开邮件。";
    }
  }
  function refreshPreview() {
    uiRevision++;
    access.invalidate();
    const mail = access.getCurrentMail();
    preview = mail && prepareSelection(mail, edits);
    $("status").textContent = "";
    if (!preview) {
      $("send").disabled = true;
      disposeResult();
      return;
    }
    const paragraphs = preview.paragraphs;
    $("preview").replaceChildren(...paragraphs.map(p => element("p", p.text)));
    if (!paragraphs.length) $("preview").textContent = "请至少选中一段正文。";
    $("send").disabled = !paragraphs.length;
    renderOriginal(mail);
    renderResult();
  }
  function openMail(mail) {
    access.setMail(mail);
    $("saved-classification").textContent = "";
    ++readRevision;
    edits.clear();
    $("message").hidden = !mail;
    $("subject").textContent = mail?.subject ?? "选择一封邮件";
    $("sender").textContent = mail?.sender ?? "";
    $("edits").replaceChildren();
    if (!mail) { refreshPreview(); return; }
    void showSaved();
    updateMailActions(mail);
    for (const p of mail.paragraphs) {
      const row = element("div","");
      row.className = "edit";
      const label = element("label","");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = p.selected;
      label.append(check, " " + p.id);
      const input = document.createElement("textarea");
      input.rows = 1;
      input.value = p.text;
      input.disabled = !check.checked;
      input.setAttribute("aria-label",p.id + " 发送文本");
      function edit() {
        input.disabled = !check.checked;
        edits.set(p.id,{ selected: check.checked, text: input.value });
        refreshPreview();
      }
      check.onchange = edit;
      input.oninput = edit;
      row.append(label,input);
      $("edits").append(row);
    }
    refreshPreview();
  }
  function settings() {
    const panel = element("section", "");
    const name = $("account").selectedOptions[0].textContent;
    const id = session.id;
    const clear = element("button", "清除此账号的本机数据");
    const message = element("p", "");
    message.setAttribute("role", "status");
    clear.onclick = async () => {
      if (!window.confirm(`清除 ${name} 在本浏览器的邮件状态、分析记录、任务、规则和标签？此操作无法撤销。`)) return;
      clear.disabled = true;
      batchPanel.changeAccount(id);
      refreshPreview();
      session = accounts.bind(id);
      ++readRevision;
      $("saved-classification").textContent = "";
      try {
        await accounts.clear(id);
        mailbox.clearAccount(id);
        for (const mail of mails.filter(mail => mail.accountId === id)) analyses.delete(mailIdentity(mail));
        renderList();
        if (access.getCurrentMail()) updateMailActions(access.getCurrentMail());
        disposeResult();
        message.textContent = name + " 的本机数据已清除。";
      } catch (error) {
        message.textContent = "清除失败：" + error.message;
      } finally {
        clear.disabled = false;
      }
    };
    panel.append(element("p", "当前虚拟账号：" + name), clear, message);
    return panel;
  }
  const { navigate } = mountApp({
    views: { "设置": settings },
    mounts: {
      "今日": container => mountToday(container, cardsContext()),
      "任务": container => mountTasks(container, cardsContext()),
      "纠错与规则": container => mountRules(container, { service: session.rules }),
      "验证": container => mountValidation(container, { service: session.rules }),
    },
    onNavigate(view) {
      activeView = view;
      if (view === "邮件" && session) {
        renderResult();
        void showSaved();
      } else disposeResult();
    },
  });
  function changeAccount() {
    session = accounts.bind($("account").value);
    batchPanel.changeAccount($("account").value);
    $("folder").value = "inbox";
    $("mail-search").value = "";
    showFolder();
    navigate("邮件", false);
  }
  for (const account of inbox.accounts) $("account").add(new Option(account.name, account.accountId));
  $("account").disabled = false;
  $("account").onchange = changeAccount;
  $("folder").onchange = showFolder;
  $("mail-search").oninput = showFolder;
  $("read-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { read: !mailbox.get(mail).read });
    updateMailActions(mail);
    renderList();
  };
  $("star-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { starred: !mailbox.get(mail).starred });
    updateMailActions(mail);
    renderList();
  };
  $("archive-toggle").onclick = () => {
    const mail = access.getCurrentMail();
    mailbox.update(mail, { archived: !mailbox.get(mail).archived });
    showFolder();
    $("list").querySelector("button")?.focus();
  };
  $("send").onclick = async () => {
    const version = uiRevision;
    const mail = access.getCurrentMail();
    const selection = preview;
    $("send").disabled = true;
    $("status").textContent = "正在分析所选段落…";
    analyses.delete(mailIdentity(mail));
    disposeResult();
    try {
      const result = await access.analyzeSelection(selection);
      if (!result || version !== uiRevision) return;
      $("status").textContent = "分析完成，正在保存…";
      await accounts.save(mail, result, () => version === uiRevision);
      if (version !== uiRevision) return;
      analyses.set(mailIdentity(mail), { result, selection });
      renderResult();
      $("status").textContent = "分析完成，已保存到当前账号。";
      await showSaved();
    } catch (error) {
      if (version === uiRevision) $("status").textContent = error.message;
    } finally {
      if (version === uiRevision) $("send").disabled = false;
    }
  };
  changeAccount();
}
start().catch(error => { $("subject").textContent = error.message; });
