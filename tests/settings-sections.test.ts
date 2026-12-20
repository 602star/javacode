import assert from "node:assert/strict";
import { it } from "node:test";
import { SETTING_FIELDS } from "../src/lib/site-defaults";
import { settingsSections, visibleSettings } from "../src/components/admin/settings-sections";

it("每个设置项仅属于一个可访问的标签", () => {
  const fields = settingsSections.flatMap((section) => {
    assert.ok(section.fields.length);
    assert.deepEqual(visibleSettings(section.id, ""), [section]);
    return section.fields.map((field) => field.key);
  });
  assert.deepEqual(fields.sort(), SETTING_FIELDS.map((field) => field.key).sort());
  assert.equal(new Set(fields).size, fields.length);
});

it("搜索跨标签匹配名称和字段键，保留邮件及告警入口", () => {
  const results = (query: string) => visibleSettings("brand", query).map((s) => s.id);
  assert.ok(results("  smtp  ").includes("mail"));
  assert.deepEqual(results("BARK_DEVICE_KEY"), ["monitor"]);
  assert.deepEqual(results("自动在线备份"), ["system"]);
  assert.deepEqual(results("访问汇总保留天数"), ["retention"]);
  assert.deepEqual(results("不存在的配置关键字"), []);
});
