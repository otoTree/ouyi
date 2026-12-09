import { describe, expect, test } from "bun:test";
import {
  catalogView,
  defaultDictionaries,
} from "../../src/features/shared/catalog";
import {
  emptyFilters,
  exportCsv,
  filterCompanies,
} from "../../src/features/shared/export";
import { projectSchema } from "../../src/features/shared/validation";
import type { Company } from "../../src/features/shared/types";

describe("项目简介与政策子类别", () => {
  const companies = [
    {
      name: "示例客户",
      track: "ai",
      serviceLevel: 1,
      projects: [
        {
          id: "a",
          name: "创新项目",
          category: "policy",
          policySubcategoryId: "innovation",
          description: "简介\n第二行",
          status: "in_progress",
        },
        {
          id: "b",
          name: "人才项目",
          category: "policy",
          policySubcategoryId: "leading_talent",
          status: "paused",
        },
        {
          id: "c",
          name: "历史项目",
          category: "policy",
          policySubcategoryId: null,
          status: "completed",
        },
        {
          id: "d",
          name: "市场项目",
          category: "market",
          policySubcategoryId: null,
          status: "in_progress",
        },
      ],
    },
  ] as Company[];

  test("主类别包括全部子类别和未细分历史，子类别独立筛选并与状态取交集", () => {
    expect(
      filterCompanies(companies, {
        ...emptyFilters,
        category: "policy",
      })[0].projects.map((p) => p.id),
    ).toEqual(["a", "b", "c"]);
    expect(
      filterCompanies(companies, {
        ...emptyFilters,
        policySubcategoryId: "innovation",
      })[0].projects.map((p) => p.id),
    ).toEqual(["a"]);
    expect(
      filterCompanies(companies, {
        ...emptyFilters,
        policySubcategoryId: "innovation",
        status: "completed",
      }),
    ).toEqual([]);
    expect(
      filterCompanies(companies, {
        ...emptyFilters,
        policySubcategoryId: "innovation",
        category: "market",
      }),
    ).toEqual([]);
  });

  test("改名或停用后仍按稳定 ID 展示历史类别，导出包含多行简介", () => {
    const dictionaries = structuredClone(defaultDictionaries);
    dictionaries.policySubcategories[0].name = "创新创业申报";
    dictionaries.policySubcategories[0].enabled = false;
    expect(
      catalogView(dictionaries).categoryLabel(companies[0].projects[0]),
    ).toBe("政策服务·创新创业申报");
    expect(
      catalogView(dictionaries).categoryLabel(companies[0].projects[2]),
    ).toBe("政策服务");
    const csv = exportCsv(
      companies,
      "projects",
      emptyFilters,
      "全部项目",
      dictionaries,
    );
    expect(csv).toContain('"项目简介"');
    expect(csv).toContain('"简介\n第二行"');
    expect(csv).toContain('"政策服务·创新创业申报"');
  });

  test("简介可以省略或清空，接受上限并拒绝超长值", () => {
    const input = {
      companyId: crypto.randomUUID(),
      name: "项目",
      category: "policy",
      status: "in_progress",
      nextFollowUp: null,
    };
    expect(projectSchema.parse(input).description).toBeUndefined();
    expect(
      projectSchema.parse({ ...input, description: "  " }).description,
    ).toBe("");
    expect(
      projectSchema.safeParse({ ...input, description: "文".repeat(10000) })
        .success,
    ).toBe(true);
    expect(
      projectSchema.safeParse({ ...input, description: "文".repeat(10001) })
        .success,
    ).toBe(false);
  });
});
