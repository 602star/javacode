import { getDb } from "./db";

export type FaqItem = {
  id: number;
  question: string;
  answer: string;
  sort_order: number;
  enabled: number;
};

export const DEFAULT_FAQ_SEEDS: Array<{ question: string; answer: string }> = [
  {
    question: "如何获取项目兑换码？",
    answer:
      "点击项目详情页的「获取兑换码 / 立即购买」或页脚微信二维码联系获取兑换码；拿到兑换码后进入「兑换码兑换」页输入即可立即解锁下载。",
  },
  {
    question: "未登录就兑换了，换设备或清缓存后怎么找回？",
    answer:
      "在本机注册/登录账号时，系统会自动将当前浏览器或同邮箱的兑换凭证绑定到你的账号；如果已经换了设备，登录后进入「我的兑换 → 认领历史兑换码」输入曾用过的兑换码即可找回。",
  },
  {
    question: "下载链接过期或下载次数用尽怎么办？",
    answer:
      "出于防盗链保护，部分项目的下载链接有有效期或次数上限。如因网络中断等原因需要重新下载，可在「我的兑换」中一键提交续期申请，或联系管理员在后台为你延期/重置次数。",
  },
  {
    question: "大文件源码包支持断点续传吗？",
    answer:
      "支持。站内托管的源码包已完整支持 HTTP Range 断点续传，且 2 小时内的续传分片不会重复扣减下载次数；多文件交付时每个文件独立计次。",
  },
  {
    question: "项目是否支持本地运行指导或二次定制？",
    answer:
      "支持。大部分项目自带数据库脚本与说明文档；如需一对一环境配置、毕设论文辅助或功能二开，可通过定制服务区联系沟通。",
  },
];

function ensureDefaultFaqs() {
  const db = getDb();
  const count = (
    db.prepare("SELECT COUNT(*) AS c FROM faqs").get() as { c: number }
  ).c;
  if (count > 0) return;
  const ins = db.prepare(
    "INSERT INTO faqs (question, answer, sort_order, enabled) VALUES (?, ?, ?, 1)"
  );
  db.transaction(() => {
    DEFAULT_FAQ_SEEDS.forEach((f, idx) => {
      ins.run(f.question, f.answer, (DEFAULT_FAQ_SEEDS.length - idx) * 10);
    });
  })();
}

export function listFaqs(onlyEnabled = true): FaqItem[] {
  ensureDefaultFaqs();
  const db = getDb();
  const sql = onlyEnabled
    ? "SELECT id, question, answer, sort_order, enabled FROM faqs WHERE enabled = 1 ORDER BY sort_order DESC, id ASC"
    : "SELECT id, question, answer, sort_order, enabled FROM faqs ORDER BY sort_order DESC, id ASC";
  return db.prepare(sql).all() as FaqItem[];
}
