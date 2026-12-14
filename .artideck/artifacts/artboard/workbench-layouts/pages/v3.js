/* 黑胶与电光 v3 · 交互式多状态工作台原型
 * 全面对齐 1680 宽屏中栏优先 + 4 步左栏 + 顶部主 CTA + 0 跳动中栏 + 白盒左浮窗（悬停/钉住）+ 12/13 项白盒 + 流明参数 + 空队一次确认
 */
function installWorkbenchV3() {
  const qs = new URLSearchParams(location.search);
  const rawProps = window.ryugiProps || {};
  const prop = (k, fallback) => {
    if (qs.has(k)) {
      const v = qs.get(k);
      if (v === 'true') return true;
      if (v === 'false') return false;
      if (v !== '' && !Number.isNaN(Number(v))) return Number(v);
      return v;
    }
    return rawProps[k] !== undefined ? rawProps[k] : fallback;
  };

  const $ = s => document.querySelector(s);
  const icon = (name, size = 15) => name ? `<ryugi-icon name="${name}" size="${size}" aria-hidden="true"></ryugi-icon>` : '';
  const fmtInt = v => String(v).replace(/^\d+/, d => Number(d).toLocaleString('en-US'));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const isPhone = () => window.innerWidth <= 760;
  const isThreeCol = () => window.innerWidth > 1280;

  // 全部驱动盘套装库（支持 12 套多选压力验收）
  const ALL_SETS = [
    { id: 'polar_metal', name: '极地重金属', img: 'media/polar_metal.png' },
    { id: 'woodpecker', name: '啄木鸟电音', img: 'media/woodpecker_electro.webp' },
    { id: 'shadow_harmony', name: '如影相随', img: 'media/shadow_harmony.webp' },
    { id: 'hormone_punk', name: '激素朋克', img: 'media/hormone_punk.webp' },
    { id: 'chaos_jazz', name: '混沌爵士', img: 'media/chaos_jazz.png' },
    { id: 'astral_voice', name: '静听嘉音', img: 'media/astral_voice.webp' },
    { id: 'fanged_metal', name: '獠牙重金属', img: 'media/fanged_metal.png' },
    { id: 'branch_blade', name: '折枝剑歌', img: 'media/polar_metal.png' },
    { id: 'freedom_blues', name: '自由蓝调', img: 'media/chaos_jazz.png' },
    { id: 'swing_jazz', name: '摇摆爵士', img: 'media/astral_voice.webp' },
    { id: 'puffer_electro', name: '河豚电音', img: 'media/woodpecker_electro.webp' },
    { id: 'proto_punk', name: '原始朋克', img: 'media/hormone_punk.webp' },
  ];

  const TEAMMATE_ROSTER = [
    { id: 'liuyin', name: '琉音', img: 'media/liuyin.png', cinema: 0, refine: 1, wEngine: '昨夜来电' },
    { id: 'qianxia', name: '千夏', img: 'media/qianxia.png', cinema: 2, refine: 1, wEngine: '思绪末梢' },
    { id: 'alice', name: '爱丽丝', img: 'media/alice_thymefield.png', cinema: 0, refine: 1, wEngine: '十方锻星' },
    { id: 'claret', name: '克拉蕾', img: 'media/claret.png', cinema: 0, refine: 1, wEngine: '猩红渴望' },
  ];

  // 爱丽丝真实 12 项灼烧乱流白盒数据（来自 core/calculator-core.js 实测）
  const ALICE_12_LAYERS = [
    ['局内攻击力', '2,070.9', '来自局内面板攻击力', '来源 4'],
    ['乱流倍率', '1900%', '灼烧乱流：1900%（基底 灼烧乱流；已流逝 0 秒；剩余 10 秒）', null],
    ['增伤乘区', '1.38', '1 + 通用/属性增伤 38%', '来源 3'],
    ['防御乘区', '0.4545', '减防后防御 = 953 × (1 - 0%) - 0\n防御乘区 = 794 / (794 + 953)', '来源 2'],
    ['抗性乘区', '1.1', 'clamp(1 - (火抗性 0% - 减抗 10%), 0.01, 2)', '来源 2'],
    ['失衡乘区', '1.5', 'Boss 已失衡，使用失衡倍率 150%', '来源 1'],
    ['异常精通区', '3.82', '异常精通 382 / 100', '来源 5'],
    ['等级区', '2', 'trunc(1 + (60 - 1) / 59, 4)', '来源 1'],
    ['异常增伤区', '1.25', '1 + 异常增伤 25%（十方锻星 + 核心被动）', '来源 2'],
    ['乱流增伤区', '1.18', '1 + 乱流增伤 18%（爱丽丝核心被动）', '来源 1'],
    ['异常增伤合计', '1.43', '1 + 异常增伤 25% + 乱流增伤 18%', '来源 3'],
    ['事件次数', '2', '单次乱流伤害 × 2', '来源 1'],
    ['最终伤害', '492,816', '246,408 × 2', null],
  ];

  // 爱丽丝 13 项极端样本（增加异常暴击区 → 触发展示层语义聚合，详情仍保留全部 13 原始行）
  const ALICE_13_LAYERS = [
    ...ALICE_12_LAYERS.slice(0, 11),
    ['异常暴击区', '1.35', '1 + 异常暴击率 70% × 异常暴击伤害 50%', '来源 2'],
    ALICE_12_LAYERS[11],
    ['最终伤害', '665,302', '332,651 × 2（含异常暴击期望）', null],
  ];

  const SCENARIOS = {
    ellen: {
      id: 'ellen',
      agentName: '艾莲',
      metaTag: 'S · 冰 · 强攻',
      img: 'media/ellen_joe.webp',
      crop: 'crop-ellen',
      hasPotential: true,
      level: 60, cinema: 1, potential: 6, core: 'F',
      skills: [12, 8, 7, 12, 12],
      wEngineOptions: [
        { id: 'deep_sea', name: '深海访客', img: 'media/zzz_wiki_225.png', hasOwnTeamBuff: false },
        { id: 'brimstone', name: '硫磺石', img: 'media/zzz_wiki_2188.png', hasOwnTeamBuff: false },
        { id: 'starlight', name: '星徽引擎（示例团队音擎）', img: 'media/hailfall_star_palace.png', hasOwnTeamBuff: true },
      ],
      wEngineId: 'deep_sea', wEngineLevel: 60, refine: 1,
      defaultTeam: ['liuyin', 'qianxia'],
      bossName: '死路屠夫', bossDef: 953, bossStun: 150, bossResLabel: '冰抗', bossRes: 0,
      cycleLabel: '默认循环（0影带琉音轴）', eventCount: 7,
      totalTitle: '当前总伤害', totalValue: '7,158,875', totalSuffix: '',
      whiteboxTitle: '伤害白盒',
      stats: [
        ['生命值', '10,209', '10,209'],
        ['攻击力', '3,034', '4,134'],
        ['防御力', '805', '805'],
        ['暴击率', '92.2%', '112.2%'],
        ['暴击伤害', '146%', '194%'],
        ['冲击力', '93', '93'],
        ['异常精通', '93', '93'],
        ['异常掌控', '94', '94'],
        ['穿透值', '18', '18'],
        ['穿透率', '0%', '0%'],
        ['通用伤害加成', '0%', '40%'],
      ],
      importantIdx: [1, 3, 4, 10],
      traces: typeof traces !== 'undefined' ? traces : [],
      sources: typeof sources !== 'undefined' ? sources : [],
      loadouts: ['导入配装 · 艾莲 (6/6)', '极地 4 + 啄木鸟 2 · 危局', '激素 4 + 折枝 2 · 爆发'],
      discSetForSlot: s => (s <= 4 ? ALL_SETS[0] : ALL_SETS[1]),
      discs: {
        1: ['生命值', '2,200', ['暴击率 +2', '7.2%'], ['暴击伤害 +1', '9.6%'], ['攻击力 +1', '6%'], ['穿透值', '9']],
        2: ['攻击力', '316', ['暴击率 +1', '4.8%'], ['暴击伤害 +2', '14.4%'], ['攻击力', '3%'], ['生命值', '112']],
        3: ['防御力', '184', ['暴击率 +2', '7.2%'], ['暴击伤害', '4.8%'], ['攻击力 +1', '6%'], ['攻击力 +1', '38']],
        4: ['暴击伤害', '48%', ['暴击率 +3', '9.6%'], ['攻击力 +1', '6%'], ['穿透值', '9'], ['生命值', '112']],
        5: ['冰属性伤害加成', '30%', ['暴击率 +1', '4.8%'], ['暴击伤害 +1', '9.6%'], ['攻击力 +2', '9%'], ['防御力', '15']],
        6: ['攻击力', '30%', ['暴击率 +2', '7.2%'], ['暴击伤害 +1', '9.6%'], ['攻击力 +1', '38'], ['生命值', '112']],
      },
      importantSub: k => /暴击|攻击力/.test(k),
      effectiveSubstats: 37,
      scoreNum: 7158875,
      defaultFourSets: ['shadow_harmony', 'polar_metal', 'hormone_punk'],
      defaultTwoSets: [],
      luminescence: null,
    },
    alice: {
      id: 'alice',
      agentName: '爱丽丝·泰姆菲尔德',
      metaTag: 'S · 物理 · 异常',
      img: 'media/alice_thymefield.png',
      crop: 'crop-poster',
      hasPotential: false,
      level: 60, cinema: 0, potential: 0, core: 'F',
      skills: [12, 12, 12, 12, 12],
      wEngineOptions: [
        { id: 'tenfold', name: '十方锻星', img: 'media/zzz_wiki_2188.png', hasOwnTeamBuff: false },
        { id: 'weeping', name: '双生泣星', img: 'media/hailfall_star_palace.png', hasOwnTeamBuff: false },
      ],
      wEngineId: 'tenfold', wEngineLevel: 60, refine: 1,
      defaultTeam: ['qianxia', 'liuyin'],
      bossName: '牲鬼·布林格', bossDef: 953, bossStun: 150, bossResLabel: '物理抗', bossRes: 0,
      cycleLabel: '强击 + 灼烧乱流轴', eventCount: 4,
      totalTitle: '当前总伤害', totalValue: '1,284,620', totalSuffix: '',
      whiteboxTitle: '伤害白盒',
      stats: [
        ['生命值', '7,673', '7,673'],
        ['攻击力', '2,071', '2,864'],
        ['防御力', '606', '606'],
        ['暴击率', '5.0%', '5.0%'],
        ['暴击伤害', '50.0%', '50.0%'],
        ['冲击力', '86', '86'],
        ['异常精通', '318', '382'],
        ['异常掌控', '172', '196'],
        ['穿透值', '0', '0'],
        ['穿透率', '0%', '0%'],
        ['通用伤害加成', '0%', '38%'],
      ],
      importantIdx: [1, 6, 7],
      traces: [
        {
          title: '异常结算 / 乱流（灼烧乱流） ×2',
          name: '乱流（灼烧乱流）',
          count: 2,
          damage: '492,816',
          normal: null,
          layers: ALICE_12_LAYERS,
          layers13: ALICE_13_LAYERS,
        },
        {
          title: '异常结算 / 强击 ×2',
          name: '强击结算',
          count: 2,
          damage: '791,804',
          normal: null,
          layers: [
            ['局内攻击力', '2,864', '来自局内面板攻击力', '来源 5'],
            ['强击倍率', '713%', '物理强击基础倍率', null],
            ['增伤乘区', '1.38', '1 + 通用/物理增伤 38%', '来源 3'],
            ['防御乘区', '0.4545', '794 / (794 + 953)', '来源 2'],
            ['抗性乘区', '1.1', '物理抗性 0% - 减抗 10%', '来源 2'],
            ['失衡乘区', '1.5', 'Boss 已失衡 150%', '来源 1'],
            ['异常精通区', '3.82', '382 / 100', '来源 5'],
            ['等级区', '2', '60 级角色系数', '来源 1'],
            ['事件次数', '2', '单次强击 × 2', '来源 1'],
            ['最终伤害', '791,804', '395,902 × 2', null],
          ],
        },
      ],
      sources: [
        {
          '异常精通区': '异常精通\n合计 382\n基础\n爱丽丝 | 初始 + 核心技\n118\n音擎\n十方锻星 | 副属性\n90\n驱动盘\n4 号位主词条 + 副词条 12 条\n144\n套装\n混沌爵士 | 2 件套\n30',
          '异常增伤合计': '异常增伤合计（含 2 项中间乘区）\n合计 1.43\n角色\n核心被动 · 剑花绽放（异常增伤）\n+15%\n音擎\n十方锻星 | 精 1 触发（异常增伤）\n+10%\n角色\n核心被动 · 极性乱流（乱流增伤）\n+18%',
          '增伤乘区': '通用 / 属性增伤\n合计 38%\n驱动盘\n5 号位物理伤害加成\n30%\n套装\n獠牙重金属 | 2 件套\n8%',
          '异常暴击区': '异常暴击期望\n合计 1.35\n角色\n核心被动 · 异常暴击率\n70%\n队友\n千夏 | 异常暴击伤害增益\n+50%',
        },
      ],
      loadouts: ['导入配装 · 爱丽丝 (6/6)', '獠牙 4 + 混沌 2'],
      discSetForSlot: s => (s <= 4 ? ALL_SETS[6] : ALL_SETS[4]),
      discs: {
        1: ['生命值', '2,200', ['异常精通 +3', '36'], ['攻击力 +1', '6%'], ['攻击力', '19'], ['生命值', '112']],
        2: ['攻击力', '316', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['穿透值', '9'], ['防御力', '15']],
        3: ['防御力', '184', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['生命值', '112'], ['防御力', '15']],
        4: ['异常精通', '92', ['攻击力 +3', '12%'], ['攻击力 +1', '38'], ['穿透值', '9'], ['生命值', '112']],
        5: ['物理伤害加成', '30%', ['异常精通 +2', '27'], ['攻击力 +1', '6%'], ['攻击力', '19'], ['防御力', '15']],
        6: ['异常掌控', '30%', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['攻击力', '19'], ['生命值', '112']],
      },
      importantSub: k => /异常精通|攻击力/.test(k),
      effectiveSubstats: 33,
      scoreNum: 1284620,
      defaultFourSets: ['fanged_metal', 'chaos_jazz'],
      defaultTwoSets: ['freedom_blues'],
      luminescence: null,
    },
    remielle: {
      id: 'remielle',
      agentName: '蕾米埃尔·丹',
      metaTag: 'S · 辉流 · 异常',
      img: 'media/remielle_dan.png',
      crop: 'crop-full',
      hasPotential: false,
      level: 60, cinema: 0, potential: 0, core: 'F',
      skills: [12, 12, 12, 12, 12],
      wEngineOptions: [
        { id: 'hailfall', name: '霰落星殿（自带团队效果）', img: 'media/hailfall_star_palace.png', hasOwnTeamBuff: true },
        { id: 'weeping', name: '双生泣星', img: 'media/zzz_wiki_2188.png', hasOwnTeamBuff: false },
      ],
      wEngineId: 'hailfall', wEngineLevel: 60, refine: 1,
      defaultTeam: ['alice', 'qianxia'],
      bossName: '亵渎者（危局）', bossDef: 953, bossStun: 150, bossResLabel: '辉流抗', bossRes: 0,
      cycleLabel: '流明队伍异常评分', eventCount: 1,
      totalTitle: '当前队伍异常评分', totalValue: '4,497.835', totalSuffix: '× k',
      whiteboxTitle: '队伍异常评分白盒',
      stats: [
        ['生命值', '9,140', '9,140'],
        ['攻击力', '2,418', '2,680'],
        ['防御力', '786', '786'],
        ['暴击率', '19.4%', '19.4%'],
        ['暴击伤害', '50.0%', '50.0%'],
        ['冲击力', '86', '86'],
        ['异常精通', '388', '456'],
        ['异常掌控', '172', '192'],
        ['穿透值', '18', '18'],
        ['穿透率', '0%', '0%'],
        ['通用伤害加成', '0%', '35%'],
      ],
      importantIdx: [1, 6, 7],
      traces: [
        {
          title: '异常结算 / 耀变队伍异常评分 ×1',
          name: '队伍异常评分',
          count: 1,
          damage: '4,497.835 × k',
          normal: null,
          layers: [
            ['队友初始攻击力', '2,800', '来自队伍评分参数（队友局外初始攻击力）', '来源 1'],
            ['丹局外攻击力', '2,418', '共享攻击 = min(40% × 2,418, 1,600) = 967.2', '来源 6'],
            ['丹局内异常精通', '456', '核心异化系数与耀变倍率驱动值', '来源 7'],
            ['耀变伤害占比', '50%', '来自队伍评分参数（耀变在队伍总伤害中占比）', '来源 1'],
            ['异化倍率', '1.191', '1 + 0.10 + 0.0002 × 456 = 1.1912', '来源 2'],
            ['队伍异常评分', '4,497.835 × k', '[2800 + 967.2] × 1.1912 × 队伍异常权重系数', null],
          ],
        },
      ],
      sources: [
        {
          '丹局内异常精通': '异常精通\n合计 456\n基础\n蕾米埃尔·丹 | 初始 + 核心技\n170\n音擎\n霰落星殿 | 精 1 局内触发\n68\n驱动盘\n4 号位主词条 + 副词条 12 条\n188\n套装\n混沌爵士 | 2 件套\n30',
          '异化倍率': '异化转化系数\n合计 1.191\n角色\n蕾米埃尔·丹 | 核心被动基础\n+0.10\n角色\n异常精通转化（0.0002 × 456）\n+0.0912',
        },
      ],
      loadouts: ['导入配装 · 蕾米埃尔 (6/6)', '混沌 4 + 静听 2'],
      discSetForSlot: s => (s <= 4 ? ALL_SETS[4] : ALL_SETS[5]),
      discs: {
        1: ['生命值', '2,200', ['异常精通 +3', '36'], ['攻击力 +1', '6%'], ['攻击力', '19'], ['生命值', '112']],
        2: ['攻击力', '316', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['穿透值', '9'], ['防御力', '15']],
        3: ['防御力', '184', ['异常精通 +3', '36'], ['攻击力 +1', '6%'], ['暴击率', '2.4%'], ['生命值', '112']],
        4: ['异常精通', '92', ['攻击力 +3', '12%'], ['攻击力 +1', '38'], ['穿透值', '9'], ['防御力', '15']],
        5: ['攻击力', '30%', ['异常精通 +2', '27'], ['攻击力 +1', '38'], ['穿透值 +1', '18'], ['生命值', '112']],
        6: ['异常掌控', '30%', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['攻击力', '19'], ['防御力', '15']],
      },
      importantSub: k => /异常精通|攻击力/.test(k),
      effectiveSubstats: 34,
      scoreNum: 4497.835,
      defaultFourSets: ['chaos_jazz', 'astral_voice'],
      defaultTwoSets: [],
      luminescence: { teammateAttack: 2800, sharePct: 50 },
    },
  };

  // 共享统一 Buff 模型（按分类作用域局部提交，互不覆盖）
  const BUFF_ITEMS = {
    self: [
      { id: 'self.core', name: '核心被动 · 凛冽利齿', desc: '急冻充能消耗时暴击伤害提升 100%' },
      { id: 'self.additional', name: '额外能力 · 风暴潮', desc: '造成冰属性伤害后冰伤提升 30%' },
      { id: 'self.cinema1', name: '影画 1 · 冰川先兆', desc: '消耗急冻充能提高暴击率最高 12%' },
    ],
    selfWEngine: [
      { id: 'selfW.passive', name: '深海访客 · 诸洋之王', desc: '普攻命中暴击率 +10%，冲刺攻击暴击率 +10%' },
      { id: 'selfW.team', name: '自身音擎附带团队效果（归属自身，不计入队友）', desc: '仅演示：即便启用也不触发“已有队友”误判' },
    ],
    teammate: [
      { id: 'tm.liuyin.core', name: '琉音 · 核心被动（冰抗 -10% / 失衡易伤 +35%）', desc: '需队伍中配置琉音' },
      { id: 'tm.qianxia.core', name: '千夏 · 核心被动（攻击力 +600 / 增伤 +25%）', desc: '需队伍中配置千夏' },
      { id: 'tm.qianxia.ex', name: '千夏 · 强化特殊技（失衡易伤 +25%）', desc: '覆盖率 100%' },
    ],
    teammateWEngine: [
      { id: 'tmW.1', name: '昨夜来电（队友携带 · 精 1）', desc: '全队增伤 +18%' },
      { id: 'tmW.2', name: '思绪末梢（队友携带 · 精 1）', desc: '全队攻击力 +15%' },
    ],
    teammateDriveDisc: [
      { id: 'tmD.1', name: '静听嘉音 4 件套（队友携带）', desc: '快支触发全队增伤最高 +24%' },
      { id: 'tmD.2', name: '摇摆爵士 4 件套（队友携带）', desc: '连携/终结技后全队增伤 +15%' },
    ],
    field: [
      { id: 'env.field.1', name: '危局强袭 · 极寒共鸣', desc: '暴击伤害 +25%，冰属性伤害 +15%' },
      { id: 'env.field.2', name: '防卫战 · 速攻增益', desc: '终结技伤害 +20%' },
    ],
    boss: [
      { id: 'env.boss.1', name: '死路屠夫 · 失衡易伤补偿', desc: '失衡状态受到伤害 +15%' },
    ],
    custom: [
      { id: 'env.custom.1', name: '自定义 · 额外增伤 10%', desc: '手动调试测试条目' },
    ],
  };

  // 初始化状态
  const initScenarioId = String(prop('scenario', 'ellen'));
  const initSc = SCENARIOS[initScenarioId] || SCENARIOS.ellen;
  const initOptState = String(prop('optState', 'idle'));
  const initEmptyTeam = Boolean(prop('emptyTeam', false));
  const initEmptyDiscs = Boolean(prop('emptyDiscs', false));
  const initManySets = Boolean(prop('manySets', false));
  const initSource = prop('discSource', initOptState === 'results' ? 2 : 1);

  const st = {
    theme: String(prop('defaultMode', 'dark')),
    ownerId: 'default-account',
    scenarioId: initSc.id,
    level: initSc.level,
    cinema: initSc.cinema,
    potential: initSc.potential,
    core: initSc.core,
    skills: [...initSc.skills],
    wEngineId: initSc.wEngineId,
    wEngineLevel: initSc.wEngineLevel,
    refine: initSc.refine,
    // 队友槽位（真实槽位状态）
    teamSlots: initEmptyTeam ? [null, null] : [...initSc.defaultTeam],
    // 8 类共享 Buff ID 集合
    buffs: new Set([
      'self.core', 'self.additional', 'self.cinema1', 'selfW.passive',
      ...(initEmptyTeam ? [] : ['tm.liuyin.core', 'tm.qianxia.core', 'tm.qianxia.ex', 'tmW.1', 'tmD.1']),
      ...(initSc.id === 'ellen' ? ['env.field.1'] : []),
    ]),
    // 流明参数（蕾米埃尔）
    lumAtk: prop('lumMissing', false) ? null : (initSc.luminescence?.teammateAttack ?? 2800),
    lumShare: prop('lumMissing', false) ? null : (initSc.luminescence?.sharePct ?? 50),
    // 驱动盘与优化器状态
    discSource: Number(initSource), // 0自选 1已有套装 2优化结果
    loadoutIdx: 0,
    missing: new Set(initEmptyDiscs ? [1, 2, 3, 4, 5, 6] : []),
    locked: new Set(initOptState === 'results' ? [1, 2, 3, 4, 5, 6] : []),
    excluded: new Set(),
    fourSets: initManySets ? ALL_SETS.map(s => s.id) : [...initSc.defaultFourSets],
    twoSets: [...initSc.defaultTwoSets],
    optState: initOptState, // idle | running | results | stale | error
    optProgress: 62.5,
    optElapsed: initOptState === 'running' ? '00:12' : '00:18',
    optRank: 1,
    optTotal: 10,
    hasOptResults: initOptState === 'results' || initOptState === 'stale' || Number(initSource) === 2,
    // 空队单人继续记忆（按 ownerId + scenarioId，本次页面生命周期；配队后主动清空）
    soloConfirmed: new Set(),
    // 面板与白盒状态
    focusImportant: false,
    hitIdx: 0,
    alice13: Boolean(prop('alice13', false)),
    // 白盒浮窗状态
    popLayerIdx: prop('pinLayer', null) !== null ? Number(prop('pinLayer', null)) : null,
    popPinned: prop('pinLayer', null) !== null,
    // 锁排说明浮层
    showLockHelp: false,
    // 移动端页签
    phoneTab: 'discs',
    // 演示条开关
    showDemoBar: Boolean(prop('showDemoBar', false)),
    // 当前打开的弹窗
    modal: null, // { type, tab, draft }
    runTimer: null,
  };

  let hoverHideTimer = null;

  const curSc = () => SCENARIOS[st.scenarioId];

  // 计算各类已启用 Buff 数量
  const countCategory = cat => BUFF_ITEMS[cat].filter(b => st.buffs.has(b.id)).length;

  // 严谨的空队判定：仅看真实队友槽位 + 三类队友 Buff（排除自身音擎 teamBuff！）
  function hasAnyTeammateConfig() {
    const hasSlot = st.teamSlots.some(Boolean);
    const hasTeamBuff = countCategory('teammate') + countCategory('teammateWEngine') + countCategory('teammateDriveDisc') > 0;
    return hasSlot || hasTeamBuff;
  }

  function hasMissingLuminescenceParams() {
    if (!curSc().luminescence) return false;
    return !(Number(st.lumAtk) > 0 && Number(st.lumShare) > 0 && Number(st.lumShare) <= 100);
  }

  function switchScenario(nextId) {
    const sc = SCENARIOS[nextId];
    if (!sc) return;
    st.scenarioId = sc.id;
    st.level = sc.level;
    st.cinema = sc.cinema;
    st.potential = sc.potential;
    st.core = sc.core;
    st.skills = [...sc.skills];
    st.wEngineId = sc.wEngineId;
    st.wEngineLevel = sc.wEngineLevel;
    st.refine = sc.refine;
    st.teamSlots = [...sc.defaultTeam];
    st.fourSets = [...sc.defaultFourSets];
    st.twoSets = [...sc.defaultTwoSets];
    st.loadoutIdx = 0;
    st.hitIdx = 0;
    st.lumAtk = sc.luminescence ? sc.luminescence.teammateAttack : null;
    st.lumShare = sc.luminescence ? sc.luminescence.sharePct : null;
    // 切角色立即关闭钉住的白盒浮窗
    closePopover(true);
    draw();
  }

  // 解析白盒原始行与展示行（>12 项在前端展示层语义聚合，原始行在详情弹窗完整保留）
  function getWhiteboxModel() {
    const sc = curSc();
    const tr = sc.traces[Math.min(st.hitIdx, sc.traces.length - 1)] || sc.traces[0];
    const rawLayers = (sc.id === 'alice' && st.alice13 && tr.layers13) ? tr.layers13 : tr.layers;
    const rawMultipliers = rawLayers.slice(0, -1);
    const resultRow = rawLayers[rawLayers.length - 1];

    // 默认全部原始展示；超过 12 项时按语义折叠「异常增伤区 + 乱流增伤区」进「异常增伤合计」
    let displayItems = rawMultipliers.map((row, idx) => ({
      key: `${row[0]}-${idx}`,
      label: row[0],
      value: row[1],
      formula: row[2],
      srcLabel: row[3],
      mergedChildren: null,
    }));

    if (displayItems.length > 12) {
      const anomIdx = displayItems.findIndex(x => x.label === '异常增伤区');
      const turbIdx = displayItems.findIndex(x => x.label === '乱流增伤区');
      const sumIdx = displayItems.findIndex(x => x.label === '异常增伤合计');
      if (anomIdx >= 0 && turbIdx >= 0 && sumIdx >= 0) {
        const children = [displayItems[anomIdx], displayItems[turbIdx]];
        displayItems[sumIdx] = {
          ...displayItems[sumIdx],
          mergedChildren: children,
        };
        displayItems = displayItems.filter((_, i) => i !== anomIdx && i !== turbIdx);
      }
    }

    return { tr, rawLayers, rawMultipliers, displayItems, resultRow };
  }

  // 根据方案与精修微调分数，让用户交互时感受到钉住浮窗实时刷新
  function currentScoreDisplay() {
    const sc = curSc();
    if (st.missing.size === 6) return { text: '—', ratio: null };
    const rankFactor = st.discSource === 2 ? Math.max(0.92, 1 - (st.optRank - 1) * 0.008) : (st.discSource === 0 ? 0.986 : 1);
    const refineFactor = 1 + (st.refine - 1) * 0.025;
    const val = sc.scoreNum * rankFactor * refineFactor;
    const text = sc.luminescence
      ? `${fmtInt(val.toFixed(3))} ${sc.totalSuffix}`
      : Math.round(val).toLocaleString('en-US');
    const ratio = st.hasOptResults ? Math.min(100, Math.round(rankFactor * 1000) / 10) : null;
    return { text, ratio };
  }

  // 解析分组来源文本
  function renderGroupedSourcesHtml(rawText) {
    if (!rawText) return '';
    const lines = String(rawText).split('\n').map(s => s.trim()).filter(Boolean);
    const catRe = /^(基础|角色|音擎|队友|驱动盘|套装|配置)$/;
    const out = [];
    let i = 0;
    while (i < lines.length) {
      if (catRe.test(lines[i])) {
        const cat = lines[i++];
        const name = lines[i++] || '';
        const val = lines[i++] || '';
        const note = (i < lines.length && !catRe.test(lines[i]) && !/^合计 /.test(lines[i + 1] || '')) ? lines[i++] : '';
        out.push(`<div class="src-row"><span class="src-cat">${esc(cat)}</span><span class="src-name">${esc(name)}</span><span class="src-val">${esc(val)}</span>${note ? `<span class="src-note">${esc(note)}</span>` : ''}</div>`);
      } else {
        const heading = lines[i++];
        const totalLine = lines[i] && /^合计 /.test(lines[i]) ? lines[i++] : '';
        const capMatch = heading.match(/^(.*?)\s*(有效上限.*)$/);
        out.push(`<div class="src-group-head"><strong>${esc(capMatch ? capMatch[1] : heading)}</strong>${capMatch ? `<span class="src-cap">${esc(capMatch[2])}</span>` : ''}${totalLine ? `<b>${esc(totalLine)}</b>` : ''}</div>`);
      }
    }
    return out.join('');
  }

  // =========================================================
  // 渲染各区域
  // =========================================================
  function renderTopbar() {
    const pages = [['计算', 'calculator'], ['驱动盘', 'database'], ['账号', 'user-round'], ['展柜', 'download'], ['设置', 'settings'], ['维护', 'settings-2']];
    return `<header class="topbar">
      <div class="topbar-inner">
        <div class="brand"><img src="media/zzz-mark.svg" width="26" height="26" alt=""><span>ZZZ Calculator</span></div>
        <nav class="nav" aria-label="主导航">
          ${pages.map(([label, ic], i) => `<button type="button" class="${i === 0 ? 'current' : ''}" data-do="${i === 0 ? 'home' : 'toast:演示仅展示工作台'}">${icon(ic, 14)}${label}</button>`).join('')}
        </nav>
        <div class="topbar-actions">
          <button type="button" class="icon-btn" data-do="toggleTheme" title="切换深浅主题" aria-label="切换深浅主题">${icon(st.theme === 'dark' ? 'moon' : 'sun', 15)}</button>
          <span class="account-chip">${icon('user-round', 13)}默认用户</span>
        </div>
      </div>
    </header>`;
  }

  function renderDemoStrip() {
    if (!st.showDemoBar) return '';
    return `<div class="demo-strip" aria-label="验收状态快速切换">
      <strong>验收态：</strong>
      <button type="button" class="${st.missing.size === 6 ? 'is-on' : ''}" data-do="demo:empty">0/6 空盘</button>
      <button type="button" class="${st.missing.size === 0 && st.discSource === 1 && st.optState !== 'running' ? 'is-on' : ''}" data-do="demo:full">6/6 满盘</button>
      <button type="button" class="${st.optState === 'running' ? 'is-on' : ''}" data-do="demo:running">优化中</button>
      <button type="button" class="${st.discSource === 2 && st.optState === 'results' ? 'is-on' : ''}" data-do="demo:results">优化结果</button>
      <button type="button" class="${st.optState === 'stale' ? 'is-on' : ''}" data-do="demo:stale">限制变更告警</button>
      <button type="button" class="${st.fourSets.length >= 10 ? 'is-on' : ''}" data-do="demo:sets12">12套4件套</button>
      <button type="button" class="${!hasAnyTeammateConfig() ? 'is-on' : ''}" data-do="demo:emptyTeam">清空队友</button>
      ${st.scenarioId === 'alice' ? `<button type="button" class="${st.alice13 ? 'is-on' : ''}" data-do="demo:alice13">13项语义聚合</button>` : ''}
      ${st.scenarioId === 'remielle' ? `<button type="button" class="${hasMissingLuminescenceParams() ? 'is-on' : ''}" data-do="demo:lumMissing">缺流明必填项</button>` : ''}
    </div>`;
  }

  function renderLeftCol() {
    const sc = curSc();
    const curW = sc.wEngineOptions.find(w => w.id === st.wEngineId) || sc.wEngineOptions[0];
    const selfBuffCnt = countCategory('self') + countCategory('selfWEngine');
    const teamBuffCnt = countCategory('teammate');
    const teamWBuffCnt = countCategory('teammateWEngine');
    const teamDBuffCnt = countCategory('teammateDriveDisc');
    const fieldCnt = countCategory('field');
    const bossCnt = countCategory('boss');
    const customCnt = countCategory('custom');
    const envTotal = fieldCnt + bossCnt + customCnt;
    const teamEmpty = !hasAnyTeammateConfig();
    const lumMissing = hasMissingLuminescenceParams();

    // 步骤 1：角色与装备
    const cardAgent = `<section class="wb-card card-agent">
      <div class="agent-hero-top">
        <div class="agent-hero-left">
          <div class="agent-eyebrow">
            <span class="wb-card-title"><span class="step-badge">1</span>角色与装备</span>
            <span class="agent-eyebrow-meta">${esc(sc.metaTag)}</span>
          </div>
          <select class="quick-select" data-change="agent" aria-label="选择角色">
            ${Object.values(SCENARIOS).map(item => `<option value="${item.id}" ${item.id === sc.id ? 'selected' : ''}>${esc(item.agentName)}</option>`).join('')}
          </select>
        </div>
        <button type="button" class="agent-avatar-btn" data-do="openModal:agent:base" title="点击打开角色与自身 Buff 详情配置">
          <img src="${sc.img}" alt="${esc(sc.agentName)}" class="${sc.crop}">
        </button>
      </div>
      <div class="agent-body">
        <div class="profile-fields ${sc.hasPotential ? '' : 'cols-3'}">
          <label class="mini-field"><span>等级</span><input type="number" min="1" max="60" value="${st.level}" data-change="level"></label>
          <label class="mini-field"><span>影画</span><select data-change="cinema">${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${st.cinema === n ? 'selected' : ''}>${n} 影</option>`).join('')}</select></label>
          ${sc.hasPotential ? `<label class="mini-field"><span>潜能影像</span><select data-change="potential">${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${st.potential === n ? 'selected' : ''}>P${n}</option>`).join('')}</select></label>` : ''}
          <label class="mini-field"><span>核心技</span><select data-change="core">${['未激活', 'A', 'B', 'C', 'D', 'E', 'F'].map(c => `<option value="${c}" ${st.core === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </div>
        <div class="wengine-block">
          <img class="wengine-thumb" src="${curW.img}" alt="">
          <div class="wengine-controls">
            <select class="quick-select" style="height:26px;font-size:12px" data-change="wEngine" aria-label="选择音擎">
              ${sc.wEngineOptions.map(w => `<option value="${w.id}" ${w.id === curW.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
            </select>
            <div class="wengine-subrow">
              <label class="inline-kv"><span>等级</span><input type="number" min="1" max="60" value="${st.wEngineLevel}" data-change="wLevel"></label>
              <label class="inline-kv"><span>精修</span><select data-change="refine">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${st.refine === n ? 'selected' : ''}>${n} 精</option>`).join('')}</select></label>
            </div>
          </div>
        </div>
        <button type="button" class="agent-summary-bar" data-do="openModal:agent:base" title="调整 5 项技能等级、自身 Buff 与自身音擎 Buff">
          <span class="agent-summary-text">技能 <b>${st.skills.join('/')}</b> · 自身/音擎 <b>${selfBuffCnt}</b> 项</span>
          <span class="agent-summary-action">详情配置${icon('chevron-right', 13)}</span>
        </button>
      </div>
    </section>`;

    // 步骤 2：队伍配置（2 个常驻槽位）
    const slotHtml = [0, 1].map(idx => {
      const tmId = st.teamSlots[idx];
      const tm = TEAMMATE_ROSTER.find(m => m.id === tmId);
      if (!tm) {
        return `<button type="button" class="team-slot-btn is-empty" data-do="openModal:team:teammate">
          ${icon('plus', 14)}<span>选择队友 ${idx + 1}</span>
        </button>`;
      }
      return `<button type="button" class="team-slot-btn" data-do="openModal:team:teammate" title="配置 ${esc(tm.name)} 的影画、音擎与驱动盘 Buff">
        <span class="team-slot-avatar"><img src="${tm.img}" alt="${esc(tm.name)}"></span>
        <span class="team-slot-copy"><strong>${esc(tm.name)}</strong><small>${tm.cinema} 影 · ${tm.refine} 精</small></span>
      </button>`;
    }).join('');

    const teamBadge = teamEmpty
      ? `<span class="pill-muted pill-warn">未选队友</span>`
      : `<span class="pill-muted">Buff ${teamBuffCnt} · 音擎 ${teamWBuffCnt} · 盘 ${teamDBuffCnt}</span>`;

    const cardTeam = `<section class="wb-card card-team">
      <div class="wb-card-head">
        <span class="wb-card-title"><span class="step-badge">2</span>队伍配置</span>
        ${teamBadge}
      </div>
      <div class="wb-card-body">
        <div class="team-slots">${slotHtml}</div>
        <button type="button" class="left-sec-btn" data-do="openModal:team:teammate">
          <span>${icon('users', 14)} 配置队友与队友增益</span>
          ${icon('chevron-right', 14)}
        </button>
      </div>
    </section>`;

    // 步骤 3：环境与其他 Buff
    const envSummary = envTotal
      ? `场地 ${fieldCnt} 项 · Boss ${bossCnt} 项 · 自定义 ${customCnt} 项`
      : '当前未启用场地 / Boss / 自定义增益';
    const cardEnv = `<section class="wb-card card-env">
      <div class="wb-card-head">
        <span class="wb-card-title"><span class="step-badge">3</span>环境与其他 Buff</span>
        <span class="pill-muted">${envTotal} 项</span>
      </div>
      <div class="wb-card-body">
        <div class="env-summary-row">
          <span title="${esc(envSummary)}">${esc(envSummary)}</span>
          <button type="button" class="btn-compact" data-do="openModal:env:field">配置</button>
        </div>
      </div>
    </section>`;

    // 步骤 4：战斗与目标（流明角色直接从摘要打开参数设置，缺必填高亮）
    const topBattleRow = sc.luminescence
      ? `<div class="battle-row ${lumMissing ? 'is-error' : ''}">
          <div class="battle-row-copy">
            <strong>${lumMissing ? '缺少流明队伍评分必填参数' : '流明队伍异常评分参数'}</strong>
            <small>${lumMissing ? '请填写队友初始攻击力与耀变占比后再优化' : `队友初始攻 ${st.lumAtk} · 耀变占比 ${st.lumShare}%`}</small>
          </div>
          <button type="button" class="btn-compact" data-do="openModal:lum:base">${lumMissing ? '立即填写' : '参数'}</button>
        </div>`
      : `<div class="battle-row">
          <div class="battle-row-copy">
            <strong>${esc(sc.cycleLabel)}</strong>
            <small>事件摘要 · ${sc.eventCount} 项事件 · 期望伤害</small>
          </div>
          <button type="button" class="btn-compact" data-do="openModal:battle:events">查看</button>
        </div>`;

    const cardBattle = `<section class="wb-card card-battle">
      <div class="wb-card-head">
        <span class="wb-card-title"><span class="step-badge">4</span>战斗与目标</span>
        <span class="pill-muted">${sc.eventCount} 项</span>
      </div>
      <div class="wb-card-body">
        ${topBattleRow}
        <div class="battle-row">
          <div class="battle-row-copy">
            <strong>${esc(sc.bossName)}</strong>
            <small>防御 ${sc.bossDef} · 失衡 ${sc.bossStun}% · ${sc.bossResLabel} ${sc.bossRes}%</small>
          </div>
          <button type="button" class="btn-compact" data-do="openModal:boss:base">Boss 设置</button>
        </div>
        <button type="button" class="left-sec-btn" data-do="openModal:battle:events">
          <span>${icon('list-ordered', 14)} 配置技能循环与目标</span>
          ${icon('chevron-right', 14)}
        </button>
      </div>
    </section>`;

    return `<aside class="wb-col wb-col-left">${cardAgent}${cardTeam}${cardEnv}${cardBattle}</aside>`;
  }

  function renderSetChips(ids, maxShow, emptyText, modalType) {
    if (!ids.length) return `<span class="set-chip-empty">${esc(emptyText)}</span>`;
    const list = ids.map(id => ALL_SETS.find(s => s.id === id)).filter(Boolean);
    const shown = list.slice(0, maxShow);
    const rest = list.length - shown.length;
    const restTitle = list.map(s => s.name).join('、');
    return shown.map(s => `<span class="set-chip" title="${esc(s.name)}"><img src="${s.img}" alt=""><span>${esc(s.name)}</span></span>`).join('')
      + (rest > 0 ? `<button type="button" class="set-chip-more" data-do="openModal:${modalType}:base" title="已选 ${list.length} 套：${esc(restTitle)}">+${rest}</button>` : '');
  }

  function renderCenterCol() {
    const sc = curSc();
    const scoreInfo = currentScoreDisplay();
    const isRunning = st.optState === 'running';

    // 上卡：驱动盘优化（开始优化置于最显眼 C 位；优化中原位变为取消优化；固定单行状态槽）
    let statusClass = '';
    let statusInner = '';
    if (isRunning) {
      statusClass = 'is-running';
      statusInner = `<span class="opt-status-text">${icon('loader-circle', 14)}<strong>正在搜索最优配装 ${st.optProgress.toFixed(1)}%</strong></span>
        <span class="opt-progress-bar"><i class="opt-progress-fill" style="width:${st.optProgress}%"></i></span>
        <span class="opt-elapsed">${st.optElapsed}</span>`;
    } else if (st.optState === 'error') {
      statusClass = 'is-error';
      statusInner = `<span class="opt-status-text">${icon('alert-circle', 14)}<strong>当前限定条件下未找到合法 6 件套组合</strong></span>
        <button type="button" class="btn-compact" data-do="toast:可放宽主词条或套装限制后重试">查看详情</button>`;
    } else if (st.optState === 'stale') {
      statusClass = 'is-warn';
      statusInner = `<span class="opt-status-text">${icon('alert-triangle', 14)}<span>驱动盘锁定/排除或配置已变更，需重新优化</span></span>
        <span class="opt-status-pill">旧结果仍可查看</span>`;
    } else if (st.optState === 'results' && st.hasOptResults) {
      statusInner = `<span class="opt-status-text">${icon('check', 14)}<span>已完成 · 找到 ${st.optTotal} 套精确结果 · 4件套 Buff 手动</span></span>
        <span class="opt-status-pill">耗时 ${st.optElapsed}</span>`;
    } else {
      statusInner = `<span class="opt-status-text">${icon('sliders-horizontal', 13)}<span>精确搜索 · 主词条限制 7 项 · 4件套 Buff 手动</span></span>
        <span class="opt-status-pill">就绪</span>`;
    }

    const cardOpt = `<section class="wb-card card-opt-top">
      <div class="opt-top-head">
        <span class="wb-card-title">${icon('sparkles', 15)}驱动盘优化</span>
        <div class="opt-top-actions">
          <button type="button" class="btn-secondary" data-do="openModal:optConfig:base">${icon('sliders-horizontal', 13)}计算配置</button>
          ${isRunning
            ? `<button type="button" class="btn-cta-cancel" data-do="cancelOpt">${icon('square', 13)}取消优化</button>`
            : `<button type="button" class="btn-cta-start" data-do="startOpt">${icon('play', 14)}开始优化</button>`}
        </div>
      </div>
      <div class="wb-card-body">
        <div class="opt-set-grid">
          <div class="opt-set-box">
            <div class="opt-set-head">
              <span>限定 4 件套（已选 ${st.fourSets.length}）</span>
              <button type="button" class="btn-compact" data-do="openModal:fourSets:base">选择</button>
            </div>
            <div class="opt-set-chips">${renderSetChips(st.fourSets, 3, '未选择限定 4 件套', 'fourSets')}</div>
          </div>
          <div class="opt-set-box">
            <div class="opt-set-head">
              <span>额外 2 件套</span>
              <span>
                ${st.twoSets.length ? `<button type="button" class="btn-compact" style="border:0;background:transparent" data-do="clearTwoSets">清空</button>` : ''}
                <button type="button" class="btn-compact" data-do="openModal:twoSets:base">选择</button>
              </span>
            </div>
            <div class="opt-set-chips">${renderSetChips(st.twoSets, 2, '自动匹配任意 2 件套', 'twoSets')}</div>
          </div>
        </div>
        <div class="opt-status-slot ${statusClass}" role="status" aria-live="polite">${statusInner}</div>
      </div>
    </section>`;

    // 下卡：驱动盘方案（大号显眼 ? 锁/排说明 + 统一评分区 + 固定 38px 模式控制栏 + 6 槽固定 116px）
    const lockHelpHtml = st.showLockHelp
      ? `<div class="help-popover" role="tooltip">
          <div class="help-popover-row">
            <span class="help-icon-badge is-lock">${icon('lock', 12)}</span>
            <div><strong>锁定：</strong>自动优化时只供当前角色使用，其他角色会自动排除此盘。</div>
          </div>
          <div class="help-popover-row">
            <span class="help-icon-badge is-ban">${icon('ban', 12)}</span>
            <div><strong>排除：</strong>当前角色下次优化跳过此盘，不影响其他角色、手动方案或已有套装。</div>
          </div>
        </div>`
      : '';

    let modeBarHtml = '';
    if (st.discSource === 0) {
      const equippedCnt = 6 - st.missing.size;
      const s4 = sc.discSetForSlot(1).name;
      const s2 = sc.discSetForSlot(5).name;
      modeBarHtml = `<div class="mode-manual-summary">
        ${equippedCnt === 0
          ? `<span>未选择驱动盘 · 点击下方任意槽位选盘</span>`
          : `<strong>已选 ${equippedCnt}/6 件</strong><span>· ${esc(s4)} ×4 · ${esc(s2)} ×2</span>`}
      </div>
      <button type="button" class="btn-compact" data-do="toggleAllDiscs">${equippedCnt === 0 ? '填充样例 6 盘' : '清空预览'}</button>`;
    } else if (st.discSource === 1) {
      const equippedCnt = 6 - st.missing.size;
      const s4 = sc.discSetForSlot(1).name;
      const s2 = sc.discSetForSlot(5).name;
      const compText = equippedCnt === 6 ? `${s4} ×4 · ${s2} ×2` : `当前缺 ${6 - equippedCnt} 件驱动盘`;
      modeBarHtml = `<div class="mode-loadout-wrap">
        <select class="mode-loadout-select" data-change="loadout" aria-label="选择已有套装">
          ${sc.loadouts.map((name, i) => `<option value="${i}" ${i === st.loadoutIdx ? 'selected' : ''}>${esc(name)}</option>`).join('')}
        </select>
        <div class="mode-loadout-meta">
          <span class="mode-loadout-sets" title="${esc(compText)}">${esc(compText)}</span>
          <span class="pill-muted ${equippedCnt === 6 ? 'pill-ok' : 'pill-warn'}">${equippedCnt === 6 ? '完整 6/6' : `缺 ${6 - equippedCnt} 盘`}</span>
        </div>
      </div>`;
    } else {
      const allLocked = st.locked.size === 6;
      const actualSet = sc.discSetForSlot(1);
      modeBarHtml = `<div class="mode-opt-controls">
        <div class="rank-stepper">
          <button type="button" data-do="rankPrev" aria-label="上一套">${icon('chevron-left', 13)}</button>
          <span class="rank-num">第 ${st.optRank} / ${st.optTotal} 套</span>
          <button type="button" data-do="rankNext" aria-label="下一套">${icon('chevron-right', 13)}</button>
        </div>
        <input type="range" class="rank-slider" min="1" max="${st.optTotal}" value="${st.optRank}" data-input="optRank" aria-label="切换优化方案序号">
        <span class="actual-4pc-pill" title="实际 4 件套：${esc(actualSet.name)}">
          <img src="${actualSet.img}" alt=""><span class="actual-prefix">实际 4 件套：</span><span>${esc(actualSet.name)}</span>
        </span>
        <button type="button" class="btn-lock-all" data-do="lockAll">
          ${icon(allLocked ? 'unlock' : 'lock', 12)}${allLocked ? '一键解锁' : '一键锁定'}
        </button>
      </div>`;
    }

    const order = [1, 6, 2, 5, 3, 4];
    const discCardsHtml = order.map(slot => {
      const empty = st.missing.has(slot);
      if (empty) {
        return `<article class="disc-card is-empty" data-slot="${slot}">
          <div class="disc-top">
            <span class="slot-tag">${slot}</span>
            <span class="disc-set-inline">空槽位</span>
          </div>
          <button type="button" class="disc-empty-center" data-do="equipSlot:${slot}">
            <span class="disc-empty-circle">${icon('plus', 15)}</span>
            <span>点击选择 ${slot} 号位驱动盘</span>
          </button>
        </article>`;
      }
      const d = sc.discs[slot];
      const setMeta = sc.discSetForSlot(slot);
      const isLocked = st.locked.has(slot);
      const isExcluded = st.excluded.has(slot);
      const subRowsHtml = d.slice(2).map(([k, v]) => {
        const m = String(k).match(/^(.*?)(\s*\+\d+)$/);
        const subName = m ? m[1].trim() : String(k);
        const subRoll = m ? m[2].trim() : '';
        return `<div class="disc-sub-row ${sc.importantSub(k) ? 'is-hot' : ''}">
          <span class="disc-sub-name" title="${esc(k)}">${esc(subName)}</span>
          <span class="disc-sub-roll">${esc(subRoll)}</span>
          <span class="disc-sub-val">${esc(v)}</span>
        </div>`;
      }).join('');
      return `<article class="disc-card" data-slot="${slot}">
        <div class="disc-split">
          <div class="disc-left">
            <div class="disc-top">
              <span class="slot-tag">${slot}</span>
              <span class="disc-set-inline" title="${esc(setMeta.name)}">${esc(setMeta.name)}</span>
              <span class="disc-lvl">S+15</span>
            </div>
            <div class="disc-left-main">
              <img class="disc-record" src="${setMeta.img}" alt="">
              <div class="disc-main-stack">
                <span class="disc-main-name" title="${esc(d[0])}">${esc(d[0])}</span>
                <span class="disc-main-val">${esc(d[1])}</span>
              </div>
            </div>
            <div class="disc-acts">
              <button type="button" class="disc-act-btn ${isLocked ? 'is-locked' : ''}" data-do="toggleLock:${slot}" title="${isLocked ? '解除锁定' : '锁定给当前角色'}">${icon('lock', 12)}</button>
              <button type="button" class="disc-act-btn ${isExcluded ? 'is-excluded' : ''}" data-do="toggleExclude:${slot}" title="${isExcluded ? '取消排除' : '下次优化排除此盘'}">${icon('ban', 12)}</button>
              ${st.discSource === 0 ? `<button type="button" class="disc-swap-btn" data-do="openModal:swapDisc:${slot}">更换</button>` : ''}
            </div>
          </div>
          <div class="disc-right" aria-label="副词条">${subRowsHtml}</div>
        </div>
      </article>`;
    }).join('');

    const cardDiscs = `<section class="wb-card card-discs">
      <div class="wb-card-head">
        <div class="disc-head-left">
          <span class="wb-card-title">${icon('disc-3', 15)}驱动盘方案</span>
          <div class="help-pill-wrap" data-help-wrap>
            <button type="button" class="help-pill-btn" data-do="toggleLockHelp" aria-expanded="${st.showLockHelp}" title="查看锁定与排除说明">
              <span class="q-dot">?</span><span>锁/排说明</span>
            </button>
            ${lockHelpHtml}
          </div>
        </div>
        <div class="opt-top-actions">
          <button type="button" class="btn-compact" data-do="toast:已演示保存当前配装为套装" ${st.missing.size === 6 ? 'disabled' : ''}>${icon('save', 12)}存为套装</button>
          <button type="button" class="btn-compact" style="background:var(--accent-soft);border-color:var(--accent-line);color:var(--accent)" data-do="openModal:analysis:base" ${st.missing.size === 6 ? 'disabled' : ''}>${icon('chart-column', 12)}词条分析</button>
        </div>
      </div>
      <div class="wb-card-body">
        <div class="source-score-bar">
          <div class="segmented" role="radiogroup" aria-label="方案来源">
            ${['自选', '已有套装', '优化结果'].map((lbl, idx) => `<button type="button" role="radio" aria-checked="${st.discSource === idx}" data-do="discSource:${idx}" ${idx === 2 && !st.hasOptResults ? 'disabled title="完成优化后可查看"' : ''}>${lbl}</button>`).join('')}
          </div>
          <div class="unified-metrics">
            <div class="metric-inline">
              <div class="metric-inline-top">
                <span class="metric-inline-label">${sc.luminescence ? '异常评分' : '评分'}</span>
                <span class="metric-inline-val">${scoreInfo.text}</span>
                ${scoreInfo.ratio !== null ? `<span class="metric-inline-ratio">${scoreInfo.ratio}%</span>` : ''}
              </div>
              <span class="metric-ratio-line" aria-hidden="true"><i style="width:${scoreInfo.ratio ?? (st.missing.size === 6 ? 0 : 100)}%;background:${scoreInfo.ratio !== null ? 'var(--accent)' : 'var(--faint-bar)'}"></i></span>
            </div>
            <div class="metric-inline">
              <div class="metric-inline-top">
                <span class="metric-inline-label">有效副词条</span>
                <span class="metric-inline-val">${st.missing.size === 6 ? '—' : sc.effectiveSubstats}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="mode-control-slot">${modeBarHtml}</div>
        <div class="disc-grid">${discCardsHtml}</div>
      </div>
    </section>`;

    return `<main class="wb-col wb-col-center">${cardOpt}${cardDiscs}</main>`;
  }

  function renderRightCol() {
    const sc = curSc();
    const scoreInfo = currentScoreDisplay();
    const wb = getWhiteboxModel();
    const cnt = wb.displayItems.length;
    const gridCls = cnt <= 5 ? 'cols-2' : (cnt >= 10 ? 'cols-4' : '');

    // 面板表
    const rowsHtml = sc.stats.map(([label, outV, inV], i) => {
      const imp = sc.importantIdx.includes(i);
      if (st.focusImportant && !imp) return '';
      return `<tr><th class="${imp ? 'hot' : ''}">${esc(label)}</th><td>${esc(outV)}</td><td>${esc(inV)}</td></tr>`;
    }).join('');

    const cardTop = `<section class="wb-card card-summary-panel">
      <div class="total-damage-bar">
        <span class="wb-card-title">${icon('crosshair', 15)}${esc(sc.totalTitle)}</span>
        <span class="total-damage-val">${st.missing.size === 6 ? '—' : scoreInfo.text}</span>
      </div>
      <div class="panel-table-wrap">
        <div class="panel-subbar">
          <span>属性面板</span>
          <button type="button" class="panel-focus-btn" data-do="toggleFocusStats" aria-pressed="${st.focusImportant}">
            ${icon('list-filter', 12)}${st.focusImportant ? '显示全部' : '只看重点'}
          </button>
        </div>
        <table class="panel-table">
          <thead><tr><th>属性</th><th>局外</th><th>局内</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </section>`;

    // 白盒卡（已删除「全部展开」，仅保留「查看详情」与悬停/点击左浮窗）
    const trList = sc.traces;
    const eventNavHtml = trList.length > 1
      ? `<div class="event-nav">
          <button type="button" data-do="prevHit" aria-label="上一事件">${icon('chevron-left', 13)}</button>
          <button type="button" class="event-pick" data-do="openModal:hitList:base">
            <span class="event-pick-title">${esc(wb.tr.name)} ×${wb.tr.count}</span>
            <span class="event-pick-idx">${st.hitIdx + 1}/${trList.length} ${icon('chevron-down', 12)}</span>
          </button>
          <button type="button" data-do="nextHit" aria-label="下一事件">${icon('chevron-right', 13)}</button>
        </div>`
      : '';

    const partsHtml = wb.displayItems.map((item, idx) => {
      const active = st.popLayerIdx === idx;
      const mergedCls = item.mergedChildren ? 'is-merged' : '';
      return `<button type="button" class="wb-part ${active ? 'is-active' : ''} ${mergedCls}" data-wb-part="${idx}" data-do="pinLayer:${idx}" aria-expanded="${active}" title="${esc(item.label)}：${esc(item.value)}${item.mergedChildren ? '（含合并子项，悬停查看）' : ''}">
        <small><span class="wb-part-label">${esc(item.label)}</span>${icon(item.mergedChildren ? 'layers' : 'info', 11)}</small>
        <b>${esc(fmtInt(item.value))}</b>
      </button>`;
    }).join('');

    const shareText = sc.id === 'ellen' && trList.length > 1
      ? `${(Number(String(wb.tr.damage).replace(/,/g, '')) / 7158875 * 100).toFixed(1)}%`
      : '';

    const splitBar = trList.length > 1
      ? `<div class="wb-split-bar" aria-hidden="true">${trList.map((t, idx) => `<span style="flex:${Number(String(t.damage).replace(/,/g, '')) || 1}" class="${idx === st.hitIdx ? 'is-picked' : ''}"></span>`).join('')}</div>`
      : '';

    const compareHtml = wb.tr.normal
      ? `<div class="wb-compare">
          <span>暴击<b>${esc(wb.tr.damage)}</b> · 非暴击<b>${esc(wb.tr.normal)}</b></span>
          <span class="wb-compare-hint">${isThreeCol() ? '悬停看推导 · 点击固定' : '点选乘区看推导'}</span>
        </div>`
      : `<div class="wb-compare">
          <span>${sc.id === 'alice' && st.alice13 ? '13 项已聚合为 11 格（详情见全部）' : `${wb.rawMultipliers.length} 项乘区`}</span>
          <span class="wb-compare-hint">${isThreeCol() ? '悬停看推导 · 点击固定' : '点选乘区看推导'}</span>
        </div>`;

    const cardWhitebox = `<section class="wb-card card-whitebox" data-whitebox-card>
      <div class="wb-card-head">
        <span class="wb-card-title">${icon('layers', 15)}${esc(sc.whiteboxTitle)}</span>
        <button type="button" class="btn-compact" style="border:0;background:transparent;color:var(--accent)" data-do="openModal:detail:base">
          查看详情${icon('arrow-up-right', 13)}
        </button>
      </div>
      <div class="wb-card-body">
        ${eventNavHtml}
        <div class="wb-parts-stage">
          <div class="wb-parts ${gridCls}">${partsHtml}</div>
        </div>
        <button type="button" class="wb-sum-bar" data-do="openModal:detail:base" title="查看完整伤害推导详情">
          <span class="wb-sum-left">${sc.luminescence ? '队伍异常评分' : '本事件伤害'}${shareText ? `<em class="wb-sum-share">${shareText}</em>` : ''}</span>
          <span class="wb-sum-val">${esc(wb.tr.damage)}</span>
        </button>
        ${splitBar}
        ${compareHtml}
      </div>
    </section>`;

    return `<aside class="wb-col wb-col-right">${cardTop}${cardWhitebox}</aside>`;
  }

  function renderPhoneView() {
    const sc = curSc();
    const scoreInfo = currentScoreDisplay();
    const tabs = [['discs', '六盘'], ['profile', '角色'], ['opt', '优化'], ['stats', '面板'], ['white', '白盒']];
    const topCard = `<section class="wb-card phone-header-card">
      <div class="phone-top-row">
        <div class="phone-agent-mini">
          <img src="${sc.img}" alt="${esc(sc.agentName)}">
          <div>
            <strong style="font-size:14px">${esc(sc.agentName)}</strong>
            <div style="font-size:11.5px;color:var(--mut)">Lv.${st.level} · ${st.cinema}影 · 核心${st.core}</div>
          </div>
        </div>
        <div style="text-align:right">
          <div style="font-size:11px;color:var(--mut)">${esc(sc.totalTitle)}</div>
          <div class="total-damage-val" style="font-size:22px">${scoreInfo.text}</div>
        </div>
      </div>
      <div class="phone-quick-steps">
        <button type="button" data-do="openModal:team:teammate">② 队伍 (${st.teamSlots.filter(Boolean).length}/2)</button>
        <button type="button" data-do="openModal:env:field">③ 环境 (${countCategory('field') + countCategory('boss') + countCategory('custom')})</button>
        <button type="button" data-do="openModal:battle:events">④ 战斗</button>
      </div>
    </section>`;
    const tabBar = `<div class="phone-tabs">${tabs.map(([id, lbl]) => `<button type="button" class="${st.phoneTab === id ? 'is-active' : ''}" data-do="phoneTab:${id}">${lbl}</button>`).join('')}</div>`;
    let body = '';
    if (st.phoneTab === 'discs') body = renderCenterCol();
    else if (st.phoneTab === 'profile') body = renderLeftCol();
    else if (st.phoneTab === 'opt') {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderCenterCol();
      body = wrap.querySelector('.card-opt-top')?.outerHTML || renderCenterCol();
    } else if (st.phoneTab === 'stats') {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderRightCol();
      body = wrap.querySelector('.card-summary-panel')?.outerHTML || renderRightCol();
    } else {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderRightCol();
      body = wrap.querySelector('.card-whitebox')?.outerHTML || renderRightCol();
    }
    return `<main class="workbench-main">${topCard}${tabBar}${body}</main>`;
  }

  // =========================================================
  // 白盒左侧独立浮窗渲染与视口避让定位
  // =========================================================
  function renderPopoverContent() {
    const pop = $('#v3-popover');
    if (!pop) return;
    if (st.popLayerIdx === null || !isThreeCol()) {
      pop.hidden = true;
      return;
    }
    const sc = curSc();
    const wb = getWhiteboxModel();
    const item = wb.displayItems[st.popLayerIdx];
    if (!item) {
      st.popLayerIdx = null;
      st.popPinned = false;
      pop.hidden = true;
      return;
    }

    const srcMap = sc.sources[Math.min(st.hitIdx, sc.sources.length - 1)] || sc.sources[0] || {};
    const rawSrc = srcMap[item.label];
    let bodyHtml = '';
    if (item.mergedChildren) {
      bodyHtml += `<div style="margin-bottom:8px"><div class="src-group-head"><strong>包含的中间推导项</strong><b>${item.mergedChildren.length} 项</b></div>`
        + item.mergedChildren.map(ch => `<div class="subitem-box"><div class="subitem-box-head"><span>${esc(ch.label)}</span><span class="num">${esc(ch.value)}</span></div><small>${esc(ch.formula)}</small></div>`).join('')
        + `</div>`;
    }
    if (rawSrc) {
      bodyHtml += renderGroupedSourcesHtml(rawSrc);
    } else if (!item.mergedChildren) {
      bodyHtml += `<div style="padding:12px 0;font-size:12px;color:var(--mut)">${item.srcLabel ? `${esc(item.srcLabel)} · 无额外叠乘展开项` : '该乘区当前为基准值，无额外叠乘来源'}</div>`;
    }

    pop.innerHTML = `<div class="wb-popover-head">
        <div class="wb-popover-title-row">
          <strong>${esc(item.label)}</strong>
          ${st.popPinned ? `<span class="wb-popover-pin-badge">已固定</span>` : ''}
          <span class="wb-popover-val">${esc(fmtInt(item.value))}</span>
          <button type="button" class="icon-btn" style="width:24px;height:24px;min-height:24px" data-do="closePopover" aria-label="关闭浮窗">${icon('x', 13)}</button>
        </div>
        <div class="wb-popover-math">${esc(item.formula)}</div>
      </div>
      <div class="wb-popover-meta">
        <span>${esc(item.srcLabel || '公式基准')}</span>
        <span>${st.popPinned ? '点击空白或 Esc 取消固定' : '点击乘区可固定并滚动查看'}</span>
      </div>
      <div class="wb-popover-scroll">${bodyHtml}</div>`;

    pop.hidden = false;
    positionPopover();
  }

  function positionPopover() {
    const pop = $('#v3-popover');
    const card = $('[data-whitebox-card]');
    if (!pop || pop.hidden || !card) return;
    const cardRect = card.getBoundingClientRect();
    const popW = Math.min(396, window.innerWidth - 24);
    const left = Math.max(12, cardRect.left - popW - 12);
    const popH = Math.min(500, window.innerHeight - 28);
    // 优先与白盒居中对齐，并严格贴合视口上下边界（绝不底部裁切！）
    const idealTop = cardRect.bottom - popH;
    const clampedTop = Math.max(14, Math.min(idealTop, window.innerHeight - popH - 14));
    pop.style.width = `${popW}px`;
    pop.style.left = `${left}px`;
    pop.style.top = `${clampedTop}px`;
  }

  function closePopover(force = false) {
    if (!force && st.popPinned) return;
    st.popLayerIdx = null;
    st.popPinned = false;
    const pop = $('#v3-popover');
    if (pop) pop.hidden = true;
    document.querySelectorAll('.wb-part.is-active').forEach(el => {
      el.classList.remove('is-active');
      el.setAttribute('aria-expanded', 'false');
    });
  }

  function highlightActiveTile() {
    document.querySelectorAll('.wb-part').forEach(el => {
      const active = Number(el.dataset.wbPart) === st.popLayerIdx;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-expanded', String(active));
    });
  }

  // =========================================================
  // 弹窗系统（共享完整草稿 + 按作用域局部合并提交）
  // =========================================================
  function openModal(type, tab = 'base') {
    const draft = {
      skills: [...st.skills],
      teamSlots: [...st.teamSlots],
      buffs: new Set(st.buffs),
      fourSets: new Set(st.fourSets),
      twoSets: new Set(st.twoSets),
      lumAtk: st.lumAtk ?? '',
      lumShare: st.lumShare ?? '',
    };
    st.modal = { type, tab, draft };
    renderModal();
  }

  function closeModal() {
    st.modal = null;
    const dlg = $('#v3-modal');
    if (dlg && dlg.open) dlg.close();
  }

  function renderBuffChecks(cat, draft) {
    return BUFF_ITEMS[cat].map(b => `
      <label class="buff-check-item">
        <input type="checkbox" data-draft-buff="${b.id}" ${draft.buffs.has(b.id) ? 'checked' : ''}>
        <span class="buff-check-copy"><strong>${esc(b.name)}</strong><small>${esc(b.desc)}</small></span>
      </label>
    `).join('');
  }

  function renderModal() {
    const dlg = $('#v3-modal');
    if (!dlg) return;
    if (!st.modal) {
      if (dlg.open) dlg.close();
      return;
    }
    const { type, tab, draft } = st.modal;
    const sc = curSc();
    dlg.classList.toggle('is-compact', ['emptyTeam', 'lum', 'boss'].includes(type));

    let title = '';
    let body = '';
    let foot = `<button type="button" data-do="closeModal">取消</button><button type="button" class="btn-cta-start" style="height:32px;min-height:32px;min-width:96px" data-do="applyModal">保存并应用</button>`;

    if (type === 'agent') {
      title = `1 · 角色与装备配置（${sc.agentName}）`;
      const tabsHtml = `<div class="modal-tabs">
        ${[['base', '基础与 5 技能'], ['self', `自身 Buff (${BUFF_ITEMS.self.filter(b => draft.buffs.has(b.id)).length})`], ['selfWEngine', `自身音擎 Buff (${BUFF_ITEMS.selfWEngine.filter(b => draft.buffs.has(b.id)).length})`]].map(([k, l]) => `<button type="button" class="${tab === k ? 'is-active' : ''}" data-do="modalTab:${k}">${l}</button>`).join('')}
      </div>`;
      if (tab === 'base') {
        const skillNames = ['普攻', '闪避', '支援技', '特殊技', '连携终结'];
        body = `${tabsHtml}
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>技能等级</strong>
            <div style="display:flex;gap:6px">
              <button type="button" class="btn-compact" data-do="draftSkills:12">全 Lv12</button>
              <button type="button" class="btn-compact" data-do="draftSkills:16">全满级</button>
            </div>
          </div>
          <div class="modal-grid-5">
            ${skillNames.map((n, i) => `<label class="mini-field"><span>${n}</span><select data-draft-skill="${i}">${Array.from({ length: 16 }, (_, k) => k + 1).map(lv => `<option value="${lv}" ${draft.skills[i] === lv ? 'selected' : ''}>Lv.${lv}</option>`).join('')}</select></label>`).join('')}
          </div>`;
      } else {
        body = `${tabsHtml}${renderBuffChecks(tab, draft)}`;
      }
      foot = `<small>自身与音擎配置独立保存，不影响队友与场地 Buff</small>` + foot;
    } else if (type === 'team') {
      title = '2 · 队伍与队友增益配置';
      const tabsHtml = `<div class="modal-tabs">
        ${[['teammate', '队友 Buff'], ['teammateWEngine', '队友音擎 Buff'], ['teammateDriveDisc', '队友驱动盘 Buff']].map(([k, l]) => `<button type="button" class="${tab === k ? 'is-active' : ''}" data-do="modalTab:${k}">${l} (${BUFF_ITEMS[k].filter(b => draft.buffs.has(b.id)).length})</button>`).join('')}
      </div>`;
      const slotPickers = `<div class="modal-grid-2">
        ${[0, 1].map(idx => `<label class="mini-field"><span>队友槽位 ${idx + 1}</span>
          <select data-draft-team="${idx}">
            <option value="">（未选择队友）</option>
            ${TEAMMATE_ROSTER.map(m => `<option value="${m.id}" ${draft.teamSlots[idx] === m.id ? 'selected' : ''}>${esc(m.name)}（${m.cinema}影 · ${esc(m.wEngine)}）</option>`).join('')}
          </select>
        </label>`).join('')}
      </div>`;
      body = `${slotPickers}${tabsHtml}${renderBuffChecks(tab, draft)}`;
      foot = `<small>保存后保留当前角色与环境配置</small>` + foot;
    } else if (type === 'env') {
      title = '3 · 环境与其他 Buff 配置';
      const tabsHtml = `<div class="modal-tabs">
        ${[['field', '场地 Buff'], ['boss', 'Boss Buff'], ['custom', '自定义 Buff']].map(([k, l]) => `<button type="button" class="${tab === k ? 'is-active' : ''}" data-do="modalTab:${k}">${l} (${BUFF_ITEMS[k].filter(b => draft.buffs.has(b.id)).length})</button>`).join('')}
      </div>`;
      body = `${tabsHtml}${renderBuffChecks(tab, draft)}`;
      foot = `<small>无场地或 Boss 增益可直接留空</small>` + foot;
    } else if (type === 'emptyTeam') {
      title = '尚未配置队友，是否继续优化？';
      body = `<p style="font-size:13px;color:var(--sub);line-height:1.65">当前 <strong>${esc(sc.agentName)}</strong> 未选择队友或队友增益。队伍增益会影响暴击、攻击与穿透等词条权重，可能改变最优配装方案。</p>
        <p style="font-size:12px;color:var(--mut)">选择「不带队友，继续优化」后，本次页面内该角色再次优化不再重复提醒；后续配置队友后恢复提醒。</p>`;
      foot = `<button type="button" data-do="closeModal">取消</button>
        <button type="button" class="btn-secondary" data-do="soloContinueOpt">不带队友，继续优化</button>
        <button type="button" class="btn-cta-start" style="height:32px;min-height:32px" data-do="goPickTeam">去配置队友</button>`;
    } else if (type === 'lum') {
      title = '流明队伍异常评分参数（必填）';
      body = `<div class="modal-grid-2">
        <label class="mini-field"><span>队友局外初始攻击力</span><input type="number" min="1" max="9999" value="${esc(draft.lumAtk)}" placeholder="例如 2800" data-draft-lum="atk"></label>
        <label class="mini-field"><span>耀变伤害占比 (%)</span><input type="number" min="1" max="100" value="${esc(draft.lumShare)}" placeholder="例如 50" data-draft-lum="share"></label>
      </div>
      <small style="color:var(--mut)">缺少必填项时将优先引导补齐参数，避免无效优化计算。</small>`;
    } else if (type === 'fourSets' || type === 'twoSets') {
      const isFour = type === 'fourSets';
      const setRef = isFour ? draft.fourSets : draft.twoSets;
      title = isFour ? '限定 4 件套（支持多选，卡片超长自动折为 +N）' : '额外 2 件套（留空自动匹配任意 2 件套）';
      body = `<div class="set-check-grid">
        ${ALL_SETS.map(s => `<label class="set-check-item">
          <input type="checkbox" data-draft-set="${s.id}" ${setRef.has(s.id) ? 'checked' : ''}>
          <img src="${s.img}" alt=""><span>${esc(s.name)}</span>
        </label>`).join('')}
      </div>`;
    } else if (type === 'detail') {
      const wb = getWhiteboxModel();
      title = `伤害详情 · ${wb.tr.name} ×${wb.tr.count}（完整 ${wb.rawMultipliers.length} 项原始乘区）`;
      body = wb.rawLayers.map(([k, v, m, s]) => `<div class="detail-step">
        <div class="detail-step-head"><span>${esc(k)}</span><span class="num" style="color:var(--accent)">${esc(fmtInt(v))}</span></div>
        <div class="detail-step-math">${esc(m)}${s ? ` （${esc(s)}）` : ''}</div>
      </div>`).join('');
      foot = `<button type="button" class="btn-secondary" data-do="closeModal">关闭</button>`;
    } else if (type === 'narrowPart') {
      const wb = getWhiteboxModel();
      const item = wb.displayItems[Number(tab)] || wb.displayItems[0];
      const srcMap = sc.sources[Math.min(st.hitIdx, sc.sources.length - 1)] || sc.sources[0] || {};
      title = `${item.label} · ${fmtInt(item.value)}`;
      body = `<div class="wb-popover-math">${esc(item.formula)}</div>`
        + (item.mergedChildren ? item.mergedChildren.map(ch => `<div class="subitem-box"><div class="subitem-box-head"><span>${esc(ch.label)}</span><span class="num">${esc(ch.value)}</span></div><small>${esc(ch.formula)}</small></div>`).join('') : '')
        + (renderGroupedSourcesHtml(srcMap[item.label]) || `<small style="color:var(--mut)">无额外来源明细</small>`);
      foot = `<button type="button" class="btn-secondary" data-do="closeModal">关闭</button>`;
    } else if (type === 'boss') {
      title = 'Boss 与敌方参数设置';
      body = `<div class="modal-grid-2">
        <label class="mini-field"><span>防御值</span><input type="number" value="${sc.bossDef}"></label>
        <label class="mini-field"><span>初始失衡倍率 (%)</span><input type="number" value="${sc.bossStun}"></label>
        <label class="mini-field"><span>${esc(sc.bossResLabel)} (%)</span><input type="number" value="${sc.bossRes}"></label>
      </div>`;
    } else if (type === 'battle') {
      title = '4 · 技能循环与目标事件';
      body = `<p style="font-size:12.5px;color:var(--sub)">当前模式：<strong>${esc(sc.cycleLabel)}</strong>（共 ${sc.eventCount} 项事件）。在完整计算器中可逐事件编辑技能倍率与次数。</p>`;
      foot = `<button type="button" class="btn-secondary" data-do="closeModal">关闭</button>`;
    } else if (type === 'hitList') {
      title = '切换伤害事件';
      body = sc.traces.map((t, i) => `<button type="button" class="left-sec-btn" style="${i === st.hitIdx ? 'border-color:var(--accent);color:var(--accent)' : ''}" data-do="pickHit:${i}">
        <span>${esc(t.name)} ×${t.count}</span><strong class="num">${esc(t.damage)}</strong>
      </button>`).join('');
      foot = `<button type="button" class="btn-secondary" data-do="closeModal">关闭</button>`;
    } else if (type === 'optConfig' || type === 'analysis' || type === 'swapDisc') {
      title = type === 'optConfig' ? '优化器计算配置' : type === 'analysis' ? '驱动盘词条收益分析' : `更换 ${tab} 号位驱动盘`;
      body = `<p style="font-size:13px;color:var(--sub)">交互原型占位：实际 Vue 版本保留完整的 ${esc(title)} 弹窗能力。</p>`;
      foot = `<button type="button" class="btn-secondary" data-do="closeModal">关闭</button>`;
    }

    dlg.innerHTML = `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-do="closeModal" aria-label="关闭">${icon('x', 14)}</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">${foot}</div>`;
    if (!dlg.open) dlg.showModal();
  }

  function applyScopedModal() {
    if (!st.modal) return;
    const { type, draft } = st.modal;
    const replaceScope = cats => {
      cats.forEach(c => {
        BUFF_ITEMS[c].forEach(b => st.buffs.delete(b.id));
        BUFF_ITEMS[c].forEach(b => { if (draft.buffs.has(b.id)) st.buffs.add(b.id); });
      });
    };

    if (type === 'agent') {
      st.skills = [...draft.skills];
      replaceScope(['self', 'selfWEngine']);
      toast('已保存角色技能与自身/音擎 Buff（未影响队友与环境配置）');
    } else if (type === 'team') {
      st.teamSlots = [...draft.teamSlots];
      replaceScope(['teammate', 'teammateWEngine', 'teammateDriveDisc']);
      if (hasAnyTeammateConfig()) {
        // 配队后主动清空该角色的单人继续标记
        st.soloConfirmed.delete(`${st.ownerId}:${st.scenarioId}`);
      }
      toast('已保存队伍与队友增益配置');
    } else if (type === 'env') {
      replaceScope(['field', 'boss', 'custom']);
      toast('已保存环境与其他 Buff 配置');
    } else if (type === 'fourSets') {
      if (!draft.fourSets.size) {
        toast('请至少选择一套限定 4 件套');
        return;
      }
      st.fourSets = [...draft.fourSets];
      toast(`已更新限定 4 件套（${st.fourSets.length} 套）`);
    } else if (type === 'twoSets') {
      st.twoSets = [...draft.twoSets];
      toast(st.twoSets.length ? `已更新额外 2 件套（${st.twoSets.length} 套）` : '已恢复自动匹配任意 2 件套');
    } else if (type === 'lum') {
      const atk = Number(draft.lumAtk);
      const share = Number(draft.lumShare);
      if (!(atk > 0 && share > 0 && share <= 100)) {
        toast('请填写有效的攻击力（>0）与占比（1~100%）');
        return;
      }
      st.lumAtk = atk;
      st.lumShare = share;
      toast('已保存流明队伍评分参数');
    }
    closeModal();
    draw();
  }

  function runOptimization(bypassEmptyTeam = false) {
    // 1. 缺流明必填项优先处理，不与空队弹窗叠弹
    if (hasMissingLuminescenceParams()) {
      openModal('lum', 'base');
      toast('请先补齐流明队伍评分必填参数');
      return;
    }
    // 2. 空队检查（按账号 + 角色 + 本次页面记忆）
    const soloKey = `${st.ownerId}:${st.scenarioId}`;
    if (!bypassEmptyTeam && !hasAnyTeammateConfig() && !st.soloConfirmed.has(soloKey)) {
      openModal('emptyTeam', 'base');
      return;
    }
    st.optState = 'running';
    st.optProgress = 38;
    st.optElapsed = '00:01';
    draw();
    clearTimeout(st.runTimer);
    st.runTimer = setTimeout(() => {
      if (st.optState !== 'running') return;
      st.optProgress = 76;
      st.optElapsed = '00:02';
      draw();
      st.runTimer = setTimeout(() => {
        if (st.optState !== 'running') return;
        st.optState = 'results';
        st.hasOptResults = true;
        st.discSource = 2;
        st.optRank = 1;
        st.missing.clear();
        st.optElapsed = '00:03';
        draw();
        toast('优化完成 · 已切换至第 1 / 10 套结果（中栏 0 跳动）');
      }, 650);
    }, 550);
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#v3-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  // 主渲染
  function draw() {
    document.documentElement.dataset.appearance = st.theme;
    const shell = $('ryugi-ios-shell');
    if (shell) shell.setAttribute('appearance', st.theme);

    const app = $('#app');
    const prevScroll = app.scrollTop;
    const bodyHtml = isPhone()
      ? renderPhoneView()
      : `<div class="workbench-main">${renderLeftCol()}${renderCenterCol()}${renderRightCol()}</div>`;
    app.innerHTML = renderTopbar() + renderDemoStrip() + bodyHtml + `<footer class="site-footer">浙ICP备2026054969号-1</footer>`;
    app.scrollTop = prevScroll;

    // 若白盒浮窗正钉住且同角色同事件下目标行仍在，原地刷新内容
    if (st.popLayerIdx !== null) {
      highlightActiveTile();
      renderPopoverContent();
    }
  }

  // 事件委托
  function bindEvents() {
    document.addEventListener('click', ev => {
      // 点击空白处关闭锁排说明或钉住浮窗
      if (st.showLockHelp && !ev.target.closest('[data-help-wrap]')) {
        st.showLockHelp = false;
        draw();
      }
      if (st.popPinned && !ev.target.closest('#v3-popover') && !ev.target.closest('[data-wb-part]')) {
        closePopover(true);
      }

      const btnEl = ev.target.closest('[data-do]');
      if (!btnEl || btnEl.disabled) return;
      const parts = btnEl.dataset.do.split(':');
      const [act, a1, a2] = parts;

      if (act === 'toggleTheme') {
        st.theme = st.theme === 'dark' ? 'light' : 'dark';
        draw();
      } else if (act === 'openModal') {
        openModal(a1, a2 || 'base');
      } else if (act === 'closeModal') {
        closeModal();
      } else if (act === 'modalTab' && st.modal) {
        st.modal.tab = a1;
        renderModal();
      } else if (act === 'draftSkills' && st.modal) {
        st.modal.draft.skills = [1, 2, 3, 4, 5].map(() => Number(a1));
        renderModal();
      } else if (act === 'applyModal') {
        applyScopedModal();
      } else if (act === 'startOpt') {
        runOptimization(false);
      } else if (act === 'cancelOpt') {
        clearTimeout(st.runTimer);
        st.optState = st.hasOptResults ? 'results' : 'idle';
        draw();
        toast('已取消优化');
      } else if (act === 'soloContinueOpt') {
        st.soloConfirmed.add(`${st.ownerId}:${st.scenarioId}`);
        closeModal();
        runOptimization(true);
      } else if (act === 'goPickTeam') {
        closeModal();
        openModal('team', 'teammate');
      } else if (act === 'discSource') {
        st.discSource = Number(a1);
        draw();
      } else if (act === 'toggleLockHelp') {
        st.showLockHelp = !st.showLockHelp;
        draw();
      } else if (act === 'toggleLock') {
        const s = Number(a1);
        st.locked.has(s) ? st.locked.delete(s) : (st.locked.add(s), st.excluded.delete(s));
        if (st.hasOptResults) st.optState = 'stale';
        draw();
      } else if (act === 'toggleExclude') {
        const s = Number(a1);
        st.excluded.has(s) ? st.excluded.delete(s) : (st.excluded.add(s), st.locked.delete(s));
        if (st.hasOptResults) st.optState = 'stale';
        draw();
      } else if (act === 'lockAll') {
        if (st.locked.size === 6) st.locked.clear();
        else { st.locked = new Set([1, 2, 3, 4, 5, 6]); st.excluded.clear(); }
        draw();
      } else if (act === 'rankPrev') {
        st.optRank = st.optRank > 1 ? st.optRank - 1 : st.optTotal;
        draw();
      } else if (act === 'rankNext') {
        st.optRank = st.optRank < st.optTotal ? st.optRank + 1 : 1;
        draw();
      } else if (act === 'equipSlot') {
        st.missing.delete(Number(a1));
        draw();
      } else if (act === 'toggleAllDiscs') {
        if (st.missing.size === 6) st.missing.clear();
        else st.missing = new Set([1, 2, 3, 4, 5, 6]);
        draw();
      } else if (act === 'clearTwoSets') {
        st.twoSets = [];
        draw();
      } else if (act === 'toggleFocusStats') {
        st.focusImportant = !st.focusImportant;
        draw();
      } else if (act === 'prevHit' || act === 'nextHit') {
        const len = curSc().traces.length;
        st.hitIdx = (st.hitIdx + (act === 'prevHit' ? -1 : 1) + len) % len;
        closePopover(true);
        draw();
      } else if (act === 'pickHit') {
        st.hitIdx = Number(a1);
        closePopover(true);
        closeModal();
        draw();
      } else if (act === 'pinLayer') {
        const idx = Number(a1);
        if (!isThreeCol()) {
          openModal('narrowPart', String(idx));
          return;
        }
        if (st.popPinned && st.popLayerIdx === idx) {
          closePopover(true);
        } else {
          st.popLayerIdx = idx;
          st.popPinned = true;
          highlightActiveTile();
          renderPopoverContent();
        }
      } else if (act === 'closePopover') {
        closePopover(true);
      } else if (act === 'phoneTab') {
        st.phoneTab = a1;
        draw();
      } else if (act === 'demo') {
        if (a1 === 'empty') { st.missing = new Set([1, 2, 3, 4, 5, 6]); st.discSource = 0; st.optState = 'idle'; }
        else if (a1 === 'full') { st.missing.clear(); st.discSource = 1; st.optState = 'idle'; }
        else if (a1 === 'running') { st.missing.clear(); st.optState = 'running'; st.optProgress = 62.5; st.optElapsed = '00:12'; }
        else if (a1 === 'results') { st.missing.clear(); st.hasOptResults = true; st.discSource = 2; st.optState = 'results'; st.optRank = 1; }
        else if (a1 === 'stale') { st.hasOptResults = true; st.discSource = 2; st.optState = 'stale'; }
        else if (a1 === 'sets12') { st.fourSets = st.fourSets.length >= 10 ? [...curSc().defaultFourSets] : ALL_SETS.map(s => s.id); }
        else if (a1 === 'emptyTeam') {
          st.teamSlots = [null, null];
          ['teammate', 'teammateWEngine', 'teammateDriveDisc'].forEach(c => BUFF_ITEMS[c].forEach(b => st.buffs.delete(b.id)));
          st.soloConfirmed.delete(`${st.ownerId}:${st.scenarioId}`);
        } else if (a1 === 'alice13') {
          st.alice13 = !st.alice13;
          closePopover(true);
        } else if (a1 === 'lumMissing') {
          if (hasMissingLuminescenceParams()) { st.lumAtk = 2800; st.lumShare = 50; }
          else { st.lumAtk = null; st.lumShare = null; }
        }
        draw();
      } else if (act === 'toast') {
        toast(parts.slice(1).join(':'));
      }
    });

    // 下拉/数字变更
    document.addEventListener('change', ev => {
      const t = ev.target;
      if (t.dataset.change === 'agent') switchScenario(t.value);
      else if (t.dataset.change === 'level') { st.level = Number(t.value) || 60; draw(); }
      else if (t.dataset.change === 'cinema') { st.cinema = Number(t.value) || 0; draw(); }
      else if (t.dataset.change === 'potential') { st.potential = Number(t.value) || 0; draw(); }
      else if (t.dataset.change === 'core') { st.core = t.value; draw(); }
      else if (t.dataset.change === 'wEngine') { st.wEngineId = t.value; draw(); }
      else if (t.dataset.change === 'wLevel') { st.wEngineLevel = Number(t.value) || 60; draw(); }
      else if (t.dataset.change === 'refine') { st.refine = Number(t.value) || 1; draw(); }
      else if (t.dataset.change === 'loadout') { st.loadoutIdx = Number(t.value) || 0; draw(); }
      else if (t.dataset.draftBuff && st.modal) {
        t.checked ? st.modal.draft.buffs.add(t.dataset.draftBuff) : st.modal.draft.buffs.delete(t.dataset.draftBuff);
        renderModal();
      } else if (t.dataset.draftSkill !== undefined && st.modal) {
        st.modal.draft.skills[Number(t.dataset.draftSkill)] = Number(t.value) || 12;
      } else if (t.dataset.draftTeam !== undefined && st.modal) {
        st.modal.draft.teamSlots[Number(t.dataset.draftTeam)] = t.value || null;
      } else if (t.dataset.draftSet && st.modal) {
        const setRef = st.modal.type === 'fourSets' ? st.modal.draft.fourSets : st.modal.draft.twoSets;
        t.checked ? setRef.add(t.dataset.draftSet) : setRef.delete(t.dataset.draftSet);
      }
    });

    document.addEventListener('input', ev => {
      const t = ev.target;
      if (t.dataset.input === 'optRank') {
        st.optRank = Number(t.value) || 1;
        draw();
      } else if (t.dataset.draftLum && st.modal) {
        if (t.dataset.draftLum === 'atk') st.modal.draft.lumAtk = t.value;
        if (t.dataset.draftLum === 'share') st.modal.draft.lumShare = t.value;
      }
    });

    // 白盒悬停防误触机制（200ms 退出宽限 + 移入浮窗保持打开可滚轮查看）
    document.addEventListener('pointerover', ev => {
      if (!isThreeCol()) return;
      const part = ev.target.closest('[data-wb-part]');
      if (part) {
        clearTimeout(hoverHideTimer);
        if (!st.popPinned) {
          const idx = Number(part.dataset.wbPart);
          if (st.popLayerIdx !== idx) {
            st.popLayerIdx = idx;
            highlightActiveTile();
            renderPopoverContent();
          }
        }
        return;
      }
      if (ev.target.closest('#v3-popover')) {
        clearTimeout(hoverHideTimer);
      }
      // 悬停锁/排说明自动展示
      if (ev.target.closest('[data-help-wrap]') && !st.showLockHelp) {
        st.showLockHelp = true;
        draw();
      }
    });

    document.addEventListener('pointerout', ev => {
      if (!isThreeCol()) return;
      const fromPart = ev.target.closest('[data-wb-part]');
      const fromPop = ev.target.closest('#v3-popover');
      if ((fromPart || fromPop) && !st.popPinned) {
        const to = ev.relatedTarget;
        if (to && (to.closest?.('[data-wb-part]') || to.closest?.('#v3-popover'))) return;
        clearTimeout(hoverHideTimer);
        hoverHideTimer = setTimeout(() => {
          if (!st.popPinned) closePopover(false);
        }, 210);
      }
      const fromHelp = ev.target.closest('[data-help-wrap]');
      if (fromHelp && st.showLockHelp && !ev.relatedTarget?.closest?.('[data-help-wrap]')) {
        st.showLockHelp = false;
        draw();
      }
    });

    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        if (st.popPinned || st.popLayerIdx !== null) closePopover(true);
        if (st.showLockHelp) { st.showLockHelp = false; draw(); }
      }
    });

    window.addEventListener('resize', () => {
      if (!isThreeCol() && st.popLayerIdx !== null) closePopover(true);
      draw();
      positionPopover();
    });
  }

  // 启动挂载
  const shell = $('ryugi-ios-shell');
  const phoneFrame = window.innerWidth === 402 && !!shell;
  if (!phoneFrame && shell) shell.replaceWith(...shell.childNodes);

  $('#app').insertAdjacentHTML('afterend', `<div id="v3-popover" class="wb-popover" hidden role="dialog" aria-label="乘区推导与来源"></div><dialog id="v3-modal" class="v3-modal" aria-label="工作台配置弹窗"></dialog><div id="v3-toast" class="toast" hidden role="status"></div>`);

  bindEvents();
  draw();
}
