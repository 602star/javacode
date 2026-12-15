import fs from "node:fs/promises";
import path from "node:path";
import { COVERS_DIR } from "@/lib/covers";

// standalone 在启动时枚举 public，运行期间新增的图片也需要立即可访问。
export async function GET(_req: Request, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  const match = /^\d+-[a-f0-9]{8}\.(png|jpg|webp|gif|avif)$/.exec(name);
  if (!match) return new Response(null, { status: 404 });
  try {
    const data = await fs.readFile(/*turbopackIgnore: true*/ path.join(COVERS_DIR, name));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "image/" + (match[1] === "jpg" ? "jpeg" : match[1]),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
