import { ImageResponse } from "next/og";
import { getSettings } from "@/lib/settings";
import { loadCjkFont } from "@/lib/og-font";

export const runtime = "nodejs";
export const alt = "站点预览图";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// 图片内容来自后台站点设置，构建期固化会让改站点名后分享卡片仍是旧图。
export const revalidate = 3600;

// 兜底版式：不含任何文字，纯品牌渐变（无需字体）
function plainImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(135deg, #fde7d8 0%, #f6bfa0 100%)",
        }}
      />
    ),
    size
  );
}

export default async function Image() {
  const s = getSettings();
  const name = s.site_name || "青戈技术小栈";
  const tagline = s.site_tagline || "优质原创计算机实战项目资源平台";

  const font = await loadCjkFont();
  if (!font) return plainImage();

  // 先把 JSX 构建好（纯同步、不会抛渲染错误），
  // 再在 try 里只包住 ImageResponse —— 因为 JSX 是惰性渲染的，
  // 放在 try/catch 里也拦不住渲染期错误，反而会被 lint 报错。
  const node = (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px",
        background: "linear-gradient(135deg, #fde7d8 0%, #f6bfa0 100%)",
        fontFamily: "NotoSansSC",
      }}
    >
      {/* 品牌 */}
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div
          style={{
            width: 72,
            height: 72,
            borderRadius: 18,
            background: "#e05c2a",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 40,
            fontWeight: 700,
          }}
        >
          {(s.site_logo_text || "青").slice(0, 1)}
        </div>
        <div style={{ fontSize: 34, color: "#2b2320", fontWeight: 600 }}>
          {name}
        </div>
      </div>

      {/* 主文案 */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            fontSize: 62,
            lineHeight: 1.25,
            color: "#2b2320",
            fontWeight: 700,
            maxWidth: 940,
          }}
        >
          {tagline.slice(0, 28)}
        </div>
        <div style={{ marginTop: 20, fontSize: 30, color: "#8a7d74" }}>
          源码 + 文档 + 部署说明，开箱即用
        </div>
      </div>

      {/* 底部条 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 26,
          color: "#8a7d74",
        }}
      >
        <div>SpringBoot · Vue3 · 小程序 · Python</div>
        <div style={{ color: "#e05c2a", fontWeight: 600 }}>兑换码交付 · 长期更新</div>
      </div>
    </div>
  );

  try {
    return new ImageResponse(node, {
      ...size,
      fonts: [{ name: "NotoSansSC", data: font, style: "normal", weight: 400 }],
    });
  } catch {
    return plainImage();
  }
}
