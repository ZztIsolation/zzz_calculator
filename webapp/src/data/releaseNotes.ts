export type ReleaseNoteLevel = "silent" | "highlight" | "major"
export type ReleaseNoteItemKind = "added" | "improved" | "fixed" | "notice"

export interface ReleaseNoteItem {
  kind: ReleaseNoteItemKind
  text: string
}

export interface ReleaseNoteEntry {
  id: string
  date: string
  title: string
  level: ReleaseNoteLevel
  summary: string
  items: readonly ReleaseNoteItem[]
}

export const GITHUB_CHANGELOG_URL = "https://github.com/ZztIsolation/zzz_calculator/blob/main/docs/changelog.md"

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    id: "2026-12-29-support-roster-and-optimizer",
    date: "2026-12-29",
    title: "新增 13 位辅助主控、属性优先优化器与扫描器 2.0.2",
    level: "highlight",
    summary: "开放妮可、丽娜、卡芙卡等 13 位主控，优化器新增「属性优先」与方案对比，扫描器升级至 2.0.2 提升翻页稳定性。",
    items: [
      {
        kind: "added",
        text: "开放妮可、苍角、露西、潘引壶、照、凯撒、知更鸟、卢西娅、千夏、耀嘉音、浮波柚叶、丽娜、卡芙卡共 13 位可选主控（可见主控增至 46 位），并新增卡芙卡队友增益。",
      },
      {
        kind: "added",
        text: "驱动盘优化器支持切换「伤害优先 / 属性优先」多级优先级，动态门槛随技能、影画与潜能自动变化，并新增「方案对比」窗口与目标达标标记。",
      },
      {
        kind: "improved",
        text: "调整辅助默认实战输出轴并放宽辅助 4/5/6 号位默认主词条限制；统一主控与队友共享增益联动。",
      },
      {
        kind: "improved",
        text: "扫描器升级至 2.0.2（含 2.0.1 高速扫盘优化），结合选中框与网格位置复核翻行，减少高分/高缩放下的误停与漏盘（Helper 维持 1.4.0）。",
      },
      {
        kind: "notice",
        text: "优化结果缓存已升级，旧优化榜单需重新运行一次优化；已保存的驱动盘、套装预设和自定义循环均完整保留。",
      },
    ],
  },
  {
    id: "2026-12-21-optimizer-conditions-and-recovery",
    date: "2026-12-21",
    title: "优化条件单页整合与数据恢复加固",
    level: "silent",
    summary: "主词条、局外面板最低值与四件套效果整合至同一窗口，修复多项临界精度与切号恢复问题。",
    items: [
      {
        kind: "improved",
        text: "主词条限制、局外面板最低值与四件套效果集中在同一优化条件窗口，支持按需添加自定义面板门槛。",
      },
      {
        kind: "fixed",
        text: "修复刚好达标方案因精度误差被误筛、相同六张盘误显「达最优 99.9%」等边界问题，并强化切号与导入后的异常恢复。",
      },
    ],
  },
  {
    id: "2026-12-20-anby-grace-and-custom-buffs",
    date: "2026-12-20",
    title: "零号·安比与格莉丝上线、自定义 Buff 重做",
    level: "silent",
    summary: "开放零号·安比与格莉丝主控，自定义 Buff 升级为分类属性网格并补齐 9 项面板属性。",
    items: [
      {
        kind: "added",
        text: "开放零号·安比、格莉丝主控（含 3.4 潜能觉醒与展柜导入）；卢西娅、耀嘉音、蕾米埃尔与知更鸟的队友技能现随影画自动取档。",
      },
      {
        kind: "improved",
        text: "自定义 Buff 升级为常驻分类属性网格，补齐固定防御/生命、穿透值、异常精通/掌控、冲击力等 9 项常规属性，支持覆盖率与数值原地微调。",
      },
    ],
  },
  {
    id: "2026-12-19-orphie-xixifu-and-anomaly-release",
    date: "2026-12-19",
    title: "奥菲丝&「鬼火」与希希芙上线、3.4 异放机制同步",
    level: "silent",
    summary: "开放奥菲丝&「鬼火」与希希芙主控，同步 3.4 正式服固定倍率异放并加固自定义面板防丢保存。",
    items: [
      {
        kind: "added",
        text: "开放奥菲丝&「鬼火」、希希芙主控及专武关联；补全薇薇安完整技能库、潜能觉醒与六影异放方案。",
      },
      {
        kind: "fixed",
        text: "同步 3.4 正式服南宫羽、薇薇安、爱芮、柏妮思的固定倍率异放，校准核心基础回能算法，并加固自定义面板防丢保存。",
      },
    ],
  },
  {
    id: "2026-12-18-custom-panel-and-six-agents",
    date: "2026-12-18",
    title: "自定义面板模式上线、6 位强攻/命破主控开放",
    level: "silent",
    summary: "支持切换自定义面板直接看词条收益，开放席德、朱鸢、浅羽悠真及三位 S 级命破主控。",
    items: [
      {
        kind: "added",
        text: "设置页支持切换「自定义面板」工作台模式，可直接手填属性查看副词条收益曲线并对比主词条。",
      },
      {
        kind: "added",
        text: "正式开放席德、朱鸢、浅羽悠真，以及星徽·比利、伊德海莉、般岳共 6 位主控角色。",
      },
      {
        kind: "fixed",
        text: "修正伊德海莉分段增伤范围，以及般岳明王共享叠层与二影核心联动。",
      },
    ],
  },
  {
    id: "2026-12-08-account-snapshot-and-v3-4",
    date: "2026-12-02 ～ 12-08",
    title: "单账号快照导入、3.4 挽昼正式服与新驱动盘",
    level: "silent",
    summary: "新增单账号 JSON 快照导入导出、3.4 危局与新驱动盘套装，优化词条边际收益展示。",
    items: [
      {
        kind: "added",
        text: "展柜页支持「单账号数据文件（JSON）」导入导出（含练度、潜能与穿戴配装）；新增 3.4 危局第一期场地/Boss、新驱动盘「星之碑」「赤翼夜曲」及橘福福潜能觉醒。",
      },
      {
        kind: "improved",
        text: "同步挽昼 3.4 正式服数据与展柜映射；驱动盘词条分析新增「当前最后一条 / 新增一条」收益切换，并修正「荆棘玫瑰」名称。",
      },
    ],
  },
]
