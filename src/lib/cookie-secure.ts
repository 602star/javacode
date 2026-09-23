import type { NextRequest } from "next/server";
import { getSetting } from "./settings";

/**
 * 是否给会话 cookie 加 Secure 标记。
 *
 * 不能只看 NODE_ENV：生产模式常跑在 HTTP 的局域网地址或反向代理后面，
 * 一旦带上 Secure，浏览器会直接丢弃该 cookie ——
 * 表现为「登录接口返回成功，但页面仍是未登录状态」。
 * 因此以请求的真实协议为准，并允许后台「站点设置 → 会话 Cookie 强制 Secure」覆盖。
 */
export function isSecureRequest(req: NextRequest): boolean {
  let override = "";
  try {
    override = (getSetting("cookie_secure") || "auto").trim().toLowerCase();
  } catch {
    override = "auto";
  }

  // 生产环境下忽略「强制关闭」：否则被误设成 false 后，
  // 站点跑在 HTTPS 上也会签发不带 Secure 的会话 cookie，可被中间人降级窃取。
  if (override === "false" && process.env.NODE_ENV === "production") {
    console.warn(
      "[security] 生产环境忽略 cookie_secure=false，改为按请求协议自动判定"
    );
    override = "auto";
  }
  if (override === "true") return true;
  if (override === "false") return false;

  // 反向代理（Nginx / 云负载均衡）会通过该头透传原始协议。
  // 该头与 X-Forwarded-For 一样可被客户端伪造，因此仅在「服务端不可直连」
  // 的前提下才采信；真正的判定请配合前置代理覆写该头。
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }

  return req.nextUrl.protocol === "https:";
}
