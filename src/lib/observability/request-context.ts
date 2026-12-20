type Context = {
  region: string;
  ip: string;
  errorCode?: string;
  message?: string;
  action?: "register" | "redeem" | "download" | "redirect" | "partial";
  projects?: string[];
};
const g = globalThis as typeof globalThis & { __accessContext?: Map<string, Context> };
export const contexts = (g.__accessContext ??= new Map<string, Context>());
export function noteAccess(id: string | null, fields: Partial<Context>) {
  const context = id && contexts.get(id);
  if (context) Object.assign(context, fields);
}
