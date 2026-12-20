"use client";

import { useRef } from "react";
import { IMAGE_EXTS, VIDEO_EXTS, MAX_PACKAGE_BYTES, GB } from "@/lib/media-constants";
import { useAdminFeedback } from "./AdminFeedbackProvider";

const prompt = `请使用有头或无头浏览器访问我提供的项目，实际操作核心业务流程，交付可直接导入的 project.zip。

截图与演示
使用测试数据，登录完成后再开始录制。等待页面加载完成，按操作顺序截取关键页面，选一张代表性截图作为封面。每个核心流程分别录制一段从操作到结果的演示视频，优先使用 MP4（H.264）或 WebM。检查画面，避免泄露账号、密码、令牌和个人信息。无法录制时说明原因并省略 videoId，不要生成占位文件。

ZIP 目录示例
projects.json
covers/1760000000001-a1b2c3d4.png
covers/1760000000002-b2c3d4e5.png
covers/1760000000003-c3d4e5f6.webm
covers/1760000000004-d4e5f6a7.mp4

打包规则
• ZIP 最大 ${MAX_PACKAGE_BYTES / GB} GiB。根目录直接放 UTF-8 编码的 projects.json 和 covers 文件夹，外面不要再套一层目录。
• 图片和视频都直接放在 covers/ 下。文件名使用毫秒时间戳、短横线、8 位随机小写十六进制字符（0-9、a-f）、点和小写扩展名。每个文件生成唯一新名称，不要复用示例名。格式不符会被忽略，服务器已有的同名文件会跳过。
• 图片支持 ${IMAGE_EXTS.join("、")}。视频支持 ${VIDEO_EXTS.join("、")}。扩展名须与实际格式一致。
• JSON 中媒体路径以 /covers/ 开头。cover 只放一张封面图片。
• gallery 为详情页相册，按展示顺序交替放入截图和对应的流程视频路径，图片和视频合计最多 20 项，超出部分会被截掉。
• videoId 是独立的主视频入口，只填一个路径字符串，不能填数组。可复用相册中的一段视频，无需重复打包。只填 videoId 不会自动加入相册。
• projects 数组中每个项目必须有非空 title，最多 200 字。根据真实功能填写 summary。保留 status 为 draft，省略该字段会默认发布。每次导入都会新建项目。

projects.json 示例
{
  "schemaVersion": 1,
  "categories": [],
  "tags": [],
  "projects": [
    {
      "title": "订单管理系统",
      "summary": "按订单状态筛选记录，查看订单明细。",
      "status": "draft",
      "cover": "/covers/1760000000001-a1b2c3d4.png",
      "gallery": [
        "/covers/1760000000001-a1b2c3d4.png",
        "/covers/1760000000003-c3d4e5f6.webm",
        "/covers/1760000000002-b2c3d4e5.png",
        "/covers/1760000000004-d4e5f6a7.mp4"
      ],
      "videoId": "/covers/1760000000003-c3d4e5f6.webm"
    }
  ]
}

交付前解压自检，确认 JSON 可解析，每个媒体路径去掉开头的 / 后都与包内文件完全匹配，图片可打开、视频可播放。只打包清单和引用的媒体，交付 ZIP 并报告截图与视频数量。`;

export default function ZipImportGuide() {
  const { toast } = useAdminFeedback();
  const details = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // 局域网 HTTP 页面可能无法使用 Clipboard API。
      const panel = details.current;
      const input = field.current;
      if (!panel || !input) return;
      const wasOpen = panel.open;
      panel.open = true;
      input.focus();
      input.select();
      try {
        if (!document.execCommand("copy")) throw new Error();
        panel.open = wasOpen;
      } catch {
        toast("提示词已选中，请按 Ctrl+C 或 ⌘C 复制", "error");
        return;
      }
    }
    toast("已复制 AI 提示词，包含 ZIP 格式和 JSON 示例");
  }

  return (
    <div className="mt-3 rounded-lg border border-line bg-bg p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink-soft">相册可混排截图和多段视频，合计最多 20 项。可另设 1 段主视频。</p>
        <button type="button" onClick={copyPrompt}
          className="rounded-md bg-primary-soft px-3 py-1.5 font-medium text-primary hover:underline">
          复制 AI 提示词
        </button>
      </div>
      <details ref={details} className="mt-1">
        <summary className="cursor-pointer text-primary">查看 ZIP 格式、JSON 示例和完整提示词</summary>
        <textarea ref={field} readOnly value={prompt} aria-label="ZIP 导入 AI 提示词"
          className="mt-2 block w-full rounded-md border border-line bg-surface p-3 font-mono leading-5 text-ink"
          rows={16} />
      </details>
    </div>
  );
}
