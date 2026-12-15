import path from "node:path";

// 保留本地开发的上传路径，Docker 下与交付文件共用持久化卷。
export const COVERS_DIR = process.env.APP_STORAGE_DIR
  ? path.resolve(process.env.APP_STORAGE_DIR, "covers")
  : path.join(process.cwd(), "public", "covers");
