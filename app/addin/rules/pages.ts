import { classificationLabels, evaluateChanges, makeRow, storedDecision } from './engine.ts';
import { PreviewExpiredError } from './service.ts';
import type { RuleService } from './service.ts';
import type { Classification, Decision, PageHandle, Preview, PreviewRow, Reference, RuleSnapshot } from './types.ts';

export interface RulesPageContext { service: RuleService; initialMailKey?: string; onChange?: () => void }
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  return element;
}
function option(value: string, label: string) { const item = node('option', label); item.value = value; return item; }
function classificationSelect(label: string) {
  const select = node('select'); select.setAttribute('aria-label', label);
  for (const [value, text] of Object.entries(classificationLabels)) select.append(option(value, text));
  return select;
}
function button(text: string, action: () => void) {
  const result = node('button', text); result.type = 'button'; result.addEventListener('click', action); return result;
}
function field(text: string, control: HTMLElement) { const label = node('label', text); label.append(control); return label; }
function sourceText(decision: Decision, state?: RuleSnapshot): string {
  if (decision.source === 'manual') return '人工判断';
  if (decision.source === 'analysis') return 'AI / 初始分类';
  const rule = state?.rules.find(rule => rule.ruleId === decision.sourceRuleId);
  return rule ? `${rule.scope === 'project' ? '项目' : '发件人'}规则 #${rule.enabledOrder}` : '候选规则';
}
function decisionText(decision: Decision, state?: RuleSnapshot) {
  return `${classificationLabels[decision.classification]}（${sourceText(decision, state)}）`;
}
function renderRows(rows: readonly PreviewRow[], state?: RuleSnapshot) {
  const list = node('div'); list.className = 'mailpet-diff';
  if (!rows.length) list.append(node('p', '本次没有历史邮件样本；启用后仅对之后处理的匹配邮件生效。'));
  for (const row of rows) {
    const article = node('article'); article.className = 'mailpet-row';
    article.append(node('h4', row.subject), node('p', row.reason),
      node('p', `之前：${decisionText(row.before, state)}`), node('p', `之后：${decisionText(row.after, state)}`),
      node('p', row.skipReason ? '已跳过，不修改' : row.classificationChanged ? '分类变化' : row.sourceChanged ? '分类相同，来源变化' : '分类与来源保持不变'));
    list.append(article);
  }
  return list;
}
function references(state: RuleSnapshot): Reference[] {
  return state.reviews.flatMap(review => review.reference ? [{ mailKey: review.mailKey, ...review.reference }] : []);
}
function renderEvaluation(rows: readonly PreviewRow[], refs: readonly Reference[]) {
  const result = evaluateChanges(rows, refs), section = node('div'); section.className = 'mailpet-evaluation';
  section.append(node('p', `邮件 ${result.total} 封，分类变化 ${result.changed} 封。`));
  if (!result.evaluated) {
    section.append(node('p', '没有版本一致的独立人工参照，仅报告分类变化。'));
  } else {
    section.append(node('p', `有效人工参照 ${result.evaluated}/${result.total}；改善 ${result.improved}，变差 ${result.worsened}，持平 ${result.stableCorrect + result.stableIncorrect}。`),
      node('p', `持平且正确 ${result.stableCorrect}，持平且仍错误 ${result.stableIncorrect}。`),
      node('p', `正确数：之前 ${result.beforeCorrect}/${result.evaluated} → 之后 ${result.afterCorrect}/${result.evaluated}。`));
  }
  section.append(node('p', `缺少参照 ${result.missing} 封，参照过期 ${result.stale} 封；这两类不计入正确性评价。`));
  return section;
}

