/**
 * JSON-LD 结构化数据。
 * 注意：必须转义 "<" ，否则内容里出现 </script> 会提前闭合标签。
 */
export default function JsonLd({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
