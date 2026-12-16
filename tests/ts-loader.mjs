import { registerHooks } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (
      specifier === "next/server" ||
      specifier === "next/headers" ||
      specifier === "next/cache"
    ) {
      target = `${specifier}.js`;
    } else if (specifier.startsWith("@/")) {
      target = pathToFileURL(path.join(rootDir, "src", specifier.slice(2))).href;
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file://")
    ) {
      const base = path.dirname(fileURLToPath(context.parentURL));
      const abs = path.resolve(base, specifier);
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        for (const ext of [".ts", ".tsx", "/index.ts"]) {
          if (fs.existsSync(abs + ext)) {
            return nextResolve(pathToFileURL(abs + ext).href, context);
          }
        }
      }
    }

    if (target.startsWith("file://")) {
      const abs = fileURLToPath(target);
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (fs.existsSync(abs + ext) && fs.statSync(abs + ext).isFile()) {
          return nextResolve(pathToFileURL(abs + ext).href, context);
        }
      }
    }

    return nextResolve(target, context);
  },
});
