import { ImageResponse } from "next/og";
import { getProjectById } from "@/lib/projects";
import { loadCjkFont } from "@/lib/og-font";

export const runtime = "nodejs";
export const alt = "项目预览图";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function plainImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "linear-gradient(135deg, #e9e5f3 0%, #c9badf 100%)",
        }}
      />
    ),
    size
  );
}

export default async function Image({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = getProjectById(id);
  if (!project) return plainImage();

  const font = await loadCjkFont();
  if (!font) return plainImage();

  // JSX 先构建好，try 里只包 ImageResponse：
  // JSX 是惰性渲染的，套在 try/catch 里也拦不住渲染期错误，反而会被 lint 报错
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
      <div style={{ display: "flex", gap: 14 }}>
        {project.tags.slice(0, 4).map((t) => (
          <div
            key={t}
            style={{
              padding: "8px 20px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.75)",
              color: "#e05c2a",
              fontSize: 24,
            }}
          >
            {t}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            fontSize: 58,
            lineHeight: 1.25,
            color: "#2b2320",
            fontWeight: 700,
            maxWidth: 980,
          }}
        >
          {project.title.slice(0, 24)}
        </div>
        <div
          style={{
            marginTop: 20,
            fontSize: 28,
            color: "#8a7d74",
            maxWidth: 980,
            lineHeight: 1.5,
          }}
        >
          {project.summary.slice(0, 56)}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 26,
          color: "#8a7d74",
        }}
      >
        <div>{project.price ? `参考价 ${project.price}` : "实战项目源码"}</div>
        {project.demoUrl && <div style={{ color: "#e05c2a" }}>含在线演示</div>}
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