function pageFrame(container: HTMLElement, title: string) {
  const root = node('section'); root.className = 'mailpet-page';
  const heading = node('h2', title);
  const status = node('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const error = node('div'); error.setAttribute('role', 'alert'); error.tabIndex = -1; error.hidden = true;
  root.append(heading, status, error); container.replaceChildren(root);
  let disposed = false, busy = false;
  function showError(value: unknown) {
    if (disposed) return;
    error.textContent = value instanceof Error ? value.message : '操作失败，请重试。';
    error.hidden = false; error.focus();
  }
  async function run(operation: () => Promise<void>, success?: string) {
    if (busy || disposed) return;
    busy = true; error.hidden = true; root.setAttribute('aria-busy', 'true');
    const controls = Array.from(root.querySelectorAll<HTMLButtonElement | HTMLSelectElement | HTMLInputElement>('button,select,input'));
    const disabled = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    try { await operation(); if (!disposed && success) status.textContent = success; }
    catch (value) { showError(value); }
    finally {
      busy = false;
      if (!disposed) {
        root.removeAttribute('aria-busy'); controls.forEach((control, index) => { control.disabled = disabled[index]; });
        root.dispatchEvent(new Event('operationend'));
      }
    }
  }
  return { root, status, error, run, showError, alive: () => !disposed,
    dispose() { disposed = true; root.remove(); } };
}

export function mountRules(container: HTMLElement, context: RulesPageContext): PageHandle {
  const { service } = context, frame = pageFrame(container, '纠错与规则');
  const { root, run } = frame;
  let state: RuleSnapshot | undefined, preview: Preview | undefined, refreshGeneration = 0;
  let samples = new Set<string>(), initialized = false;
  root.append(node('p', '默认只纠正本封。推广到同一发件人或项目之前，请先查看影响与未命中对照。已有待办保持不变。'));
  const correction = node('section'); correction.append(node('h3', '纠正单封邮件'));
  const mailSelect = node('select'); mailSelect.setAttribute('aria-label', '待纠正邮件');
  const correctionClass = classificationSelect('单封目标分类');
  const correct = button('仅纠正本封', () => void run(async () => {
    await service.correctMail(mailSelect.value, correctionClass.value as Classification);
    clearPreview(); await refresh(); context.onChange?.();
  }, '单封分类已保存。'));
  correction.append(field('邮件', mailSelect), field('分类', correctionClass), correct); root.append(correction);

  const promotion = node('section'); promotion.append(node('h3', '预览规则推广'));
  const scope = node('select'); scope.setAttribute('aria-label', '规则范围');
  scope.append(option('sender', '同一发件人'), option('project', '同一项目'));
  const sender = node('input'); sender.type = 'email'; sender.placeholder = 'name@example.com'; sender.setAttribute('aria-label', '发件人邮箱');
  const tags = node('select'); tags.setAttribute('aria-label', '项目标签');
  const senderField = field('发件人邮箱', sender), tagField = field('项目标签', tags); tagField.hidden = true;
  const target = classificationSelect('规则目标分类'); target.value = 'info_only';
  const sampleField = node('fieldset'); sampleField.append(node('legend', '本次确认的历史邮件样本'));
  const sampleList = node('div'); sampleField.append(sampleList);
  function clearPreview() {
    preview = undefined; service.invalidatePreviews(); previewRegion.replaceChildren(); syncConfirm();
  }
  function updateScope() { useSender.hidden = senderField.hidden = scope.value !== 'sender'; tagField.hidden = scope.value !== 'project'; }
  for (const control of [scope, sender, tags, target]) {
    control.addEventListener('input', () => { updateScope(); clearPreview(); });
    control.addEventListener('change', () => { updateScope(); clearPreview(); });
  }
  const useSender = button('使用所选邮件的发件人', () => {
    const chosen = state?.mails.find(mail => mail.mailKey === mailSelect.value);
    if (chosen) { sender.value = chosen.sender; clearPreview(); }
  });
  const generate = button('预览影响', () => void run(async () => {
    preview = await service.previewRule({ scope: scope.value as 'sender' | 'project',
      match: scope.value === 'sender' ? sender.value : tags.value, classification: target.value as Classification }, [...samples]);
    renderPreview();
  }, '预览已生成，请核对影响后确认。'));
  promotion.append(field('推广范围', scope), senderField, useSender, tagField, field('目标分类', target), sampleField, generate); root.append(promotion);

  const tagSection = node('section'); tagSection.append(node('h3', '项目标签'));
  const tagName = node('input'); tagName.setAttribute('aria-label', '新标签名称');
  tagSection.append(field('新标签名称', tagName), button('建立标签', () => void run(async () => {
    const tag = await service.addTag(tagName.value); tagName.value = ''; clearPreview(); await refresh(); tags.value = tag.tagId;
  }, '标签已建立。')),
  node('p', '项目规则按邮件已有标签匹配。新建标签不会自动给邮件添加标签；邮件标签由接入页面管理。'));
  root.append(tagSection);

  const previewRegion = node('section'); previewRegion.setAttribute('aria-label', '规则影响预览');
  const confirm = button('确认并启用规则', () => void run(async () => {
    if (!preview) return;
    try {
      if (preview.kind === 'undo') await service.undoRule(preview); else await service.applyRule(preview);
      clearPreview(); await refresh(); context.onChange?.();
      frame.status.textContent = '保存成功，已有待办保持不变。';
    } catch (error) {
      if (error instanceof PreviewExpiredError) { preview = error.replacement; renderPreview(); }
      throw error;
    }
  }));
  function syncConfirm() {
    confirm.disabled = !preview;
    confirm.textContent = preview?.kind === 'undo' ? '确认撤销此版本' : '确认并启用规则';
  }
  function renderPreview() {
    previewRegion.replaceChildren(); syncConfirm();
    if (!preview) return;
    const heading = node('h3', preview.kind === 'undo' ? '撤销影响清单' : '规则影响预览'); heading.tabIndex = -1;
    previewRegion.append(heading, node('p', preview.kind === 'undo' ? '跳过项将保持原样。撤销不会修改已有待办。' :
      preview.allMatched ? '所选样本全部命中，没有未命中对照。' : preview.controlMailKey ? '已包含未命中对照。' : '本次样本为空，没有未命中对照。'),
      renderRows(preview.rows, state), renderEvaluation(preview.rows, state ? references(state) : []));
    heading.focus();
  }
  root.append(previewRegion, confirm); syncConfirm(); root.addEventListener('operationend', syncConfirm);
  const rulesRegion = node('section'); rulesRegion.append(node('h3', '已保存规则'));
  root.append(rulesRegion);
  root.append(button('刷新邮件与规则', () => void run(async () => { clearPreview(); await refresh(); }, '列表已刷新。')));
  root.append(button('导出当前输入', () => {
    const data = { mailKey: mailSelect.value, correction: correctionClass.value, scope: scope.value,
      match: scope.value === 'sender' ? sender.value : tags.value, classification: target.value, samples: [...samples], tagName: tagName.value };
    const output = node('textarea'); output.setAttribute('aria-label', '可复制的当前输入'); output.readOnly = true;
    output.value = JSON.stringify(data, null, 2); previewRegion.append(output); output.focus(); output.select();
  }));
  async function refresh() {
    const token = ++refreshGeneration;
    const [next, projectTags] = await Promise.all([service.snapshot(), service.getTags()]);
    if (!frame.alive() || token !== refreshGeneration) return;
    state = next;
    const currentMail = mailSelect.value || context.initialMailKey, currentTag = tags.value;
    mailSelect.replaceChildren(...next.mails.map(mail => option(mail.mailKey, `${mail.subject} · ${decisionText(storedDecision(mail), next)}`)));
    if (next.mails.some(mail => mail.mailKey === currentMail)) mailSelect.value = currentMail;
    correct.disabled = useSender.disabled = next.mails.length === 0;
    if (!initialized) sender.value = next.mails.find(mail => mail.mailKey === mailSelect.value)?.sender ?? '';
    tags.replaceChildren(option('', '请选择项目标签'), ...projectTags.map(tag => option(tag.tagId, tag.name)));
    if (projectTags.some(tag => tag.tagId === currentTag)) tags.value = currentTag;
    if (!initialized) { samples = new Set(next.mails.map(mail => mail.mailKey)); initialized = true; }
    samples = new Set([...samples].filter(id => next.mails.some(mail => mail.mailKey === id)));
    sampleList.replaceChildren();
    for (const mail of next.mails) {
      const check = node('input'); check.type = 'checkbox'; check.checked = samples.has(mail.mailKey);
      check.addEventListener('change', () => { if (check.checked) samples.add(mail.mailKey); else samples.delete(mail.mailKey); clearPreview(); });
      sampleList.append(field(mail.subject, check));
    }
    rulesRegion.replaceChildren(node('h3', '已保存规则'));
    if (!next.rules.length) rulesRegion.append(node('p', '尚未建立规则。'));
    for (const rule of [...next.rules].sort((a, b) => b.enabledOrder - a.enabledOrder)) {
      const article = node('article'); article.className = 'mailpet-row';
      const status = { enabled: '已启用', paused: '已暂停', revoked: '已撤销' }[rule.status];
      article.append(node('h4', `${rule.scope === 'sender' ? '发件人' : '项目'}规则 #${rule.enabledOrder} · ${status}`),
        node('p', `${rule.scope === 'project' ? projectTags.find(tag => tag.tagId === rule.match)?.name ?? rule.match : rule.match} → ${classificationLabels[rule.classification]}`));
      if (rule.status === 'enabled') article.append(button(`暂停规则 #${rule.enabledOrder}`, () => void run(async () => {
        await service.pauseRule(rule.ruleId); clearPreview(); await refresh(); context.onChange?.();
      }, '规则已暂停，历史邮件判断保留。')));
      if (rule.status !== 'revoked') article.append(button(`预览撤销规则 #${rule.enabledOrder}`, () => void run(async () => {
        clearPreview(); preview = await service.previewUndo(rule.ruleId); renderPreview();
      })));
      rulesRegion.append(article);
    }
  }
  const ready = refresh().catch(frame.showError);
  return { ready, refresh, dispose() { refreshGeneration++; service.invalidatePreviews(); frame.dispose(); } };
}

export function mountValidation(container: HTMLElement, context: RulesPageContext): PageHandle {
  const { service } = context, frame = pageFrame(container, '规则效果验证');
  const { root, run } = frame;
  root.append(node('p', '独立人工参照须由你另行判断。单封纠错不会自动成为参照；参照只适用于标注时的邮件版本。'));
  const mailSelect = node('select'); mailSelect.setAttribute('aria-label', '参照邮件');
  const target = classificationSelect('人工参照分类');
  const independent = node('input'); independent.type = 'checkbox';
  const current = node('section'), history = node('section');
  let state: RuleSnapshot | undefined, refreshGeneration = 0;
  const save = button('保存独立人工参照', () => void run(async () => {
    if (!independent.checked) throw new Error('请先确认这是独立人工判断。');
    const mail = state?.mails.find(mail => mail.mailKey === mailSelect.value);
    if (!mail) throw new Error('请选择邮件。');
    await service.saveReference({ mailKey: mail.mailKey, classification: target.value as Classification, mailRevision: mail.revision });
    independent.checked = false; await refresh(); context.onChange?.();
  }, '独立人工参照已保存。'));
  root.append(field('邮件', mailSelect), field('人工参照', target), field('我已独立判断，不以规则目标或模型输出代替答案', independent), save, current, history);
  root.append(button('刷新验证结果', () => void run(refresh, '验证结果已刷新。')));
  async function refresh() {
    const token = ++refreshGeneration, next = await service.snapshot();
    if (!frame.alive() || token !== refreshGeneration) return;
    state = next; const previous = mailSelect.value;
    mailSelect.replaceChildren(...next.mails.map(mail => option(mail.mailKey, mail.subject)));
    if (next.mails.some(mail => mail.mailKey === previous)) mailSelect.value = previous;
    const refs = references(next);
    current.replaceChildren(node('h3', '当前邮件与参照'));
    current.append(renderEvaluation(next.mails.map(mail => makeRow(mail, storedDecision(mail), false, '当前分类')), refs));
    for (const mail of next.mails) {
      const ref = refs.find(ref => ref.mailKey === mail.mailKey);
      current.append(node('p', `${mail.subject}：${decisionText(storedDecision(mail), next)}；${!ref ? '未标注独立参照' :
        ref.mailRevision !== mail.revision ? '参照已过期，请重新核对' : `人工参照为${classificationLabels[ref.classification]}`}。`));
    }
    history.replaceChildren(node('h3', '历史分类变化'));
    const mailMap = new Map(next.mails.map(mail => [mail.mailKey, mail]));
    let count = 0;
    for (const change of [...next.changes].reverse()) {
      const rows = (change.after.mails ?? []).flatMap(after => {
        const before = change.before.mails.find(mail => mail.mailKey === after.mailKey);
        return before ? [makeRow(before, after, true, mailMap.has(after.mailKey) ? '已保存的历史影响' : '历史邮件已移除')] : [];
      });
      if (!rows.length) continue;
      count++;
      const details = node('details'); details.append(node('summary', `变更记录 #${change.revision} · ${rows.length} 封`),
        renderEvaluation(rows, refs), renderRows(rows, next)); history.append(details);
    }
    if (!count) history.append(node('p', '尚无已提交的分类影响。先在纠错与规则页预览并提交规则。'));
  }
  const ready = refresh().catch(frame.showError);
  return { ready, refresh, dispose() { refreshGeneration++; frame.dispose(); } };
}
