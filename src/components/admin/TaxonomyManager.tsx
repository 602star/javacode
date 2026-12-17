"use client";

import { useState } from "react";
import { useFetchOnMount } from "@/lib/use-fetch-on-mount";
import { useAdminFeedback } from "@/components/admin/AdminFeedbackProvider";

type CategoryRow = {
  slug: string;
  label: string;
  sort: number;
  project_count: number;
};

type TagRow = {
  id: number;
  name: string;
  sort: number;
  project_count: number;
};

export default function TaxonomyManager() {
  const { toast, confirmDialog } = useAdminFeedback();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [tags, setTags] = useState<TagRow[]>([]);
  const [error, setError] = useState("");

  const [newCatSlug, setNewCatSlug] = useState("");
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newTag, setNewTag] = useState("");
  const [editingTag, setEditingTag] = useState<number | null>(null);
  const [editingTagName, setEditingTagName] = useState("");

  const { loading, refresh: load } = useFetchOnMount(
    async () => {
      const [cRes, tRes] = await Promise.all([
        fetch("/api/admin/categories"),
        fetch("/api/admin/tags"),
      ]);
      const cData = await cRes.json();
      const tData = await tRes.json();
      return { categories: cData.categories || [], tags: tData.tags || [] };
    },
    [],
    (data: { categories: CategoryRow[]; tags: TagRow[] }) => {
      setCategories(data.categories);
      setTags(data.tags);
    }
  );

  async function api(url: string, method: string, body?: object) {
    setError("");
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || "操作失败";
      setError(msg);
      toast(msg, "error");
      return false;
    }
    await load();
    return true;
  }

  async function addCategory() {
    if (!newCatSlug.trim() || !newCatLabel.trim()) {
      setError("请填写分类标识与名称");
      return;
    }
    const ok = await api("/api/admin/categories", "POST", {
      slug: newCatSlug,
      label: newCatLabel,
    });
    if (ok) {
      setNewCatSlug("");
      setNewCatLabel("");
    }
  }

  async function addTag() {
    if (!newTag.trim()) return;
    const ok = await api("/api/admin/tags", "POST", { name: newTag });
    if (ok) setNewTag("");
  }

  const inputCls =
    "rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  if (loading) {
    return <p className="text-sm text-muted">加载中...</p>;
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-ink">
        分类与标签
      </h1>
      <p className="mt-1 text-sm text-muted">
        维护项目的分类与前台筛选用的技术栈标签。
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 分类 */}
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-display text-base font-semibold text-ink">分类</h2>
          <div className="mt-3 space-y-2">
            {categories.map((c) => (
              <div
                key={c.slug}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">
                    {c.label}
                  </div>
                  <div className="font-mono text-[11px] text-muted">
                    {c.slug} · {c.project_count} 个项目
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={async () => {
                      const label = prompt("修改分类名称", c.label);
                      if (label === null) return;
                      await api(
                        `/api/admin/categories/${encodeURIComponent(c.slug)}`,
                        "PUT",
                        { label }
                      );
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    改名
                  </button>
                  <button
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: "删除分类",
                        message: `确定删除分类「${c.label}」？`,
                        danger: true,
                        confirmText: "删除",
                      });
                      if (!ok) return;
                      const deleted = await api(
                        `/api/admin/categories/${encodeURIComponent(c.slug)}`,
                        "DELETE"
                      );
                      if (deleted) toast(`已删除分类「${c.label}」`);
                    }}
                    className="text-xs text-red-500 hover:underline"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2 border-t border-line pt-4">
            <div className="text-xs font-medium text-muted">新增分类</div>
            <div className="flex gap-2">
              <input
                value={newCatSlug}
                onChange={(e) => setNewCatSlug(e.target.value)}
                placeholder="标识（英文，如 game）"
                className={`${inputCls} w-40`}
              />
              <input
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                placeholder="名称（如 游戏）"
                className={`${inputCls} flex-1`}
              />
              <button
                onClick={addCategory}
                className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
              >
                添加
              </button>
            </div>
          </div>
        </div>

        {/* 标签 */}
        <div className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="font-display text-base font-semibold text-ink">
            技术栈标签
          </h2>
          <p className="mt-1 text-xs text-muted">
            标签顺序决定前台筛选按钮顺序；仅显示有项目在用的标签。
          </p>
          <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {tags.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3 py-2"
              >
                {editingTag === t.id ? (
                  <>
                    <input
                      value={editingTagName}
                      onChange={(e) => setEditingTagName(e.target.value)}
                      className={`${inputCls} flex-1`}
                      autoFocus
                    />
                    <div className="flex shrink-0 gap-2">
                      <button
                        onClick={async () => {
                          const ok = await api(
                            `/api/admin/tags/${t.id}`,
                            "PUT",
                            { name: editingTagName }
                          );
                          if (ok) setEditingTag(null);
                        }}
                        className="text-xs text-success hover:underline"
                      >
                        保存
                      </button>
                      <button
                        onClick={() => setEditingTag(null)}
                        className="text-xs text-muted hover:underline"
                      >
                        取消
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">
                        {t.name}
                      </div>
                      <div className="text-[11px] text-muted">
                        {t.project_count} 个项目
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        onClick={() => {
                          setEditingTag(t.id);
                          setEditingTagName(t.name);
                        }}
                        className="text-xs text-primary hover:underline"
                      >
                        重命名
                      </button>
                      <button
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: "删除标签",
                            message: `确定删除标签「${t.name}」？\n\n已使用该标签的项目不会被修改（标签仍保留在项目上）。`,
                            danger: true,
                            confirmText: "删除",
                          });
                          if (!ok) return;
                          const deleted = await api(
                            `/api/admin/tags/${t.id}`,
                            "DELETE"
                          );
                          if (deleted) toast(`已删除标签「${t.name}」`);
                        }}
                        className="text-xs text-red-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 flex gap-2 border-t border-line pt-4">
            <input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              placeholder="新增标签，如 Redis"
              className={`${inputCls} flex-1`}
            />
            <button
              onClick={addTag}
              className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
            >
              添加
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
