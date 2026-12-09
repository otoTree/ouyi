import { describe, expect, test } from "bun:test";
import {
  cents,
  sumMoney,
  currency,
  pendingAmount,
} from "../../src/features/shared/money";
import {
  todayShanghai,
  followUpLimit,
} from "../../src/features/shared/catalog";
import {
  contractSchema,
  preferencesSchema,
} from "../../src/features/shared/validation";
import {
  filterCompanies,
  exportCsv,
  csvCell,
  emptyFilters,
} from "../../src/features/shared/export";
import type { Company } from "../../src/features/shared/types";
import { hashPassword, verifyPassword } from "../../src/server/password";
describe("财务、导出与时间边界", () => {
  test("超过 JavaScript 安全整数范围的分值仍精确相加", () => {
    expect(sumMoney(["99999999999999.99", "0.01"])).toBe("100000000000000.00");
    expect(currency("99999999999999.99")).toBe("¥99,999,999,999,999.99");
    expect(cents("0.01")).toBe(1n);
  });
  test("未签署或未触发成功费不计入确定应收", () => {
    const c = {
      amount: "1000.10",
      received: "200.05",
      status: "signed",
      feeType: "fixed",
    };
    expect(pendingAmount(c)).toBe("800.05");
    expect(pendingAmount({ ...c, status: "draft" })).toBe("0.00");
    expect(pendingAmount({ ...c, feeType: "success_untriggered" })).toBe(
      "0.00",
    );
  });
  test("金额最多两位小数，不接受负数、超额回款或指数表示", () => {
    const c = {
      companyId: crypto.randomUUID(),
      projectId: null,
      name: "合同",
      status: "signed",
      feeType: "fixed",
      amount: "1.00",
      received: "0.01",
      invoiced: "0",
      cost: "0",
      terms: "",
      paymentDue: null,
    };
    expect(contractSchema.safeParse(c).success).toBe(true);
    for (const amount of ["-1", "0.001", "1e8"])
      expect(contractSchema.safeParse({ ...c, amount }).success).toBe(false);
    expect(contractSchema.safeParse({ ...c, received: "1.01" }).success).toBe(
      false,
    );
  });
  test("上海日期跨 UTC 日界线，近期窗口包含今天在内的 7 天", () => {
    const now = new Date("2026-10-31T16:01:00Z");
    expect(todayShanghai(now)).toBe("2026-11-01");
    expect(followUpLimit(now)).toBe("2026-11-07");
  });
  test("CSV 阻止公式注入并正确处理引号及换行", () => {
    for (const value of ["=1+1", " +1", "\t@SUM(A1)", "-2"])
      expect(csvCell(value).startsWith("\"'")).toBe(true);
    expect(csvCell('a"b\nc')).toBe('"a""b\nc"');
  });
  test("公司星级去重，汇总导出不受界面项目筛选影响", () => {
    const companies = [
      {
        id: "a",
        name: "星级客户",
        track: "ai",
        serviceLevel: 1,
        projects: [
          { id: "p", category: "policy", status: "paused" },
          { id: "q", category: "market", status: "completed" },
        ],
      },
    ] as Company[];
    expect(
      filterCompanies(companies, { ...emptyFilters, category: "policy" })[0]
        .projects.length,
    ).toBe(1);
    const csv = exportCsv(
      companies,
      "summary",
      { ...emptyFilters, track: "commercial_space" },
      "授权范围",
    );
    expect(csv).toContain('"人工智能","1","1","2","1"');
  });
  test("个人 webhook 只允许企业微信固定 HTTPS 地址", () => {
    expect(
      preferencesSchema.safeParse({
        version: 1,
        emailNotifications: false,
        webhookUrl: "http://127.0.0.1/private",
      }).success,
    ).toBe(false);
    expect(
      preferencesSchema.safeParse({
        version: 1,
        emailNotifications: false,
        webhookUrl:
          "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test-key",
      }).success,
    ).toBe(true);
  });
  test("成员密码加盐且不接受错误密码", async () => {
    const a = await hashPassword("Member-Password-For-Test");
    const b = await hashPassword("Member-Password-For-Test");
    expect(a).not.toBe(b);
    expect(await verifyPassword("Member-Password-For-Test", a)).toBe(true);
    expect(await verifyPassword("wrong", a)).toBe(false);
  });
});
