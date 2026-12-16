/**
 * 后台列表通用的日期范围过滤工具。
 * 前端统一传 `from=YYYY-MM-DD` 与 `to=YYYY-MM-DD`，
 * 服务端转换为闭区间 `[from 00:00:00, to 23:59:59]` 适配 SQLite localtime 字符串。
 */
export function appendDateRange(
  where: string,
  args: Array<string | number>,
  column: string,
  sp: URLSearchParams
): string {
  let next = where;
  const from = (sp.get("from") ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    next += ` AND ${column} >= ?`;
    args.push(`${from} 00:00:00`);
  }
  const to = (sp.get("to") ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    next += ` AND ${column} <= ?`;
    args.push(`${to} 23:59:59`);
  }
  return next;
}
