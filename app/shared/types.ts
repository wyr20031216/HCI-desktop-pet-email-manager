/**
 * MailPet v1 契约草案（D1 评审后冻结；依据 DEV-DESIGN §0，与详细设计 §3 及附录一致）
 * 冻结后本文件只读，修改需全员同意。
 */

// ---------- 枚举（英文码；界面文案由前端字典负责） ----------

/** 邮件分类 */
export type Classification =
  | "action_required" // 需行动
  | "info_only" // 仅供知悉
  | "needs_review"; // 待核对

/** 字段核验状态 */
export type CheckState =
  | "located" // 已定位（唯一命中，含 [start,end)）
  | "unverified" // 待核对（缺失引文/无命中/多次命中）
  | "missing"; // 缺失（值为空）

/** 错误码（完整枚举，见 DEV-DESIGN §0.2） */
export type ErrorCode =
  | "invalid_request" // 400
  | "payload_too_large" // 413
  | "unauthorized" // 401（取新令牌后可重试）
  | "forbidden" // 403
  | "rate_limited" // 429 + Retry-After
  | "provider_error" // 502
  | "timeout"; // 504

// ---------- 证据 ----------

/** 引文位置：段落内半开区间 [start, end)，按 UTF-16 代码单元计数 */
export interface Evidence {
  paragraphId: string; // 如 "P1"
  quote: string; // 逐字引文
  start: number;
  end: number;
}

// ---------- 字段与事项 ----------

export interface Field<T = string> {
  value: T | null; // 缺失为 null
  evidence: Evidence | null; // located 时必有
  check: CheckState;
}

export interface Action {
  actionId: string; // 一次结果内唯一，服务端分配
  action: Field; // 动作
  owner: Field; // 办理人
  dueRaw: Field; // 期限原文
}

// ---------- 请求 / 响应 ----------

export interface Paragraph {
  id: string; // "P1"、"P2"…，唯一
  text: string; // 非空，LF 换行
}

export interface AnalysisRequest {
  requestId: string; // 客户端生成 UUID
  bodyVersion: string; // 全文 UTF-8 SHA-256（服务端不校验，仅回传）
  selectionHash: string; // 选段 SHA-256（服务端重算核对）
  paragraphs: Paragraph[];
  locale: string; // 如 "zh-CN"
  timeZone: string; // 如 "Asia/Shanghai"
  sentAt: string | null; // ISO 时间，未知为 null
}

export interface SummaryItem {
  text: Field; // 一句概括
}

export interface AnalysisResponse {
  requestId: string;
  bodyVersion: string;
  selectionHash: string;
  modelVersion: string; // 实际使用的发布版本（mock 为 "mock"）
  templateVersion: string;
  summary: SummaryItem[];
  classification: { value: Classification; reason: Field };
  actions: Action[]; // 空事项为空数组
}

export interface ErrorBody {
  requestId: string;
  code: ErrorCode;
  retryable: boolean;
  retryAfterSeconds?: number; // rate_limited 必填
}

// ---------- 限额（DEV-DESIGN §0.5） ----------

export const LIMITS = {
  maxParagraphs: 30,
  maxCodePoints: 12000,
  maxActions: 20,
  maxQuoteCodePoints: 500,
  requestTimeoutMs: 20000,
} as const;

// ---------- 选段摘要序列化（selectionHash 计算规则） ----------

// 无额外空白的 UTF-8 JSON 数组，每项 [段号, 文本]，按预览顺序：
//   JSON.stringify(paragraphs.map(p => [p.id, p.text]))
// 之上取 UTF-8 字节的 SHA-256。示例（fixture-0）：
//   JSON.stringify([["P1","请组长提交初稿。"]]) === '[["P1","请组长提交初稿。"]]'
