import Link from "next/link";
import { getSettings } from "@/lib/settings";

// 二维码弹层组件（hover 显示）
function QrHover({
  label,
  placeholder,
  image,
  hint,
}: {
  label: string;
  placeholder: string;
  image?: string;
  hint: string;
}) {
  return (
    <div className="group relative">
      <span className="cursor-pointer text-sm text-ink-soft transition-colors hover:text-primary">
        {label}
      </span>
      <div className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-3 w-44 -translate-x-1/2 translate-y-1 rounded-xl border border-line bg-surface p-3 text-center opacity-0 shadow-lg transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={label}
            className="aspect-square w-full rounded-lg object-cover"
          />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center rounded-lg bg-bg font-display text-2xl text-muted">
            {placeholder}
          </div>
        )}
        <p className="mt-2 text-xs text-ink-soft">{hint}</p>
      </div>
    </div>
  );
}

export default function Footer() {
  const s = getSettings();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="flex flex-col items-center justify-between gap-8 md:flex-row md:items-start">
          {/* 品牌 */}
          <div className="text-center md:text-left">
            <div className="flex items-center justify-center gap-2.5 md:justify-start">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-lg font-bold text-white">
                {s.site_logo_text || "青"}
              </span>
              <span className="font-display text-lg font-semibold text-ink">
                {s.site_name}
              </span>
            </div>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
              {s.footer_desc}
            </p>
          </div>

          {/* 链接 */}
          <div className="flex flex-col items-center gap-3 md:items-start">
            <span className="text-sm font-semibold text-ink">快速导航</span>
            <Link href="/#projects" className="text-sm text-muted hover:text-primary">
              精选项目
            </Link>
            <Link href="/redeem" className="text-sm text-muted hover:text-primary">
              兑换码兑换
            </Link>
            <Link href="/account" className="text-sm text-muted hover:text-primary">
              我的兑换
            </Link>
          </div>

          {/* 关注 */}
          <div className="flex flex-col items-center gap-3 md:items-start">
            <span className="text-sm font-semibold text-ink">关注我</span>
            <div className="flex flex-col items-center gap-3 md:items-start">
              <QrHover
                label="微信"
                placeholder="微"
                image={s.wechat_qr}
                hint={s.contact_text}
              />
              <QrHover
                label="粉丝群"
                placeholder="群"
                image={s.group_qr}
                hint={s.contact_text}
              />
              {s.bilibili_url && (
                <a
                  href={s.bilibili_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-muted hover:text-primary"
                >
                  B 站主页
                </a>
              )}
            </div>
          </div>
        </div>

        {/* 底部备案 */}
        <div className="mt-10 flex flex-col items-center gap-2 border-t border-line pt-6 text-xs text-muted sm:flex-row sm:justify-between">
          <span>
            © {year} {s.site_name}
            {s.footer_copyright ? ` · ${s.footer_copyright}` : ""}
          </span>
          <div className="flex items-center gap-4">
            {s.icp_number && (
              <a
                href={s.icp_link || "https://beian.miit.gov.cn/"}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-primary"
              >
                {s.icp_number}
              </a>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
