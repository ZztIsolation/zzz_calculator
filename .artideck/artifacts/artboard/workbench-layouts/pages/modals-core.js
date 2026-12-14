/* v3.1 核心三配置弹窗交互画板：角色与装备 / 队伍配置（主从双栏）/ 环境与其他 Buff
 * 第二轮精修：
 * - 按 agentId 独立持久化 committedByAgent（应用后切换回切保留改动，放弃则还原）
 * - 统一保存/切换失败拦截（首败阻断切换保草稿，点重试即成功；测试开关置入弹窗内不藏遮罩后）
 * - 挽昼使用真实头像 sunbringer.webp，补齐音擎等级与艾莲潜能影像 P0-P6
 * - 队友按当前槽位已导入状态重置（无导入禁用、绝不凭空加人或复制）；影画下调即时过滤高影增益；同主角色音擎禁用勾选并纠偏计数
 * - 搜索/输入局部刷新列表容器 + 尊重中文输入法 composition，零丢焦/零吞字 + 保留列表滚动；支持 Esc 关闭与焦点返回
 */
(function () {
  const {
    getProp,
    esc,
    setAppearance,
    captureScrollPositions,
    restoreScrollPositions,
    renderWorkbenchBackdrop,
  } = window.ModalsV31;

  const AGENT_CATALOG = {
    sunbringer: {
      id: "sunbringer",
      name: "挽昼",
      meta: "S · 火 · 锋御",
      img: "media/sunbringer.webp",
      hasPotential: false,
      defaultConfig: {
        level: 60,
        cinema: 2,
        potential: null,
        core: "F",
        wEngineId: "cinder_dream",
        wEngineLevel: 60,
        refine: 1,
        skills: [12, 11, 12, 12, 12],
        selectedIds: ["sb_core", "sb_add", "sb_m2", "we_cinder"],
      },
      wEngines: [
        {
          id: "cinder_dream",
          name: "烬炎梦火",
          buff: {
            id: "we_cinder",
            name: "烬炎梦火 · 炽焰铸锋",
            summary: "防御力 +30% · 锐暴伤害 +25%",
            effects: [
              { id: "e1", text: "装备者局内防御力 +30%", coverage: 1 },
              { id: "e2", text: "触发锐暴时，锐暴伤害 +25%", coverage: 1 },
            ],
            desc: "发动强化特殊技或终结技后获得 15 秒炽锋状态。",
          },
        },
        {
          id: "crimson_vow",
          name: "猩红誓约",
          buff: {
            id: "we_crimson",
            name: "猩红誓约 · 灼痕叠锋",
            summary: "火属性伤害 +20% · 暴击率 +12%",
            effects: [{ id: "e1", text: "火属性伤害 +20%，暴击率 +12%", coverage: 0.9 }],
            desc: "命中处于炽燃状态的敌人时生效（切换音擎即时联动增益）。",
          },
        },
      ],
      selfBuffs: [
        {
          id: "sb_core",
          minCinema: 0,
          name: "核心被动 · 烬锋凝铸",
          summary: "局内防御力 +24% · 锐暴率 +18%",
          effects: [
            { id: "e1", text: "持有烬痕时局内防御力 +24%", coverage: 1 },
            { id: "e2", text: "普通攻击与终结技锐暴率 +18%", coverage: 1 },
          ],
          desc: "依据核心技 F 自动换算，积攒烬痕后触发额外烬灭结算。",
          stacks: { label: "烬痕层数", value: 3, max: 3 },
        },
        {
          id: "sb_add",
          minCinema: 0,
          name: "额外能力 · 炉心余响",
          summary: "火属性增伤 +20%",
          effects: [{ id: "e1", text: "队内存在火属性或支援角色时，火属性伤害 +20%", coverage: 1 }],
          desc: "满足组队条件常驻生效。",
        },
        {
          id: "sb_m2",
          minCinema: 2,
          name: "2 影 · 烬骨回响",
          summary: "锐化增伤 +10% · 无视防御 +12%",
          effects: [
            { id: "e1", text: "锐化伤害提升 10%", coverage: 1 },
            { id: "e2", text: "烬灭结算无视目标 12% 防御", coverage: 1 },
          ],
          desc: "2 影解锁；影画降至 0/1 影时自动隐藏并移出已选。",
        },
        {
          id: "sb_m6",
          minCinema: 6,
          name: "6 影 · 终焰裁决",
          summary: "追加烬灭结算 · 锐暴伤害 +35%",
          effects: [{ id: "e1", text: "每次终结技额外触发一次追加烬灭，锐暴伤害 +35%", coverage: 1 }],
          desc: "6 影解锁；高影画专属结算。",
        },
      ],
    },
    ellen: {
      id: "ellen",
      name: "艾莲",
      meta: "S · 冰 · 强攻",
      img: "media/ellen_joe.webp",
      hasPotential: true,
      defaultConfig: {
        level: 60,
        cinema: 1,
        potential: 6,
        core: "F",
        wEngineId: "deep_sea",
        wEngineLevel: 60,
        refine: 1,
        skills: [12, 8, 7, 12, 12],
        selectedIds: ["ellen_core", "ellen_add", "ellen_m1", "we_deep"],
      },
      wEngines: [
        {
          id: "deep_sea",
          name: "深海访客",
          buff: {
            id: "we_deep",
            name: "深海访客 · 诸洋之王",
            summary: "冰伤 +25% · 暴击率 +20%",
            effects: [
              { id: "e1", text: "冰属性伤害 +25%", coverage: 1 },
              { id: "e2", text: "普攻与冲刺命中后暴击率 +20%", coverage: 0.9 },
            ],
            desc: "普通攻击与冲刺攻击分别提供 10% 暴击率。",
          },
        },
        {
          id: "starlight",
          name: "星徽引擎",
          buff: {
            id: "we_starlight",
            name: "星徽引擎 · 闪耀支援",
            summary: "局内攻击力 +19.2%",
            effects: [{ id: "e1", text: "发动闪避反击或快速支援时局内攻击力 +19.2%", coverage: 0.8 }],
            desc: "切换音擎即时联动增益。",
          },
        },
      ],
      selfBuffs: [
        {
          id: "ellen_core",
          minCinema: 0,
          name: "核心被动 · 凛冽冰锋",
          summary: "急冻普攻暴伤 +100%",
          effects: [{ id: "e1", text: "消耗急冻充能时，普攻与冲刺暴击伤害 +100%", coverage: 1 }],
          desc: "艾莲核心定向暴击伤害加成。",
        },
        {
          id: "ellen_add",
          minCinema: 0,
          name: "额外能力 · 风暴潮",
          summary: "冰属性增伤 +30%",
          effects: [{ id: "e1", text: "造成冰属性伤害后叠层，满层冰伤 +30%", coverage: 1 }],
          desc: "每层 +3%，最多 10 层。",
          stacks: { label: "风暴潮层数", value: 10, max: 10 },
        },
        {
          id: "ellen_m1",
          minCinema: 1,
          name: "1 影 · 冰川预兆",
          summary: "暴击率 +12%",
          effects: [{ id: "e1", text: "每消耗 1 点急冻充能暴击率 +2%，最高 +12%", coverage: 1 }],
          desc: "1 影解锁，最多 6 层。",
          stacks: { label: "层数", value: 6, max: 6 },
        },
      ],
    },
    alice: {
      id: "alice",
      name: "爱丽丝",
      meta: "S · 物理 · 异常",
      img: "media/alice_thymefield.png",
      hasPotential: false,
      defaultConfig: {
        level: 60,
        cinema: 0,
        potential: null,
        core: "F",
        wEngineId: "tenfold_star",
        wEngineLevel: 60,
        refine: 1,
        skills: [11, 10, 10, 12, 12],
        selectedIds: ["alice_core", "we_tenfold"],
      },
      wEngines: [
        {
          id: "tenfold_star",
          name: "十方锻星",
          buff: {
            id: "we_tenfold",
            name: "十方锻星 · 破界辉芒",
            summary: "异常精通 +60 · 异常增伤 +25%",
            effects: [{ id: "e1", text: "异常精通 +60，异常伤害 +25%", coverage: 1 }],
            desc: "专属异常音擎，提升强击与乱流结算。",
          },
        },
      ],
      selfBuffs: [
        {
          id: "alice_core",
          minCinema: 0,
          name: "核心被动 · 星辉共鸣",
          summary: "乱流增伤 +18% · 异常积蓄效率 +20%",
          effects: [{ id: "e1", text: "触发乱流时乱流增伤 +18%", coverage: 1 }],
          desc: "强化爱丽丝核心灼烧乱流伤害。",
        },
      ],
    },
  };

  const TEAMMATE_CATALOG = {
    liuyin: {
      id: "liuyin",
      name: "琉音",
      meta: "支援 · 冰",
      img: "media/liuyin.png",
      importedCinema: 0,
      hasImportedPanel: true,
      importedLoadout: "导入配装 · 琉音（展柜）",
      importedSourceValues: { tm_liuyin_atk: 3420 },
      loadouts: ["导入配装 · 琉音（展柜）", "静听嘉音辅助套", "手动覆盖数值"],
      buffs: [
        {
          id: "tm_liuyin_atk",
          minCinema: 0,
          name: "核心技 · 谐振加护",
          summary: "全队局内攻击力 +1,050 · 增伤 +20%",
          effects: [
            { id: "e1", text: "按琉音初始攻击力转化全队局内攻击力 +1,050", coverage: 1 },
            { id: "e2", text: "处于和鸣状态时，全队造成伤害 +20%", coverage: 0.9 },
          ],
          desc: "基于已导入的琉音局外面板自动计算转化值，可手动调整覆盖率。",
          sourceVal: { label: "琉音局外攻击力", value: 3420 },
        },
        {
          id: "tm_liuyin_crit",
          minCinema: 0,
          name: "额外能力 · 尾音延绵",
          summary: "全队暴击伤害 +25%",
          effects: [{ id: "e1", text: "快速支援入场后 15 秒内全队暴击伤害 +25%", coverage: 0.85 }],
          desc: "失衡期连携轴基本全程覆盖。",
        },
        {
          id: "tm_liuyin_m1",
          minCinema: 1,
          name: "1 影 · 减抗和弦",
          summary: "目标全属性抗性 -18%",
          effects: [{ id: "e1", text: "目标全属性抗性降低 18%", coverage: 1 }],
          desc: "1 影解锁团队减抗。",
        },
      ],
    },
    qianxia: {
      id: "qianxia",
      name: "千夏",
      meta: "击破 · 火",
      img: "media/qianxia.png",
      importedCinema: 2,
      hasImportedPanel: false,
      importedLoadout: null,
      importedSourceValues: {},
      loadouts: ["手动配置（缺导入面板）"],
      buffs: [
        {
          id: "tm_qianxia_stun",
          minCinema: 0,
          name: "核心技 · 灼脉易伤",
          summary: "失衡易伤倍率 +35% · 火抗 -15%",
          effects: [
            { id: "e1", text: "敌人失衡易伤倍率提升 35%", coverage: 1 },
            { id: "e2", text: "目标火属性抗性降低 15%", coverage: 1 },
          ],
          desc: "当前账号未导入千夏面板，来源数值按手动录入值参与计算。",
          sourceVal: { label: "千夏冲击力（手动）", value: 194 },
        },
        {
          id: "tm_qianxia_m2",
          minCinema: 2,
          name: "2 影 · 余烬牵引",
          summary: "全队火伤 +18% · 减防 12%",
          effects: [{ id: "e1", text: "失衡期间目标防御力降低 12%，全队火伤 +18%", coverage: 0.9 }],
          desc: "2 影解锁；影画低于 2 影时自动过滤且不计入已选。",
        },
      ],
    },
    yixuan: {
      id: "yixuan",
      name: "仪玄",
      meta: "命破 · 以太",
      img: "media/yixuan.png",
      importedCinema: 0,
      hasImportedPanel: true,
      importedLoadout: "导入配装 · 仪玄（展柜）",
      importedSourceValues: {},
      loadouts: ["导入配装 · 仪玄（展柜）", "手动覆盖数值"],
      buffs: [
        {
          id: "tm_yixuan_dmg",
          minCinema: 0,
          name: "核心技 · 玄印共鸣",
          summary: "全队增伤 +24%",
          effects: [{ id: "e1", text: "释放玄印后全队伤害提升 24%", coverage: 0.8 }],
          desc: "适合速切双核队伍。",
        },
      ],
    },
  };

  const SHARED_WENGINES = [
    {
      id: "swe_kaboom",
      wEngineId: "kaboom",
      name: "好斗的阿炮",
      specialty: "支援",
      effectGroup: "攻击",
      refine: 5,
      summary: "全队局内攻击力 +16%（满层）",
      desc: "友方单位攻击命中敌人时全队攻击力 +4%，最多叠加 4 层。",
    },
    {
      id: "swe_cinder_dup",
      wEngineId: "cinder_dream",
      name: "烬炎梦火（团队示例）",
      specialty: "锋御",
      effectGroup: "增伤",
      refine: 1,
      summary: "全队火伤 +12%（同名音擎不可叠加）",
      desc: "当主角色实际装备「烬炎梦火」时自动禁用勾选并排除在计数外；切换主角色音擎后恢复可选。",
    },
    {
      id: "swe_vault",
      wEngineId: "vault",
      name: "聚宝箱",
      specialty: "支援",
      effectGroup: "增伤",
      refine: 5,
      summary: "全队对目标伤害 +24%",
      desc: "造成以太伤害或发动强化特殊技后 2 秒内提升全队伤害。",
    },
  ];

  const SHARED_DISC4 = [
    {
      id: "sd4_astral",
      name: "静听嘉音 · 4 件套",
      effectGroup: "增伤",
      summary: "全队增伤 +24%（3 层嘉音）",
      desc: "通过快速支援叠层，每层提供 8% 伤害加成，最多 3 层。",
      stacks: { label: "嘉音层数", value: 3, max: 3 },
    },
    {
      id: "sd4_swing",
      name: "摇摆爵士 · 4 件套",
      effectGroup: "增伤",
      summary: "全队增伤 +15%",
      desc: "发动连携技或终结技后，全队造成的伤害提升 15%，持续 12 秒。",
    },
    {
      id: "sd4_proto",
      name: "原始朋克 · 4 件套",
      effectGroup: "增伤",
      summary: "全队增伤 +15%",
      desc: "发动招架支援或回避支援时，全队伤害提升 15%，持续 10 秒。",
    },
  ];

  const FIELD_BUFFS = [
    {
      id: "fb_26_fire",
      version: "2.6",
      period: "2.6 上半 · 危局强袭战",
      effectGroup: "增伤",
      name: "炽焰回响 · 危局场地",
      summary: "火伤 +25% · 失衡易伤 +20%",
      desc: "代理人造成火属性伤害或触发锐暴时，火属性伤害提升 25%，敌人失衡易伤倍率额外提高 20%。",
    },
    {
      id: "fb_26_anom",
      version: "2.6",
      period: "2.6 下半 · 式舆防卫战",
      effectGroup: "异常",
      name: "相位紊流 · 剧变节点",
      summary: "异常精通 +45 · 紊乱伤害 +30%",
      desc: "施加属性异常后全队异常精通提升 45 点，紊乱与乱流结算伤害提升 30%。",
    },
    {
      id: "fb_27_crit",
      version: "2.7",
      period: "2.7 上半 · 危局强袭战",
      effectGroup: "暴伤",
      name: "霜星交响 · 危局场地",
      summary: "暴击伤害 +30% · 无视防御 +15%",
      desc: "发动终结技后 15 秒内全队暴击伤害提升 30%，攻击无视目标 15% 防御力。",
    },
    {
      id: "fb_27_def",
      version: "2.7",
      period: "2.7 下半 · 式舆防卫战",
      effectGroup: "防御",
      name: "铁壁反击 · 剧变节点",
      summary: "防御力 +20% · 锐化伤害 +18%",
      desc: "锋御与防护角色局内防御力提升 20%，锐化伤害提升 18%。",
    },
  ];

  const BOSS_BUFFS = [
    {
      id: "bb_26_typhon",
      version: "2.6",
      period: "2.6 上半 · 危局强袭战",
      name: "提丰 · 破坏者（操作分机制）",
      modeled: true,
      weak: ["火", "电"],
      resist: ["冰"],
      def: "953",
      appearances: "危局 2.6 上半 1 路",
      summary: "招架 3 次后目标全伤易伤 +25%",
      desc: "招架其三连重击并打断充能后，Boss 进入过热易伤，承受伤害提升 25%（参与计算）。",
    },
    {
      id: "bb_27_bringer",
      version: "2.7",
      period: "2.7 上半 · 危局强袭战",
      name: "牲鬼 · 布林格（颂歌护盾）",
      modeled: true,
      weak: ["冰"],
      resist: ["物理"],
      def: "953",
      appearances: "危局 2.7 上半 2 路",
      summary: "击破颂歌之手后冰伤承受 +20%",
      desc: "破坏颂歌吟唱后削弱目标抗性并获得操作分（参与计算）。",
    },
    {
      id: "bb_27_pompey",
      version: "2.7",
      period: "2.7 上半 · 危局强袭战",
      name: "霸主侵蚀体 · 庞培（二阶段动作说明）",
      modeled: false,
      weak: ["火"],
      resist: ["电"],
      def: "953",
      appearances: "危局 2.7 上半 3 路",
      summary: "仅记录转阶段无敌帧与极限闪避窗口，不直接叠加数值乘区",
      desc: "提示：该条目仅作机制说明与弱抗速查，不计入伤害乘区；防御/抗性调整请用工作台「Boss 设置」。",
    },
  ];

  const SKILL_NAMES = ["普通攻击", "闪避", "支援技", "特殊技", "连携与终结"];
  const clone = v => JSON.parse(JSON.stringify(v));

  function makeCommittedAgent(agentId) {
    const meta = AGENT_CATALOG[agentId] || AGENT_CATALOG.sunbringer;
    return {
      agentId: meta.id,
      level: meta.defaultConfig.level,
      cinema: meta.defaultConfig.cinema,
      potential: meta.defaultConfig.potential,
      core: meta.defaultConfig.core,
      wEngineId: meta.defaultConfig.wEngineId,
      wEngineLevel: meta.defaultConfig.wEngineLevel,
      refine: meta.defaultConfig.refine,
      skills: [...meta.defaultConfig.skills],
      selectedIds: [...meta.defaultConfig.selectedIds],
      coverages: {},
      stacks: {},
    };
  }

  function buildInitialState() {
    const scenario = String(getProp("scenario", "normal"));
    const appearance = String(getProp("defaultMode", "light"));
    const modal = String(getProp("modal", "character"));
    const teamTarget = String(getProp("teamTarget", "slot1"));
    const envTab = String(getProp("envTab", "field"));

    const committedByAgent = {
      sunbringer: makeCommittedAgent("sunbringer"),
      ellen: makeCommittedAgent("ellen"),
      alice: makeCommittedAgent("alice"),
    };

    const activeAgentId = "sunbringer";
    const isEmptyTeam = scenario === "empty-team";
    const committedTeam = {
      slots: isEmptyTeam
        ? [null, null]
        : [
            {
              teammateId: "liuyin",
              cinema: 0,
              loadout: "导入配装 · 琉音（展柜）",
              source: "imported",
              manualOverride: false,
              selectedBuffIds: ["tm_liuyin_atk", "tm_liuyin_crit"],
              coverages: { "tm_liuyin_atk:e2": 0.9, "tm_liuyin_crit:e1": 0.85 },
              sourceValues: { tm_liuyin_atk: 3420 },
            },
            {
              teammateId: "qianxia",
              cinema: 2,
              loadout: "手动配置（缺导入面板）",
              source: "manual",
              manualOverride: true,
              selectedBuffIds: ["tm_qianxia_stun", "tm_qianxia_m2"],
              coverages: { "tm_qianxia_m2:e1": 0.9 },
              sourceValues: { tm_qianxia_stun: 194 },
            },
          ],
      sharedWEngineIds: isEmptyTeam ? [] : ["swe_kaboom"],
      sharedWEngineRefine: { swe_kaboom: 5, swe_cinder_dup: 1, swe_vault: 5 },
      sharedDisc4Ids: isEmptyTeam ? [] : ["sd4_astral"],
      sharedDisc4Stacks: { sd4_astral: 3 },
      notice: isEmptyTeam
        ? ""
        : "已按导入展柜同步队友 1（琉音）；队友 2（千夏）缺少展柜面板，沿用手动录入。",
    };

    const committedEnv = {
      selectedFieldId: scenario === "cross-period" ? "fb_26_fire" : "fb_27_def",
      selectedBossId: "bb_26_typhon",
      customBuffs: [
        {
          id: "cb_1",
          name: "测试临时火伤",
          targetKind: "skillType",
          skillScope: "终结技",
          stat: "火属性伤害加成%",
          value: 15,
        },
      ],
    };

    const charDraft = clone(committedByAgent[activeAgentId]);
    if (scenario === "unsaved-switch" || scenario === "save-error") {
      charDraft.skills = [12, 12, 12, 12, 12];
    }

    return {
      appearance,
      activeModal: modal,
      scenario,
      activeAgentId,
      committedByAgent,
      committedTeam,
      committedEnv,
      // 角色草稿
      charDraft,
      charPendingSwitchId: scenario === "unsaved-switch" ? "ellen" : "",
      charMoreOpen: false,
      charQuery: "",
      charExpanded: {},
      // 队伍草稿
      teamDraft: clone(committedTeam),
      teamTarget,
      teamQuery: "",
      teamEffectFilter: "全部",
      teamExpanded: {},
      teamResyncToast: "",
      // 环境草稿
      envDraft: clone(committedEnv),
      envTab,
      envVersion: scenario === "cross-period" ? "2.7" : "全部",
      envPeriod: "全部",
      envQuery: "",
      envEffectFilter: "全部",
      customForm: {
        name: "",
        targetKind: "all",
        skillScope: "普通攻击",
        stat: "通用伤害加成%",
        value: 20,
      },
      // 一次性的保存失败模拟：首败阻断并保草稿，点「重试保存」时自动恢复成功
      simulateNextSaveFail: false,
      saveErrorText: scenario === "save-error" ? "保存失败：本地存储写入被占用，您的角色草稿已完整保留，可直接重试。" : "",
      lastTriggerSelector: "",
      isComposing: false,
    };
  }

  let state = buildInitialState();

  function currentAgentMeta(agentId) {
    return AGENT_CATALOG[agentId] || AGENT_CATALOG.sunbringer;
  }

  function currentCommittedAgent() {
    return state.committedByAgent[state.activeAgentId];
  }

  function availableCharBuffs(draft) {
    const agent = currentAgentMeta(draft.agentId);
    const selfList = agent.selfBuffs.filter(b => draft.cinema >= b.minCinema);
    const we = agent.wEngines.find(w => w.id === draft.wEngineId) || agent.wEngines[0];
    return { selfList, wEngine: we, wEngineList: we ? [we.buff] : [] };
  }

  function availableTeammateBuffs(slot) {
    if (!slot) return [];
    const tm = TEAMMATE_CATALOG[slot.teammateId];
    return tm ? tm.buffs.filter(b => slot.cinema >= b.minCinema) : [];
  }

  function isSharedWEngineConflict(w) {
    return w.wEngineId === currentCommittedAgent().wEngineId;
  }

  function validSharedWEngineIds(td) {
    const valid = new Set(SHARED_WENGINES.filter(w => !isSharedWEngineConflict(w)).map(w => w.id));
    return [...new Set(td.sharedWEngineIds.filter(id => valid.has(id)))];
  }

  function sanitizeTeamDraft(td) {
    td.slots.forEach(slot => {
      if (!slot) return;
      const validIds = new Set(availableTeammateBuffs(slot).map(b => b.id));
      slot.selectedBuffIds = [...new Set(slot.selectedBuffIds.filter(id => validIds.has(id)))];
    });
    td.sharedWEngineIds = validSharedWEngineIds(td);
    td.sharedDisc4Ids = [...new Set(td.sharedDisc4Ids)];
  }

  function isCharDirty() {
    const baseline = state.committedByAgent[state.charDraft.agentId];
    return JSON.stringify(state.charDraft) !== JSON.stringify(baseline);
  }

  function isTeamDirty() {
    return JSON.stringify(state.teamDraft) !== JSON.stringify(state.committedTeam);
  }

  function isEnvDirty() {
    return JSON.stringify(state.envDraft) !== JSON.stringify(state.committedEnv);
  }

  function hasResettableImportedSlot(td) {
    return td.slots.some(s => s && TEAMMATE_CATALOG[s.teammateId]?.hasImportedPanel);
  }

  function tryCommitCharDraft() {
    if (state.simulateNextSaveFail) {
      state.simulateNextSaveFail = false;
      state.saveErrorText = "保存失败：本地存储写入被占用，您的角色草稿已完整保留，请点击「重试保存」。";
      return false;
    }
    state.committedByAgent[state.charDraft.agentId] = clone(state.charDraft);
    state.activeAgentId = state.charDraft.agentId;
    sanitizeTeamDraft(state.committedTeam);
    sanitizeTeamDraft(state.teamDraft);
    state.saveErrorText = "";
    return true;
  }

  function switchDraftToAgent(targetId) {
    state.activeAgentId = targetId;
    state.charDraft = clone(state.committedByAgent[targetId]);
    state.charPendingSwitchId = "";
    state.charMoreOpen = false;
    state.charQuery = "";
    state.saveErrorText = "";
    sanitizeTeamDraft(state.committedTeam);
    sanitizeTeamDraft(state.teamDraft);
  }

  function renderBuffCard(opts) {
    const {
      id,
      name,
      summary,
      effects = [],
      desc = "",
      selected = false,
      expanded = false,
      isRadio = false,
      infoOnly = false,
      disabledConflict = false,
      badges = [],
      coverageMap = {},
      stackDef = null,
      stackVal = null,
      sourceDef = null,
      sourceVal = null,
      extraTopHtml = "",
      scopeAttr = "",
    } = opts;

    const isOpen = expanded;
    const isBlocked = infoOnly || disabledConflict;
    return `
      <article class="m-buff ${selected ? "is-selected" : ""} ${isOpen ? "is-expanded" : ""} ${infoOnly ? "is-info-only" : ""} ${disabledConflict ? "is-disabled-conflict" : ""}">
        <div class="m-buff-head">
          ${infoOnly ? `<span class="m-buff-checkbox-ui" style="border-style:dashed;background:transparent;color:var(--mut)" aria-hidden="true">—</span>` : `
            <label class="m-buff-check-wrap ${disabledConflict ? "is-disabled" : ""}" title="${disabledConflict ? "与主角色同款音擎不可重复勾选" : selected ? "取消选择" : "选择"}">
              <input class="sr-only" type="checkbox" ${selected ? "checked" : ""} ${disabledConflict ? "disabled" : ""} data-toggle-buff="${esc(id)}" data-buff-scope="${esc(scopeAttr)}">
              <span class="m-buff-checkbox-ui ${isRadio ? "m-buff-checkbox-ui--radio" : ""}">${selected ? "✓" : ""}</span>
            </label>
          `}
          <button type="button" class="m-buff-title-btn" ${isBlocked ? `data-expand-buff="${esc(id)}"` : `data-toggle-buff="${esc(id)}"`} data-buff-scope="${esc(scopeAttr)}">
            <span class="m-buff-name">${esc(name)}</span>
            <span class="m-buff-summary">${esc(summary)}</span>
          </button>
          ${badges.map(b => `<span class="m-badge ${b.cls || ""}">${esc(b.text)}</span>`).join("")}
          <button type="button" class="m-buff-expand" data-expand-buff="${esc(id)}" data-buff-scope="${esc(scopeAttr)}" aria-label="${isOpen ? "收起详情" : "展开详情"}">${isOpen ? "▴" : "▾"}</button>
        </div>
        ${isOpen ? `
          <div class="m-buff-detail">
            ${extraTopHtml}
            ${effects.map(ef => {
              const covKey = `${id}:${ef.id}`;
              const covVal = coverageMap[covKey] ?? ef.coverage;
              return `
                <div class="m-buff-effect-row">
                  <span>${esc(ef.text)}</span>
                  ${ef.coverage !== undefined && !isBlocked ? `
                    <label class="m-inline-param">
                      <span>覆盖率</span>
                      <input type="number" min="0" max="1" step="0.05" value="${covVal}" ${selected ? "" : "disabled"} data-cov-key="${esc(covKey)}" data-buff-scope="${esc(scopeAttr)}">
                    </label>
                  ` : ""}
                </div>
              `;
            }).join("")}
            ${desc ? `<p class="m-buff-desc">${esc(desc)}</p>` : ""}
            ${(stackDef || sourceDef) ? `
              <div class="m-runtime-row">
                ${sourceDef ? `
                  <label class="m-inline-param">
                    <span>${esc(sourceDef.label)}</span>
                    <input type="number" step="10" value="${sourceVal ?? sourceDef.value}" data-src-key="${esc(id)}" data-buff-scope="${esc(scopeAttr)}">
                  </label>
                ` : ""}
                ${stackDef ? `
                  <label class="m-inline-param">
                    <span>${esc(stackDef.label)}（0-${stackDef.max}）</span>
                    <input type="number" min="0" max="${stackDef.max}" step="1" value="${stackVal ?? stackDef.value}" data-stack-key="${esc(id)}" data-buff-scope="${esc(scopeAttr)}">
                  </label>
                ` : ""}
              </div>
            ` : ""}
          </div>
        ` : ""}
      </article>
    `;
  }

  /* =========================
   * 局部列表片段渲染（支持输入时零重建 <input> 与零断 IME）
   * ========================= */
  function renderCharListHtml() {
    const d = state.charDraft;
    const { selfList, wEngineList } = availableCharBuffs(d);
    const q = state.charQuery.trim().toLowerCase();
    const filterFn = item => !q || item.name.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q);
    const visSelf = selfList.filter(filterFn);
    const visWe = wEngineList.filter(filterFn);

    return `
      <section>
        <div class="m-section-head">
          <h3 class="m-section-title">角色自身增益 <span class="m-badge">${visSelf.filter(b => d.selectedIds.includes(b.id)).length}/${visSelf.length}</span></h3>
          <span style="font-size:11.5px;color:var(--mut)">影画变更自动联动可用增益</span>
        </div>
        <div class="m-buff-list">
          ${visSelf.length ? visSelf.map(b => {
            const selected = d.selectedIds.includes(b.id);
            const expanded = state.charExpanded[b.id] !== undefined ? state.charExpanded[b.id] : selected;
            return renderBuffCard({
              id: b.id,
              name: b.name,
              summary: b.summary,
              effects: b.effects,
              desc: b.desc,
              selected,
              expanded,
              coverageMap: d.coverages,
              stackDef: b.stacks,
              stackVal: d.stacks[b.id],
              badges: b.minCinema > 0 ? [{ text: `${b.minCinema} 影`, cls: "m-badge--accent" }] : [],
              scopeAttr: "char",
            });
          }).join("") : `<div style="padding:14px;text-align:center;color:var(--mut);font-size:12px">无匹配的自身增益</div>`}
        </div>
      </section>

      <section>
        <div class="m-section-head">
          <h3 class="m-section-title">装备音擎增益 <span class="m-badge">${visWe.filter(b => d.selectedIds.includes(b.id)).length}/${visWe.length}</span></h3>
          <span style="font-size:11.5px;color:var(--mut)">Lv.${d.wEngineLevel} · ${d.refine} 精</span>
        </div>
        <div class="m-buff-list">
          ${visWe.length ? visWe.map(b => {
            const selected = d.selectedIds.includes(b.id);
            const expanded = state.charExpanded[b.id] !== undefined ? state.charExpanded[b.id] : selected;
            return renderBuffCard({
              id: b.id,
              name: b.name,
              summary: b.summary,
              effects: b.effects,
              desc: b.desc,
              selected,
              expanded,
              coverageMap: d.coverages,
              badges: [{ text: "音擎" }],
              scopeAttr: "char",
            });
          }).join("") : `<div style="padding:14px;text-align:center;color:var(--mut);font-size:12px">无匹配的音擎增益</div>`}
        </div>
      </section>
    `;
  }

  function renderTeamSharedListHtml() {
    const td = state.teamDraft;
    const q = state.teamQuery.trim().toLowerCase();
    if (state.teamTarget === "wengine") {
      const filtered = SHARED_WENGINES.filter(w =>
        (!q || w.name.toLowerCase().includes(q) || w.summary.toLowerCase().includes(q))
        && (state.teamEffectFilter === "全部" || w.effectGroup === state.teamEffectFilter));
      if (!filtered.length) return `<div style="padding:20px;text-align:center;color:var(--mut)">无匹配的队友音擎</div>`;
      return filtered.map(w => {
        const conflict = isSharedWEngineConflict(w);
        const selected = !conflict && td.sharedWEngineIds.includes(w.id);
        const expKey = `we:${w.id}`;
        const expanded = state.teamExpanded[expKey] !== undefined ? state.teamExpanded[expKey] : (selected || conflict);
        const refine = td.sharedWEngineRefine[w.id] ?? w.refine;
        const badges = [{ text: w.specialty }];
        if (conflict) badges.push({ text: "同主角色音擎 · 不可勾选", cls: "m-badge--amber" });
        return renderBuffCard({
          id: w.id,
          name: w.name,
          summary: w.summary,
          desc: w.desc,
          selected,
          expanded,
          disabledConflict: conflict,
          badges,
          scopeAttr: "sharedWEngine",
          extraTopHtml: `
            <div class="m-runtime-row">
              <label class="m-inline-param">
                <span>精修等级</span>
                <select class="m-select m-select--sm" style="width:80px" ${conflict ? "disabled" : ""} data-swe-refine="${esc(w.id)}">
                  ${[1, 2, 3, 4, 5].map(r => `<option value="${r}" ${r === refine ? "selected" : ""}>${r} 精</option>`).join("")}
                </select>
              </label>
              ${conflict ? `<span class="m-badge m-badge--amber">主角色当前已装备同名音擎，系统自动禁止重复计入</span>` : ""}
            </div>
          `,
        });
      }).join("");
    }
    const filtered = SHARED_DISC4.filter(s => !q || s.name.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q));
    if (!filtered.length) return `<div style="padding:20px;text-align:center;color:var(--mut)">无匹配的队友 4 件套</div>`;
    return filtered.map(s => {
      const selected = td.sharedDisc4Ids.includes(s.id);
      const expKey = `d4:${s.id}`;
      const expanded = state.teamExpanded[expKey] !== undefined ? state.teamExpanded[expKey] : selected;
      return renderBuffCard({
        id: s.id,
        name: s.name,
        summary: s.summary,
        desc: s.desc,
        selected,
        expanded,
        stackDef: s.stacks,
        stackVal: td.sharedDisc4Stacks[s.id],
        badges: [{ text: "4 件套" }],
        scopeAttr: "sharedDisc4",
      });
    }).join("");
  }

  function renderEnvListHtml() {
    const ed = state.envDraft;
    const isField = state.envTab === "field";
    const allItems = isField ? FIELD_BUFFS : BOSS_BUFFS;
    const q = state.envQuery.trim().toLowerCase();
    const filtered = allItems.filter(item =>
      (state.envVersion === "全部" || item.version === state.envVersion)
      && (state.envPeriod === "全部" || item.period === state.envPeriod)
      && (!q || item.name.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q))
      && (!isField || state.envEffectFilter === "全部" || item.effectGroup === state.envEffectFilter)
    );
    const activeItem = isField
      ? (FIELD_BUFFS.find(f => f.id === ed.selectedFieldId) || null)
      : (BOSS_BUFFS.find(b => b.id === ed.selectedBossId) || null);
    const isHiddenByFilter = activeItem && !filtered.some(i => i.id === activeItem.id);

    const pinnedHtml = activeItem ? `
      <div class="env-pinned-bar">
        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0">
          <span class="m-badge m-badge--accent">当前已选</span>
          <strong>${esc(activeItem.name)}</strong>
          <span style="color:var(--mut)">${esc(activeItem.period)}</span>
          ${isHiddenByFilter ? `<span class="m-badge m-badge--amber">不在当前筛选内 · 已保留</span>` : ""}
        </div>
        <div style="display:flex;gap:6px">
          ${isHiddenByFilter ? `<button type="button" class="m-btn m-btn--xs" data-env-locate>查看该项</button>` : ""}
          <button type="button" class="m-btn m-btn--xs" data-env-clear-active="${isField ? "field" : "boss"}">清除已选</button>
        </div>
      </div>
    ` : `
      <div class="m-banner" style="padding:6px 10px">
        <span style="color:var(--mut)">当前未启用${isField ? "场地" : " Boss 机制"} Buff（可单选 1 项，再次点击即可取消）。</span>
      </div>
    `;

    const cardsHtml = filtered.length ? filtered.map(item => {
      const selected = activeItem?.id === item.id;
      const infoOnly = !isField && !item.modeled;
      const badges = [{ text: `v${item.version}` }];
      if (!isField) {
        badges.push(item.modeled
          ? { text: "参与计算", cls: "m-badge--green" }
          : { text: "仅作机制说明", cls: "" });
      }
      const extraTopHtml = !isField ? `
        <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px">
          <span class="m-badge m-badge--green">弱点：${esc(item.weak.join(" / "))}</span>
          <span class="m-badge m-badge--red">抗性：${esc(item.resist.join(" / "))}</span>
          <span class="m-badge">参考防御 ${esc(item.def)}</span>
          <span class="m-badge">${esc(item.appearances)}</span>
        </div>
      ` : "";
      return renderBuffCard({
        id: item.id,
        name: item.name,
        summary: item.summary,
        desc: item.desc,
        selected,
        expanded: selected || infoOnly,
        isRadio: true,
        infoOnly,
        badges,
        extraTopHtml,
        scopeAttr: isField ? "field" : "boss",
      });
    }).join("") : `<div style="padding:24px;text-align:center;color:var(--mut)">当前筛选无匹配项 <button type="button" class="m-btn m-btn--xs" style="margin-left:8px" data-env-locate>重置筛选</button></div>`;

    return `${pinnedHtml}<div class="m-buff-list">${cardsHtml}</div>`;
  }

  /* =========================
   * 弹窗 1：角色与装备配置（M 840px 单页节奏）
   * ========================= */
  function renderCharacterModal() {
    const d = state.charDraft;
    const agent = currentAgentMeta(d.agentId);
    const { selfList, wEngineList } = availableCharBuffs(d);
    const allVisIds = [...selfList, ...wEngineList].map(b => b.id);
    const enabledCount = allVisIds.filter(id => d.selectedIds.includes(id)).length;
    const pendingAgent = state.charPendingSwitchId ? currentAgentMeta(state.charPendingSwitchId) : null;

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--m m-dialog--fixed-h" style="--modal-w:840px" role="dialog" aria-modal="true" aria-label="角色与装备配置">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">角色与装备配置</h2>
              <span class="m-badge m-badge--accent">${esc(agent.meta)}</span>
              ${isCharDirty() ? `<span class="m-badge m-badge--amber">草稿未保存</span>` : ""}
            </div>
            <div class="m-header-right">
              <div class="m-popover-anchor">
                <button type="button" class="m-btn m-btn--sm" data-toggle-char-more>更多 ▾</button>
                ${state.charMoreOpen ? `
                  <div class="m-more-menu">
                    <label class="m-field">
                      <span class="m-field-label">搜索增益</span>
                      <input class="m-input m-input--sm" type="text" placeholder="输入名称或效果..." value="${esc(state.charQuery)}" data-char-query>
                    </label>
                    <div style="display:flex;gap:6px">
                      <button type="button" class="m-btn m-btn--xs" style="flex:1" data-char-batch="all" data-ids="${esc(allVisIds.join(","))}">当前列表全选</button>
                      <button type="button" class="m-btn m-btn--xs" style="flex:1" data-char-batch="clear" data-ids="${esc(allVisIds.join(","))}">清空当前</button>
                    </div>
                    <label class="m-check-pill" style="margin-top:2px">
                      <input class="sr-only" type="checkbox" ${state.simulateNextSaveFail ? "checked" : ""} data-toggle-sim-fail>
                      <span class="m-check-pill-face" style="width:100%;justify-content:center">模拟下次保存失败</span>
                    </label>
                  </div>
                ` : ""}
              </div>
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body m-body--mobile-flow" data-scroll-id="char-body">
            <div class="char-identity-bar">
              <img class="char-avatar-lg" src="${esc(agent.img)}" alt="">
              <div class="char-identity-rows">
                <div class="char-identity-row char-identity-row--agent ${agent.hasPotential ? "has-potential" : ""}">
                  <label class="m-field">
                    <span class="m-field-label">出战角色</span>
                    <select class="m-select m-select--sm" data-char-switch-agent>
                      ${Object.values(AGENT_CATALOG).map(a => `<option value="${esc(a.id)}" ${a.id === d.agentId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
                    </select>
                  </label>
                  <label class="m-field">
                    <span class="m-field-label">等级</span>
                    <input class="m-input m-input--sm num" type="number" min="1" max="60" value="${d.level}" data-char-level>
                  </label>
                  <label class="m-field">
                    <span class="m-field-label">影画</span>
                    <select class="m-select m-select--sm" data-char-cinema>
                      ${[0, 1, 2, 3, 4, 5, 6].map(c => `<option value="${c}" ${c === d.cinema ? "selected" : ""}>${c} 影</option>`).join("")}
                    </select>
                  </label>
                  ${agent.hasPotential ? `
                    <label class="m-field">
                      <span class="m-field-label">潜能影像</span>
                      <select class="m-select m-select--sm" data-char-potential>
                        ${[0, 1, 2, 3, 4, 5, 6].map(p => `<option value="${p}" ${p === d.potential ? "selected" : ""}>P${p}</option>`).join("")}
                      </select>
                    </label>
                  ` : ""}
                  <label class="m-field">
                    <span class="m-field-label">核心技</span>
                    <select class="m-select m-select--sm" data-char-core>
                      ${["A", "B", "C", "D", "E", "F"].map(k => `<option value="${k}" ${k === d.core ? "selected" : ""}>${k}</option>`).join("")}
                    </select>
                  </label>
                </div>
                <div class="char-identity-row char-identity-row--we">
                  <label class="m-field">
                    <span class="m-field-label">装备音擎</span>
                    <select class="m-select m-select--sm" data-char-wengine>
                      ${agent.wEngines.map(w => `<option value="${esc(w.id)}" ${w.id === d.wEngineId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}
                    </select>
                  </label>
                  <label class="m-field">
                    <span class="m-field-label">音擎等级</span>
                    <input class="m-input m-input--sm num" type="number" min="1" max="60" value="${d.wEngineLevel}" data-char-we-level>
                  </label>
                  <label class="m-field">
                    <span class="m-field-label">精修</span>
                    <select class="m-select m-select--sm" data-char-refine>
                      ${[1, 2, 3, 4, 5].map(r => `<option value="${r}" ${r === d.refine ? "selected" : ""}>${r} 精</option>`).join("")}
                    </select>
                  </label>
                </div>
              </div>
            </div>

            ${pendingAgent ? `
              <div class="m-banner m-banner--amber" role="alert">
                <span><strong>当前角色「${esc(agent.name)}」有未保存改动</strong>，切换至「${esc(pendingAgent.name)}」不会带入旧草稿：</span>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="m-btn m-btn--xs m-btn--primary" data-switch-action="apply">应用后切换</button>
                  <button type="button" class="m-btn m-btn--xs m-btn--danger" data-switch-action="discard">放弃并切换</button>
                  <button type="button" class="m-btn m-btn--xs" data-switch-action="stay">留在当前角色</button>
                </div>
              </div>
            ` : ""}

            <div class="char-skills-box">
              <div class="m-section-head" style="margin:0">
                <h3 class="m-section-title">5 技能等级</h3>
                <div style="display:flex;gap:6px">
                  <button type="button" class="m-btn m-btn--xs" data-skill-preset="12">全 Lv12</button>
                  <button type="button" class="m-btn m-btn--xs" data-skill-preset="max">全满级</button>
                </div>
              </div>
              <div class="char-skills-grid">
                ${SKILL_NAMES.map((label, idx) => `
                  <label class="m-field">
                    <span class="m-field-label">${esc(label)}</span>
                    <select class="m-select m-select--sm num" data-skill-idx="${idx}">
                      ${Array.from({ length: 16 }, (_, i) => i + 1).map(lv => `<option value="${lv}" ${lv === d.skills[idx] ? "selected" : ""}>Lv.${lv}</option>`).join("")}
                    </select>
                  </label>
                `).join("")}
              </div>
            </div>

            <div class="m-scroll" data-scroll-id="char-list" data-list-region="char" style="display:grid;gap:12px;align-content:start">
              ${renderCharListHtml()}
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              ${state.saveErrorText ? `
                <span style="color:var(--red);font-weight:650">${esc(state.saveErrorText)}</span>
              ` : `
                <span>技能 <strong class="num">${esc(d.skills.join("/"))}</strong> · 增益 <strong>${enabledCount}</strong> 项</span>
              `}
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${!isCharDirty() && !state.saveErrorText ? "disabled" : ""} data-save-char>${state.saveErrorText ? "重试保存" : "保存配置"}</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 弹窗 2：队伍配置与队友增益（L 1060px 主从双栏）
   * ========================= */
  function renderTeamModal() {
    const td = state.teamDraft;
    sanitizeTeamDraft(td);
    const canResetImported = hasResettableImportedSlot(td);

    const slotSummaryItem = (idx) => {
      const slot = td.slots[idx];
      const active = state.teamTarget === `slot${idx + 1}`;
      if (!slot) {
        return `
          <button type="button" class="m-nav-item ${active ? "is-active" : ""}" data-team-target="slot${idx + 1}">
            <span class="m-nav-avatar m-nav-avatar--placeholder">+</span>
            <span class="m-nav-copy">
              <span class="m-nav-title">队友 ${idx + 1} · 未选</span>
              <span class="m-nav-sub">点此选人</span>
            </span>
          </button>
        `;
      }
      const tm = TEAMMATE_CATALOG[slot.teammateId];
      return `
        <button type="button" class="m-nav-item ${active ? "is-active" : ""}" data-team-target="slot${idx + 1}">
          <img class="m-nav-avatar" src="${esc(tm.img)}" alt="">
          <span class="m-nav-copy">
            <span class="m-nav-title">队友 ${idx + 1} · ${esc(tm.name)}</span>
            <span class="m-nav-sub">${slot.cinema}影 · ${slot.selectedBuffIds.length}项${!tm.hasImportedPanel ? " · 缺资料" : slot.manualOverride ? " · 手动" : " · 导入"}</span>
          </span>
        </button>
      `;
    };

    let rightHtml = "";
    if (state.teamTarget === "slot1" || state.teamTarget === "slot2") {
      const idx = state.teamTarget === "slot2" ? 1 : 0;
      const otherIdx = idx === 0 ? 1 : 0;
      const otherId = td.slots[otherIdx]?.teammateId || "";
      const slot = td.slots[idx];
      const tm = slot ? TEAMMATE_CATALOG[slot.teammateId] : null;
      const availBuffs = availableTeammateBuffs(slot);

      rightHtml = `
        <div class="team-slot-bar">
          <label class="m-field">
            <span class="m-field-label">队友 ${idx + 1} 角色</span>
            <select class="m-select m-select--sm" data-team-pick-agent="${idx}">
              <option value="">不选择队友（留空）</option>
              ${Object.values(TEAMMATE_CATALOG).map(item => `
                <option value="${esc(item.id)}" ${slot?.teammateId === item.id ? "selected" : ""} ${item.id === otherId ? "disabled" : ""}>
                  ${esc(item.name)}（${esc(item.meta)}）${item.id === otherId ? " - 已在另一槽" : ""}
                </option>
              `).join("")}
            </select>
          </label>
          <label class="m-field">
            <span class="m-field-label">影画 ${slot && slot.source === "imported" && !slot.manualOverride ? `<span class="m-badge m-badge--green" style="padding:0 5px;font-size:10px">导入</span>` : ""}</span>
            <select class="m-select m-select--sm" ${slot ? "" : "disabled"} data-team-cinema="${idx}">
              ${[0, 1, 2, 3, 4, 5, 6].map(c => `<option value="${c}" ${slot?.cinema === c ? "selected" : ""}>${c} 影</option>`).join("")}
            </select>
          </label>
          <label class="m-field">
            <span class="m-field-label">配装来源 ${slot?.manualOverride ? `<span class="m-badge m-badge--amber" style="padding:0 5px;font-size:10px">手动覆盖</span>` : ""}</span>
            <select class="m-select m-select--sm" ${slot ? "" : "disabled"} data-team-loadout="${idx}">
              ${tm ? tm.loadouts.map(l => `<option value="${esc(l)}" ${slot.loadout === l ? "selected" : ""}>${esc(l)}</option>`).join("") : `<option>未选择队友</option>`}
            </select>
          </label>
        </div>

        ${!slot ? `
          <div class="m-scroll" style="display:grid;place-content:center;gap:10px;text-align:center;padding:18px 10px">
            <div style="font-size:14px;font-weight:750">队友 ${idx + 1} 当前为空</div>
            <p style="margin:0;color:var(--mut);font-size:12.5px">可在上方直接选人，或快捷选用；无队友时也可单独配全队共享音擎 / 4 件套。</p>
            <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
              ${Object.values(TEAMMATE_CATALOG).filter(item => item.id !== otherId).map(item => `
                <button type="button" class="m-btn m-btn--sm" data-quick-pick-slot="${idx}" data-quick-agent="${esc(item.id)}">
                  <img src="${esc(item.img)}" alt="" style="width:18px;height:18px;border-radius:4px;object-fit:cover;object-position:top">
                  选用 ${esc(item.name)}
                </button>
              `).join("")}
            </div>
          </div>
        ` : `
          ${!tm.hasImportedPanel ? `
            <div class="m-banner m-banner--amber">
              <span><strong>${esc(tm.name)}缺少导入面板资料</strong>，其来源属性按下方手动输入值参与计算。</span>
            </div>
          ` : ""}
          <div class="m-scroll" data-scroll-id="team-slot-list" style="display:grid;gap:7px;align-content:start">
            ${availBuffs.map(b => {
              const selected = slot.selectedBuffIds.includes(b.id);
              const expKey = `slot${idx}:${b.id}`;
              const expanded = state.teamExpanded[expKey] !== undefined ? state.teamExpanded[expKey] : selected;
              return renderBuffCard({
                id: b.id,
                name: b.name,
                summary: b.summary,
                effects: b.effects,
                desc: b.desc,
                selected,
                expanded,
                coverageMap: slot.coverages,
                sourceDef: b.sourceVal,
                sourceVal: slot.sourceValues[b.id],
                badges: b.minCinema > 0 ? [{ text: `${b.minCinema} 影`, cls: "m-badge--accent" }, { text: tm.name }] : [{ text: tm.name }],
                scopeAttr: `slot${idx}`,
              });
            }).join("")}
          </div>
        `}
      `;
    } else if (state.teamTarget === "wengine") {
      rightHtml = `
        <div class="m-section-head" style="margin:0">
          <h3 class="m-section-title">队友音擎增益（全队共享）</h3>
          <span style="font-size:11.5px;color:var(--mut)">无队友时也可独立配置</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input class="m-input m-input--sm" style="flex:1 1 180px" type="text" placeholder="搜索队友音擎..." value="${esc(state.teamQuery)}" data-team-query>
          <div style="display:flex;gap:5px">
            ${["全部", "攻击", "增伤"].map(g => `<button type="button" class="m-filter-pill ${state.teamEffectFilter === g ? "is-active" : ""}" data-team-filter="${g}">${g}</button>`).join("")}
          </div>
        </div>
        <div class="m-scroll m-buff-list" data-scroll-id="team-shared-list" data-list-region="team-shared" style="align-content:start">
          ${renderTeamSharedListHtml()}
        </div>
      `;
    } else {
      rightHtml = `
        <div class="m-section-head" style="margin:0">
          <h3 class="m-section-title">队友 4 件套增益（全队共享）</h3>
          <span style="font-size:11.5px;color:var(--mut)">独立于队友槽位，可按需开启</span>
        </div>
        <input class="m-input m-input--sm" type="text" placeholder="搜索队友 4 件套..." value="${esc(state.teamQuery)}" data-team-query>
        <div class="m-scroll m-buff-list" data-scroll-id="team-shared-list" data-list-region="team-shared" style="align-content:start">
          ${renderTeamSharedListHtml()}
        </div>
      `;
    }

    const totalTeamBuffs = td.slots.reduce((sum, s) => sum + (s ? s.selectedBuffIds.length : 0), 0)
      + td.sharedWEngineIds.length + td.sharedDisc4Ids.length;

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--l m-dialog--fixed-h" style="--modal-w:1060px" role="dialog" aria-modal="true" aria-label="队伍与队友增益配置">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">队伍与队友增益</h2>
              <span class="m-badge m-badge--accent">已选 ${totalTeamBuffs} 项</span>
              ${isTeamDirty() ? `<span class="m-badge m-badge--amber">草稿未保存</span>` : ""}
            </div>
            <div class="m-header-right">
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            ${state.teamResyncToast ? `
              <div class="m-banner m-banner--accent">
                <span>${esc(state.teamResyncToast)}</span>
                <button type="button" class="m-btn m-btn--xs" data-dismiss-resync>知道了</button>
              </div>
            ` : ""}

            <div class="m-split">
              <aside class="m-split-rail">
                <div class="m-rail-list">
                  ${slotSummaryItem(0)}
                  ${slotSummaryItem(1)}
                  <div class="m-rail-divider"><span>全队共享装备</span></div>
                  <button type="button" class="m-nav-item ${state.teamTarget === "wengine" ? "is-active" : ""}" data-team-target="wengine">
                    <span class="m-nav-avatar m-nav-avatar--placeholder" style="border-style:solid">音</span>
                    <span class="m-nav-copy">
                      <span class="m-nav-title">队友音擎</span>
                      <span class="m-nav-sub">已选 ${td.sharedWEngineIds.length} 项</span>
                    </span>
                  </button>
                  <button type="button" class="m-nav-item ${state.teamTarget === "disc4" ? "is-active" : ""}" data-team-target="disc4">
                    <span class="m-nav-avatar m-nav-avatar--placeholder" style="border-style:solid">套</span>
                    <span class="m-nav-copy">
                      <span class="m-nav-title">队友 4 件套</span>
                      <span class="m-nav-sub">已选 ${td.sharedDisc4Ids.length} 项</span>
                    </span>
                  </button>
                </div>

                <div class="m-rail-footer">
                  <button type="button" class="m-btn m-btn--sm" style="width:100%" ${canResetImported ? "" : "disabled"} data-team-reset-imported>重置全队为导入配置</button>
                  <span style="font-size:11px;color:var(--mut);line-height:1.35">${canResetImported ? "仅按当前已选槽位恢复展柜导入数据，不新增队友，保留手填覆盖率。" : "当前没有具备导入展柜资料的队友槽位可重置。"}</span>
                  ${td.notice ? `<span style="font-size:11px;color:var(--amber);line-height:1.35">${esc(td.notice)}</span>` : ""}
                </div>
              </aside>

              <div class="m-split-main" data-scroll-id="team-main">
                <div class="m-mobile-team-actions">
                  <span style="font-size:11.5px;color:var(--mut)">${canResetImported ? "全队导入恢复（仅改草稿）" : "无已导入槽位"}</span>
                  <button type="button" class="m-btn m-btn--xs" ${canResetImported ? "" : "disabled"} data-team-reset-imported>重置全队导入</button>
                </div>
                ${rightHtml}
              </div>
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              ${state.saveErrorText ? `
                <span style="color:var(--red);font-weight:650">${esc(state.saveErrorText)}</span>
              ` : `
                <span>队友 ${td.slots.filter(Boolean).length}/2 · 共享 ${td.sharedWEngineIds.length + td.sharedDisc4Ids.length} 项</span>
              `}
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${!isTeamDirty() && !state.saveErrorText ? "disabled" : ""} data-save-team>${state.saveErrorText ? "重试保存" : "保存队伍配置"}</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 弹窗 3：环境与其他 Buff（M 860px）
   * ========================= */
  function renderEnvironmentModal() {
    const ed = state.envDraft;
    const selectedField = FIELD_BUFFS.find(f => f.id === ed.selectedFieldId) || null;
    const selectedBoss = BOSS_BUFFS.find(b => b.id === ed.selectedBossId) || null;
    let tabBodyHtml = "";

    if (state.envTab === "field" || state.envTab === "boss") {
      const isField = state.envTab === "field";
      const allItems = isField ? FIELD_BUFFS : BOSS_BUFFS;
      const periods = ["全部", ...new Set(allItems.filter(i => state.envVersion === "全部" || i.version === state.envVersion).map(i => i.period))];
      tabBodyHtml = `
        <div class="env-filter-bar">
          <select class="m-select m-select--sm" data-env-version aria-label="筛选版本">
            ${["全部", "2.7", "2.6"].map(v => `<option value="${v}" ${state.envVersion === v ? "selected" : ""}>${v === "全部" ? "全部版本" : `v${v}`}</option>`).join("")}
          </select>
          <select class="m-select m-select--sm" data-env-period aria-label="筛选期数">
            ${periods.map(p => `<option value="${esc(p)}" ${state.envPeriod === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
          </select>
          <input class="m-input m-input--sm" type="text" placeholder="${isField ? "搜索场地 Buff 名称或效果..." : "搜索 Boss 名称或机制..."}" value="${esc(state.envQuery)}" data-env-query>
        </div>

        ${isField ? `
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${["全部", "增伤", "暴伤", "防御", "异常"].map(g => `<button type="button" class="m-filter-pill ${state.envEffectFilter === g ? "is-active" : ""}" data-env-effect="${g}">${g}</button>`).join("")}
          </div>
        ` : ""}

        <div class="m-scroll" data-scroll-id="env-list" data-list-region="env" style="display:grid;gap:8px;align-content:start">
          ${renderEnvListHtml()}
        </div>
      `;
    } else {
      const cf = state.customForm;
      tabBodyHtml = `
        <div class="custom-form-grid">
          <label class="m-field">
            <span class="m-field-label">自定义名称</span>
            <input class="m-input m-input--sm" type="text" placeholder="如：临时易伤" value="${esc(cf.name)}" data-cf="name">
          </label>
          <label class="m-field">
            <span class="m-field-label">作用目标</span>
            <select class="m-select m-select--sm" data-cf="targetKind">
              <option value="all" ${cf.targetKind === "all" ? "selected" : ""}>全部伤害</option>
              <option value="skillType" ${cf.targetKind === "skillType" ? "selected" : ""}>按技能类型</option>
              <option value="specific" ${cf.targetKind === "specific" ? "selected" : ""}>指定技能</option>
            </select>
          </label>
          <label class="m-field">
            <span class="m-field-label">属性词条</span>
            <select class="m-select m-select--sm" data-cf="stat">
              ${["通用伤害加成%", "火属性伤害加成%", "局内攻击力%", "局内防御力%", "暴击伤害%", "无视防御%"].map(st => `<option value="${esc(st)}" ${cf.stat === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
            </select>
          </label>
          <label class="m-field">
            <span class="m-field-label">数值</span>
            <input class="m-input m-input--sm num" type="number" step="1" value="${cf.value}" data-cf="value">
          </label>
          <button type="button" class="m-btn m-btn--sm m-btn--primary" data-add-custom-buff>添加</button>
          ${cf.targetKind !== "all" ? `
            <label class="m-field" style="grid-column:1 / -1">
              <span class="m-field-label">${cf.targetKind === "skillType" ? "适用技能类型" : "指定具体技能"}</span>
              <select class="m-select m-select--sm" data-cf="skillScope">
                ${(cf.targetKind === "skillType"
                  ? ["普通攻击", "强化特殊技", "连携技", "终结技"]
                  : ["普通攻击：执旋斩", "强化特殊技：炽焰重劈", "终结技：烬海裁决"]
                ).map(s => `<option value="${esc(s)}" ${cf.skillScope === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
              </select>
            </label>
          ` : ""}
        </div>

        <div class="m-scroll m-buff-list" data-scroll-id="env-custom-list" style="align-content:start">
          ${ed.customBuffs.length ? ed.customBuffs.map(cb => `
            <article class="m-buff is-selected">
              <div class="m-buff-head">
                <span class="m-buff-name">${esc(cb.name)}</span>
                <span class="m-badge m-badge--accent">${cb.targetKind === "all" ? "全部伤害" : `${cb.targetKind === "skillType" ? "技能类型" : "指定技能"}：${esc(cb.skillScope)}`}</span>
                <span class="m-buff-summary" style="text-align:right;color:var(--ink);font-weight:700">${esc(cb.stat)} +${cb.value}</span>
                <button type="button" class="m-btn m-btn--xs m-btn--danger" data-del-custom="${esc(cb.id)}">移除</button>
              </div>
            </article>
          `).join("") : `<div style="padding:24px;text-align:center;color:var(--mut)">暂无自定义 Buff，可在上方添加。</div>`}
        </div>
      `;
    }

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--m m-dialog--fixed-h" style="--modal-w:860px" role="dialog" aria-modal="true" aria-label="环境与其他 Buff">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">环境与其他 Buff</h2>
              ${isEnvDirty() ? `<span class="m-badge m-badge--amber">草稿未保存</span>` : ""}
            </div>
            <div class="m-header-right">
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
              <div class="m-seg" role="tablist">
                <button type="button" role="tab" class="m-seg-btn ${state.envTab === "field" ? "is-active" : ""}" data-env-tab="field">场地 Buff <span class="m-seg-count">${selectedField ? "1/1" : "0/1"}</span></button>
                <button type="button" role="tab" class="m-seg-btn ${state.envTab === "boss" ? "is-active" : ""}" data-env-tab="boss">Boss 机制 Buff <span class="m-seg-count">${selectedBoss ? "1/1" : "0/1"}</span></button>
                <button type="button" role="tab" class="m-seg-btn ${state.envTab === "custom" ? "is-active" : ""}" data-env-tab="custom">自定义 Buff <span class="m-seg-count">${ed.customBuffs.length}</span></button>
              </div>
              <span style="font-size:11.5px;color:var(--mut)">防御 / 失衡 / 抗性参数请在工作台「Boss 设置」修改</span>
            </div>

            ${tabBodyHtml}
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              ${state.saveErrorText ? `
                <span style="color:var(--red);font-weight:650">${esc(state.saveErrorText)}</span>
              ` : `
                <span>场地 ${selectedField ? "1" : "0"} · Boss ${selectedBoss ? "1" : "0"} · 自定义 ${ed.customBuffs.length}</span>
              `}
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${!isEnvDirty() && !state.saveErrorText ? "disabled" : ""} data-save-env>${state.saveErrorText ? "重试保存" : "保存环境配置"}</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  function closeModal(restoreFocus = true) {
    state.activeModal = "";
    state.charPendingSwitchId = "";
    state.charMoreOpen = false;
    state.saveErrorText = "";
    render();
    if (restoreFocus && state.lastTriggerSelector) {
      document.querySelector(state.lastTriggerSelector)?.focus?.();
    }
  }

  function patchListRegion(region) {
    const app = document.getElementById("app");
    const host = app.querySelector(`[data-list-region="${region}"]`);
    if (!host) return;
    if (region === "char") host.innerHTML = renderCharListHtml();
    else if (region === "team-shared") host.innerHTML = renderTeamSharedListHtml();
    else if (region === "env") host.innerHTML = renderEnvListHtml();
    bindListRegionEvents(host);
  }

  function render() {
    const app = document.getElementById("app");
    const scrollMap = captureScrollPositions(app);
    setAppearance(state.appearance);

    const committed = currentCommittedAgent();
    const agent = currentAgentMeta(committed.agentId);
    const we = agent.wEngines.find(w => w.id === committed.wEngineId) || agent.wEngines[0];
    const teamSlots = state.committedTeam.slots.map(s => s ? {
      name: TEAMMATE_CATALOG[s.teammateId].name,
      img: TEAMMATE_CATALOG[s.teammateId].img,
      cinema: s.cinema,
    } : null);
    const sharedCount = state.committedTeam.sharedWEngineIds.length + state.committedTeam.sharedDisc4Ids.length;
    const f = FIELD_BUFFS.find(x => x.id === state.committedEnv.selectedFieldId);
    const b = BOSS_BUFFS.find(x => x.id === state.committedEnv.selectedBossId);
    const envParts = [f ? `场地：${f.name.split(" · ")[0]}` : "", b ? `Boss：${b.name.split("（")[0]}` : "", state.committedEnv.customBuffs.length ? `自定义 ${state.committedEnv.customBuffs.length} 项` : ""].filter(Boolean);

    const modalHtml = state.activeModal === "character"
      ? renderCharacterModal()
      : state.activeModal === "team"
        ? renderTeamModal()
        : state.activeModal === "environment"
          ? renderEnvironmentModal()
          : "";

    app.innerHTML = `
      <div class="wb-stage">
        ${renderWorkbenchBackdrop({
          appearance: state.appearance,
          activeAgent: {
            name: agent.name,
            meta: agent.meta,
            img: agent.img,
            level: committed.level,
            cinema: committed.cinema,
            potential: committed.potential,
            core: committed.core,
            wEngineName: we.name,
            wEngineLevel: committed.wEngineLevel,
            refine: committed.refine,
            skills: committed.skills,
            enabledBuffCount: committed.selectedIds.length,
          },
          teamSlots,
          sharedCount,
          envSummary: {
            active: envParts.length > 0,
            badge: envParts.length ? `已启用 ${envParts.length} 类` : "未启用",
            text: envParts.join(" · ") || "未启用场地、Boss 机制或自定义增益",
          },
          activeModal: state.activeModal,
          supportedModals: ["character", "team", "environment"],
          modalButtons: [
            { id: "character", label: "① 角色与装备" },
            { id: "team", label: "② 队伍主从" },
            { id: "environment", label: "③ 环境与Buff" },
          ],
        })}
        ${modalHtml}
      </div>
    `;
    restoreScrollPositions(app, scrollMap);
    bindEvents();
  }

  function bindListRegionEvents(scopeEl) {
    scopeEl.querySelectorAll("[data-env-locate]").forEach(btn => btn.addEventListener("click", () => {
      state.envVersion = "全部";
      state.envPeriod = "全部";
      state.envQuery = "";
      state.envEffectFilter = "全部";
      render();
    }));
    scopeEl.querySelectorAll("[data-env-clear-active]").forEach(btn => btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-env-clear-active");
      if (kind === "field") state.envDraft.selectedFieldId = null;
      else state.envDraft.selectedBossId = null;
      render();
    }));
    scopeEl.querySelectorAll("[data-swe-refine]").forEach(sel => sel.addEventListener("change", e => {
      state.teamDraft.sharedWEngineRefine[sel.getAttribute("data-swe-refine")] = Number(e.target.value);
      render();
    }));
    scopeEl.querySelectorAll("[data-toggle-buff]").forEach(el => {
      const handler = (e) => {
        if (el.tagName === "INPUT" && e.type !== "change") return;
        const id = el.getAttribute("data-toggle-buff");
        const scope = el.getAttribute("data-buff-scope");
        if (scope === "char") {
          const set = new Set(state.charDraft.selectedIds);
          set.has(id) ? set.delete(id) : set.add(id);
          state.charDraft.selectedIds = [...set];
          delete state.charExpanded[id];
        } else if (scope === "slot0" || scope === "slot1") {
          const idx = scope === "slot1" ? 1 : 0;
          const slot = state.teamDraft.slots[idx];
          if (slot) {
            const set = new Set(slot.selectedBuffIds);
            set.has(id) ? set.delete(id) : set.add(id);
            slot.selectedBuffIds = [...set];
            delete state.teamExpanded[`slot${idx}:${id}`];
          }
        } else if (scope === "sharedWEngine") {
          const w = SHARED_WENGINES.find(x => x.id === id);
          if (w && isSharedWEngineConflict(w)) return;
          const set = new Set(state.teamDraft.sharedWEngineIds);
          set.has(id) ? set.delete(id) : set.add(id);
          state.teamDraft.sharedWEngineIds = [...set];
          delete state.teamExpanded[`we:${id}`];
        } else if (scope === "sharedDisc4") {
          const set = new Set(state.teamDraft.sharedDisc4Ids);
          set.has(id) ? set.delete(id) : set.add(id);
          state.teamDraft.sharedDisc4Ids = [...set];
          delete state.teamExpanded[`d4:${id}`];
        } else if (scope === "field") {
          state.envDraft.selectedFieldId = state.envDraft.selectedFieldId === id ? null : id;
        } else if (scope === "boss") {
          state.envDraft.selectedBossId = state.envDraft.selectedBossId === id ? null : id;
        }
        render();
      };
      el.addEventListener(el.tagName === "INPUT" ? "change" : "click", handler);
    });
    scopeEl.querySelectorAll("[data-expand-buff]").forEach(btn => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-expand-buff");
      const scope = btn.getAttribute("data-buff-scope");
      if (scope === "char") {
        const cur = state.charExpanded[id] !== undefined ? state.charExpanded[id] : state.charDraft.selectedIds.includes(id);
        state.charExpanded[id] = !cur;
      } else if (scope === "slot0" || scope === "slot1") {
        const idx = scope === "slot1" ? 1 : 0;
        const key = `slot${idx}:${id}`;
        const sel = state.teamDraft.slots[idx]?.selectedBuffIds.includes(id);
        state.teamExpanded[key] = !(state.teamExpanded[key] !== undefined ? state.teamExpanded[key] : sel);
      } else if (scope === "sharedWEngine") {
        const key = `we:${id}`;
        const sel = state.teamDraft.sharedWEngineIds.includes(id);
        state.teamExpanded[key] = !(state.teamExpanded[key] !== undefined ? state.teamExpanded[key] : sel);
      } else if (scope === "sharedDisc4") {
        const key = `d4:${id}`;
        const sel = state.teamDraft.sharedDisc4Ids.includes(id);
        state.teamExpanded[key] = !(state.teamExpanded[key] !== undefined ? state.teamExpanded[key] : sel);
      }
      render();
    }));
    scopeEl.querySelectorAll("[data-cov-key]").forEach(inp => inp.addEventListener("change", e => {
      const key = inp.getAttribute("data-cov-key");
      const scope = inp.getAttribute("data-buff-scope");
      const val = Math.max(0, Math.min(1, Number(e.target.value) || 0));
      if (scope === "char") state.charDraft.coverages[key] = val;
      else if (scope === "slot0" && state.teamDraft.slots[0]) state.teamDraft.slots[0].coverages[key] = val;
      else if (scope === "slot1" && state.teamDraft.slots[1]) state.teamDraft.slots[1].coverages[key] = val;
      render();
    }));
    scopeEl.querySelectorAll("[data-stack-key]").forEach(inp => inp.addEventListener("change", e => {
      const key = inp.getAttribute("data-stack-key");
      const scope = inp.getAttribute("data-buff-scope");
      const val = Math.max(0, Number(e.target.value) || 0);
      if (scope === "char") state.charDraft.stacks[key] = val;
      else if (scope === "sharedDisc4") state.teamDraft.sharedDisc4Stacks[key] = val;
      render();
    }));
    scopeEl.querySelectorAll("[data-src-key]").forEach(inp => inp.addEventListener("change", e => {
      const key = inp.getAttribute("data-src-key");
      const scope = inp.getAttribute("data-buff-scope");
      const val = Number(e.target.value) || 0;
      if (scope === "slot0" && state.teamDraft.slots[0]) {
        state.teamDraft.slots[0].sourceValues[key] = val;
        state.teamDraft.slots[0].manualOverride = true;
      } else if (scope === "slot1" && state.teamDraft.slots[1]) {
        state.teamDraft.slots[1].sourceValues[key] = val;
        state.teamDraft.slots[1].manualOverride = true;
      }
      render();
    }));
  }

  function bindSearchInput(el, onValue) {
    if (!el) return;
    el.addEventListener("compositionstart", () => { state.isComposing = true; });
    el.addEventListener("compositionend", e => {
      state.isComposing = false;
      onValue(e.target.value);
    });
    el.addEventListener("input", e => {
      if (e.isComposing || state.isComposing) return;
      onValue(e.target.value);
    });
  }

  function bindEvents() {
    const app = document.getElementById("app");

    app.querySelector("[data-toggle-theme]")?.addEventListener("click", () => {
      state.appearance = state.appearance === "dark" ? "light" : "dark";
      render();
    });
    app.querySelector("[data-reset-demo]")?.addEventListener("click", () => {
      state = buildInitialState();
      render();
    });

    app.querySelectorAll("[data-open-modal]").forEach(btn => btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-open-modal");
      if (!["character", "team", "environment"].includes(target)) return;
      state.lastTriggerSelector = `[data-open-modal="${target}"]`;
      state.activeModal = target;
      state.saveErrorText = "";
      if (target === "character") state.charDraft = clone(currentCommittedAgent());
      if (target === "team") state.teamDraft = clone(state.committedTeam);
      if (target === "environment") state.envDraft = clone(state.committedEnv);
      render();
    }));

    app.querySelectorAll("[data-open-team-slot]").forEach(btn => btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-open-team-slot"));
      state.lastTriggerSelector = `[data-open-team-slot="${idx}"]`;
      state.teamDraft = clone(state.committedTeam);
      state.teamTarget = idx === 1 ? "slot2" : "slot1";
      state.activeModal = "team";
      state.saveErrorText = "";
      render();
    }));

    // 全量绑定所有关闭/取消按钮
    app.querySelectorAll("[data-close-modal]").forEach(btn => btn.addEventListener("click", () => closeModal(true)));
    app.querySelector("[data-backdrop-close]")?.addEventListener("click", e => {
      if (e.target === e.currentTarget) closeModal(true);
    });

    // 角色弹窗交互
    app.querySelector("[data-toggle-char-more]")?.addEventListener("click", () => {
      state.charMoreOpen = !state.charMoreOpen;
      render();
    });
    bindSearchInput(app.querySelector("[data-char-query]"), val => {
      state.charQuery = val;
      patchListRegion("char");
    });
    app.querySelector("[data-toggle-sim-fail]")?.addEventListener("change", e => {
      state.simulateNextSaveFail = e.target.checked;
      render();
    });
    app.querySelectorAll("[data-char-batch]").forEach(btn => btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-char-batch");
      const ids = (btn.getAttribute("data-ids") || "").split(",").filter(Boolean);
      const set = new Set(state.charDraft.selectedIds);
      ids.forEach(id => mode === "all" ? set.add(id) : set.delete(id));
      state.charDraft.selectedIds = [...set];
      render();
    }));
    app.querySelector("[data-char-switch-agent]")?.addEventListener("change", e => {
      const nextId = e.target.value;
      if (nextId === state.charDraft.agentId) return;
      if (isCharDirty()) {
        state.charPendingSwitchId = nextId;
        render();
      } else {
        switchDraftToAgent(nextId);
        render();
      }
    });
    app.querySelectorAll("[data-switch-action]").forEach(btn => btn.addEventListener("click", () => {
      const act = btn.getAttribute("data-switch-action");
      const targetId = state.charPendingSwitchId;
      if (act === "apply") {
        if (!tryCommitCharDraft()) {
          render();
          return;
        }
        switchDraftToAgent(targetId);
      } else if (act === "discard") {
        switchDraftToAgent(targetId);
      } else {
        state.charPendingSwitchId = "";
      }
      render();
    }));
    app.querySelector("[data-char-wengine]")?.addEventListener("change", e => {
      const nextWe = e.target.value;
      const agent = currentAgentMeta(state.charDraft.agentId);
      const oldWeIds = agent.wEngines.map(w => w.buff.id);
      const nextBuff = agent.wEngines.find(w => w.id === nextWe)?.buff?.id;
      state.charDraft.wEngineId = nextWe;
      state.charDraft.selectedIds = state.charDraft.selectedIds.filter(id => !oldWeIds.includes(id));
      if (nextBuff) state.charDraft.selectedIds.push(nextBuff);
      render();
    });
    app.querySelector("[data-char-level]")?.addEventListener("change", e => {
      state.charDraft.level = Math.max(1, Math.min(60, Number(e.target.value) || 60));
      render();
    });
    app.querySelector("[data-char-we-level]")?.addEventListener("change", e => {
      state.charDraft.wEngineLevel = Math.max(1, Math.min(60, Number(e.target.value) || 60));
      render();
    });
    app.querySelector("[data-char-potential]")?.addEventListener("change", e => {
      state.charDraft.potential = Number(e.target.value);
      render();
    });
    app.querySelector("[data-char-cinema]")?.addEventListener("change", e => {
      const nextC = Number(e.target.value);
      state.charDraft.cinema = nextC;
      const agent = currentAgentMeta(state.charDraft.agentId);
      const validIds = new Set([...agent.selfBuffs.filter(b => nextC >= b.minCinema).map(b => b.id), ...agent.wEngines.map(w => w.buff.id)]);
      state.charDraft.selectedIds = state.charDraft.selectedIds.filter(id => validIds.has(id));
      agent.selfBuffs.filter(b => b.minCinema === nextC && nextC > 0).forEach(b => {
        if (!state.charDraft.selectedIds.includes(b.id)) state.charDraft.selectedIds.push(b.id);
      });
      render();
    });
    app.querySelector("[data-char-core]")?.addEventListener("change", e => { state.charDraft.core = e.target.value; render(); });
    app.querySelector("[data-char-refine]")?.addEventListener("change", e => { state.charDraft.refine = Number(e.target.value); render(); });
    app.querySelectorAll("[data-skill-preset]").forEach(btn => btn.addEventListener("click", () => {
      const val = btn.getAttribute("data-skill-preset") === "max" ? 16 : 12;
      state.charDraft.skills = [val, val, val, val, val];
      render();
    }));
    app.querySelectorAll("[data-skill-idx]").forEach(sel => sel.addEventListener("change", e => {
      state.charDraft.skills[Number(sel.getAttribute("data-skill-idx"))] = Number(e.target.value);
      render();
    }));
    app.querySelector("[data-save-char]")?.addEventListener("click", () => {
      if (!tryCommitCharDraft()) {
        render();
        return;
      }
      closeModal(true);
    });

    // 队伍弹窗交互
    app.querySelectorAll("[data-team-target]").forEach(btn => btn.addEventListener("click", () => {
      state.teamTarget = btn.getAttribute("data-team-target");
      state.teamQuery = "";
      state.teamEffectFilter = "全部";
      render();
    }));
    const pickTeammate = (idx, agentId) => {
      if (!agentId) {
        state.teamDraft.slots[idx] = null;
      } else {
        const tm = TEAMMATE_CATALOG[agentId];
        state.teamDraft.slots[idx] = {
          teammateId: agentId,
          cinema: tm.importedCinema,
          loadout: tm.loadouts[0],
          source: tm.hasImportedPanel ? "imported" : "manual",
          manualOverride: !tm.hasImportedPanel,
          selectedBuffIds: tm.buffs.filter(b => tm.importedCinema >= b.minCinema).slice(0, 2).map(b => b.id),
          coverages: {},
          sourceValues: clone(tm.importedSourceValues || {}),
        };
      }
      render();
    };
    app.querySelectorAll("[data-team-pick-agent]").forEach(sel => sel.addEventListener("change", e => pickTeammate(Number(sel.getAttribute("data-team-pick-agent")), e.target.value)));
    app.querySelectorAll("[data-quick-pick-slot]").forEach(btn => btn.addEventListener("click", () => pickTeammate(Number(btn.getAttribute("data-quick-pick-slot")), btn.getAttribute("data-quick-agent"))));
    app.querySelectorAll("[data-team-cinema]").forEach(sel => sel.addEventListener("change", e => {
      const idx = Number(sel.getAttribute("data-team-cinema"));
      const slot = state.teamDraft.slots[idx];
      if (!slot) return;
      slot.cinema = Number(e.target.value);
      slot.manualOverride = true;
      sanitizeTeamDraft(state.teamDraft);
      render();
    }));
    app.querySelectorAll("[data-team-loadout]").forEach(sel => sel.addEventListener("change", e => {
      const idx = Number(sel.getAttribute("data-team-loadout"));
      const slot = state.teamDraft.slots[idx];
      if (!slot) return;
      slot.loadout = e.target.value;
      slot.manualOverride = e.target.value.includes("手动");
      render();
    }));
    app.querySelectorAll("[data-team-reset-imported]").forEach(btn => btn.addEventListener("click", () => {
      if (!hasResettableImportedSlot(state.teamDraft)) return;
      const resetNames = [];
      state.teamDraft.slots = state.teamDraft.slots.map(slot => {
        if (!slot) return null;
        const tm = TEAMMATE_CATALOG[slot.teammateId];
        if (!tm?.hasImportedPanel) return slot;
        resetNames.push(tm.name);
        return {
          ...slot,
          cinema: tm.importedCinema,
          loadout: tm.importedLoadout,
          source: "imported",
          manualOverride: false,
          sourceValues: clone(tm.importedSourceValues || {}),
          // 保留用户手填覆盖率
          coverages: clone(slot.coverages || {}),
        };
      });
      sanitizeTeamDraft(state.teamDraft);
      state.teamResyncToast = `已按当前槽位恢复 ${resetNames.join("、")} 的导入展柜配置（仅改草稿，手填覆盖率已保留）。`;
      render();
    }));
    app.querySelector("[data-dismiss-resync]")?.addEventListener("click", () => { state.teamResyncToast = ""; render(); });
    bindSearchInput(app.querySelector("[data-team-query]"), val => {
      state.teamQuery = val;
      patchListRegion("team-shared");
    });
    app.querySelectorAll("[data-team-filter]").forEach(btn => btn.addEventListener("click", () => {
      state.teamEffectFilter = btn.getAttribute("data-team-filter");
      render();
    }));
    app.querySelector("[data-save-team]")?.addEventListener("click", () => {
      if (state.simulateNextSaveFail) {
        state.simulateNextSaveFail = false;
        state.saveErrorText = "保存失败：网络或存储异常，队伍草稿已保留，可直接重试。";
        render();
        return;
      }
      sanitizeTeamDraft(state.teamDraft);
      state.committedTeam = clone(state.teamDraft);
      closeModal(true);
    });

    // 环境弹窗交互
    app.querySelectorAll("[data-env-tab]").forEach(btn => btn.addEventListener("click", () => {
      state.envTab = btn.getAttribute("data-env-tab");
      state.envPeriod = "全部";
      state.envQuery = "";
      render();
    }));
    app.querySelector("[data-env-version]")?.addEventListener("change", e => {
      state.envVersion = e.target.value;
      state.envPeriod = "全部";
      render();
    });
    app.querySelector("[data-env-period]")?.addEventListener("change", e => {
      state.envPeriod = e.target.value;
      render();
    });
    bindSearchInput(app.querySelector("[data-env-query]"), val => {
      state.envQuery = val;
      patchListRegion("env");
    });
    app.querySelectorAll("[data-env-effect]").forEach(btn => btn.addEventListener("click", () => {
      state.envEffectFilter = btn.getAttribute("data-env-effect");
      render();
    }));
    app.querySelectorAll("[data-cf]").forEach(el => {
      const key = el.getAttribute("data-cf");
      if (key === "name") {
        el.addEventListener("input", e => { state.customForm.name = e.target.value; });
      } else {
        el.addEventListener("change", e => {
          state.customForm[key] = key === "value" ? Number(e.target.value) : e.target.value;
          if (key === "targetKind") render();
        });
      }
    });
    app.querySelector("[data-add-custom-buff]")?.addEventListener("click", () => {
      const cf = state.customForm;
      state.envDraft.customBuffs.push({
        id: `cb_${Date.now()}`,
        name: cf.name.trim() || "自定义增益",
        targetKind: cf.targetKind,
        skillScope: cf.skillScope,
        stat: cf.stat,
        value: Number(cf.value) || 0,
      });
      state.customForm.name = "";
      render();
    });
    app.querySelectorAll("[data-del-custom]").forEach(btn => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-custom");
      state.envDraft.customBuffs = state.envDraft.customBuffs.filter(x => x.id !== id);
      render();
    }));
    app.querySelector("[data-save-env]")?.addEventListener("click", () => {
      if (state.simulateNextSaveFail) {
        state.simulateNextSaveFail = false;
        state.saveErrorText = "保存失败：请点击重试，当前环境草稿已完整保留。";
        render();
        return;
      }
      state.committedEnv = clone(state.envDraft);
      closeModal(true);
    });

    bindListRegionEvents(app);
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && state.activeModal) {
      e.preventDefault();
      closeModal(true);
    }
  });

  render();
})();
