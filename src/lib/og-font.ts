/**
 * OG 图用的中文字体加载。
 *
 * satori（next/og）自带的默认字体不含中文字形，必须显式提供 CJK 字体。
 * 注意：
 *  - satori 支持 ttf / otf / woff，不支持 woff2，因此这里用 OTF；
 *  - 该文件约 8~11MB，超过 Next 数据缓存 2MB 上限，
 *    因此不使用 fetch 的 next.revalidate，改为进程内缓存，避免每次请求重复下载。
 */

const FONT_URL =
  "https://cdn.jsdelivr.net/gh/googlefonts/noto-cjk@main/Sans/SubsetOTF/SC/NotoSansSC-Regular.otf";

let cached: Promise<ArrayBuffer | null> | null = null;

async function download(): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(FONT_URL);
    if (!res.ok) {
      console.warn(`[og] 字体下载失败：HTTP ${res.status}`);
      return null;
    }
    return await res.arrayBuffer();
  } catch (err) {
    console.warn("[og] 字体下载异常，将回退到无文字版式：", err);
    return null;
  }
}

// 首次调用触发下载，之后复用同一个 Promise（失败也缓存，避免风暴式重试）
export function loadCjkFont(): Promise<ArrayBuffer | null> {
  if (!cached) cached = download();
  return cached;
}
