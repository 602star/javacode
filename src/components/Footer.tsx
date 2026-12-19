import Link from "next/link";
import Image from "next/image";
import { getSettings } from "@/lib/settings";
import FooterQr from "@/components/FooterQr";

export default function Footer() {
  const s = getSettings();
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-4 pb-20 pt-12 sm:px-6 sm:pb-16">
        <div className="flex flex-col items-center justify-between gap-8 md:flex-row md:items-start">
          {/* 品牌 */}
          <div className="text-center md:text-left">
            <div className="flex items-center justify-center gap-2.5 md:justify-start">
              <Image
                src="/logo.png"
                alt={s.site_name}
                width={36}
                height={36}
                className="h-9 w-9 rounded-lg shadow-sm"
              />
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
              <FooterQr
                label="微信"
                placeholder="微"
                image={s.wechat_qr}
                hint={s.contact_text}
              />
              <FooterQr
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
