/* 收敛定稿版工作台原型交互（vinyl-v2）
 * 支持三种验收场景：
 * - ellen（默认）：标准直伤 + 1->2->3 核对流 + 收敛焦点 + 点击原地展开白盒
 * - claret（压力 A）：长名锋御（克拉蕾·弗林特）+ 5 类真实异形头像一键切换 + 无潜能 3 列 + 10 乘区动态白盒 + 4 档锐暴变体 + 0/6 空槽位
 * - remielle（压力 B）：流明队伍异常评分（蕾米埃尔·丹）+ 内嵌评分参数 + 5 乘区动态白盒 + 优化结果选择器/进度条卡片/警告条
 */
function installConvergedV2() {
  const props = window.ryugiProps || {};
  const scenario = props.scenario || 'ellen';
  const mode = props.review || (scenario === 'ellen' ? 'first' : 'ready');
  const root = document.documentElement;
  root.dataset.finish = 'vinyl-v2';
  document.body.classList.add('guided');

  const isNarrow = () => window.innerWidth <= 760;

  // 5 种真实仓库素材，验证 .agentHero 统一画框在各种非透明/长名素材下均不穿帮
  const assetPresets = [
    {
      id: 'claret',
      label: '克拉蕾半身',
      name: '克拉蕾·弗林特',
      rank: 'S',
      attr: '电',
      attrIcon: 'zap',
      spec: '锋御',
      img: 'media/claret.png',
      crop: 'crop-full',
      hasPotential: false,
    },
    {
      id: 'sigrid',
      label: '希格莉德 · 8字暗框',
      name: '希格莉德·德拉叙尔',
      rank: 'S',
      attr: '冰',
      attrIcon: 'snowflake',
      spec: '强攻',
      img: 'media/sigrid.png',
      crop: '',
      hasPotential: false,
    },
    {
      id: 'yixuan',
      label: '仪玄 · 白底矩形',
      name: '仪玄',
      rank: 'S',
      attr: '玄墨',
      attrIcon: 'sparkles',
      spec: '命破',
      img: 'media/yixuan.png',
      crop: 'crop-yixuan',
      hasPotential: false,
    },
    {
      id: 'alice',
      label: '爱丽丝 · 黑底海报',
      name: '爱丽丝·泰姆菲尔德',
      rank: 'S',
      attr: '物理',
      attrIcon: 'flame',
      spec: '异常',
      img: 'media/alice_thymefield.png',
      crop: 'crop-poster',
      hasPotential: false,
    },
    {
      id: 'sunbringer',
      label: '挽昼 · 9KB圆图',
      name: '挽昼',
      rank: 'S',
      attr: '火',
      attrIcon: 'flame',
      spec: '锋御',
      img: 'media/sunbringer.webp',
      crop: 'crop-circle',
      hasPotential: false,
    },
  ];

  // 各场景真实计算快照数据
  const scenarioData = {
    ellen: {
      agent: {
        name: '艾莲',
        rank: 'S',
        attr: '冰',
        attrIcon: 'snowflake',
        spec: '强攻',
        img: 'media/ellen_joe.webp',
        crop: 'crop-ellen',
        hasPotential: true,
        level: 60,
        cinema: 0,
        potential: 6,
        core: 'F',
      },
      wEngine: { name: '深海访客', img: 'media/zzz_wiki_225.png', level: 60, refine: 1 },
      team: [
        { name: '艾莲', img: 'media/ellen_joe.webp', isEllen: true },
        { name: '琉音', img: 'media/liuyin.png' },
        { name: '千夏', img: 'media/qianxia.png' },
      ],
      bossName: '死路屠夫',
      bossResLabel: '冰抗',
      cycleSummary: '默认循环 · 7 项',
      totalTitle: '当前总伤害',
      totalValue: '7,158,875',
      totalSuffix: '',
      whiteboxTitle: '伤害白盒',
      stats: stats,
      importantIdx: [1, 3, 4, 10],
      traces: traces,
      sources: sources,
      discSets: { four: ['如影相随', '极地重金属', '激素朋克'], fourImgs: [6, 4, 7], two: '自动匹配' },
      discSetForSlot: i => (i <= 4 ? { name: '极地重金属', img: 'media/polar_metal.png' } : { name: '啄木鸟电音', img: 'media/woodpecker_electro.webp' }),
      discs: discs,
      effectiveSubstats: 37,
      scoreText: '7,158,875',
      luminescence: null,
      sharpVariants: null,
    },
    claret: {
      agent: assetPresets[0],
      wEngine: { name: '猩红渴望', img: 'media/zzz_wiki_2188.png', level: 60, refine: 1 },
      team: [
        { name: '克拉蕾', img: 'media/claret.png' },
        { name: '琉音', img: 'media/liuyin.png' },
        { name: '千夏', img: 'media/qianxia.png' },
      ],
      bossName: '未知复合侵蚀体',
      bossResLabel: '电抗',
      cycleSummary: '默认循环（0 影锋御轴）· 7 项',
      totalTitle: '当前总伤害',
      totalValue: '1,346,892',
      totalSuffix: '',
      whiteboxTitle: '伤害白盒',
      stats: [
        ['生命值', '8,412', '8,412'],
        ['攻击力', '864', '864'],
        ['防御力', '1,824', '2,318'],
        ['暴击率', '68.4%', '112.4%'],
        ['暴击伤害', '74%', '74%'],
        ['锐暴伤害', '150%', '196%'],
        ['冲击力', '91', '91'],
        ['异常精通', '79', '79'],
        ['异常掌控', '80', '80'],
        ['能量自动回复', '1.0', '1.0'],
        ['穿透值', '0', '0'],
        ['穿透率', '0%', '0%'],
      ],
      importantIdx: [2, 3, 5],
      traces: [
        {
          title: '特殊技 / 血华誓·斩金断铁 / 毁伤伤害倍率 ×6',
          name: '血华誓·斩金断铁',
          count: 6,
          damage: '528,640',
          normal: '298,742',
          variants4: [
            ['期望', '528,640'],
            ['不触发锐暴', '198,214'],
            ['一次锐暴', '486,910'],
            ['二次锐暴', '1,182,420'],
          ],
          emberTotal: '391,027',
          layers: [
            ['局内防御力', '2,318.4', '来自局内面板防御力（锋御核心倍率属性）', '来源 7'],
            ['技能倍率', '626.3%', '特殊技 / 血华誓·斩金断铁 / 毁伤伤害倍率 LV12', '来源 1'],
            ['锐暴乘区', '2.667', 'C锐暴 = clamp(局内暴击率 112.4%, 0%, 200%) = 112.4%\n12.4% × (1 + 196%)² + 87.6% × (1 + 196%)', '来源 8'],
            ['普通增伤区', '1.78', '1 + 电属性/通用增伤 78%', '来源 4'],
            ['锐化增伤乘区', '1.36', '1 + 锐化增伤 36%（核心被动 + 专武猩红渴望）', '来源 2'],
            ['防御乘区', '0.4592', '有效防御 = 953 × (1 - 0%) - 18 = 935\n防御乘区 = 794 / (794 + 935)', '来源 2'],
            ['抗性乘区', '1.1', 'clamp(1 - (电抗 0% - 减抗 10%), 0.01, 2)', '来源 2'],
            ['失衡乘区', '1.5', 'Boss 已失衡，失衡倍率 150%', '来源 1'],
            ['浸染乘区', '1', '1 + 浸染增伤 0%', null],
            ['事件次数', '6', '单次期望伤害 88,107 × 6', '来源 1'],
            ['最终伤害', '528,640', '88,106.7 × 6（含二次锐暴期望）', null],
          ],
        },
        {
          title: '终结技 / 血华誓·千锤百炼 / 伤害倍率 ×1',
          name: '血华誓·千锤百炼',
          count: 1,
          damage: '312,480',
          normal: '117,165',
          variants4: [
            ['期望', '312,480'],
            ['不触发锐暴', '117,165'],
            ['一次锐暴', '287,820'],
            ['二次锐暴', '698,950'],
          ],
          emberTotal: '391,027',
          layers: [
            ['局内防御力', '2,318.4', '来自局内面板防御力', '来源 7'],
            ['技能倍率', '2,218.5%', '终结技：血华誓·千锤百炼 LV12', '来源 1'],
            ['锐暴乘区', '2.667', '12.4% × (1 + 196%)² + 87.6% × (1 + 196%)', '来源 8'],
            ['普通增伤区', '1.78', '1 + 电属性/通用增伤 78%', '来源 4'],
            ['锐化增伤乘区', '1.36', '1 + 锐化增伤 36%', '来源 2'],
            ['防御乘区', '0.4592', '794 / (794 + 935)', '来源 2'],
            ['抗性乘区', '1.1', 'clamp(1 - (0% - 10%), 0.01, 2)', '来源 2'],
            ['失衡乘区', '1.5', 'Boss 已失衡 150%', '来源 1'],
            ['浸染乘区', '1', '1 + 浸染增伤 0%', null],
            ['事件次数', '1', '单次期望伤害 × 1', '来源 1'],
            ['最终伤害', '312,480', '单次期望', null],
          ],
        },
        {
          title: '连携技 / 血华誓·血契共鸣 / 伤害倍率 ×2',
          name: '血华誓·血契共鸣',
          count: 2,
          damage: '245,910',
          normal: '92,204',
          variants4: [
            ['期望', '245,910'],
            ['不触发锐暴', '92,204'],
            ['一次锐暴', '226,512'],
            ['二次锐暴', '550,022'],
          ],
          emberTotal: '391,027',
          layers: [
            ['局内防御力', '2,318.4', '来自局内面板防御力', '来源 7'],
            ['技能倍率', '874.2%', '连携技：血华誓·血契共鸣 LV12', '来源 1'],
            ['锐暴乘区', '2.667', '12.4% × (1 + 196%)² + 87.6% × (1 + 196%)', '来源 8'],
            ['普通增伤区', '1.78', '1 + 电属性/通用增伤 78%', '来源 4'],
            ['锐化增伤乘区', '1.36', '1 + 锐化增伤 36%', '来源 2'],
            ['防御乘区', '0.4592', '794 / (794 + 935)', '来源 2'],
            ['抗性乘区', '1.1', 'clamp(1 - (0% - 10%), 0.01, 2)', '来源 2'],
            ['失衡乘区', '1.5', 'Boss 已失衡 150%', '来源 1'],
            ['浸染乘区', '1', '1 + 浸染增伤 0%', null],
            ['事件次数', '2', '单次期望伤害 × 2', '来源 1'],
            ['最终伤害', '245,910', '122,955 × 2', null],
          ],
        },
      ],
      sources: [
        {
          '锐暴乘区': '暴击率（可超 100% 触发二次锐暴，上限 200%）\n合计 112.4%\n基础\n克拉蕾·弗林特 | 初始面板\n5%\n角色\n核心技 A-F + 额外能力\n26.4%\n音擎\n猩红渴望 | 高级属性\n24%\n驱动盘\n主副词条暴击率（15 条）\n49%\n套装\n啄木鸟电音 | 2 件套\n8%\n锐暴伤害\n合计 196%\n基础\n锋御基础锐暴伤害\n150%\n音擎\n猩红渴望 | 精 1 触发\n26%\n队友\n千夏 | 核心被动\n20%',
          '局内防御力': '防御力\n合计 2,318.4\n基础\n克拉蕾·弗林特 | 60 级基础防御\n792\n音擎\n猩红渴望 | 副属性\n32%\n驱动盘\n3/5/6 号位主副词条防御力\n1,273',
          '锐化增伤乘区': '锐化增伤\n合计 36%\n角色\n核心被动 · 血华誓\n20%\n音擎\n猩红渴望 | 毁伤命中触发\n16%',
        },
      ],
      discSets: { four: ['如影相随', '激素朋克'], fourImgs: [6, 7], two: '啄木鸟电音' },
      discSetForSlot: i => (i <= 4 ? { name: '如影相随', img: 'media/shadow_harmony.webp' } : { name: '啄木鸟电音', img: 'media/woodpecker_electro.webp' }),
      discs: [
        null,
        ['生命值', '2,200', ['暴击率 +2', '7.2%'], ['防御力 +2', '14.4%'], ['暴击伤害 +1', '9.6%'], ['穿透值', '9']],
        ['攻击力', '316', ['暴击率 +2', '7.2%'], ['防御力 +2', '14.4%'], ['防御力', '15'], ['生命值', '112']],
        ['防御力', '184', ['暴击率 +3', '9.6%'], ['防御力 +1', '9.6%'], ['暴击伤害', '4.8%'], ['攻击力', '3%']],
        ['暴击率', '24%', ['防御力 +3', '19.2%'], ['暴击伤害 +1', '9.6%'], ['防御力', '15'], ['生命值', '112']],
        ['电属性伤害加成', '30%', ['暴击率 +2', '7.2%'], ['防御力 +2', '14.4%'], ['防御力', '15'], ['穿透值', '9']],
        ['防御力', '48%', ['暴击率 +2', '7.2%'], ['暴击伤害 +1', '9.6%'], ['防御力 +1', '30'], ['生命值', '112']],
      ],
      effectiveSubstats: 35,
      scoreText: '1,346,892',
      luminescence: null,
    },
    remielle: {
      agent: {
        name: '蕾米埃尔·丹',
        rank: 'S',
        attr: '辉流',
        attrIcon: 'sparkles',
        spec: '异常',
        img: 'media/remielle_dan.png',
        crop: 'crop-full',
        hasPotential: false,
        level: 60,
        cinema: 0,
        potential: 0,
        core: 'F',
      },
      wEngine: { name: '霰落星殿', img: 'media/hailfall_star_palace.png', level: 60, refine: 1 },
      team: [
        { name: '蕾米埃尔·丹', img: 'media/remielle_dan.png' },
        { name: '爱丽丝', img: 'media/alice_thymefield.png' },
        { name: '千夏', img: 'media/qianxia.png' },
      ],
      bossName: '亵渎者（危局）',
      bossResLabel: '辉流抗',
      cycleSummary: '流明队伍异常评分 · 1 项',
      totalTitle: '当前队伍异常评分',
      totalValue: '4,497.835',
      totalSuffix: '× k',
      whiteboxTitle: '队伍异常评分白盒',
      stats: [
        ['生命值', '9,140', '9,140'],
        ['攻击力', '2,418', '2,680'],
        ['防御力', '786', '786'],
        ['暴击率', '19.4%', '19.4%'],
        ['暴击伤害', '50%', '50%'],
        ['冲击力', '86', '86'],
        ['异常精通', '388', '456'],
        ['异常掌控', '172', '192'],
        ['能量自动回复', '1.56', '1.86'],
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
          '丹局外攻击力': '局外攻击力\n合计 2,418\n基础\n蕾米埃尔·丹 + 霰落星殿基础攻\n1,566\n驱动盘\n2 号位 + 5/6 号位及副词条\n852',
          '异化倍率': '异化转化系数\n合计 1.191\n角色\n蕾米埃尔·丹 | 核心被动基础\n+0.10\n角色\n异常精通转化（0.0002 × 456）\n+0.0912',
        },
      ],
      discSets: { four: ['混沌爵士', '静听嘉音'], fourImgs: [4, 5], two: '自动匹配' },
      discSetForSlot: i => (i <= 4 ? { name: '混沌爵士', img: 'media/chaos_jazz.png' } : { name: '静听嘉音', img: 'media/astral_voice.webp' }),
      discs: [
        null,
        ['生命值', '2,200', ['异常精通 +3', '36'], ['攻击力 +1', '6%'], ['攻击力', '19'], ['生命值', '112']],
        ['攻击力', '316', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['穿透值', '9'], ['防御力', '15']],
        ['防御力', '184', ['异常精通 +3', '36'], ['攻击力 +1', '6%'], ['暴击率', '2.4%'], ['生命值', '112']],
        ['异常精通', '92', ['攻击力 +3', '12%'], ['攻击力 +1', '38'], ['穿透值', '9'], ['防御力', '15']],
        ['攻击力', '30%', ['异常精通 +2', '27'], ['攻击力 +1', '38'], ['穿透值 +1', '18'], ['生命值', '112']],
        ['异常掌控', '30%', ['异常精通 +2', '27'], ['攻击力 +2', '9%'], ['攻击力', '19'], ['防御力', '15']],
      ],
      effectiveSubstats: 34,
      scoreText: '4,497.835 × k',
      luminescence: { teammateAttack: 2800, sharePct: 50 },
    },
  };

  const sc = scenarioData[scenario] || scenarioData.ellen;
  const done = mode === 'ready';

  const v2 = {
    expanded: !done,
    teamStatus: done ? 'ok' : 'default',
    battleStatus: done ? 'ok' : 'default',
    teamCause: '',
    battleCause: '',
    skipped: '',
    dirty: false,
    level: sc.agent.level || 60,
    cinema: sc.agent.cinema || 0,
    potential: sc.agent.potential || 0,
    core: sc.agent.core || 'F',
    engine: true,
    engLevel: sc.wEngine.level,
    refine: sc.wEngine.refine,
    team: [true, true],
    shadows: [0, 0],
    effects: [true, true, true, true, true, true, true, true, true],
    times: counts.map(x => x[1]),
    crit: '期望',
    stun: true,
    defense: 953,
    stunRatio: 150,
    resistance: 0,
    cycle: '默认循环',
    bossName: sc.bossName,
    activeLayer: props.openLayer !== undefined ? Number(props.openLayer) : null,
    assetIndex: 0,
    optView: props.optView || (scenario === 'remielle' ? 'results' : 'normal'), // normal | results | running | empty
    optRank: 1,
    optTotal: 10,
    lumAtk: sc.luminescence ? sc.luminescence.teammateAttack : 2800,
    lumShare: sc.luminescence ? sc.luminescence.sharePct : 50,
  };

  // 初始化状态
  state.theme = props.defaultMode === 'dark' ? 'dark' : 'light';
  root.dataset.appearance = state.theme;
  if (isNarrow()) state.section = 'discs'; // 移动端默认落点改为「六盘」
  if (scenario === 'remielle') {
    state.ready = true;
    state.source = v2.optView === 'results' ? 2 : 0;
  }

  const types = ['角色与装备', '队伍与 Buff', '战斗与目标'];
  const stepKey = ['profile', 'buff', 'events'];
  const skillNames = ['核心被动', '额外能力', '核心被动', '额外能力', '核心被动', '额外能力', '强化特殊技', sc.wEngine.name, '4 件套触发'];
  const currentAgent = () => (scenario === 'claret' ? assetPresets[v2.assetIndex] : sc.agent);
  const available = () => [true, true, v2.team[0], v2.team[0], v2.team[1], v2.team[1], v2.team[1], v2.engine, ![1, 2, 3, 4].some(k => state.missing.has(k))];
  const activeCount = () => v2.effects.filter((v, i) => v && available()[i]).length;
  const teamNames = () => sc.team.slice(1).filter((_, i) => v2.team[i]).map(x => x.name).join('、') || '未选队友';

  function stepInfo() {
    return [
      { status: state.missing.size ? 'partial' : 'set', summary: `${currentAgent().name} ${v2.cinema} 影 · ${6 - state.missing.size}/6 盘` },
      { status: v2.teamStatus, summary: `${teamNames()} · ${activeCount()} 项 Buff`, cause: v2.teamCause },
      { status: v2.battleStatus, summary: `${v2.bossName} · 防御 ${v2.defense}`, cause: v2.battleCause },
    ];
  }
  const waiting = () => [1, 2].filter(i => stepInfo()[i].status !== 'ok');
  // 统一顶部引导与左栏的状态标签，消除“待核对 vs 默认配置”不一致
  const statusLabel = k => ({ set: '已配置', ok: '已确认', changed: '需再核对', default: '待核对', partial: '有空槽位' })[k];
  const stamp = s => `<span class="statusTag ${s}">${icon(s === 'ok' || s === 'set' ? 'check' : s === 'changed' ? 'rotate-ccw' : 'circle-alert', 12)}${statusLabel(s)}</span>`;
  const mark = k => `<span class="badgeStep">${k}</span>`;

  function invalidate(idx, reason) {
    const kind = idx === 1 ? 'team' : 'battle';
    v2[kind + 'Status'] = 'changed';
    v2[kind + 'Cause'] = reason;
    v2.expanded = true;
    v2.skipped = '';
  }

  // 压力测试页顶部切换条（仅在 claret / remielle 压力验收页显示）
  function stressToolbar() {
    if (scenario === 'claret') {
      return `<div class="stressBar"><div class="stressBarInner">
        <span><strong>压力验收 A</strong> · 异形立绘 / 8 字长名 / 10 乘区动态锐暴白盒 / 无潜能 3 列</span>
        <div class="stressPills">
          ${assetPresets.map((p, idx) => btn('asset:' + idx, p.label, '', '', `aria-pressed="${v2.assetIndex === idx}"`)).join('')}
          ${btn('toggleEmpty', state.missing.size === 6 ? '恢复 6 盘' : '0/6 空槽位', '', '', `aria-pressed="${state.missing.size === 6}"`)}
        </div>
      </div></div>`;
    }
    if (scenario === 'remielle') {
      return `<div class="stressBar"><div class="stressBarInner">
        <span><strong>压力验收 B</strong> · 流明队伍异常评分（× k） / 优化运行进度条与结果选择器</span>
        <div class="stressPills">
          ${btn('optMode:results', '优化结果态', '', '', `aria-pressed="${v2.optView === 'results'}"`)}
          ${btn('optMode:running', '优化运行中（进度条）', '', '', `aria-pressed="${v2.optView === 'running'}"`)}
          ${btn('optMode:empty', '0/6 空槽位', '', '', `aria-pressed="${v2.optView === 'empty'}"`)}
        </div>
      </div></div>`;
    }
    return '';
  }

  // 轻量单行顶部引导条（桌面）
  function topGuideStrip() {
    if (!v2.expanded) return '';
    const next = waiting()[0];
    return `<div class="stepsWrap"><div class="stepsRail surface" role="group" aria-label="配置引导">
      ${stepInfo().map(({ status, summary }, i) => `
        ${i ? `<span class="railArrow">${icon('chevron-right', 15)}</span>` : ''}
        <button class="guideStep ${next === i ? 'next' : ''} ${status === 'ok' || status === 'set' ? 'done' : ''}" data-do="${stepKey[i]}" ${next === i ? 'aria-current="step"' : ''}>
          <span class="seq">${i + 1}</span>
          <span class="stepCopy">
            <span>${types[i]} ${stamp(status)}</span>
            <small>${summary}</small>
          </span>
          ${i === next ? `<span class="ctaArrow">去核对 ${icon('arrow-right', 13)}</span>` : ''}
        </button>`).join('')}
      ${ib('guideToggle', 'chevrons-up', '收起配置引导', 'closeSteps')}
    </div></div>`;
  }

  // 覆盖顶栏：加入“配置引导”入口
  const baseNav = nav;
  nav = function () {
    const shortcut = btn(
      'guideToggle',
      `<span>配置引导${waiting().length ? ' · ' + waiting().length : ''}</span>`,
      'list-checks',
      'guideLink' + (v2.expanded ? ' tint' : ''),
      `aria-label="${v2.expanded ? '收起' : '展开'}配置引导" aria-expanded="${v2.expanded}"`,
    );
    return baseNav().replace('<div class="line user">', '<div class="line user">' + shortcut);
  };

  // 角色卡片：兼容所有素材规格（立绘/白底/海报/圆图）+ 8 字长名 + 有/无潜能 3/4 列自适应
  profile = function () {
    const ag = currentAgent();
    const lv = state.lv || 12;
    const isLong = ag.name.length >= 5;
    const fieldsHtml = ag.hasPotential
      ? `<div class="fields four">${field('等级', v2.level)}${field('影画', v2.cinema + ' 影')}${field('潜能影像', 'P' + v2.potential)}${field('核心技', v2.core)}</div>`
      : `<div class="fields three">${field('等级', v2.level)}${field('影画', v2.cinema + ' 影')}${field('核心技', v2.core)}</div>`;
    return `<section class="surface profileCard">
      <div class="agentHero">
        <div class="onTop">
          <div class="eyebrow">${mark(1)}<span>角色与装备</span></div>
          <button type="button" data-do="profile" class="agentName ${isLong ? 'isLong' : ''}" title="点击切换或编辑 ${ag.name}">
            <span>${ag.name}</span>${down()}
          </button>
          <div class="eyebrow"><em>${ag.rank}</em>${icon(ag.attrIcon, 14)}${ag.attr} <i></i> ${ag.spec}</div>
        </div>
        <div class="heroFrame"><img src="${ag.img}" alt="${ag.name}" class="${ag.crop || ''}"></div>
      </div>
      <div class="pad">
        ${fieldsHtml}
        <div class="spread skillHead"><b>技能等级</b><div class="line">${btn('lv:12', '全 Lv12', '', lv === 12 ? 'tiny tint' : 'tiny')}${btn('lv:16', '全满级', '', lv === 16 ? 'tiny tint' : 'tiny')}</div></div>
        <div class="skills">${skills.map((s, i) => field(s, state.skillValues?.[i] || `Lv.${lv}`, 'skills:' + i)).join('')}</div>
      </div>
      <button class="gear" data-do="engine">
        ${v2.engine ? `<img src="${sc.wEngine.img}" alt="">` : icon('disc', 22)}
        <span><small>音擎</small><strong>${v2.engine ? sc.wEngine.name : '无音擎'}</strong></span>
        <span class="grow"></span>
        ${v2.engine ? `<span>Lv.${v2.engLevel}</span><i></i>${v2.refine} 精` : ''}${down()}
      </button>
    </section>`;
  };

  function avatarSpan(member) {
    return `<span><span class="portrait" title="${member.name}"><img src="${member.img}" alt="" class="${member.isEllen ? '' : ''}"></span>${member.name}</span>`;
  }

  // 左栏 2 队伍与 Buff & 3 战斗与目标（清晰区分 isNext / isQueued / isDone）
  combat = function () {
    const next = waiting()[0];
    const teamCls = v2.teamStatus === 'ok' ? 'isDone' : next === 1 ? 'isNext' : 'isQueued';
    const battleCls = v2.battleStatus === 'ok' ? 'isDone' : next === 2 ? 'isNext' : 'isQueued';
    const visibleTeam = sc.team.filter((_, i) => i === 0 || v2.team[i - 1]);
    const lumHtml = sc.luminescence
      ? `<div class="lumBox">
          <div class="lumBoxHeader"><span>队伍评分参数</span><small>流明结算</small></div>
          <div class="lumGrid">
            <label class="lumField">队友初始攻击力<input type="number" value="${v2.lumAtk}" data-lum="atk"></label>
            <label class="lumField">耀变伤害占比 %<input type="number" value="${v2.lumShare}" data-lum="share"></label>
          </div>
        </div>`
      : '';
    return `<section class="surface checksCard">
      <div class="pad groupTeam ${teamCls}">
        <div class="spread"><h3>${mark(2)}队伍与 Buff</h3>${stamp(v2.teamStatus)}</div>
        <div class="spread members">
          <div class="avatars">${visibleTeam.map(avatarSpan).join('')}</div>
          ${btn('buffToggle', `${activeCount()} 项 ${icon(state.showBuff ? 'chevron-up' : 'chevron-down', 13)}`, '', 'plain tiny', `aria-expanded="${!!state.showBuff}"`)}
        </div>
        ${state.showBuff ? rows(buffs) : ''}
        ${v2.teamStatus === 'changed' ? `<small class="reason">${v2.teamCause}</small>` : v2.teamStatus !== 'ok' ? '<small>请核对队友影画、音擎与触发条件。</small>' : ''}
        ${btn('buff', `配置队伍与 Buff${icon('arrow-right', 15)}`, 'users', `wide reviewAction ${teamCls}`)}
      </div>
      <div class="pad groupBattle ${battleCls}">
        <div class="spread"><h3>${mark(3)}战斗与目标</h3>${stamp(v2.battleStatus)}</div>
        <details><summary>${sc.cycleSummary}<b>${v2.crit}${v2.stun ? '' : ' · 未失衡'} ${down()}</b></summary>${rows(counts.map(([s], i) => [s, '× ' + v2.times[i]]))}</details>
        ${lumHtml}
        <div class="spread bossLine">
          <span><em class="bossTag">${v2.bossName}</em>防御 ${v2.defense} · 失衡 ${v2.stunRatio}% · ${sc.bossResLabel} ${v2.resistance}%</span>
          ${btn('enemy', 'Boss 设置', '', 'tiny')}
        </div>
        ${v2.battleStatus === 'changed' ? `<small class="reason">${v2.battleCause}</small>` : ''}
        ${btn('events', `配置技能循环${icon('arrow-right', 15)}`, 'list-ordered', `wide reviewAction ${battleCls}`)}
      </div>
    </section>`;
  };

  // 中栏六盘（含优化结果方案选择器、实际 4 件套、警告条、0/6 空态、锁定/排除说明）
  function renderDiscCard(slot) {
    const empty = state.missing.has(slot);
    const d = sc.discs[slot];
    const setMeta = sc.discSetForSlot(slot);
    const hotRe = scenario === 'claret' ? /暴击率|防御力/ : scenario === 'remielle' ? /异常精通|攻击力/ : /暴击|攻击力/;
    return `<article class="disc${empty ? ' empty' : ''}">
      <div class="spread">
        <span class="slot">${slot}</span>
        ${empty ? '<small>空槽位</small>' : `<small>S +15</small><span class="grow"></span>${discControls(slot)}`}
      </div>
      ${empty
        ? btn('pick:' + slot, '选择驱动盘', 'plus', 'wide')
        : `<button class="mainStat" data-do="slot:${slot}">
            <img class="record" src="${setMeta.img}" alt="">
            <span><small>${setMeta.name}${state.locked.has(slot) ? ' · 专属锁定' : state.excluded.has(slot) ? ' · 已排除' : ''}</small><strong>${d[0]}</strong></span>
            <b>${d[1]}</b>
          </button>
          <div class="substats">${d.slice(2).map(([k, v]) => {
            const isHot = hotRe.test(k) && !(k.startsWith('攻击力') && !v.includes('%') && scenario === 'ellen');
            return `<div><span class="${isHot ? 'hot' : ''}">${k}</span><b>${v}</b></div>`;
          }).join('')}</div>`}
    </article>`;
  }

  grid = function () {
    const isOptMode = state.source === 2 && state.ready;
    const isEmpty = state.missing.size === 6;
    const optResultBarHtml = isOptMode
      ? `<div class="optResultBar">
          <div class="optResultLeft">
            ${btn('lockall', state.locked.size === 6 ? '一键解锁' : '一键锁定', state.locked.size === 6 ? 'lock-open' : 'lock', 'lockSchemeBtn')}
            <div class="rankStepper" role="group" aria-label="切换优化方案">
              ${ib('rankPrev', 'chevron-left', '上一套方案')}
              <strong>方案 ${v2.optRank} / ${v2.optTotal}</strong>
              ${ib('rankNext', 'chevron-right', '下一套方案')}
            </div>
            <span class="setChip"><img src="${sc.discSetForSlot(1).img}" alt="">实际 4 件套：${sc.discSetForSlot(1).name}</span>
          </div>
          <div class="optResultRight">
            <span>相对首套 <b>${v2.optRank === 1 ? '100.0%' : (100 - (v2.optRank - 1) * 0.6).toFixed(1) + '%'}</b></span>
            <i></i>
            <span>有效副词条 <b>${sc.effectiveSubstats - (v2.optRank > 1 ? 1 : 0)}</b></span>
          </div>
        </div>
        <div class="staleBanner" role="status">
          <span>${icon('circle-alert', 14)} 正在查看 12-13 18:30 的上次优化结果，驱动盘使用限制已更新，可继续查看或重新优化。</span>
        </div>`
      : '';

    const rightSummary = isOptMode
      ? ''
      : isEmpty
        ? `<div class="line sub">未选择驱动盘</div>`
        : `<div class="line sub">${sc.luminescence ? '队伍异常评分' : '评分'} <b>${sc.scoreText}</b><i></i>有效副词条 <strong>${sc.effectiveSubstats}</strong></div>`;

    const restrictionLegend = scenario === 'remielle'
      ? `<div class="restrictionHints" aria-label="驱动盘使用限制说明">
          <span>${icon('lock', 13)} <strong>锁定：</strong>自动优化时只供当前角色使用，其他角色自动排除。</span>
          <span>${icon('ban', 13)} <strong>排除：</strong>当前角色下次优化跳过此盘，不影响其他角色与手动方案。</span>
        </div>`
      : '';

    return `<section class="surface pad gridCard">
      ${head('驱动盘方案', 'disc-3', tools())}
      <div class="spread sourceLine">${sourceTabs()}${rightSummary}</div>
      ${optResultBarHtml}
      ${state.missing.size && !isEmpty ? `<p class="notice">已选 ${6 - state.missing.size} / 6 件驱动盘 ${action('恢复六盘', '', 'resetDiscs')}</p>` : ''}
      <div class="discGrid">${order.map(renderDiscCard).join('')}</div>
      ${restrictionLegend}
    </section>`;
  };

  // 优化约束 + 焦点收敛的开始优化按钮 + 真实运行进度条卡片
  optimizer = function () {
    const isRunning = state.running || v2.optView === 'running';
    const hasPending = waiting().length > 0;
    const btnCls = isRunning ? 'primary ctaCancel' : hasPending ? 'primary ctaWait' : 'primary ctaReady';
    const btnLabel = isRunning ? '取消优化' : hasPending ? '跳过核对并优化' : '开始优化';
    const btnIcon = isRunning ? 'square' : 'play';
    const runBtn = btn('run', btnLabel, btnIcon, btnCls);

    const progressHtml = isRunning
      ? `<div class="optProgress" role="status" aria-live="polite">
          <div class="optProgressHead">
            <strong>正在精确搜索最优六盘组合（超界剪枝）…</strong>
            <span>42% · 0.8s</span>
          </div>
          <div class="optTrack" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="42">
            <div class="optFill" style="width:42%"></div>
          </div>
          <div class="optProgressMeta">
            <span>已评估 184,200 / 438,600 组有效搭配 · 当前最优 4,497.835 × k</span>
            <span>结果就绪后可一键锁定整套方案</span>
          </div>
        </div>`
      : '';

    const fourChips = sc.discSets.four.map((name, idx) => `<span>${img(sc.discSets.fourImgs[idx])}${name}</span>`).join('');
    return `<section class="surface pad optimizer">
      <div class="spread head">
        <h2>${icon('sliders-horizontal', 18)}优化约束</h2>
        <div class="line">${action('计算配置', 'settings-2', 'config')}</div>
      </div>
      <div class="setRow">
        <button data-do="four" class="setField"><small>限定 4 件套${down()}</small><div class="line">${fourChips}</div></button>
        <button data-do="two" class="setField"><small>额外 2 件套${down()}</small><div class="line">${sc.discSets.two}</div></button>
      </div>
      <div class="spread bottom">
        <span class="sub">${isRunning ? '搜索进行中，可随时取消并保留当前最优预览' : hasPending ? '建议先完成左侧待核对项，确保最佳配装准确' : '4 件套 Buff 手动 · 主词条限制 7 项'}</span>
        ${runBtn}
      </div>
      ${progressHtml}
    </section>`;
  };

  // 右栏上部：总伤害 / 队伍异常评分 + 面板对照表
  function panelTableHtml() {
    const rowsHtml = sc.stats.map(([l, a, b], i) => {
      const imp = sc.importantIdx.includes(i);
      if (state.brief && !imp) return '';
      const empty = state.missing.size === 6;
      return `<tr><td class="${imp ? 'hot' : ''}">${l}</td><td>${empty ? '—' : a}</td><td><b>${empty ? '—' : b}</b></td></tr>`;
    }).join('');
    return `<section class="panel">
      <table>
        <thead>
          <tr>
            <th>
              <span class="attrLabel">属性</span>
              <button class="pickStats" data-do="focusStats" aria-pressed="${state.brief}">${state.brief ? '显示全部' : '只看重点'} ${icon('list-filter', 12)}</button>
            </th>
            <th>局外</th>
            <th>局内</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </section>`;
  }

  function summaryTop() {
    const n = waiting().length;
    const flagHtml = n ? btn('pending', `${n} 项待核对 ${icon('chevron-right', 12)}`, 'circle-alert', 'reviewFlag') : '';
    const empty = state.missing.size === 6;
    return `<section class="surface resultTop">
      <div class="spread">
        <div class="line totalLabel">${icon('crosshair', 16)}${sc.totalTitle}${flagHtml}</div>
        <b class="damage">${empty ? '—' : sc.totalValue}${!empty && sc.totalSuffix ? `<span class="damageSuffix">${sc.totalSuffix}</span>` : ''}</b>
      </div>
      ${panelTableHtml()}
    </section>`;
  }

  // 解析来源明细
  function renderGroupedSources(text) {
    if (!text) return '';
    const groups = [];
    const lines = text.split('\n');
    const catRe = /^(基础|角色|音擎|队友|驱动盘|套装|配置)$/;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const g = groups.at(-1);
      if (catRe.test(line) && g) {
        const name = lines[++i] || '';
        const str = lines[++i] || '';
        const [value, more] = str.split('（');
        g.items.push({ type: line, name, value, notes: more ? [more.replace(/）$/, '')] : [] });
      } else if (line.startsWith('合计') && g) {
        g.total = line;
      } else if (line.startsWith('有效上限') && g) {
        g.cap = line;
      } else if (/^(层数|覆盖率|普通攻击命中|冲刺攻击造成)/.test(line) && g && g.items.length) {
        g.items.at(-1).notes.push(line);
      } else {
        groups.push({ label: line, items: [] });
      }
    }
    return groups.map(g => `
      <div class="sourceGroup"><strong>${g.label}</strong><span class="hot">${g.cap || ''}</span><b>${g.total || ''}</b></div>
      ${g.items.map(it => `<div class="orig"><span class="type">${it.type}</span><span>${it.name}</span><b>${it.value}</b>${it.notes.length ? `<small>${it.notes.join(' · ')}</small>` : ''}</div>`).join('')}
    `).join('');
  }

  // 右栏下部：动态乘区网格 + 原地展开推导面板（不遮挡驱动盘！）
  proof = function () {
    const trList = sc.traces;
    const hitIdx = Math.min(state.hit, trList.length - 1);
    const e = trList[hitIdx];
    const parts = e.layers.slice(0, -1);
    const finalRow = e.layers.at(-1);
    const colsClass = parts.length <= 5 ? 'cols-2' : (parts.length % 3 === 1 ? 'has-orphan' : '');
    const activeIdx = v2.activeLayer !== null && v2.activeLayer <= parts.length ? v2.activeLayer : null;

    let inlinePanel = '';
    if (activeIdx !== null) {
      const targetRow = activeIdx === parts.length ? finalRow : parts[activeIdx];
      const [lname, lval, lmath, lsrc] = targetRow;
      const srcMap = sc.sources[hitIdx] || sc.sources[0] || {};
      const srcRaw = srcMap[lname];
      const srcHtml = srcRaw
        ? `<div class="inlineSources" tabindex="0" aria-label="${lname}来源明细">${renderGroupedSources(srcRaw)}</div>`
        : activeIdx === parts.length
          ? `<div class="inlineSources">${rows(parts.map(([n, v]) => [n, v]))}</div>`
          : `<div class="inlineEmpty">${lsrc ? `${lsrc} · 无额外展开项` : '该乘区当前为基准值，无额外叠乘来源'}</div>`;
      inlinePanel = `<div class="inlineExplain" role="region" aria-label="${lname}推导与来源">
        <div class="inlineExplainHead">
          <strong>${lname} · 推导与来源</strong>
          <b>${formatLayer(lval)}</b>
          ${ib('closeExplain', 'x', '收起推导')}
        </div>
        <div class="inlineMath">${lmath}</div>
        ${srcHtml}
      </div>`;
    }

    const eventNavHtml = trList.length > 1
      ? `<div class="eventNav">
          ${ib('prevHit', 'chevron-left', '上一条伤害明细')}
          ${btn('hitList', `<span>${e.name} ×${e.count}</span><small>${hitIdx + 1} / ${trList.length}</small>${down()}`, '', 'pickHit')}
          ${ib('nextHit', 'chevron-right', '下一条伤害明细')}
        </div>`
      : '';

    const splitBarHtml = trList.length > 1
      ? `<div class="damageSplit" aria-hidden="true">${trList.map((t, j) => `<span style="flex:${num(t.damage) || 1}" class="${hitIdx === j ? 'picked' : ''}"></span>`).join('')}</div>`
      : '';

    let compareHtml = '';
    if (e.variants4) {
      compareHtml = `<div class="compare variants4">
        ${e.variants4.map(([k, v]) => `<span>${k}<b>${v}</b></span>`).join('')}
        ${e.emberTotal ? `<span class="emberRow">烬灭合计<b>${e.emberTotal}</b></span>` : ''}
      </div>`;
    } else if (e.normal) {
      compareHtml = `<div class="compare"><span>暴击<b>${e.damage}</b></span><span>非暴击<b>${e.normal}</b></span><span>点选乘区原地查看推导</span></div>`;
    } else {
      compareHtml = `<div class="compare"><span>流明队伍异常评分</span><span>点选条目原地查看推导</span></div>`;
    }

    const totalShare = trList.length > 1 && scenario === 'ellen' ? `<em>${share(e)}</em>` : '';
    const sumLabel = sc.luminescence ? '队伍异常评分' : '本事件伤害';

    return `<section class="surface proof">
      ${head(
        sc.whiteboxTitle,
        'layers',
        `<div class="line">
          ${action(activeIdx !== null ? '收起推导' : '展开推导', '', 'toggleInlineWhite')}
          ${action('查看详情', 'arrow-up-right', 'detail')}
        </div>`,
      )}
      ${eventNavHtml}
      <div class="parts ${colsClass}">
        ${parts.map(([n, v], i) => `
          <button type="button" class="part" data-do="layer:${i}" aria-expanded="${activeIdx === i}">
            <small>${n}${icon('info', 11)}</small>
            <b>${formatLayer(v)}</b>
          </button>`).join('')}
      </div>
      ${inlinePanel}
      <button type="button" data-do="layer:${parts.length}" class="part sum" aria-expanded="${activeIdx === parts.length}">
        <span>${sumLabel} ${totalShare}</span>
        <b>${e.damage}</b>
      </button>
      ${splitBarHtml}
      ${compareHtml}
    </section>`;
  };

  // 移动端头部：消除三次待核对重复，只保留一条清晰进度条 + 精简动作栏
  function phoneTopV2() {
    const ag = currentAgent();
    const wait = waiting();
    const next = wait[0];
    const dots = [0, 1, 2].map(i => {
      const st = stepInfo()[i].status;
      const cls = st === 'ok' || st === 'set' ? 'ok' : next === i ? 'now' : '';
      return `<span class="dot ${cls}">${i + 1}</span>`;
    }).join('');

    const guideStrip = wait.length
      ? `<div class="phoneGuideStrip">
          <span class="stepDots" aria-hidden="true">${dots}</span>
          <span>第 ${next + 1} 步 · ${types[next]}待核对</span>
          <button type="button" class="guideGo" data-do="${stepKey[next]}">去核对</button>
        </div>`
      : '';

    return `<section class="surface phoneTop">
      <div class="spread">
        <button type="button" class="person" data-do="profile">
          <span class="heroMini"><img src="${ag.img}" alt="${ag.name}" class="${ag.crop || ''}"></span>
          <span>
            <strong>${ag.name} ${down()}</strong>
            <small>Lv.${v2.level} · ${v2.cinema} 影${ag.hasPotential ? ` · P${v2.potential}` : ''} · 核心 ${v2.core}</small>
          </span>
        </button>
        <div class="total">
          <div class="line">${icon('crosshair', 14)}${sc.totalTitle}</div>
          <div class="damage">${sc.totalValue}</div>
        </div>
      </div>
      ${guideStrip}
      <div class="compactActions" aria-label="配置战斗条件">
        ${btn('buff', `<span class="pair">${sc.team.slice(1).map(m => `<span class="portrait"><img src="${m.img}" alt=""></span>`).join('')}</span>队伍与 Buff`, '', next === 1 ? 'isQueued' : '')}
        ${btn('events', '技能循环', v2.battleStatus === 'ok' ? 'check' : 'list-ordered', next === 2 ? 'isQueued' : '')}
        ${btn('enemy', 'Boss', '', '')}
      </div>
    </section>`;
  }

  // 主布局
  layout = function () {
    const stress = stressToolbar();
    if (isNarrow()) {
      const mobileTabs = tabs([['discs', '六盘'], ['profile', '角色'], ['opt', '优化'], ['stats', '面板'], ['white', '白盒']]);
      const body =
        state.section === 'white'
          ? proof()
          : state.section === 'stats'
            ? `<section class="surface pad resultTop">${panelTableHtml()}</section>`
            : state.section === 'discs'
              ? grid() + optimizer()
              : section(state.section);
      return stress + `<main>${phoneTopV2()}${mobileTabs}${body}</main>`;
    }
    return stress + topGuideStrip() + `<main>
      <aside class="column agentCol">${profile()}${combat()}</aside>
      <div class="column mid">${grid()}${optimizer()}</div>
      <aside class="column result">${summaryTop()}${proof()}</aside>
    </main>`;
  };

  // 弹窗内容与交互接管
  const baseContentV2 = content;
  const baseHandleV2 = handle;
  const basePaintV2 = paintModal;

  const choice = (n, label, list, selected) => `<label>${label}<select name="${n}">${list.map((s, i) => `<option value="${i}" ${i === selected ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`;
  const number = (id, label, v, min, max, step = 1) => `<label>${label}<input type="number" name="${id}" value="${v}" min="${min}" max="${max}" step="${step}" required></label>`;
  const check = (key, label, on) => `<label class="check"><input name="${key}" type="checkbox" ${on ? 'checked' : ''}>${label}</label>`;

  function buffModalBody() {
    return `<div class="reviewStrip"><span>${stepInfo()[1].summary}</span>${stamp(v2.teamStatus)}</div>
      <div class="sheetIntro"><h3>队友与影画</h3><small>核对队友、音擎与触发条件后点击「确认并应用」。</small></div>
      <div class="teamFields">${sc.team.slice(1).map((m, i) => `
        <section class="mate">
          <div><span class="portrait"><img src="${m.img}" alt=""></span>${check('mate' + i, m.name, v2.team[i])}</div>
          ${choice('shadow' + i, '影画', Array.from({ length: 7 }, (_, k) => k + ' 影'), v2.shadows[i])}
        </section>`).join('')}</div>
      <div class="spread"><h3>生效条件</h3><small>已启用 <b>${activeCount()}</b> 项</small></div>
      <div class="effectList">${[[0, 1], [2, 3], [4, 5, 6], [7], [8]].map((ids, k) => `
        <section><b>${k < 3 ? sc.team[k].name : k === 3 ? '自身音擎' : '驱动盘'}</b>
          <div>${ids.map(i => check('eff' + i, skillNames[i], v2.effects[i])).join('')}</div>
        </section>`).join('')}</div>`;
  }

  function eventsModalBody() {
    return `<div class="reviewStrip"><span>${stepInfo()[2].summary}</span>${stamp(v2.battleStatus)}</div>
      <div class="form">${choice('cycle', '技能循环', ['默认循环', '自定义循环'], 0)}${choice('crit', '暴击模式', ['期望', '暴击', '非暴击'], 0)}</div>
      <div class="spread"><h3>目标事件</h3>${check('stun', 'Boss 已失衡', v2.stun)}</div>
      <div class="eventList">${counts.map(([s], i) => `<label><span>${i + 1}</span>${s}<input name="count${i}" type="number" value="${v2.times[i]}" min="1" max="999"></label>`).join('')}</div>
      <h3>Boss / 敌方效果</h3>
      <div class="form">${choice('boss', 'Boss 预设', [sc.bossName + '（防御 953）', '牲鬼·布林格（防御 953）', '自定义'], 0)}${number('def', '防御值', v2.defense, 0, 9999)}${number('ratio', '初始失衡倍率 %', v2.stunRatio, 1, 999)}${number('resist', sc.bossResLabel + ' %', v2.resistance, -999, 999)}</div>`;
  }

  function pendingModalBody(beforeRun) {
    const states = stepInfo();
    return `<p class="explainPending">${beforeRun ? '队伍增益或战斗目标不同，最佳配装也可能不同。请确认是否先核对以下设置。' : '请核对下列设置是否符合实际配队与战斗环境。'}</p>
      <div class="reviewList">${states.map(({ status, summary, cause }, i) =>
        btn('reviewStep:' + i, `<span class="seq">${i + 1}</span><span class="reviewText"><span>${types[i]} ${stamp(status)}</span><small>${summary}</small>${cause ? `<small class="reason">${cause}</small>` : ''}</span><span class="jump">${waiting().includes(i) ? '去核对' : '查看'} ${icon('chevron-right', 14)}</span>`, '', 'reviewRow'),
      ).join('')}</div>
      ${beforeRun ? '<small>跳过核对直接优化不会将条件标记为已确认；相同条件下不再重复弹窗。</small>' : ''}`;
  }

  content = function (act, arg) {
    if (act === 'buff') return ['2　配置队伍与 Buff', buffModalBody(), '确认并应用'];
    if (act === 'events') return ['3　技能循环与战斗目标', eventsModalBody(), '确认并应用'];
    if (act === 'pending' || act === 'precheck') return [act === 'pending' ? '核对计算条件' : '优化前检查', pendingModalBody(act === 'precheck')];
    if (act === 'hitList') {
      const list = sc.traces.map((t, index) => ({ ...t, index }));
      const maxDmg = Math.max(...list.map(t => num(t.damage) || 1), 1);
      return [
        '选择事件 · 伤害分布',
        `<div class="hitList">${list.map(t => btn(
          'pickHit:' + t.index,
          `<span>${t.name} ×${t.count}</span><b>${t.damage}</b><small>${scenario === 'ellen' ? share(t) : ((num(t.damage) / maxDmg) * 100).toFixed(0) + '%'}</small><span class="track"><u style="width:${(num(t.damage) / maxDmg) * 100}%"></u></span>`,
          '',
          t.index === state.hit ? 'tint' : '',
          `aria-pressed="${t.index === state.hit}"`,
        )).join('')}</div>`,
      ];
    }
    if (act === 'slot') {
      const i = Number(arg);
      const d = sc.discs[i];
      const setMeta = sc.discSetForSlot(i);
      return [
        `${i} 号位 · 驱动盘详情`,
        `<div class="inspector"><div class="picked"><img class="record" src="${setMeta.img}" alt=""><div><strong>${setMeta.name}</strong> <small>S +15</small><div class="spread">${d[0]}<b>${d[1]}</b></div></div></div><div class="substats">${d.slice(2).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div></div>` + gainChart(true),
      ];
    }
    if (act === 'detail') {
      const e = sc.traces[Math.min(state.hit, sc.traces.length - 1)];
      return ['伤害详情', `<strong>${e.title}</strong>` + e.layers.map(([k, v, d, src]) => `<div class="step"><div class="spread"><b>${k}</b><b>${v}</b></div><div class="formula">${d}${src ? ` <small>（${src}）</small>` : ''}</div></div>`).join('')];
    }
    return baseContentV2(act, arg);
  };

  paintModal = function () {
    basePaintV2();
    const id = stack.at(-1)?.split(':')[0];
    const dialog = $('dialog');
    if (!id || !dialog) return;
    const footer = $('dialog .dialogFoot');
    if (id === 'precheck' || id === 'pending') {
      dialog.dataset.guide = id;
      footer.innerHTML = `${btn('close', '返回', '', 'plain')}<span class="grow"></span>${id === 'precheck' ? btn('skipRun', '继续优化') : ''}${btn('goCheck', '前往核对', 'arrow-right', 'primary')}`;
    } else if (['buff', 'events'].includes(id)) {
      dialog.dataset.guide = id;
      footer.querySelector('small').textContent = '交互预览 · 确认后将更新核对状态与主按钮焦点';
    }
  };

  handle = function (key) {
    const [act, arg] = key.split(':');
    const topId = stack.at(-1)?.split(':')[0];

    if (act === 'layer') {
      const idx = Number(arg);
      v2.activeLayer = v2.activeLayer === idx ? null : idx;
      draw();
      return;
    }
    if (key === 'closeExplain') {
      v2.activeLayer = null;
      draw();
      return;
    }
    if (key === 'toggleInlineWhite') {
      v2.activeLayer = v2.activeLayer !== null ? null : (scenario === 'claret' ? 2 : 0);
      draw();
      return;
    }
    if (act === 'asset') {
      v2.assetIndex = Number(arg);
      draw();
      return;
    }
    if (key === 'toggleEmpty') {
      if (state.missing.size === 6) state.missing.clear();
      else [1, 2, 3, 4, 5, 6].forEach(s => state.missing.add(s));
      draw();
      return;
    }
    if (act === 'optMode') {
      v2.optView = arg;
      if (arg === 'results') {
        state.running = false;
        state.ready = true;
        state.source = 2;
        state.missing.clear();
      } else if (arg === 'running') {
        state.running = true;
        state.source = 0;
        state.missing.clear();
      } else if (arg === 'empty') {
        state.running = false;
        state.source = 0;
        [1, 2, 3, 4, 5, 6].forEach(s => state.missing.add(s));
      }
      draw();
      return;
    }
    if (key === 'rankPrev') {
      v2.optRank = v2.optRank > 1 ? v2.optRank - 1 : v2.optTotal;
      draw();
      return;
    }
    if (key === 'rankNext') {
      v2.optRank = v2.optRank < v2.optTotal ? v2.optRank + 1 : 1;
      draw();
      return;
    }
    if (key === 'guideToggle') {
      v2.expanded = !v2.expanded;
      draw();
      return;
    }
    if (key === 'run') {
      if (state.running || v2.optView === 'running') {
        state.running = false;
        v2.optView = 'normal';
        draw();
        toast('已取消优化');
        return;
      }
      if (waiting().length && v2.skipped !== 'yes') {
        openModal('precheck');
        return;
      }
      state.running = true;
      v2.optView = 'running';
      draw();
      setTimeout(() => {
        state.running = false;
        state.ready = true;
        state.source = 2;
        v2.optView = 'results';
        draw();
        toast('优化完成，已切换到优化结果方案 1 / 10');
      }, 900);
      return;
    }
    if (key === 'skipRun') {
      v2.skipped = 'yes';
      stack.length = 0;
      paintModal();
      handle('run');
      return;
    }
    if (key === 'goCheck' || act === 'reviewStep') {
      const idx = key === 'goCheck' ? waiting()[0] : Number(arg);
      if (idx !== undefined) openModal(stepKey[idx]);
      return;
    }
    if (key === 'apply' && (topId === 'buff' || topId === 'events')) {
      if (topId === 'buff') {
        v2.teamStatus = 'ok';
        v2.teamCause = '';
      } else {
        v2.battleStatus = 'ok';
        v2.battleCause = '';
      }
      if (!waiting().length) v2.expanded = false;
      stack.pop();
      if (['pending', 'precheck'].includes(stack.at(-1)) && !waiting().length) stack.pop();
      draw();
      paintModal();
      toast(waiting().length ? '已确认，下一步已自动高亮' : '核对完成，「开始优化」已点亮');
      return;
    }
    if (act === 'pickHit') {
      state.hit = Number(arg);
      v2.activeLayer = null;
      back();
      draw();
      return;
    }
    if (key === 'prevHit' || key === 'nextHit') {
      const len = sc.traces.length;
      state.hit = (state.hit + (key === 'prevHit' ? -1 : 1) + len) % len;
      v2.activeLayer = null;
      draw();
      return;
    }
    if (key === 'theme') {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      root.dataset.appearance = state.theme;
      draw();
      return;
    }
    baseHandleV2(key);
  };

  // 输入流明参数实时同步
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset?.lum === 'atk') v2.lumAtk = Number(t.value) || 0;
    if (t.dataset?.lum === 'share') v2.lumShare = Number(t.value) || 0;
  });

  // 替换 init 中挂载的 hover 浮层逻辑：确保不弹出遮挡驱动盘的浮层
  init();
}
