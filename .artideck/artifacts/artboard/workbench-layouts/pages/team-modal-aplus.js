/* 绝区零计算器 · 方案 A+ 队伍配置弹窗可交互画板
 * 验证场景：
 * 1) imported-full    : 浅色 1440 双导入 + 高影画手动模拟露出 + 同屏音擎与 7 套四件套参数 + 同步说明条
 * 2) manual-no-gear   : 深色 1440 手动配队 + 未选装备防遗漏空态 + 底栏未选直达定位
 * 3) inline-pickers   : 浅色 1440 左侧原位可视化选人网格 + 右侧原位音擎选择器联动
 * 4) anomaly-1366     : 深色 1366×768 短桌面 + 失效驱动盘方案就地告警 + 压力验高
 * 5) empty-shared     : 浅色 1366×768 空队直达选人网格 + 无队友独立配共享装备
 * 6) mobile-imported  : 深色 390×844 手机端 2x2 顶导航 + 单层滚动
 * 7) mobile-gear      : 浅色 390×844 手机端四件套配置 + 下方全宽参数
 */
(function () {
  const { getProp, esc, setAppearance, captureScrollPositions, restoreScrollPositions } = window.ModalsV31;

  const SPEC_LABEL = {
    support: "支援",
    stun: "击破",
    defense: "防护",
    anomaly: "异常",
    attack: "强攻",
  };

  const ATTR_COLOR = {
    physical: "#94a3b8",
    fire: "#f97316",
    ice: "#38bdf8",
    electric: "#eab308",
    ether: "#c084fc",
    wind: "#34d399",
  };

  const TEAMMATES = [
    {
      id: "qianxia",
      name: "千夏",
      aliases: "qianxia qx",
      spec: "support",
      attr: "physical",
      img: "media/team-aplus/ag-qianxia.webp",
      importSource: "Enka 导入",
      importedCinema: 0,
      importedWEngineId: "zzz_wiki_1826",
      importedWEngineRefine: 1,
      importedSetId: "zzz_wiki_1001",
      loadouts: [
        { id: "import", label: "导入配装（静听嘉音 4）" },
        { id: "manual-swing", label: "手存方案 · 摇摆爵士 4" },
      ],
      buffs: [
        {
          id: "qx_core",
          title: "核心被动",
          cinema: 0,
          effectText: (r) => `攻击力 +${Math.min(1050, Math.round((r.sourceVal ?? 3500) * 0.3))}`,
          cond: "处于「天使协律」状态",
          lore: "处于「天使协律」状态下的角色的攻击力提升，提升数值等同于千夏 30% 初始攻击力，最高不超过 1050 点。",
          coverage: 1,
          sourceLabel: "千夏初始攻击力",
          sourceVal: 3500,
          sourceStep: 100,
          sourceMin: 1000,
          sourceMax: 5000,
          defaultOn: true,
        },
        {
          id: "qx_extra",
          title: "额外能力",
          cinema: 0,
          effectText: () => "失衡易伤倍率加算 +30%",
          cond: "「以太帷幕·妄想重奏」内命中敌人",
          lore: "处于「以太帷幕·妄想重奏」内的角色攻击命中敌人时，目标的失衡易伤倍率提升 30%，持续 40 秒。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "qx_special",
          title: "强化特殊技",
          cinema: 0,
          effectText: () => "攻击力 +50",
          cond: "「以太帷幕·妄想重奏」生效期间",
          lore: "「以太帷幕·妄想重奏」生效期间，全队角色攻击力额外提升 50 点，持续 40 秒。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "qx_c1",
          title: "影画一",
          cinema: 1,
          effectText: (r) => `敌方减防 +${(r.stacks ?? 3) * 7}%`,
          cond: "「猫的凝视」命中敌人，最多 3 层",
          lore: "「猫的凝视」触发并命中敌人时，使目标的防御力降低 7%，持续 40 秒，最多叠加 3 层，每层效果单独结算持续时间。",
          coverage: 1,
          stacks: 3,
          maxStacks: 3,
        },
        {
          id: "qx_c2",
          title: "影画二",
          cinema: 2,
          effectText: () => "百分比攻击力 +10%",
          cond: "千夏处于任意「以太帷幕」内",
          lore: "千夏处于任意「以太帷幕」内时，使全队角色攻击力提升 10%。",
          coverage: 1,
        },
        {
          id: "qx_c4",
          title: "影画四",
          cinema: 4,
          effectText: () => "通用伤害加成 +18%",
          cond: "千夏发动终结技，持续 60 秒",
          lore: "千夏发动「终结技」时，使全队角色造成的伤害提升 18%，持续 60 秒。",
          coverage: 1,
        },
      ],
    },
    {
      id: "liuyin",
      name: "琉音",
      aliases: "liuyin ly",
      spec: "stun",
      attr: "physical",
      img: "media/team-aplus/ag-liuyin.webp",
      importSource: "抓包导入",
      importedCinema: 0,
      importedWEngineId: "zzz_wiki_1689",
      importedWEngineRefine: 1,
      importedSetId: "king_of_the_summit",
      loadouts: [
        { id: "import", label: "导入配装（山大王 4）" },
        { id: "manual-bw", label: "手存方案 · 赤翼夜曲 4" },
      ],
      buffs: [
        {
          id: "ly_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "失衡易伤倍率加算 +30%",
          cond: "敌人处于「恶意投诉」失衡期间",
          lore: "「恶意投诉」效果下敌人进入失衡状态后的失衡持续时间提升 2 秒，失衡易伤倍率提升 30%。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "ly_extra",
          title: "额外能力",
          cinema: 0,
          effectText: () => "通用伤害加成 +40%",
          cond: "全队获得「好评如潮」效果",
          lore: "发动[强化特殊技]或[终结技]时全队角色获得[好评如潮]效果，[好评如潮]状态下的角色造成的伤害提升 40%。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "ly_c1",
          title: "影画一",
          cinema: 1,
          effectText: () => "全属性抗性无视 +15%",
          cond: "「好评如潮」状态下生效",
          lore: "「好评如潮」状态下的角色无视敌人 15% 全属性伤害抗性。",
          coverage: 1,
        },
        {
          id: "ly_c2",
          title: "影画二",
          cinema: 2,
          effectText: () => "失衡易伤 +20% · 易伤 +15%",
          cond: "敌人处于「恶意投诉」状态",
          lore: "「恶意投诉」效果下敌人进入失衡状态后的失衡易伤倍率额外提升 20%，全队对其造成的伤害提升 15%。",
          coverage: 1,
        },
      ],
    },
    {
      id: "yaojiayin",
      name: "耀嘉音",
      aliases: "yaojiayin yjy astra",
      spec: "support",
      attr: "ether",
      img: "media/team-aplus/ag-yaojiayin.webp",
      importSource: "Enka 导入",
      importedCinema: 0,
      importedWEngineId: "zzz_wiki_1107",
      importedWEngineRefine: 1,
      importedSetId: "zzz_wiki_1001",
      loadouts: [{ id: "import", label: "导入配装（静听嘉音 4）" }],
      buffs: [
        {
          id: "yjy_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "攻击力 +1200",
          cond: "「咏叹华彩」状态生效",
          lore: "处于「咏叹华彩」状态下的全队角色攻击力提升，最高不超过 1200 点。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "yjy_special",
          title: "强化特殊技",
          cinema: 0,
          effectText: () => "通用增伤 +20% · 暴伤 +25%",
          cond: "快速支援入场触发",
          lore: "耀嘉音处于「咏叹华彩」期间，全队造成的伤害提升 20%，暴击伤害提升 25%。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "yjy_c1",
          title: "影画一",
          cinema: 1,
          effectText: () => "全属性抗性降低 +18%",
          cond: "命中敌人叠满 3 层",
          lore: "耀嘉音攻击命中敌人时使其全属性伤害抗性降低 6%，最多叠加 3 层。",
          coverage: 1,
        },
      ],
    },
    {
      id: "roxy",
      name: "洛克茜",
      aliases: "roxy lkx",
      spec: "stun",
      attr: "wind",
      img: "media/team-aplus/ag-roxy.webp",
      importSource: "",
      buffs: [
        {
          id: "rx_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "暴击伤害 +48%",
          cond: "触发浸染/净化，按洛克茜暴击率换算",
          lore: "队伍中角色触发[浸染]或[净化]时，按洛克茜暴击率提供全队暴击伤害提升。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "rx_extra",
          title: "额外能力",
          cinema: 0,
          effectText: () => "失衡易伤倍率加算 +30%",
          cond: "队内存在强攻/命破/锋御",
          lore: "队伍中存在强攻、命破或锋御角色时触发：攻击命中敌人使其失衡易伤倍率提升 30%。",
          coverage: 1,
          defaultOn: true,
        },
        {
          id: "rx_c1",
          title: "影画一",
          cinema: 1,
          effectText: () => "全属性抗性降低 +15%",
          cond: "强化特殊技命中，持续 50 秒",
          lore: "[强化特殊技：敬请安息]命中时，使敌方全属性伤害抗性降低 15%，持续 50 秒。",
          coverage: 1,
        },
      ],
    },
    {
      id: "youye",
      name: "浮波柚叶",
      aliases: "youye yy fbyy",
      spec: "support",
      attr: "physical",
      img: "media/team-aplus/ag-youye.webp",
      importSource: "Enka 导入",
      importedCinema: 0,
      importedWEngineId: "zzz_wiki_1463",
      importedWEngineRefine: 1,
      importedSetId: "swing_jazz",
      loadouts: [{ id: "import", label: "导入配装（摇摆爵士 4）" }],
      buffs: [
        {
          id: "yy_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "攻击力 +1200 · 异常精通 +60",
          cond: "触发甜度点满状态",
          lore: "为全队提供高额攻击力与异常精通加成。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "nangongyu",
      name: "南宫羽",
      aliases: "nangongyu ngy",
      spec: "stun",
      attr: "ether",
      img: "media/team-aplus/ag-nangongyu.webp",
      importSource: "",
      buffs: [
        {
          id: "ngy_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "失衡易伤 +35%",
          cond: "目标失衡期间生效",
          lore: "南宫羽触发核心效果使失衡目标易伤倍率显著提升。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "rina",
      name: "丽娜",
      aliases: "rina ln",
      spec: "support",
      attr: "electric",
      img: "media/team-aplus/ag-rina.webp",
      importSource: "Enka 导入",
      importedCinema: 1,
      importedWEngineId: "zzz_wiki_218",
      importedWEngineRefine: 1,
      importedSetId: "swing_jazz",
      loadouts: [{ id: "import", label: "导入配装（摇摆爵士 4）" }],
      buffs: [
        {
          id: "rn_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "穿透率 +30%",
          cond: "人偶在场期间",
          lore: "丽娜派遣人偶协同作战时，按自身穿透率向全队提供穿透率加成。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "lucy",
      name: "露西",
      aliases: "lucy lx",
      spec: "support",
      attr: "fire",
      img: "media/team-aplus/ag-lucy.webp",
      importSource: "",
      buffs: [
        {
          id: "lx_sp",
          title: "强化特殊技",
          cinema: 0,
          effectText: () => "攻击力 +600",
          cond: "「加油」状态生效",
          lore: "全队获得「加油」状态，攻击力至多提升 600 点。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "nicole",
      name: "妮可",
      aliases: "nicole nk",
      spec: "support",
      attr: "ether",
      img: "media/team-aplus/ag-nicole.webp",
      importSource: "",
      buffs: [
        {
          id: "nk_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "敌方减防 +40%",
          cond: "能量场命中目标",
          lore: "妮可强化特殊技/连携技/终结技命中敌人时使其防御力降低 40%。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "soukaku",
      name: "苍角",
      aliases: "soukaku cj",
      spec: "support",
      attr: "ice",
      img: "media/team-aplus/ag-soukaku.webp",
      importSource: "",
      buffs: [
        {
          id: "cj_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "攻击力 +1000 · 冰伤 +20%",
          cond: "展旗传递涡流",
          lore: "通过展旗将攻击力加成传递给下一名入场角色，并提升冰属性伤害。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "lucia_elowen",
      name: "卢西娅",
      aliases: "lucia lxy",
      spec: "support",
      attr: "ether",
      img: "media/team-aplus/ag-lucia_elowen.webp",
      importSource: "",
      buffs: [
        {
          id: "lxy_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "贯穿力 +900 · 增伤 +20%",
          cond: "以太帷幕生效期间",
          lore: "为全队提供贯穿力与增伤效果。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "lighter",
      name: "莱特",
      aliases: "lighter lt",
      spec: "stun",
      attr: "fire",
      img: "media/team-aplus/ag-lighter.webp",
      importSource: "",
      buffs: [
        {
          id: "lt_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "火/冰减抗 +15% · 火/冰增伤 +75%",
          cond: "士气爆发命中",
          lore: "消耗士气命中敌人降低火/冰抗性，并按冲击力为全队提供至多 75% 火/冰增伤。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "koleda",
      name: "珂蕾妲",
      aliases: "koleda kld",
      spec: "stun",
      attr: "fire",
      img: "media/team-aplus/ag-koleda.webp",
      importSource: "",
      buffs: [
        {
          id: "kld_extra",
          title: "额外能力",
          cinema: 0,
          effectText: () => "连携技增伤 +70%",
          cond: "熔炉升温命中失衡目标",
          lore: "命中失衡目标使全队连携技伤害大幅提升。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "qingyi",
      name: "青衣",
      aliases: "qingyi qy",
      spec: "stun",
      attr: "electric",
      img: "media/team-aplus/ag-qingyi.webp",
      importSource: "",
      buffs: [
        {
          id: "qy_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "失衡易伤倍率加算 +80%",
          cond: "20 层羁服叠满",
          lore: "通过终结一击叠加羁服层数，大幅提升敌人失衡易伤倍率。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "zhao",
      name: "照",
      aliases: "zhao z",
      spec: "defense",
      attr: "ice",
      img: "media/team-aplus/ag-zhao.webp",
      importSource: "",
      buffs: [
        {
          id: "zh_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "生命 +5% · 增伤 +30%",
          cond: "「以太帷幕·涌泉」生效期间",
          lore: "「以太帷幕·涌泉」生效期间全队最大生命值提升 5%，造成的伤害提升 30%。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "caesar_king",
      name: "凯撒",
      aliases: "caesar ks",
      spec: "defense",
      attr: "physical",
      img: "media/team-aplus/ag-caesar_king.webp",
      importSource: "",
      buffs: [
        {
          id: "ks_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "攻击力 +1000 · 易伤 +25%",
          cond: "荣光之盾在场",
          lore: "荣光之盾庇护前台角色并提供 1000 攻击力，招架/弹反附加 25% 易伤。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "tsukishiro_yanagi",
      name: "月城柳",
      aliases: "yanagi ycl",
      spec: "anomaly",
      attr: "electric",
      img: "media/team-aplus/ag-tsukishiro_yanagi.webp",
      importSource: "",
      buffs: [
        {
          id: "ycl_core",
          title: "核心被动",
          cinema: 0,
          effectText: () => "紊乱倍率提升 +250%",
          cond: "触发森罗万象后",
          lore: "队伍中任意角色对敌人施加紊乱效果时，紊乱伤害倍率额外提升。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
    {
      id: "burnice_white",
      name: "柏妮思",
      aliases: "burnice bns",
      spec: "anomaly",
      attr: "fire",
      img: "media/team-aplus/ag-burnice_white.webp",
      importSource: "",
      buffs: [
        {
          id: "bns_extra",
          title: "额外能力",
          cinema: 0,
          effectText: () => "灼烧持续时间延长",
          cond: "后台余烬协同",
          lore: "后台持续积蓄火属性异常并延长灼烧持续时间。",
          coverage: 1,
          defaultOn: true,
        },
      ],
    },
  ];

  const WENGINES = [
    {
      id: "zzz_wiki_1826",
      name: "思络成歌",
      spec: "support",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1826.webp",
      maxStacks: 2,
      defaultStacks: 2,
      effectText: (ref, stacks) => {
        const dmg = [12.5, 14.3, 16.1, 17.9, 20][ref - 1] * stacks;
        const atk = stacks >= 2 ? [10, 11.5, 13, 14.5, 16][ref - 1] : 0;
        return `通用增伤 +${dmg.toFixed(dmg % 1 ? 1 : 0)}%${atk ? ` · 百分比攻击力 +${atk}%` : ""}`;
      },
      lore: "装备者发动强化特殊技或终结技时为全队叠加层数，每层提升全队伤害，满 2 层额外提升全队百分比攻击力。",
    },
    {
      id: "zzz_wiki_1689",
      name: "昨夜来电",
      spec: "stun",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1689.webp",
      effectText: (ref) => `暴击伤害 +${[30, 34.5, 39, 43.5, 48][ref - 1]}%`,
      lore: "装备者触发失衡或强化特殊技后，全队角色暴击伤害提升。",
    },
    {
      id: "zzz_wiki_1107",
      name: "玲珑妆匣",
      spec: "support",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1107.webp",
      maxStacks: 2,
      defaultStacks: 2,
      effectText: (ref, stacks) => `通用增伤 +${([10, 11.5, 13, 14.5, 16][ref - 1] * stacks).toFixed(1).replace(/\.0$/, "")}%`,
      lore: "队伍中角色通过快速支援入场时，全队造成的伤害提升，最多叠加 2 层。",
    },
    {
      id: "zzz_wiki_1463",
      name: "狸法七变化",
      spec: "support",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1463.webp",
      effectText: (ref) => `异常精通 +${[60, 69, 78, 87, 96][ref - 1]}`,
      lore: "装备者触发支援技能后，全队角色异常精通提升。",
    },
    {
      id: "zzz_wiki_1611",
      name: "铸梦炉歌",
      spec: "support",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1611.webp",
      effectText: (ref) => `通用增伤 +${[25, 28.8, 32.5, 36.2, 40][ref - 1]}% · 生命 +${[15, 17.3, 19.5, 21.8, 24][ref - 1]}%`,
      lore: "以太帷幕生效期间，全队造成的伤害与最大生命值提升。",
    },
    {
      id: "zzz_wiki_218",
      name: "啜泣摇篮",
      spec: "support",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_218.webp",
      maxStacks: 6,
      defaultStacks: 6,
      effectText: (ref, stacks) => {
        const base = [10, 12.5, 15, 17.5, 20][ref - 1];
        const grow = [1.7, 2, 2.5, 3, 3.3][ref - 1] * stacks;
        return `通用增伤 +${(base + grow).toFixed(1).replace(/\.0$/, "")}%`;
      },
      lore: "装备者攻击命中敌人后使全队对该目标造成的伤害提升，并随时间叠加至多 6 层。",
    },
    {
      id: "zzz_wiki_217",
      name: "聚宝箱",
      spec: "support",
      rarity: "A",
      img: "media/team-aplus/we-zzz_wiki_217.webp",
      effectText: (ref) => `通用增伤 +${[15, 17.5, 20, 22, 24][ref - 1]}%`,
      lore: "造成以太伤害命中敌人时，全队对该目标造成的伤害提升。",
    },
    {
      id: "zzz_wiki_486",
      name: "好斗的阿炮",
      spec: "support",
      rarity: "A",
      img: "media/team-aplus/we-zzz_wiki_486.webp",
      maxStacks: 4,
      defaultStacks: 4,
      effectText: (ref, stacks) => `百分比攻击力 +${([2.5, 2.8, 3.2, 3.6, 4][ref - 1] * stacks).toFixed(1).replace(/\.0$/, "")}%`,
      lore: "友方单位攻击命中敌人时为全队提供攻击力提升，最多叠加 4 层。",
    },
    {
      id: "zzz_wiki_1427",
      name: "福虓炉炉",
      spec: "stun",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1427.webp",
      maxStacks: 2,
      defaultStacks: 2,
      effectText: (ref, stacks) => `通用增伤 +${([10, 11.5, 13, 14.5, 16][ref - 1] * stacks).toFixed(1).replace(/\.0$/, "")}%`,
      lore: "装备者发动强化特殊技或连携技时，全队造成的伤害提升，最多叠加 2 层。",
    },
    {
      id: "zzz_wiki_678",
      name: "玉壶青冰",
      spec: "stun",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_678.webp",
      effectText: (ref) => `通用增伤 +${[20, 23, 26, 29, 32][ref - 1]}%`,
      lore: "叠满层数后全队角色造成的伤害提升。",
    },
    {
      id: "zzz_wiki_951",
      name: "焰心桂冠",
      spec: "stun",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_951.webp",
      maxStacks: 20,
      defaultStacks: 20,
      effectText: (ref, stacks) => `火/冰暴伤 +${([1.5, 1.72, 1.95, 2.17, 2.4][ref - 1] * stacks).toFixed(1).replace(/\.0$/, "")}%`,
      lore: "发动快速支援或精准支援后附加萎靡层数，按层数提升全队火与冰属性暴击伤害。",
    },
    {
      id: "zzz_wiki_1753",
      name: "半糖雪兔",
      spec: "defense",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_1753.webp",
      effectText: (ref) => `攻击 +${[10, 11.5, 13, 14.5, 16][ref - 1]}% · 生命 +${[10, 11.5, 13, 14.5, 16][ref - 1]}% · 暴伤 +${[30, 34.5, 39, 43.5, 48][ref - 1]}%`,
      lore: "防护角色触发团队防御或帷幕时提升全队攻击、生命与暴击伤害。",
    },
    {
      id: "zzz_wiki_799",
      name: "奔袭獠牙",
      spec: "defense",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_799.webp",
      effectText: (ref) => `通用增伤 +${[18, 22.5, 27, 31.5, 36][ref - 1]}%`,
      lore: "队伍中任意角色触发招架或极限闪避时，全队造成的伤害提升。",
    },
    {
      id: "zzz_wiki_2030",
      name: "琳琅鎏心",
      spec: "anomaly",
      rarity: "S",
      img: "media/team-aplus/we-zzz_wiki_2030.webp",
      effectText: (ref) => `异常精通 +${[60, 69, 78, 87, 96][ref - 1]}`,
      lore: "异常角色触发属性异常时为全队提供异常精通加成。",
    },
  ];

  // 目录全部 7 套团队四件套（严格核实：仅静听嘉音/山大王/雪兔梦游仙境带层数）
  const DISC_SETS = [
    {
      id: "swing_jazz",
      name: "摇摆爵士",
      img: "media/team-aplus/ds-swing_jazz.webp",
      shortStat: "全队增伤 +15%",
      effectText: () => "通用伤害加成 +15%",
      cond: "发动连携技或终结技，持续 12 秒",
      lore: "发动[连携技]或[终结技]时，全队角色造成的伤害提升 15%，持续 12 秒，同名被动效果之间不可叠加。",
    },
    {
      id: "proto_punk",
      name: "原始朋克",
      img: "media/team-aplus/ds-proto_punk.webp",
      shortStat: "全队增伤 +15%",
      effectText: () => "通用伤害加成 +15%",
      cond: "发动招架支援或回避支援，持续 10 秒",
      lore: "队伍中任意角色发动[招架支援]和[回避支援]时，全队角色造成的伤害提升 15%，持续 10 秒，同名被动效果之间不可叠加。",
    },
    {
      id: "zzz_wiki_1001",
      name: "静听嘉音",
      img: "media/team-aplus/ds-zzz_wiki_1001.webp",
      shortStat: "满层增伤 +24%",
      maxStacks: 3,
      defaultStacks: 3,
      effectText: (stacks) => `通用伤害加成 +${stacks * 8}%（${stacks}/3 层）`,
      cond: "快速支援入场叠加[嘉音]，最多 3 层",
      lore: "队伍中任意角色通过[快速支援]入场时，全队角色获得 1 层[嘉音]，最多叠加 3 层，每层使通过快速支援入场的角色造成的伤害提升 8%，全队唯一。",
    },
    {
      id: "king_of_the_summit",
      name: "山大王",
      img: "media/team-aplus/ds-king_of_the_summit.webp",
      shortStat: "满层暴伤 +30%",
      maxStacks: 2,
      defaultStacks: 2,
      effectText: (stacks) => `暴击伤害 +${stacks * 15}%（${stacks}/2 层）`,
      cond: "击破角色发动强化特殊技/连携技，暴率≥50% 满 2 层",
      lore: "装备者为[击破]角色时，发动[强化特殊技]或[连携技]使全队暴击伤害提升 15%，装备者暴击率≥50% 时额外提升 15%，持续 15 秒。",
    },
    {
      id: "moonlight_lullaby",
      name: "月光骑士颂",
      img: "media/team-aplus/ds-moonlight_lullaby.webp",
      shortStat: "全队增伤 +18%",
      effectText: () => "通用伤害加成 +18%",
      cond: "支援角色发动强化特殊技或终结技，持续 25 秒",
      lore: "装备者为[支援]角色时，发动[强化特殊技]或[终结技]会使全队角色造成的伤害提升 18%，持续 25 秒，同名被动效果之间不可叠加。",
    },
    {
      id: "bloodwing_nocturne",
      name: "赤翼夜曲",
      img: "media/team-aplus/ds-bloodwing_nocturne.webp",
      shortStat: "锐化增伤 +8%",
      effectText: () => "全队锐化伤害提升 +8%",
      cond: "击破角色暴率≥50% 发动强化特殊技/连携技",
      lore: "装备者为[击破]角色时，发动[强化特殊技]或[连携技]时若自身暴击率≥50%，使全队角色造成的锐化伤害提升 8%，持续 25 秒，全队唯一。",
    },
    {
      id: "zzz_wiki_1907",
      name: "雪兔梦游仙境",
      img: "media/team-aplus/ds-zzz_wiki_1907.webp",
      shortStat: "满层增伤 +18%",
      maxStacks: 3,
      defaultStacks: 3,
      effectText: (stacks) => `通用伤害加成 +${stacks * 6}%（${stacks}/3 层）`,
      cond: "防护角色强化特殊技或队友招架/回避支援，最多 3 层",
      lore: "[防护]角色装备时：装备者发动[强化特殊技]或队友发动[招架支援]/[回避支援]时，全队角色造成伤害提升 6%，最多叠加 3 层，持续 25 秒。",
    },
  ];

  const byId = (arr, id) => arr.find(x => x.id === id) || null;
  const clone = v => JSON.parse(JSON.stringify(v));

  const initMode = getProp("defaultMode", "light");
  const initScenario = getProp("scenario", "imported-full");

  function buildScenarioState(scenario) {
    const base = {
      appearance: initMode,
      modalOpen: true,
      activeSlot: 0, // 0 or 1
      mobileTab: "slot0", // slot0 | slot1 | wengine | disc4
      leftMode: "buffs", // buffs | picker
      rightMode: "overview", // overview | wengine-picker
      slots: [null, null],
      buffChecked: {},
      buffRuntime: {},
      buffExpanded: {},
      buffLoreOpen: {},
      higherCinemaOpen: {},
      // 取消模拟的条目在同页保留显示，切换后再收进折叠
      retainedSimIds: new Set(),
      selectedWEngines: [], // [{ id, refine, coverage, stacks, ownerName, expanded, loreOpen }]
      selectedSets: [], // [{ id, coverage, stacks, ownerName, loreOpen }]
      syncNotes: [],
      syncNotesOpen: false,
      pickerQuery: "",
      pickerSpec: "all",
      pickerImportedOnly: false,
      weQuery: "",
      weSpec: "recommended",
      hasImportHistory: false,
      dirty: false,
      flashTarget: "",
      toast: "",
    };

    const seedTeammate = (slotIdx, id, opts = {}) => {
      const m = byId(TEAMMATES, id);
      if (!m) return;
      const cinema = opts.cinema ?? (m.importedCinema ?? 0);
      base.slots[slotIdx] = {
        id: m.id,
        cinema,
        loadoutId: opts.loadoutId ?? (m.importSource ? "import" : ""),
        invalidLoadout: Boolean(opts.invalidLoadout),
        importSource: opts.manualOnly ? "" : (m.importSource || ""),
      };
      m.buffs.forEach(b => {
        const on = opts.extraOn?.includes(b.id)
          ? true
          : (b.cinema === 0 ? Boolean(b.defaultOn) : b.cinema <= cinema);
        base.buffChecked[b.id] = on;
        base.buffExpanded[b.id] = on;
        base.buffRuntime[b.id] = {
          coverage: b.coverage ?? 1,
          stacks: b.stacks ?? b.maxStacks ?? 1,
          sourceVal: b.sourceVal,
        };
      });
    };

    if (scenario === "imported-full" || scenario === "mobile-imported") {
      base.hasImportHistory = true;
      seedTeammate(0, "qianxia", { cinema: 0, extraOn: ["qx_c2"] });
      seedTeammate(1, "liuyin", { cinema: 0 });
      base.selectedWEngines = [
        { id: "zzz_wiki_1826", refine: 1, coverage: 1, stacks: 2, ownerName: "来自千夏", expanded: false, loreOpen: false },
        { id: "zzz_wiki_1689", refine: 1, coverage: 1, stacks: 1, ownerName: "来自琉音", expanded: false, loreOpen: false },
      ];
      base.selectedSets = [
        { id: "zzz_wiki_1001", coverage: 1, stacks: 3, ownerName: "来自千夏", loreOpen: false },
        { id: "king_of_the_summit", coverage: 1, stacks: 2, ownerName: "来自琉音", loreOpen: false },
      ];
      base.syncNotes = [
        "千夏与耀嘉音导入库均含「静听嘉音」，当前仅启用在队千夏的一份效果（同名四件套全队唯一）。",
      ];
    } else if (scenario === "manual-no-gear") {
      base.hasImportHistory = false;
      seedTeammate(0, "qianxia", { cinema: 0, manualOnly: true });
      seedTeammate(1, "liuyin", { cinema: 0, manualOnly: true });
      base.activeSlot = 1;
      base.mobileTab = "slot1";
      base.selectedWEngines = [];
      base.selectedSets = [];
    } else if (scenario === "inline-pickers") {
      base.hasImportHistory = true;
      seedTeammate(0, "qianxia", { cinema: 0 });
      base.slots[1] = null;
      base.activeSlot = 1;
      base.mobileTab = "slot1";
      base.leftMode = "picker";
      base.rightMode = "wengine-picker";
      base.weSpec = "recommended";
      base.selectedWEngines = [
        { id: "zzz_wiki_1826", refine: 1, coverage: 1, stacks: 2, ownerName: "来自千夏", expanded: false, loreOpen: false },
      ];
      base.selectedSets = [
        { id: "zzz_wiki_1001", coverage: 1, stacks: 3, ownerName: "来自千夏", loreOpen: false },
      ];
    } else if (scenario === "anomaly-1366") {
      base.hasImportHistory = true;
      seedTeammate(0, "qianxia", { cinema: 0, loadoutId: "expired", invalidLoadout: true });
      seedTeammate(1, "liuyin", { cinema: 0 });
      base.selectedWEngines = [
        { id: "zzz_wiki_1826", refine: 1, coverage: 1, stacks: 2, ownerName: "来自千夏", expanded: false, loreOpen: false },
        { id: "zzz_wiki_1689", refine: 2, coverage: 1, stacks: 1, ownerName: "来自琉音", expanded: true, loreOpen: false },
      ];
      base.selectedSets = [
        { id: "king_of_the_summit", coverage: 0.9, stacks: 2, ownerName: "来自琉音", loreOpen: false },
        { id: "swing_jazz", coverage: 1, stacks: 1, ownerName: "手动添加", loreOpen: false },
      ];
      base.syncNotes = [
        "两位队友均携带「昨夜来电」时优先取较高精修（2 精）且仅计算一次。",
      ];
    } else if (scenario === "empty-shared") {
      base.hasImportHistory = false;
      base.slots = [null, null];
      base.activeSlot = 0;
      base.leftMode = "picker"; // 空槽直接进原位选人，零中间空白页
      base.selectedWEngines = [
        { id: "zzz_wiki_1107", refine: 1, coverage: 1, stacks: 2, ownerName: "手动添加", expanded: false, loreOpen: false },
      ];
      base.selectedSets = [
        { id: "swing_jazz", coverage: 1, stacks: 1, ownerName: "手动添加", loreOpen: false },
      ];
    } else if (scenario === "mobile-gear") {
      base.hasImportHistory = true;
      seedTeammate(0, "qianxia", { cinema: 0 });
      seedTeammate(1, "liuyin", { cinema: 0 });
      base.mobileTab = "disc4";
      base.selectedWEngines = [
        { id: "zzz_wiki_1826", refine: 1, coverage: 1, stacks: 2, ownerName: "来自千夏", expanded: false, loreOpen: false },
      ];
      base.selectedSets = [
        { id: "zzz_wiki_1001", coverage: 1, stacks: 3, ownerName: "来自千夏", loreOpen: false },
        { id: "king_of_the_summit", coverage: 0.8, stacks: 2, ownerName: "来自琉音", loreOpen: false },
      ];
    }

    return base;
  }

  let state = buildScenarioState(initScenario);
  let committed = snapshotCommitted(state);
  setAppearance(state.appearance);

  function snapshotCommitted(s) {
    return {
      slots: clone(s.slots),
      buffChecked: clone(s.buffChecked),
      buffRuntime: clone(s.buffRuntime),
      selectedWEngines: clone(s.selectedWEngines),
      selectedSets: clone(s.selectedSets),
    };
  }

  function isNarrow() {
    return window.innerWidth < 860;
  }

  function currentTeamSpecs() {
    const specs = [];
    state.slots.forEach(sl => {
      if (!sl) return;
      const m = byId(TEAMMATES, sl.id);
      if (m && !specs.includes(m.spec)) specs.push(m.spec);
    });
    return specs;
  }

  function enabledBuffCountForSlot(slot) {
    if (!slot) return 0;
    const m = byId(TEAMMATES, slot.id);
    if (!m) return 0;
    return m.buffs.filter(b => state.buffChecked[b.id]).length;
  }

  function renderBackdropWithStep2Upgrade() {
    const activeSlots = committed.slots.map(sl => {
      if (!sl) return null;
      const m = byId(TEAMMATES, sl.id);
      return m ? { name: m.name, cinema: sl.cinema, img: m.img, count: m.buffs.filter(b => committed.buffChecked[b.id]).length } : null;
    });
    const weCount = committed.selectedWEngines.length;
    const setCount = committed.selectedSets.length;
    const hasAny = activeSlots.some(Boolean) || weCount > 0 || setCount > 0;

    const slotBtn = (idx) => {
      const m = activeSlots[idx];
      if (!m) {
        return `<button type="button" class="wb-team-mini-slot" data-open-team-slot="${idx}">+ 选择队友 ${idx + 1}</button>`;
      }
      return `<button type="button" class="wb-team-mini-slot is-filled" data-open-team-slot="${idx}">
        <img src="${esc(m.img)}" alt="">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.name)} · ${m.cinema}影 · ${m.count}项</span>
      </button>`;
    };

    const headStatusHtml = !hasAny
      ? `<span class="m-badge m-badge--amber">未选队友</span>`
      : `<div class="wb-gear-pills">
          <button type="button" class="wb-gear-pill ${weCount > 0 ? "is-active" : ""}" data-open-team-gear="wengine">音擎 ${weCount}</button>
          <button type="button" class="wb-gear-pill ${setCount > 0 ? "is-active" : ""}" data-open-team-gear="disc4">四件套 ${setCount}</button>
        </div>`;

    return `
      <header class="wb-topbar">
        <div class="wb-brand">
          <img src="media/zzz-mark.svg" alt="">
          <span>ZZZ Calculator</span>
          <div class="wb-nav-pills">
            <span class="wb-nav-pill active">计算</span>
            <span class="wb-nav-pill">驱动盘</span>
            <span class="wb-nav-pill">账号</span>
            <span class="wb-nav-pill">展柜</span>
            <span class="wb-nav-pill">设置</span>
          </div>
        </div>
        <div class="wb-demo-tools">
          <button type="button" class="wb-tool-btn ${state.modalOpen ? "is-active" : ""}" data-open-team-main>队伍配置 A+</button>
          <button type="button" class="wb-tool-btn" data-toggle-theme>${state.appearance === "dark" ? "切浅色" : "切深色"}</button>
          <button type="button" class="wb-tool-btn" data-reset-demo>还原</button>
        </div>
      </header>

      <main class="wb-shell">
        <div class="wb-grid">
          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">1</span>角色与装备</span>
                <span class="m-badge">火 · 锋御 · S</span>
              </div>
              <div class="wb-agent-strip">
                <img class="wb-avatar" src="media/sunbringer.webp" alt="">
                <div style="flex:1;min-width:0;display:grid;gap:2px">
                  <strong style="font-size:13.5px">挽昼 · Lv.60 / 0影 / 核心F</strong>
                  <span style="font-size:12px;color:var(--mut)">质炎梦火（Lv.60 · 1精）</span>
                </div>
              </div>
              <button type="button" class="wb-entry-btn" disabled title="此页专注评审第 2 步队伍配置方案 A+">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">技能 12/12/12/12/12 · 自身/音擎 4 项</span>
                <span style="color:var(--mut);white-space:nowrap;flex:0 0 auto">技能与增益 ›</span>
              </button>
            </section>

            <section class="wb-card" style="border-color:var(--accent-line)">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">2</span>队伍配置</span>
                ${headStatusHtml}
              </div>
              <div class="wb-team-mini-grid">
                ${slotBtn(0)}
                ${slotBtn(1)}
              </div>
              <button type="button" class="wb-entry-btn" data-open-team-main>
                <span>配置队友与装备增益</span>
                <span style="color:var(--accent)">→</span>
              </button>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">3</span>环境与其他 Buff</span>
                <span class="m-badge">未启用</span>
              </div>
              <button type="button" class="wb-entry-btn" disabled>
                <span>未启用场地、Boss 或自定义 Buff</span>
                <span style="color:var(--mut)">配置 ›</span>
              </button>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">4</span>战斗与目标</span>
                <span class="m-badge">期望</span>
              </div>
              <button type="button" class="wb-entry-btn" disabled>
                <span>默认循环 · 9 项配置 · 另有 2 段烬灭</span>
                <span style="color:var(--mut)">配置循环 ›</span>
              </button>
            </section>
          </div>

          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">驱动盘优化</span>
                <div style="display:flex;gap:6px">
                  <button type="button" class="m-btn m-btn--sm" disabled>计算配置</button>
                  <button type="button" class="m-btn m-btn--sm m-btn--primary" disabled>开始优化</button>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
                <button type="button" class="wb-entry-btn" disabled><span>限定 4 件套：荆棘玫瑰</span></button>
                <button type="button" class="wb-entry-btn" disabled><span>额外 2 件套：自动匹配</span></button>
              </div>
            </section>
            <section class="wb-card">
              <div class="wb-card-head"><span class="wb-step-title">驱动盘方案</span></div>
              <div class="wb-discs-mini">
                ${[
                  { slot: 1, set: "荆棘玫瑰", main: "生命值 2200", eff: "暴率+2 / 防御+3" },
                  { slot: 6, set: "河豚电音", main: "防御力 48%", eff: "暴率+2 / 穿透+1" },
                  { slot: 2, set: "荆棘玫瑰", main: "攻击力 316", eff: "暴率+2 / 防御+2" },
                  { slot: 5, set: "河豚电音", main: "防御力 48%", eff: "暴伤+2 / 暴率+2" },
                  { slot: 3, set: "荆棘玫瑰", main: "防御力 184", eff: "暴伤+4 / 暴率" },
                  { slot: 4, set: "荆棘玫瑰", main: "暴击率 24%", eff: "暴伤+3 / 防御+2" },
                ].map(d => `
                  <div class="wb-disc-mini">
                    <div style="display:grid;gap:2px;min-width:0">
                      <span style="font-size:12px;font-weight:750">${d.slot} 号位 · ${esc(d.set)}</span>
                      <strong class="num" style="font-size:13.5px">${esc(d.main)}</strong>
                    </div>
                    <span style="font-size:11.5px;color:var(--hot);white-space:nowrap">${esc(d.eff)}</span>
                  </div>
                `).join("")}
              </div>
            </section>
          </div>

          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">当前总伤害</span>
                <strong class="num" style="font-size:24px;color:var(--accent)">1,128,078</strong>
              </div>
              <div style="display:grid;gap:5px;font-size:12px;color:var(--mut)">
                <div style="display:flex;justify-content:space-between"><span>局内防御力</span><strong class="num" style="color:var(--hot)">1,312.8</strong></div>
                <div style="display:flex;justify-content:space-between"><span>局内暴击率</span><strong class="num" style="color:var(--hot)">111.3%</strong></div>
                <div style="display:flex;justify-content:space-between"><span>局内锐暴伤害</span><strong class="num" style="color:var(--hot)">175%</strong></div>
              </div>
            </section>
          </div>
        </div>
      </main>
    `;
  }

  function renderTopRoster() {
    const slotHtml = (idx) => {
      const slot = state.slots[idx];
      const active = isNarrow()
        ? state.mobileTab === (idx === 0 ? "slot0" : "slot1")
        : state.activeSlot === idx;
      if (!slot) {
        return `
          <div class="ta-slot-card is-empty ${active ? "is-active" : ""}" role="tab" tabindex="0" aria-selected="${active}" data-select-slot="${idx}">
            <span class="ta-slot-num">${idx + 1}</span>
            <span class="ta-slot-plus" aria-hidden="true">+</span>
            <span class="ta-slot-copy">
              <span class="ta-slot-title-row"><strong class="ta-slot-name">队友 ${idx + 1} · 未选择</strong></span>
              <span class="ta-slot-meta">点此从下方网格选人</span>
            </span>
          </div>`;
      }
      const m = byId(TEAMMATES, slot.id);
      const cnt = enabledBuffCountForSlot(slot);
      const metaParts = isNarrow()
        ? [`${slot.cinema}影`, `${cnt}项`]
        : [`${slot.cinema}影`, `${cnt}项增益`, ...(slot.importSource ? [slot.importSource] : [])];
      return `
        <div class="ta-slot-card ${active ? "is-active" : ""}" role="tab" tabindex="0" aria-selected="${active}" data-select-slot="${idx}">
          <span class="ta-slot-num">${idx + 1}</span>
          <img class="ta-slot-avatar" src="${esc(m.img)}" alt="">
          <span class="ta-slot-copy">
            <span class="ta-slot-title-row">
              <strong class="ta-slot-name">${esc(m.name)}</strong>
              <span class="ta-slot-spec">${esc(SPEC_LABEL[m.spec] || m.spec)}</span>
            </span>
            <span class="ta-slot-meta">${esc(metaParts.join(" · "))}</span>
          </span>
          <span class="ta-slot-actions">
            <button type="button" class="m-btn m-btn--xs" data-switch-slot="${idx}">切换</button>
            <button type="button" class="ta-icon-btn" title="清空队友 ${idx + 1}" aria-label="清空队友 ${idx + 1}" data-clear-slot="${idx}">×</button>
          </span>
        </div>`;
    };

    const weIcons = state.selectedWEngines.slice(0, 2).map(w => byId(WENGINES, w.id)?.img).filter(Boolean);
    const setIcons = state.selectedSets.slice(0, 2).map(s => byId(DISC_SETS, s.id)?.img).filter(Boolean);

    const mobileGearTabs = `
      <button type="button" class="ta-mobile-gear-tab ${state.mobileTab === "wengine" ? "is-active" : ""}" data-mobile-tab="wengine">
        <span class="ta-mobile-gear-icons">
          ${weIcons.length ? weIcons.map(src => `<img src="${esc(src)}" alt="">`).join("") : `<span class="ta-mobile-gear-placeholder">音</span>`}
        </span>
        <span class="ta-slot-copy">
          <strong class="ta-slot-name">队友音擎</strong>
          <span class="ta-slot-meta">${state.selectedWEngines.length ? `已选 ${state.selectedWEngines.length} 把` : "未选择"}</span>
        </span>
      </button>
      <button type="button" class="ta-mobile-gear-tab ${state.mobileTab === "disc4" ? "is-active" : ""}" data-mobile-tab="disc4">
        <span class="ta-mobile-gear-icons">
          ${setIcons.length ? setIcons.map(src => `<img src="${esc(src)}" alt="">`).join("") : `<span class="ta-mobile-gear-placeholder">套</span>`}
        </span>
        <span class="ta-slot-copy">
          <strong class="ta-slot-name">驱动盘四件套</strong>
          <span class="ta-slot-meta">${state.selectedSets.length ? `已选 ${state.selectedSets.length} 套` : "未选择"}</span>
        </span>
      </button>`;

    return `<div class="ta-top-roster" role="tablist" aria-label="队伍槽位">${slotHtml(0)}${slotHtml(1)}${mobileGearTabs}</div>`;
  }

  function renderBuffCard(buff, isSim) {
    const checked = Boolean(state.buffChecked[buff.id]);
    const expanded = Boolean(state.buffExpanded[buff.id]);
    const loreOpen = Boolean(state.buffLoreOpen[buff.id]);
    const rt = state.buffRuntime[buff.id] || { coverage: 1, stacks: buff.stacks ?? 1, sourceVal: buff.sourceVal };
    const eff = buff.effectText(rt);

    return `
      <article class="ta-buff-card ${checked ? "is-selected" : ""} ${expanded ? "is-expanded" : ""} ${isSim && checked ? "is-sim" : ""}" data-buff-id="${esc(buff.id)}">
        <div class="ta-buff-head">
          <input type="checkbox" class="ta-check" ${checked ? "checked" : ""} aria-label="${esc(buff.title)}" data-toggle-buff="${esc(buff.id)}">
          <button type="button" class="ta-buff-title-btn" data-toggle-buff="${esc(buff.id)}">${esc(buff.title)}</button>
          <span class="ta-buff-summary" title="${esc(eff)}">${esc(eff)}</span>
          ${isSim ? `<span class="m-badge m-badge--amber">${buff.cinema}影模拟</span>` : ""}
          <span class="ta-buff-spacer"></span>
          <button type="button" class="ta-expand-btn" aria-expanded="${expanded}" title="${expanded ? "收起详情" : "展开详情"}" data-expand-buff="${esc(buff.id)}">${expanded ? "▴" : "▾"}</button>
        </div>
        ${expanded ? `
          <div class="ta-buff-body">
            <div class="ta-effect-row">
              <span class="ta-effect-val">${esc(eff)}</span>
              <div class="ta-stepper-group">
                ${buff.maxStacks ? `
                  <span class="ta-num-field">层数
                    <span class="ta-stepper">
                      <button type="button" data-buff-step="stacks:-1:${esc(buff.id)}">−</button>
                      <span>${rt.stacks}</span>
                      <button type="button" data-buff-step="stacks:1:${esc(buff.id)}">+</button>
                    </span>
                  </span>` : ""}
                <span class="ta-num-field">覆盖率
                  <span class="ta-stepper">
                    <button type="button" data-buff-step="cov:-0.1:${esc(buff.id)}">−</button>
                    <span>${Number(rt.coverage ?? 1).toFixed(1).replace(/\.0$/, "")}</span>
                    <button type="button" data-buff-step="cov:0.1:${esc(buff.id)}">+</button>
                  </span>
                </span>
              </div>
            </div>
            ${buff.sourceLabel ? `
              <div class="ta-stepper-group">
                <span class="ta-num-field">${esc(buff.sourceLabel)}
                  <span class="ta-stepper ta-stepper--wide">
                    <button type="button" data-buff-step="src:-100:${esc(buff.id)}">−</button>
                    <span>${rt.sourceVal ?? buff.sourceVal}</span>
                    <button type="button" data-buff-step="src:100:${esc(buff.id)}">+</button>
                  </span>
                </span>
              </div>` : ""}
            <div class="ta-meta-line">
              ${buff.cond ? `<span class="ta-cond-chip">触发条件：${esc(buff.cond)}</span>` : ""}
              <button type="button" class="ta-lore-btn" data-lore-buff="${esc(buff.id)}">${loreOpen ? "收起原文 ▴" : "原文说明 ▾"}</button>
            </div>
            ${loreOpen ? `<div class="ta-lore-box">${esc(buff.lore)}</div>` : ""}
          </div>
        ` : ""}
      </article>`;
  }

  function renderLeftPane() {
    const idx = state.activeSlot;
    const slot = state.slots[idx];
    const hiddenMobile = isNarrow() && (state.mobileTab === "wengine" || state.mobileTab === "disc4");
    const cls = `ta-pane ${hiddenMobile ? "ta-pane--hidden-mobile" : ""}`;

    // 空槽或主动点切换：原位可视化头像网格（无中间空白页、无弹窗套弹窗）
    if (!slot || state.leftMode === "picker") {
      const otherId = state.slots[1 - idx]?.id || "";
      const needle = state.pickerQuery.trim().toLowerCase();
      const candidates = TEAMMATES.filter(m => {
        if (m.id === otherId) return false;
        if (state.pickerSpec !== "all" && m.spec !== state.pickerSpec) return false;
        if (state.pickerImportedOnly && !m.importSource) return false;
        if (!needle) return true;
        return `${m.name} ${m.aliases} ${SPEC_LABEL[m.spec] || ""}`.toLowerCase().includes(needle);
      });

      return `
        <section class="${cls}" data-pane="left">
          <div class="ta-pane-head">
            <div class="ta-pane-title-group">
              <h3 class="ta-pane-title">${slot ? `更换队友 ${idx + 1} · 当前 ${esc(byId(TEAMMATES, slot.id)?.name || "")}` : `选择队友 ${idx + 1}`}</h3>
              <span class="m-badge" data-picker-count>可选 ${candidates.length} 名</span>
            </div>
            <div style="display:flex;gap:6px">
              ${slot ? `<button type="button" class="m-btn m-btn--xs" data-cancel-left-picker>返回增益</button>` : ""}
            </div>
          </div>

          <div class="ta-picker-toolbar">
            <div class="ta-search-row">
              <input type="text" class="ta-search-input" data-picker-search value="${esc(state.pickerQuery)}" placeholder="搜索队友名称、拼音或首字母（如 qx / 耀嘉音）">
              <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--sub);white-space:nowrap;cursor:pointer">
                <input type="checkbox" class="ta-check" data-picker-imported ${state.pickerImportedOnly ? "checked" : ""}>
                仅已导入
              </label>
            </div>
            <div class="ta-chip-row" role="group" aria-label="按特性筛选队友">
              ${[["all", "全部"], ["support", "支援"], ["stun", "击破"], ["defense", "防护"], ["anomaly", "异常"]].map(([k, lbl]) => `
                <button type="button" class="ta-chip ${state.pickerSpec === k ? "is-active" : ""}" data-picker-spec="${k}">${lbl}</button>
              `).join("")}
            </div>
          </div>

          <div class="ta-pane-scroll" data-scroll-id="left-picker" data-picker-list-wrap>
            ${renderTeammatePickerCards(candidates, slot)}
          </div>
        </section>`;
    }

    const mate = byId(TEAMMATES, slot.id);
    const regularBuffs = mate.buffs.filter(b => b.cinema === 0);
    const unlockedCinemaBuffs = mate.buffs.filter(b => b.cinema > 0 && b.cinema <= slot.cinema);
    const higherCinemaBuffs = mate.buffs.filter(b => b.cinema > slot.cinema);
    const simVisible = higherCinemaBuffs.filter(b => state.buffChecked[b.id] || state.retainedSimIds.has(b.id));
    const simFolded = higherCinemaBuffs.filter(b => !state.buffChecked[b.id] && !state.retainedSimIds.has(b.id));
    const higherOpen = Boolean(state.higherCinemaOpen[mate.id]);

    const loadoutOptions = mate.loadouts?.length
      ? (slot.invalidLoadout
        ? [{ id: "expired", label: "已失效的配装（原导入）" }, ...mate.loadouts]
        : mate.loadouts)
      : [];

    return `
      <section class="${cls}" data-pane="left">
        <div class="ta-mate-controls">
          <div class="ta-mate-controls-row">
            <strong style="font-size:13.5px;margin-right:2px">${esc(mate.name)} · 队友增益</strong>
            <span class="ta-mobile-slot-actions">
              <button type="button" class="m-btn m-btn--xs" data-switch-slot="${idx}">换人</button>
              <button type="button" class="ta-icon-btn" data-clear-slot="${idx}" aria-label="清空">×</button>
            </span>
          </div>
          <div class="ta-mate-controls-fields">
            <label class="ta-inline-field">
              <span>影画</span>
              <select data-cinema-select="${idx}" aria-label="${esc(mate.name)}影画">
                ${[0, 1, 2, 3, 4, 5, 6].map(lv => `<option value="${lv}" ${slot.cinema === lv ? "selected" : ""}>${lv} 影</option>`).join("")}
              </select>
            </label>
            ${slot.importSource && loadoutOptions.length ? `
              <label class="ta-inline-field">
                <span>驱动盘方案</span>
                <select class="${slot.invalidLoadout ? "is-warn" : ""}" data-loadout-select="${idx}" aria-label="${esc(mate.name)}驱动盘方案">
                  ${loadoutOptions.map(o => `<option value="${esc(o.id)}" ${slot.loadoutId === o.id ? "selected" : ""}>${esc(o.label)}</option>`).join("")}
                </select>
              </label>` : ""}
          </div>
        </div>

        ${slot.invalidLoadout ? `
          <div class="ta-inline-alert" role="status">
            <span>⚠ 原驱动盘方案已失效，四件套未自动带入</span>
            <button type="button" class="m-btn m-btn--xs" data-fix-loadout="${idx}">切回导入配装</button>
          </div>` : ""}

        <div class="ta-pane-scroll" data-scroll-id="left-buffs">
          <div class="ta-group-head">
            <span class="ta-group-label">常规增益</span>
            <span class="m-badge">${regularBuffs.filter(b => state.buffChecked[b.id]).length}/${regularBuffs.length} 项</span>
          </div>
          <div class="ta-group-list">
            ${regularBuffs.map(b => renderBuffCard(b, false)).join("")}
          </div>

          ${unlockedCinemaBuffs.length ? `
            <div class="ta-group-head">
              <span class="ta-group-label">当前影画增益（≤ ${slot.cinema} 影）</span>
              <span class="m-badge">${unlockedCinemaBuffs.filter(b => state.buffChecked[b.id]).length}/${unlockedCinemaBuffs.length} 项</span>
            </div>
            <div class="ta-group-list">
              ${unlockedCinemaBuffs.map(b => renderBuffCard(b, false)).join("")}
            </div>` : ""}

          ${simVisible.length ? `
            <div class="ta-group-head">
              <span class="ta-group-label">手动模拟（高于当前影画）</span>
              <span class="m-badge m-badge--amber">${simVisible.filter(b => state.buffChecked[b.id]).length} 项</span>
            </div>
            <div class="ta-group-list">
              ${simVisible.map(b => renderBuffCard(b, true)).join("")}
            </div>` : ""}

          ${simFolded.length ? `
            <button type="button" class="ta-fold-bar" data-toggle-higher="${esc(mate.id)}" aria-expanded="${higherOpen}">
              <span>${higherOpen ? "▾ 收起更高影画增益" : "▸ 更高影画增益（可展开手动模拟）"}</span>
              <span>${simFolded.length} 项</span>
            </button>
            ${higherOpen ? `<div class="ta-group-list">${simFolded.map(b => renderBuffCard(b, true)).join("")}</div>` : ""}
          ` : ""}
        </div>
      </section>`;
  }

  function renderRightPane() {
    const narrow = isNarrow();
    const hiddenMobile = narrow && (state.mobileTab === "slot0" || state.mobileTab === "slot1");
    const cls = `ta-pane ${hiddenMobile ? "ta-pane--hidden-mobile" : ""}`;
    const teamSpecs = currentTeamSpecs();
    const recText = teamSpecs.length ? `推荐特性：${teamSpecs.map(s => SPEC_LABEL[s]).join(" · ")}` : "不选队友也可独立配置团队共享音擎";

    // 原位音擎选择器模式
    if (state.rightMode === "wengine-picker" && (!narrow || state.mobileTab === "wengine")) {
      const needle = state.weQuery.trim().toLowerCase();
      const selectedIds = new Set(state.selectedWEngines.map(w => w.id));
      let list = WENGINES.filter(w => {
        if (state.weSpec !== "all" && state.weSpec !== "recommended" && w.spec !== state.weSpec) return false;
        if (!needle) return true;
        return `${w.name} ${SPEC_LABEL[w.spec]} ${w.effectText(1, w.defaultStacks || 1)}`.toLowerCase().includes(needle);
      });
      if (state.weSpec === "recommended" && teamSpecs.length) {
        list = [...list].sort((a, b) => {
          const aMatch = teamSpecs.includes(a.spec) ? 0 : 1;
          const bMatch = teamSpecs.includes(b.spec) ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
          return (selectedIds.has(a.id) ? 0 : 1) - (selectedIds.has(b.id) ? 0 : 1);
        });
      }

      return `
        <section class="${cls}" data-pane="right">
          <div class="ta-pane-head">
            <div class="ta-pane-title-group">
              <button type="button" class="m-btn m-btn--xs" data-close-we-picker>‹ 返回装备</button>
              <h3 class="ta-pane-title">选择队友音擎</h3>
            </div>
            <span class="m-badge m-badge--accent">已选 ${state.selectedWEngines.length} 把</span>
          </div>

          <div class="ta-picker-toolbar">
            <input type="text" class="ta-search-input" data-we-search value="${esc(state.weQuery)}" placeholder="搜索音擎名称或增益效果">
            <div class="ta-chip-row" role="group" aria-label="按音擎特性筛选">
              ${teamSpecs.length ? `<button type="button" class="ta-chip ${state.weSpec === "recommended" ? "is-active" : ""}" data-we-spec="recommended">推荐优先</button>` : ""}
              ${[["all", "全部"], ["support", "支援"], ["stun", "击破"], ["defense", "防护"], ["anomaly", "异常"]].map(([k, lbl]) => `
                <button type="button" class="ta-chip ${state.weSpec === k ? "is-active" : ""}" data-we-spec="${k}">${lbl}</button>
              `).join("")}
            </div>
          </div>

          <div class="ta-pane-scroll" data-scroll-id="right-we-picker" data-we-list-wrap>
            ${renderWEnginePickerRows(list, selectedIds, teamSpecs)}
          </div>
        </section>`;
    }

    const showWEngineBlock = !narrow || state.mobileTab === "wengine";
    const showDiscBlock = !narrow || state.mobileTab === "disc4";
    const selectedSetIds = new Set(state.selectedSets.map(s => s.id));

    return `
      <section class="${cls}" data-pane="right">
        <div class="ta-pane-head">
          <div class="ta-pane-title-group">
            <h3 class="ta-pane-title">${narrow ? (state.mobileTab === "wengine" ? "队友音擎增益" : "队友驱动盘四件套") : "全队装备增益"}</h3>
          </div>
          <span class="m-badge">同名效果全队唯一</span>
        </div>

        <div class="ta-pane-scroll" data-scroll-id="right-overview">
          ${state.syncNotes.length && !narrow ? `
            <div class="ta-sync-strip">
              <button type="button" class="ta-sync-toggle" data-toggle-sync-notes aria-expanded="${state.syncNotesOpen}">
                <span>ⓘ ${state.syncNotes.length} 条装备同步说明</span>
                <span>${state.syncNotesOpen ? "▴" : "▾"}</span>
              </button>
              ${state.syncNotesOpen ? `<ul class="ta-sync-list">${state.syncNotes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
            </div>` : ""}

          ${showWEngineBlock ? `
            <div class="ta-gear-section ${state.flashTarget === "wengine" ? "ta-flash" : ""}" id="sec-wengine">
              <div class="ta-gear-section-head">
                <span class="ta-gear-section-title">
                  <span>音擎增益</span>
                  <span class="m-badge ${state.selectedWEngines.length ? "m-badge--accent" : ""}">${state.selectedWEngines.length} 项</span>
                </span>
                <button type="button" class="m-btn m-btn--xs" data-open-we-picker>${state.selectedWEngines.length ? "+ 添加 / 切换" : "+ 选择音擎"}</button>
              </div>

              ${state.selectedWEngines.length > 2 ? `
                <div style="font-size:11.5px;color:var(--amber);padding:4px 8px;border-radius:6px;background:var(--amber-soft);border:1px solid var(--amber-line)">
                  已选 ${state.selectedWEngines.length} 把队友音擎（常规 2 队友至多携带 2 把，支持手动模拟）
                </div>` : ""}

              ${!state.selectedWEngines.length ? `
                <button type="button" class="ta-empty-gear-cta" data-open-we-picker>
                  <strong>＋ 选择队友音擎</strong>
                  <small>${esc(recText)}</small>
                </button>` : `
                <div style="display:flex;flex-direction:column;gap:6px">
                  ${state.selectedWEngines.map(entry => {
                    const w = byId(WENGINES, entry.id);
                    if (!w) return "";
                    const eff = w.effectText(entry.refine, entry.stacks ?? w.defaultStacks ?? 1);
                    return `
                      <div class="ta-wengine-item">
                        <div class="ta-wengine-row">
                          <img class="ta-wengine-icon" src="${esc(w.img)}" alt="">
                          <div class="ta-wengine-copy">
                            <div class="ta-wengine-name-line">
                              <strong class="ta-wengine-name">${esc(w.name)}</strong>
                              <span class="m-badge">${esc(entry.ownerName || "手动添加")}</span>
                            </div>
                            <span class="ta-wengine-eff" title="${esc(eff)}">${esc(eff)}</span>
                          </div>
                          <select class="ta-refine-select" data-we-refine="${esc(w.id)}" aria-label="${esc(w.name)}精修">
                            ${[1, 2, 3, 4, 5].map(lv => `<option value="${lv}" ${entry.refine === lv ? "selected" : ""}>${lv}精</option>`).join("")}
                          </select>
                          <button type="button" class="ta-expand-btn" data-expand-we="${esc(w.id)}" title="参数与说明">${entry.expanded ? "▴" : "▾"}</button>
                          <button type="button" class="ta-icon-btn" data-remove-we="${esc(w.id)}" title="移除" aria-label="移除 ${esc(w.name)}">×</button>
                        </div>
                        ${entry.expanded ? `
                          <div class="ta-buff-body">
                            <div class="ta-stepper-group">
                              ${w.maxStacks ? `
                                <span class="ta-num-field">层数
                                  <span class="ta-stepper">
                                    <button type="button" data-we-step="stacks:-1:${esc(w.id)}">−</button>
                                    <span>${entry.stacks}</span>
                                    <button type="button" data-we-step="stacks:1:${esc(w.id)}">+</button>
                                  </span>
                                </span>` : ""}
                              <span class="ta-num-field">覆盖率
                                <span class="ta-stepper">
                                  <button type="button" data-we-step="cov:-0.1:${esc(w.id)}">−</button>
                                  <span>${Number(entry.coverage ?? 1).toFixed(1).replace(/\.0$/, "")}</span>
                                  <button type="button" data-we-step="cov:0.1:${esc(w.id)}">+</button>
                                </span>
                              </span>
                              <button type="button" class="ta-lore-btn" data-we-lore="${esc(w.id)}">${entry.loreOpen ? "收起原文 ▴" : "原文 ▾"}</button>
                            </div>
                            ${entry.loreOpen ? `<div class="ta-lore-box">${esc(w.lore)}</div>` : ""}
                          </div>` : ""}
                      </div>`;
                  }).join("")}
                </div>`}
            </div>` : ""}

          ${showWEngineBlock && showDiscBlock ? `<div class="ta-gear-divider"></div>` : ""}

          ${showDiscBlock ? `
            <div class="ta-gear-section ${state.flashTarget === "disc4" ? "ta-flash" : ""}" id="sec-disc4">
              <div class="ta-gear-section-head">
                <span class="ta-gear-section-title">
                  ${narrow ? "" : "<span>驱动盘四件套</span>"}
                  <span class="m-badge ${state.selectedSets.length ? "m-badge--accent" : ""}">已选 ${state.selectedSets.length} 项</span>
                </span>
                <span style="font-size:11px;color:var(--mut)">点选开关 · 下方调参数</span>
              </div>

              <div class="ta-disc-grid">
                ${DISC_SETS.map(s => {
                  const on = selectedSetIds.has(s.id);
                  return `
                    <button type="button" class="ta-disc-tile ${on ? "is-selected" : ""}" aria-pressed="${on}" data-toggle-set="${esc(s.id)}">
                      <img src="${esc(s.img)}" alt="">
                      <span class="ta-disc-tile-copy">
                        <span class="ta-disc-tile-name">${esc(s.name)}</span>
                        <span class="ta-disc-tile-stat">${esc(s.shortStat)}</span>
                      </span>
                      <span class="ta-disc-tile-check" aria-hidden="true">✓</span>
                    </button>`;
                }).join("")}
              </div>

              ${state.selectedSets.length ? `
                <div class="ta-disc-params-wrap">
                  ${state.selectedSets.map(entry => {
                    const s = byId(DISC_SETS, entry.id);
                    if (!s) return "";
                    const eff = s.effectText(entry.stacks ?? s.defaultStacks ?? 1);
                    return `
                      <div class="ta-disc-param-card">
                        <div class="ta-disc-param-top">
                          <span class="ta-disc-param-name">
                            <img src="${esc(s.img)}" alt="">
                            <span>${esc(s.name)}</span>
                            <span class="m-badge">${esc(entry.ownerName || "手动添加")}</span>
                          </span>
                          <div style="display:flex;align-items:center;gap:4px">
                            <button type="button" class="ta-lore-btn" data-set-lore="${esc(s.id)}">${entry.loreOpen ? "收起 ▴" : "原文 ▾"}</button>
                            <button type="button" class="ta-icon-btn" data-toggle-set="${esc(s.id)}" title="取消启用">×</button>
                          </div>
                        </div>
                        <div class="ta-disc-param-controls">
                          <span class="ta-disc-param-eff">${esc(eff)}</span>
                          <div class="ta-stepper-group">
                            ${s.maxStacks ? `
                              <span class="ta-num-field">层数
                                <span class="ta-stepper">
                                  <button type="button" data-set-step="stacks:-1:${esc(s.id)}">−</button>
                                  <span>${entry.stacks}</span>
                                  <button type="button" data-set-step="stacks:1:${esc(s.id)}">+</button>
                                </span>
                              </span>` : ""}
                            <span class="ta-num-field">覆盖率
                              <span class="ta-stepper">
                                <button type="button" data-set-step="cov:-0.1:${esc(s.id)}">−</button>
                                <span>${Number(entry.coverage ?? 1).toFixed(1).replace(/\.0$/, "")}</span>
                                <button type="button" data-set-step="cov:0.1:${esc(s.id)}">+</button>
                              </span>
                            </span>
                          </div>
                        </div>
                        ${entry.loreOpen ? `<div class="ta-lore-box">${esc(s.lore)}</div>` : ""}
                      </div>`;
                  }).join("")}
                </div>` : ""}
            </div>` : ""}
        </div>
      </section>`;
  }

  function renderModal() {
    if (!state.modalOpen) return "";
    const mateCount = state.slots.filter(Boolean).length;
    const weCount = state.selectedWEngines.length;
    const setCount = state.selectedSets.length;
    const missingWeWarn = mateCount > 0 && weCount === 0;
    const missingSetWarn = mateCount > 0 && setCount === 0;

    return `
      <div class="m-backdrop" data-modal-backdrop>
        <div class="m-dialog ta-dialog" role="dialog" aria-modal="true" aria-label="配置队伍与装备增益">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">配置队伍与装备增益</h2>
              ${state.toast ? `<span class="m-badge m-badge--green">${esc(state.toast)}</span>` : ""}
            </div>
            <div class="m-header-right">
              ${state.hasImportHistory ? `<button type="button" class="m-btn m-btn--sm" data-resync-import>重置为导入配置</button>` : ""}
              <button type="button" class="m-close" aria-label="关闭" data-close-modal>×</button>
            </div>
          </header>

          <div class="ta-body">
            ${renderTopRoster()}
            <div class="ta-split">
              ${renderLeftPane()}
              ${renderRightPane()}
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              <div class="ta-footer-summary">
                <span class="ta-status-pill ${mateCount > 0 ? "ta-status-pill--ok" : ""}">队友 ${mateCount}/2</span>
                <button type="button" class="ta-status-pill ta-status-pill--btn ${missingWeWarn ? "ta-status-pill--warn" : (weCount ? "ta-status-pill--ok" : "")}" data-jump-gear="wengine">
                  音擎 ${weCount ? `${weCount} 项` : "未选"}
                </button>
                <button type="button" class="ta-status-pill ta-status-pill--btn ${missingSetWarn ? "ta-status-pill--warn" : (setCount ? "ta-status-pill--ok" : "")}" data-jump-gear="disc4">
                  四件套 ${setCount ? `${setCount} 项` : "未选"}
                </button>
              </div>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" data-apply-modal>应用选择</button>
              <button type="button" class="m-btn ta-btn-relay" data-advance-env>${state.dirty ? "保存并去环境 Buff →" : "去环境 Buff →"}</button>
            </div>
          </footer>
        </div>
      </div>`;
  }

  function renderTeammatePickerCards(candidates, slot) {
    if (!candidates.length) {
      return `<div style="padding:28px 12px;text-align:center;color:var(--mut);font-size:12.5px">暂无匹配队友，可清空筛选条件</div>`;
    }
    return `<div class="ta-avatar-grid">${candidates.map(m => `
      <button type="button" class="ta-agent-card ${slot?.id === m.id ? "is-current" : ""}" data-pick-teammate="${esc(m.id)}">
        ${m.importSource ? `<span class="ta-agent-import-tag">已导入</span>` : ""}
        <img src="${esc(m.img)}" alt="">
        <span class="ta-agent-card-name">${esc(m.name)}</span>
        <span class="ta-agent-card-meta">
          <span class="ta-attr-dot" style="background:${ATTR_COLOR[m.attr] || "#94a3b8"}"></span>
          <span>${esc(SPEC_LABEL[m.spec] || m.spec)}</span>
        </span>
      </button>
    `).join("")}</div>`;
  }

  function renderWEnginePickerRows(list, selectedIds, teamSpecs) {
    if (!list.length) {
      return `<div style="padding:28px 12px;text-align:center;color:var(--mut);font-size:12.5px">暂无匹配音擎，可清空搜索词或切换特性</div>`;
    }
    return list.map(w => {
      const on = selectedIds.has(w.id);
      const rec = teamSpecs.includes(w.spec);
      return `
        <div class="ta-we-picker-row ${on ? "is-selected" : ""}" data-toggle-wengine="${esc(w.id)}">
          <input type="checkbox" class="ta-check" ${on ? "checked" : ""} aria-label="${esc(w.name)}">
          <img class="ta-wengine-icon" src="${esc(w.img)}" alt="">
          <span class="ta-wengine-copy">
            <span class="ta-wengine-name-line">
              <strong class="ta-wengine-name">${esc(w.name)}</strong>
              <span class="m-badge">${esc(w.rarity)} · ${esc(SPEC_LABEL[w.spec])}</span>
              ${rec ? `<span class="m-badge m-badge--accent">适配队伍</span>` : ""}
            </span>
            <span class="ta-wengine-eff">${esc(w.effectText(1, w.defaultStacks || 1))}</span>
          </span>
        </div>`;
    }).join("");
  }

  function updateTeammatePickerListOnly() {
    const wrap = document.querySelector("[data-picker-list-wrap]");
    if (!wrap) return;
    const idx = state.activeSlot;
    const slot = state.slots[idx];
    const otherId = state.slots[1 - idx]?.id || "";
    const needle = state.pickerQuery.trim().toLowerCase();
    const candidates = TEAMMATES.filter(m => {
      if (m.id === otherId) return false;
      if (state.pickerSpec !== "all" && m.spec !== state.pickerSpec) return false;
      if (state.pickerImportedOnly && !m.importSource) return false;
      if (!needle) return true;
      return `${m.name} ${m.aliases} ${SPEC_LABEL[m.spec] || ""}`.toLowerCase().includes(needle);
    });
    wrap.innerHTML = renderTeammatePickerCards(candidates, slot);
    const badge = document.querySelector("[data-picker-count]");
    if (badge) badge.textContent = `可选 ${candidates.length} 名`;
  }

  function updateWEnginePickerListOnly() {
    const wrap = document.querySelector("[data-we-list-wrap]");
    if (!wrap) return;
    const teamSpecs = currentTeamSpecs();
    const needle = state.weQuery.trim().toLowerCase();
    const selectedIds = new Set(state.selectedWEngines.map(w => w.id));
    let list = WENGINES.filter(w => {
      if (state.weSpec !== "all" && state.weSpec !== "recommended" && w.spec !== state.weSpec) return false;
      if (!needle) return true;
      return `${w.name} ${SPEC_LABEL[w.spec]} ${w.effectText(1, w.defaultStacks || 1)}`.toLowerCase().includes(needle);
    });
    if (state.weSpec === "recommended" && teamSpecs.length) {
      list = [...list].sort((a, b) => {
        const aMatch = teamSpecs.includes(a.spec) ? 0 : 1;
        const bMatch = teamSpecs.includes(b.spec) ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return (selectedIds.has(a.id) ? 0 : 1) - (selectedIds.has(b.id) ? 0 : 1);
      });
    }
    wrap.innerHTML = renderWEnginePickerRows(list, selectedIds, teamSpecs);
  }

  function closeAndRevert() {
    state.slots = clone(committed.slots);
    state.buffChecked = clone(committed.buffChecked);
    state.buffRuntime = clone(committed.buffRuntime);
    state.selectedWEngines = clone(committed.selectedWEngines);
    state.selectedSets = clone(committed.selectedSets);
    state.dirty = false;
    state.modalOpen = false;
    render();
  }

  function render() {
    const app = document.getElementById("app");
    const scrolls = captureScrollPositions(app);
    app.innerHTML = `<div class="wb-stage">${renderBackdropWithStep2Upgrade()}${renderModal()}</div>`;
    restoreScrollPositions(app, scrolls);
  }

  function pickTeammateIntoSlot(slotIdx, teammateId) {
    const m = byId(TEAMMATES, teammateId);
    if (!m) return;
    const prev = state.slots[slotIdx];
    if (prev && prev.id !== teammateId) {
      const prevM = byId(TEAMMATES, prev.id);
      prevM?.buffs.forEach(b => delete state.buffChecked[b.id]);
    }
    const cinema = m.importedCinema ?? 0;
    state.slots[slotIdx] = {
      id: m.id,
      cinema,
      loadoutId: m.importSource ? "import" : "",
      invalidLoadout: false,
      importSource: m.importSource || "",
    };
    m.buffs.forEach(b => {
      const on = b.cinema === 0 ? Boolean(b.defaultOn) : b.cinema <= cinema;
      state.buffChecked[b.id] = on;
      state.buffExpanded[b.id] = on;
      state.buffRuntime[b.id] = { coverage: b.coverage ?? 1, stacks: b.stacks ?? b.maxStacks ?? 1, sourceVal: b.sourceVal };
    });
    // 若导入角色自带团队音擎/四件套，自动同步并标来源
    if (m.importSource && m.importedWEngineId && !state.selectedWEngines.some(x => x.id === m.importedWEngineId)) {
      const w = byId(WENGINES, m.importedWEngineId);
      if (w) {
        state.selectedWEngines.push({
          id: w.id,
          refine: m.importedWEngineRefine || 1,
          coverage: 1,
          stacks: w.defaultStacks || 1,
          ownerName: `来自${m.name}`,
          expanded: false,
          loreOpen: false,
        });
      }
    }
    if (m.importSource && m.importedSetId && !state.selectedSets.some(x => x.id === m.importedSetId)) {
      const s = byId(DISC_SETS, m.importedSetId);
      if (s) {
        state.selectedSets.push({
          id: s.id,
          coverage: 1,
          stacks: s.defaultStacks || 1,
          ownerName: `来自${m.name}`,
          loreOpen: false,
        });
      }
    }
    state.leftMode = "buffs";
    state.pickerQuery = "";
    state.retainedSimIds.clear();
    state.dirty = true;
    state.toast = "";
    render();
  }

  function clearSlot(slotIdx) {
    const prev = state.slots[slotIdx];
    if (prev) {
      const m = byId(TEAMMATES, prev.id);
      m?.buffs.forEach(b => delete state.buffChecked[b.id]);
      // 移除归属该队友自动带入的装备，保留手动添加的装备
      state.selectedWEngines = state.selectedWEngines.filter(w => w.ownerName !== `来自${m?.name}`);
      state.selectedSets = state.selectedSets.filter(s => s.ownerName !== `来自${m?.name}`);
    }
    state.slots[slotIdx] = null;
    state.activeSlot = slotIdx;
    state.mobileTab = slotIdx === 0 ? "slot0" : "slot1";
    state.leftMode = "picker";
    state.dirty = true;
    render();
  }

  function flashSection(target) {
    state.flashTarget = target;
    render();
    const el = document.getElementById(target === "wengine" ? "sec-wengine" : "sec-disc4");
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setTimeout(() => {
      state.flashTarget = "";
    }, 900);
  }

  function openModalFor(opts = {}) {
    state.modalOpen = true;
    state.toast = "";
    if (typeof opts.slot === "number") {
      state.activeSlot = opts.slot;
      state.mobileTab = opts.slot === 0 ? "slot0" : "slot1";
      state.leftMode = state.slots[opts.slot] ? "buffs" : "picker";
      state.rightMode = "overview";
    } else if (opts.gear === "wengine") {
      if (isNarrow()) state.mobileTab = "wengine";
      state.rightMode = "wengine-picker";
    } else if (opts.gear === "disc4") {
      if (isNarrow()) state.mobileTab = "disc4";
      state.rightMode = "overview";
      state.flashTarget = "disc4";
    } else {
      state.leftMode = state.slots[state.activeSlot] ? "buffs" : "picker";
      state.rightMode = "overview";
    }
    render();
  }

  document.addEventListener("click", (e) => {
    const t = e.target;

    if (t.closest("[data-toggle-theme]")) {
      state.appearance = setAppearance(state.appearance === "dark" ? "light" : "dark");
      render();
      return;
    }
    if (t.closest("[data-reset-demo]")) {
      state = buildScenarioState(initScenario);
      committed = snapshotCommitted(state);
      setAppearance(state.appearance);
      render();
      return;
    }
    if (t.closest("[data-open-team-main]")) {
      openModalFor({});
      return;
    }
    const openSlotBtn = t.closest("[data-open-team-slot]");
    if (openSlotBtn) {
      openModalFor({ slot: Number(openSlotBtn.getAttribute("data-open-team-slot")) });
      return;
    }
    const openGearBtn = t.closest("[data-open-team-gear]");
    if (openGearBtn) {
      openModalFor({ gear: openGearBtn.getAttribute("data-open-team-gear") });
      return;
    }
    if (t.closest("[data-close-modal]") || t.matches("[data-modal-backdrop]")) {
      closeAndRevert();
      return;
    }
    if (t.closest("[data-apply-modal]")) {
      committed = snapshotCommitted(state);
      state.dirty = false;
      state.modalOpen = false;
      render();
      return;
    }
    if (t.closest("[data-advance-env]")) {
      if (state.dirty) committed = snapshotCommitted(state);
      state.dirty = false;
      state.toast = "已保存队伍配置，准备进入「第 3 步 · 环境 Buff」";
      render();
      return;
    }

    const clearBtn = t.closest("[data-clear-slot]");
    if (clearBtn) {
      e.stopPropagation();
      clearSlot(Number(clearBtn.getAttribute("data-clear-slot")));
      return;
    }
    const switchBtn = t.closest("[data-switch-slot]");
    if (switchBtn) {
      e.stopPropagation();
      const idx = Number(switchBtn.getAttribute("data-switch-slot"));
      state.activeSlot = idx;
      state.mobileTab = idx === 0 ? "slot0" : "slot1";
      state.leftMode = "picker";
      state.retainedSimIds.clear();
      render();
      return;
    }
    const selectSlotEl = t.closest("[data-select-slot]");
    if (selectSlotEl) {
      const idx = Number(selectSlotEl.getAttribute("data-select-slot"));
      state.activeSlot = idx;
      state.mobileTab = idx === 0 ? "slot0" : "slot1";
      state.leftMode = state.slots[idx] ? "buffs" : "picker";
      state.retainedSimIds.clear();
      render();
      return;
    }
    const mobileTabBtn = t.closest("[data-mobile-tab]");
    if (mobileTabBtn) {
      state.mobileTab = mobileTabBtn.getAttribute("data-mobile-tab");
      state.rightMode = "overview";
      render();
      return;
    }
    if (t.closest("[data-cancel-left-picker]")) {
      state.leftMode = "buffs";
      render();
      return;
    }
    const pickMateBtn = t.closest("[data-pick-teammate]");
    if (pickMateBtn) {
      pickTeammateIntoSlot(state.activeSlot, pickMateBtn.getAttribute("data-pick-teammate"));
      return;
    }
    const pickerSpecBtn = t.closest("[data-picker-spec]");
    if (pickerSpecBtn) {
      state.pickerSpec = pickerSpecBtn.getAttribute("data-picker-spec");
      render();
      return;
    }
    if (t.closest("[data-fix-loadout]")) {
      const idx = Number(t.closest("[data-fix-loadout]").getAttribute("data-fix-loadout"));
      const slot = state.slots[idx];
      if (slot) {
        slot.loadoutId = "import";
        slot.invalidLoadout = false;
        const m = byId(TEAMMATES, slot.id);
        if (m?.importedSetId && !state.selectedSets.some(x => x.id === m.importedSetId)) {
          const s = byId(DISC_SETS, m.importedSetId);
          if (s) state.selectedSets.push({ id: s.id, coverage: 1, stacks: s.defaultStacks || 1, ownerName: `来自${m.name}`, loreOpen: false });
        }
        state.dirty = true;
        render();
      }
      return;
    }
    const toggleBuffEl = t.closest("[data-toggle-buff]");
    if (toggleBuffEl) {
      const id = toggleBuffEl.getAttribute("data-toggle-buff");
      const next = !state.buffChecked[id];
      const activeMate = byId(TEAMMATES, state.slots[state.activeSlot]?.id);
      const b = activeMate?.buffs.find(x => x.id === id);
      if (b && b.cinema > (state.slots[state.activeSlot]?.cinema ?? 0) && !next) {
        state.retainedSimIds.add(id);
      }
      state.buffChecked[id] = next;
      state.buffExpanded[id] = next;
      state.dirty = true;
      render();
      return;
    }
    const expandBuffBtn = t.closest("[data-expand-buff]");
    if (expandBuffBtn) {
      const id = expandBuffBtn.getAttribute("data-expand-buff");
      state.buffExpanded[id] = !state.buffExpanded[id];
      render();
      return;
    }
    const loreBuffBtn = t.closest("[data-lore-buff]");
    if (loreBuffBtn) {
      const id = loreBuffBtn.getAttribute("data-lore-buff");
      state.buffLoreOpen[id] = !state.buffLoreOpen[id];
      render();
      return;
    }
    const higherBtn = t.closest("[data-toggle-higher]");
    if (higherBtn) {
      const mid = higherBtn.getAttribute("data-toggle-higher");
      state.higherCinemaOpen[mid] = !state.higherCinemaOpen[mid];
      render();
      return;
    }
    const buffStepBtn = t.closest("[data-buff-step]");
    if (buffStepBtn) {
      const [kind, deltaStr, id] = buffStepBtn.getAttribute("data-buff-step").split(":");
      const delta = Number(deltaStr);
      const rt = state.buffRuntime[id] || { coverage: 1, stacks: 1, sourceVal: 3500 };
      if (kind === "cov") rt.coverage = Math.max(0, Math.min(1, Math.round((rt.coverage + delta) * 10) / 10));
      if (kind === "stacks") rt.stacks = Math.max(0, Math.min(3, (rt.stacks ?? 1) + delta));
      if (kind === "src") rt.sourceVal = Math.max(1000, Math.min(5000, (rt.sourceVal ?? 3500) + delta));
      state.buffRuntime[id] = rt;
      state.dirty = true;
      render();
      return;
    }

    // 右栏音擎与四件套
    if (t.closest("[data-toggle-sync-notes]")) {
      state.syncNotesOpen = !state.syncNotesOpen;
      render();
      return;
    }
    if (t.closest("[data-open-we-picker]")) {
      state.rightMode = "wengine-picker";
      state.weSpec = currentTeamSpecs().length ? "recommended" : "all";
      render();
      return;
    }
    if (t.closest("[data-close-we-picker]")) {
      state.rightMode = "overview";
      render();
      return;
    }
    const weSpecBtn = t.closest("[data-we-spec]");
    if (weSpecBtn) {
      state.weSpec = weSpecBtn.getAttribute("data-we-spec");
      render();
      return;
    }
    const toggleWeRow = t.closest("[data-toggle-wengine]");
    if (toggleWeRow) {
      const id = toggleWeRow.getAttribute("data-toggle-wengine");
      const exists = state.selectedWEngines.findIndex(x => x.id === id);
      if (exists >= 0) {
        state.selectedWEngines.splice(exists, 1);
      } else {
        const w = byId(WENGINES, id);
        state.selectedWEngines.push({
          id,
          refine: 1,
          coverage: 1,
          stacks: w?.defaultStacks || 1,
          ownerName: "手动添加",
          expanded: false,
          loreOpen: false,
        });
      }
      state.dirty = true;
      render();
      return;
    }
    const expandWeBtn = t.closest("[data-expand-we]");
    if (expandWeBtn) {
      const id = expandWeBtn.getAttribute("data-expand-we");
      const entry = state.selectedWEngines.find(x => x.id === id);
      if (entry) entry.expanded = !entry.expanded;
      render();
      return;
    }
    const loreWeBtn = t.closest("[data-we-lore]");
    if (loreWeBtn) {
      const id = loreWeBtn.getAttribute("data-we-lore");
      const entry = state.selectedWEngines.find(x => x.id === id);
      if (entry) entry.loreOpen = !entry.loreOpen;
      render();
      return;
    }
    const remWeBtn = t.closest("[data-remove-we]");
    if (remWeBtn) {
      const id = remWeBtn.getAttribute("data-remove-we");
      state.selectedWEngines = state.selectedWEngines.filter(x => x.id !== id);
      state.dirty = true;
      render();
      return;
    }
    const weStepBtn = t.closest("[data-we-step]");
    if (weStepBtn) {
      const [kind, deltaStr, id] = weStepBtn.getAttribute("data-we-step").split(":");
      const delta = Number(deltaStr);
      const entry = state.selectedWEngines.find(x => x.id === id);
      const w = byId(WENGINES, id);
      if (entry) {
        if (kind === "cov") entry.coverage = Math.max(0, Math.min(1, Math.round((entry.coverage + delta) * 10) / 10));
        if (kind === "stacks") entry.stacks = Math.max(0, Math.min(w?.maxStacks || 10, (entry.stacks ?? 1) + delta));
        state.dirty = true;
        render();
      }
      return;
    }
    const toggleSetBtn = t.closest("[data-toggle-set]");
    if (toggleSetBtn) {
      const id = toggleSetBtn.getAttribute("data-toggle-set");
      const idx = state.selectedSets.findIndex(x => x.id === id);
      if (idx >= 0) {
        state.selectedSets.splice(idx, 1);
      } else {
        const s = byId(DISC_SETS, id);
        state.selectedSets.push({
          id,
          coverage: 1,
          stacks: s?.defaultStacks || 1,
          ownerName: "手动添加",
          loreOpen: false,
        });
      }
      state.dirty = true;
      render();
      return;
    }
    const loreSetBtn = t.closest("[data-set-lore]");
    if (loreSetBtn) {
      const id = loreSetBtn.getAttribute("data-set-lore");
      const entry = state.selectedSets.find(x => x.id === id);
      if (entry) entry.loreOpen = !entry.loreOpen;
      render();
      return;
    }
    const setStepBtn = t.closest("[data-set-step]");
    if (setStepBtn) {
      const [kind, deltaStr, id] = setStepBtn.getAttribute("data-set-step").split(":");
      const delta = Number(deltaStr);
      const entry = state.selectedSets.find(x => x.id === id);
      const s = byId(DISC_SETS, id);
      if (entry) {
        if (kind === "cov") entry.coverage = Math.max(0, Math.min(1, Math.round((entry.coverage + delta) * 10) / 10));
        if (kind === "stacks") entry.stacks = Math.max(0, Math.min(s?.maxStacks || 3, (entry.stacks ?? 1) + delta));
        state.dirty = true;
        render();
      }
      return;
    }
    const jumpBtn = t.closest("[data-jump-gear]");
    if (jumpBtn) {
      const target = jumpBtn.getAttribute("data-jump-gear");
      if (target === "wengine") {
        state.rightMode = state.selectedWEngines.length ? "overview" : "wengine-picker";
        if (isNarrow()) state.mobileTab = "wengine";
        if (state.rightMode === "overview") flashSection("wengine");
        else render();
      } else {
        state.rightMode = "overview";
        if (isNarrow()) state.mobileTab = "disc4";
        flashSection("disc4");
      }
      return;
    }
    if (t.closest("[data-resync-import]")) {
      state.slots.forEach((slot) => {
        if (!slot) return;
        const m = byId(TEAMMATES, slot.id);
        if (!m || !m.importSource) return;
        slot.cinema = m.importedCinema ?? 0;
        slot.loadoutId = "import";
        slot.invalidLoadout = false;
        m.buffs.forEach(b => {
          const on = b.cinema === 0 ? Boolean(b.defaultOn) : b.cinema <= slot.cinema;
          state.buffChecked[b.id] = on;
          state.buffExpanded[b.id] = on;
        });
      });
      state.retainedSimIds.clear();
      state.toast = "已按当前槽位恢复导入配置（草稿态）";
      state.dirty = true;
      render();
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-cinema-select]")) {
      const idx = Number(t.getAttribute("data-cinema-select"));
      const lv = Number(t.value);
      const slot = state.slots[idx];
      if (!slot) return;
      slot.cinema = lv;
      const m = byId(TEAMMATES, slot.id);
      m?.buffs.forEach(b => {
        if (b.cinema > 0) {
          state.buffChecked[b.id] = b.cinema <= lv;
          state.buffExpanded[b.id] = b.cinema <= lv;
        }
      });
      state.retainedSimIds.clear();
      state.dirty = true;
      render();
      return;
    }
    if (t.matches("[data-loadout-select]")) {
      const idx = Number(t.getAttribute("data-loadout-select"));
      const slot = state.slots[idx];
      if (!slot) return;
      slot.loadoutId = t.value;
      slot.invalidLoadout = t.value === "expired";
      state.dirty = true;
      render();
      return;
    }
    if (t.matches("[data-we-refine]")) {
      const id = t.getAttribute("data-we-refine");
      const entry = state.selectedWEngines.find(x => x.id === id);
      if (entry) {
        entry.refine = Number(t.value);
        state.dirty = true;
        render();
      }
      return;
    }
    if (t.matches("[data-picker-imported]")) {
      state.pickerImportedOnly = Boolean(t.checked);
      render();
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("[data-picker-search]")) {
      state.pickerQuery = t.value;
      updateTeammatePickerListOnly();
      return;
    }
    if (t.matches("[data-we-search]")) {
      state.weQuery = t.value;
      updateWEnginePickerListOnly();
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target?.matches?.("[data-select-slot]")) {
      e.preventDefault();
      e.target.click();
      return;
    }
    if (e.key === "Escape" && state.modalOpen) {
      e.preventDefault();
      if (state.rightMode === "wengine-picker") {
        state.rightMode = "overview";
        render();
        return;
      }
      if (state.leftMode === "picker" && state.slots[state.activeSlot]) {
        state.leftMode = "buffs";
        render();
        return;
      }
      closeAndRevert();
    }
  });

  window.addEventListener("resize", () => render());
  render();
})();
