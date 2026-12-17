"use client";

import { useState } from "react";

const DEFAULT_FAQS = [
  {
    q: "如何获取项目兑换码？",
    a: "点击页面上的「立即咨询」或页脚微信二维码联系获取兑换码；拿到兑换码后进入「兑换码兑换」页输入即可立即解锁下载。",
  },
  {
    q: "未登录就兑换了，换设备或清缓存后怎么找回？",
    a: "在本机注册/登录账号时，系统会自动将当前浏览器里的兑换凭证绑定到你的账号；如果已经换了设备，登录后进入「我的兑换 → 认领历史兑换码」输入曾用过的兑换码即可找回。",
  },
  {
    q: "下载链接过期或下载次数用尽怎么办？",
    a: "出于防盗链保护，部分项目的下载链接有有效期或次数上限。如因网络中断等原因需要重新下载，可在「我的兑换」个人中心或项目详情页直接在线自助提交续期/重置次数申请，也可联系管理员协助处理。",
  },
  {
    q: "大文件源码包支持断点续传吗？",
    a: "支持。站内托管的源码包已完整支持 HTTP Range 断点续传，且 2 小时内的续传分片不会重复扣减下载次数。",
  },
  {
    q: "项目是否支持本地运行指导或二次定制？",
    a: "支持。大部分项目自带数据库脚本与说明文档；如需一对一环境配置、毕设论文辅助或功能二开，可通过定制服务区联系沟通。",
  },
];

export default function FaqSection({
  title = "常见问题",
  compact = false,
  items,
}: {
  title?: string;
  compact?: boolean;
  items?: Array<{ q: string; a: string }>;
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const list = items && items.length > 0 ? items : DEFAULT_FAQS;

  return (
    <section
      id="faq"
      className={
        compact
          ? "mt-12"
          : "mx-auto max-w-6xl px-4 pb-16 pt-4 sm:px-6"
      }
    >
      <div className="mb-6">
        <h2
          className={
            compact
              ? "font-display text-2xl font-semibold text-ink"
              : "font-display text-3xl font-semibold text-ink"
          }
        >
          {title}
        </h2>
        <p className="mt-1.5 text-sm text-muted">
          关于兑换、下载与售后的高频问题解答
        </p>
      </div>

      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {list.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div key={item.q}>
              <button
                type="button"
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-ink transition-colors hover:bg-bg/60 sm:text-base"
              >
                <span>{item.q}</span>
                <span className="shrink-0 text-muted">{isOpen ? "−" : "+"}</span>
              </button>
              {isOpen && (
                <div className="px-5 pb-4 text-sm leading-relaxed text-ink-soft">
                  {item.a}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
