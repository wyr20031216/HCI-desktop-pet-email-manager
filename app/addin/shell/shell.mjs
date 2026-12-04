import { createAccess, prepareSelection, readMail } from "./access.mjs";
import { mountBatchPanel } from "./batch-panel.mjs";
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
export function mountApp({ views: pages = {} } = {}) {
  const buttons = new Map();
  function navigate(view, focus = true) {
    if (!buttons.has(view)) return;
    for (const [name, button] of buttons) {
      if (name === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    $("title").textContent = view;
    $("mail-page").hidden = view !== "邮件";
    $("other").hidden = view === "邮件";
    $("other").replaceChildren();
    if (view !== "邮件") $("other").append(pages[view]?.() ?? createStubPage(view));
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
  const mails = await Promise.all(inbox.mails.map(async meta => readMail(meta, await load("/mail/" + meta.fixtureId, "text"))));
  // The first paragraph matches fixture-0; the signature stays local by default.
  mails.unshift(readMail({ ...inbox.mails[0], mailId: "draft-reminder", subject: "初稿提交提醒" },
    "请组长提交初稿。\n--\n课程项目组"));
  const edits = new Map();
  mails.push(readMail({ ...inbox.mails[0], mailId: "followup-draft", subject: "初稿提交跟进" },
    "请组长提交初稿。\n> 上次讨论：先确认提交格式。"));
  const batchPanel = mountBatchPanel(mails, runtime.endpoint);
  let preview;
  let uiRevision = 0;
  function refreshPreview() {
    uiRevision++;
    access.invalidate();
    preview = prepareSelection(access.getCurrentMail(), edits);
    const paragraphs = preview.paragraphs;
    $("preview").replaceChildren(...paragraphs.map(p => element("p", p.text)));
    if (!paragraphs.length) $("preview").textContent = "请至少选中一段正文。";
    $("send").disabled = !paragraphs.length;
    $("status").textContent = "";
    $("result").replaceChildren();
  }
  function openMail(mail) {
    access.setMail(mail);
    edits.clear();
    $("subject").textContent = mail.subject;
    $("sender").textContent = mail.sender;
    $("original").replaceChildren(...mail.paragraphs.map(p => element("p",p.text)));
    $("edits").replaceChildren();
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
    for (const b of $("list").children) b.setAttribute("aria-current",String(b.dataset.id === mail.mailId));
    refreshPreview();
  }
  const { navigate } = mountApp({ views: { "设置": () => element("p","当前虚拟账号：" + $("account").selectedOptions[0].textContent + "。可在页面顶部切换账号。") } });
  function changeAccount() {
    batchPanel.changeAccount($("account").value);
    navigate("邮件", false);
    const accountMails = mails.filter(m => m.accountId === $("account").value);
    $("list").replaceChildren();
    for (const mail of accountMails) {
      const button = element("button", mail.subject);
      button.dataset.id = mail.mailId;
      button.onclick = () => openMail(mail);
      $("list").append(button);
    }
    openMail(accountMails[0]);
  }
  for (const account of inbox.accounts) $("account").add(new Option(account.name, account.accountId));
  $("account").disabled = false;
  $("account").onchange = changeAccount;
  $("send").onclick = async () => {
    const version = uiRevision;
    $("send").disabled = true;
    $("status").textContent = "正在分析所选段落…";
    $("result").replaceChildren();
    try {
      const result = await access.analyzeSelection(preview);
      if (!result || version !== uiRevision) return;
      $("status").textContent = "分析完成";
      $("result").replaceChildren(...result.summary.map(item => element("p",item.text.value ?? "")));
    } catch (error) {
      if (version === uiRevision) $("status").textContent = error.message;
    } finally {
      if (version === uiRevision) $("send").disabled = false;
    }
  };
  changeAccount();
}
start().catch(error => { $("subject").textContent = error.message; });
