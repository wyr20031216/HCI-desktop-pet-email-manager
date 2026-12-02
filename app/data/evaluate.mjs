import { readFile, readdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function toParagraphs(text) {
  return text.replace(/\r\n/g, "\n").trim().split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, index) => ({ id: `P${index + 1}`, text: line }));
}

function actionKey(item) {
  const values = [item.action, item.owner, item.dueRaw].map(({ value }) =>
    value === null ? null : value.normalize("NFC").trim().replace(/\s+/gu, " "));
  return JSON.stringify(values);
}

function validLocation(field, paragraphs) {
  if (field.check !== "located" || !field.evidence?.quote) return false;
  const { paragraphId, quote, start, end } = field.evidence;
  const text = paragraphs.get(paragraphId);
  if (text === undefined) return false;
  const first = text.indexOf(quote);
  return first >= 0 && first === start && end === first + quote.length &&
    text.indexOf(quote, first + 1) === -1;
}

export function evaluateResponse(gold, result, paragraphs) {
  const unmatchedGold = gold.actions.map((item) => ({ key: actionKey(item), action: item }));
  const unmatchedOutput = [];
  let matched = 0;
  for (const action of result.actions) {
    const index = unmatchedGold.findIndex(({ key }) => key === actionKey(action));
    if (index === -1) unmatchedOutput.push(action.actionId);
    else {
      unmatchedGold.splice(index, 1);
      matched += 1;
    }
  }
  const populatedFields = [
    ...result.summary.map(({ text }) => text),
    result.classification.reason,
    ...result.actions.flatMap(({ action, owner, dueRaw }) => [action, owner, dueRaw]),
  ].filter(({ value }) => value !== null);
  const byId = new Map(paragraphs.map(({ id, text }) => [id, text]));
  return {
    matched,
    expected: gold.actions.length,
    extracted: result.actions.length,
    located: populatedFields.filter((field) => validLocation(field, byId)).length,
    populated: populatedFields.length,
    unmatchedGold: unmatchedGold.map(({ action }) => action.actionId),
    unmatchedOutput,
  };
}

function ratio(numerator, denominator) {
  return denominator ? `${numerator}/${denominator}` : `${numerator}/0（不适用）`;
}

async function run(predictionDirectory, referenceDirectory) {
  const entries = await readdir(referenceDirectory, { withFileTypes: true });
  const ids = entries.filter((entry) => entry.isDirectory()).map(({ name }) => name).sort();
  if (!ids.length) throw new Error("标准答案目录没有样本");
  const total = { matched: 0, expected: 0, extracted: 0, located: 0, populated: 0 };
  const rows = [];
  for (const id of ids) {
    const ref = join(referenceDirectory, id);
    const [source, gold, result] = await Promise.all([
      readFile(join(ref, "原文.txt"), "utf8"),
      readFile(join(ref, "gold.json"), "utf8").then(JSON.parse),
      readFile(join(predictionDirectory, id + ".json"), "utf8").then(JSON.parse),
    ]);
    const score = evaluateResponse(gold, result, toParagraphs(source));
    for (const key of Object.keys(total)) total[key] += score[key];
    rows.push({
      样本: id,
      精确率: ratio(score.matched, score.extracted),
      召回率: ratio(score.matched, score.expected),
      唯一定位率: ratio(score.located, score.populated),
      待人工复核_标准: score.unmatchedGold.join(", "),
      待人工复核_输出: score.unmatchedOutput.join(", "),
    });
  }
  rows.push({
    样本: "合计",
    精确率: ratio(total.matched, total.extracted),
    召回率: ratio(total.matched, total.expected),
    唯一定位率: ratio(total.located, total.populated),
  });
  console.table(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [predictions, references = fileURLToPath(new URL("./fixtures/", import.meta.url))] = process.argv.slice(2);
  if (predictions) {
    try {
      await run(predictions, references);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  } else {
    console.error(`用法: node ${basename(process.argv[1])} <模型输出目录> [标准答案目录]`);
    process.exitCode = 1;
  }
}
