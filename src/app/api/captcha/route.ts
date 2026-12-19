import { NextResponse } from "next/server";
import { createCaptchaChallenge, isCaptchaEnabled } from "@/lib/captcha";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isCaptchaEnabled()) {
    return NextResponse.json(
      { enabled: false, token: "", svgDataUrl: "" },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  const ch = createCaptchaChallenge();
  return NextResponse.json(
    {
      enabled: true,
      token: ch.token,
      svgDataUrl: ch.svgDataUrl,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
