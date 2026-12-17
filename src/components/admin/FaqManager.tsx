"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type FaqRow = {
  id: number;
  question: string;
  answer: string;
  sort_order: number;
  enabled: number;
};

export default function FaqManager() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [faqs, setFaqs] = useState<FaqRow[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [sortOrder, setSortOrder] = useState(0);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingEnabled, setEditingEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const res = await fetch("/api/admin/faqs");
      return await res.json();
    },
    [],
    (data: { faqs?: FaqRow[] }) => setFaqs(data.faqs || [])
  );

  function startEdit(f: FaqRow) {
    setEditingId(f.id);
    setQuestion(f.question);
    setAnswer(f.answer);
    setSortOrder(f.sort_order);
    setEditingEnabled(f.enabled === 1);
  }

  function resetForm() {
    setEditingId(null);
    setQuestion("");
    setAnswer("");
    setSortOrder(0);
    setEditingEnabled(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim() || !answer.trim()) return;
    setSaving(true);
    try {
      const url = editingId ? `/api/admin/faqs/${editingId}` : "/api/admin/faqs";
      const res = await fetch(url, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          answer: answer.trim(),
          sortOrder,
          enabled: editingId ? editingEnabled : true,
        }),
      });
      if (res.ok) {
        toast(editingId ? "FAQ 已更新" : "FAQ 已添加");
        resetForm();
        load();
      } else {
        const d = await res.json().catch(() => ({}));
        toast(d.error || "保存失败", "error");
      }
    } catch {
      toast("网络错误，请重试", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(f: FaqRow) {
    try {
      const res = await fetch(`/api/admin/faqs/${f.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: f.question,
          answer: f.answer,
          sortOrder: f.sort_order,
          enabled: f.enabled !== 1,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast(d.error || "状态切换失败", "error");
        return;
      }
      toast(f.enabled === 1 ? "已隐藏该 FAQ" : "已显示该 FAQ");
      load();
    } catch {
      toast("网络错误，请重试", "error");
    }
  }

  async function remove(f: FaqRow) {
    const ok = await confirmDialog({
      title: "删除 FAQ",
      message: `确定删除常见问题「${f.question}」？`,
      danger: true,
      confirmText: "确认删除",
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/faqs/${f.id}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast(d.error || "删除失败", "error");
        return;
      }
      toast("已删除 FAQ");
      if (editingId === f.id) resetForm();
      load();
    } catch {
      toast("网络错误，请重试", "error");
    }
  }

  return (
    <div className="mt-10 rounded-2xl border border-line bg-surface p-6">
      <h2 className="font-display text-lg font-semibold text-ink">
        ❓ 常见问题（FAQ）管理
      </h2>
      <p className="mt-1 text-xs text-muted">
        维护首页与兑换页底部展示的常见问题，按排序权重降序展示。
      </p>

      <form onSubmit={save} className="mt-4 space-y-3 rounded-xl border border-line bg-bg p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="问题标题，如：如何配置 MySQL 8 环境？"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none sm:col-span-3"
          />
          <input
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
            placeholder="排序权重（大靠前）"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
          />
        </div>
        <textarea
          required
          rows={2}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="详细解答..."
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
        />
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {saving ? "保存中..." : editingId ? "更新 FAQ" : "+ 添加 FAQ"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink-soft hover:bg-surface"
            >
              取消编辑
            </button>
          )}
        </div>
      </form>

      <div className="mt-4 divide-y divide-line rounded-xl border border-line">
        {loading ? (
          <div className="p-4 text-center text-xs text-muted">加载中...</div>
        ) : faqs.length === 0 ? (
          <div className="p-4 text-center text-xs text-muted">暂无 FAQ</div>
        ) : (
          faqs.map((f) => (
            <div key={f.id} className="flex items-start justify-between gap-4 p-3.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-ink">{f.question}</span>
                  <span className="rounded bg-bg px-1.5 py-0.5 text-[10px] text-muted">
                    权重 {f.sort_order}
                  </span>
                  {f.enabled !== 1 && (
                    <span className="rounded bg-line px-1.5 py-0.5 text-[10px] text-muted">
                      已隐藏
                    </span>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-line text-ink-soft">{f.answer}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(f)}
                  className="text-primary hover:underline"
                >
                  编辑
                </button>
                <button
                  type="button"
                  onClick={() => toggleEnabled(f)}
                  className="text-ink-soft hover:text-primary hover:underline"
                >
                  {f.enabled === 1 ? "隐藏" : "显示"}
                </button>
                <button
                  type="button"
                  onClick={() => remove(f)}
                  className="text-red-500 hover:underline"
                >
                  删除
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
