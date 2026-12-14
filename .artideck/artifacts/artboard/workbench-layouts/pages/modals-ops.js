/* v3.1 高频操作弹窗画板：计算配置 / 限定套装 / 选择驱动盘 / Boss 与轻弹窗
 * 第二轮精修：
 * - 全量绑定所有 [data-close-modal] + Esc 关闭 + 焦点返回；跨页未实现入口显式禁用
 * - 空队确认底图真实为 0 队友，点「去配置队友」真实跳核心队伍弹窗，点「不带队友继续优化」更新状态且下次免提示
 * - 限定 4 件套与额外 2 件套独立保留草稿，切换不丢失
 * - 挽昼用 sunbringer.webp，锋御/常规切换同步 5 号位完整主词条（含冰伤/火伤等）与多套 4 件套手动触发规则
 * - 选盘支持 1-6 任意槽位、多选套装筛选、清空筛选、空结果态、2 页分页，选盘后同步刷新底图对应槽位
 * - 搜索输入局部更新列表容器，尊重中文 IME，零吞字/零丢焦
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

  const SETS = [
    { id: "thorny_rose", name: "荆棘玫瑰", img: "media/fanged_metal.png", twoPc: "防御力 +15%" },
    { id: "star_monument", name: "星之碑", img: "media/hailfall_star_palace.png", twoPc: "火属性伤害 +10%" },
    { id: "puffer", name: "河豚电音", img: "media/woodpecker_electro.webp", twoPc: "穿透率 +8%" },
    { id: "polar", name: "极地重金属", img: "media/polar_metal.png", twoPc: "冰属性伤害 +10%" },
    { id: "woodpecker", name: "啄木鸟电音", img: "media/woodpecker_electro.webp", twoPc: "暴击率 +8%" },
    { id: "shadow", name: "如影相随", img: "media/shadow_harmony.webp", twoPc: "追加攻击与冲刺伤害 +15%" },
    { id: "hormone", name: "激素朋克", img: "media/hormone_punk.webp", twoPc: "攻击力 +10%" },
    { id: "astral", name: "静听嘉音", img: "media/astral_voice.webp", twoPc: "攻击力 +10%" },
  ];

  const MAIN_STATS = {
    "4": ["暴击率%", "暴击伤害%", "异常精通", "防御力%", "攻击力%", "生命值%"],
    "5": ["火属性伤害%", "冰属性伤害%", "穿透率%", "防御力%", "攻击力%", "生命值%"],
    "6": ["防御力%", "攻击力%", "异常掌控", "冲击力%", "能量回复%", "生命值%"],
  };

  const ROLE_PROFILES = {
    sharp: {
      name: "挽昼",
      meta: "S · 火 · 锋御",
      img: "media/sunbringer.webp",
      wEngineName: "烬炎梦火",
      resLabel: "火属性抗性",
      defaultMainStats: {
        "4": ["暴击率%", "暴击伤害%"],
        "5": ["火属性伤害%", "防御力%"],
        "6": ["防御力%"],
      },
      fourPieceBuffs: [
        { id: "fp_thorny", name: "荆棘玫瑰 · 4 件套", part: "装备者效果", summary: "锐化伤害 +18% · 局内防御力 +12%", enabled: true, cov: 0.9, stacks: 3, maxStacks: 3 },
        { id: "fp_star", name: "星之碑 · 4 件套", part: "装备者效果", summary: "火伤 +15% · 触发锐暴后暴伤 +20%", enabled: true, cov: 0.85, stacks: 2, maxStacks: 2 },
      ],
      minimumDefs: [
        { key: "def", label: "防御力", step: 50 },
        { key: "critRate", label: "暴击率%", step: 5 },
        { key: "critDmg", label: "暴击伤害%", step: 10 },
        { key: "lacerationDmg", label: "锐暴伤害%", step: 10 },
      ],
    },
    normal: {
      name: "艾莲",
      meta: "S · 冰 · 强攻",
      img: "media/ellen_joe.webp",
      wEngineName: "深海访客",
      resLabel: "冰属性抗性",
      defaultMainStats: {
        "4": ["暴击率%", "暴击伤害%"],
        "5": ["冰属性伤害%", "穿透率%"],
        "6": ["攻击力%"],
      },
      fourPieceBuffs: [
        { id: "fp_polar", name: "极地重金属 · 4 件套", part: "装备者效果", summary: "普攻与冲刺增伤 +20%，冻结/碎冰再 +20%", enabled: true, cov: 1, stacks: 1, maxStacks: 1 },
        { id: "fp_woodpecker", name: "啄木鸟电音 · 4 件套", part: "装备者效果", summary: "普攻/闪避/特殊技暴击各叠 9% 局内攻击力", enabled: true, cov: 0.8, stacks: 2, maxStacks: 3 },
      ],
      minimumDefs: [
        { key: "atk", label: "攻击力", step: 50 },
        { key: "anomalyProficiency", label: "异常精通", step: 10 },
        { key: "critRate", label: "暴击率%", step: 5 },
        { key: "critDmg", label: "暴击伤害%", step: 10 },
      ],
    },
  };

  function buildDiscInventory() {
    const base4 = [
      { id: "s4_1", slot: 4, setId: "thorny_rose", setName: "荆棘玫瑰", img: "media/fanged_metal.png", lvl: "S +15", mainStat: "暴击率", mainVal: "24%", eff: 7, seq: "#14", status: { text: "当前预设 · 挽昼", cls: "m-badge--green" }, subs: [{ k: "暴击伤害", r: "+3", v: "19.2%", key: true }, { k: "防御力%", r: "+2", v: "14.4%", key: true }, { k: "穿透值", r: "", v: "9", key: false }, { k: "防御力", r: "", v: "15", key: true }] },
      { id: "s4_2", slot: 4, setId: "puffer", setName: "河豚电音", img: "media/woodpecker_electro.webp", lvl: "S +15", mainStat: "暴击伤害", mainVal: "48%", eff: 6, seq: "#22", status: { text: "公共", cls: "" }, subs: [{ k: "暴击率", r: "+3", v: "9.6%", key: true }, { k: "防御力%", r: "+1", v: "9.6%", key: true }, { k: "生命值%", r: "+1", v: "6%", key: false }, { k: "攻击力", r: "", v: "19", key: false }] },
      { id: "s4_3", slot: 4, setId: "thorny_rose", setName: "荆棘玫瑰", img: "media/fanged_metal.png", lvl: "S +15", mainStat: "暴击率", mainVal: "24%", eff: 5, seq: "#37", status: { text: "当前角色已排除", cls: "m-badge--red" }, subs: [{ k: "防御力%", r: "+2", v: "14.4%", key: true }, { k: "暴击伤害", r: "+1", v: "9.6%", key: true }, { k: "异常精通", r: "+2", v: "27", key: false }, { k: "防御力", r: "", v: "15", key: true }] },
      { id: "s4_4", slot: 4, setId: "woodpecker", setName: "啄木鸟电音", img: "media/woodpecker_electro.webp", lvl: "S +15", mainStat: "暴击伤害", mainVal: "48%", eff: 5, seq: "#08", status: { text: "自动排除 · 艾莲", cls: "m-badge--amber" }, subs: [{ k: "暴击率", r: "+2", v: "7.2%", key: true }, { k: "攻击力%", r: "+2", v: "9%", key: false }, { k: "防御力%", r: "+1", v: "9.6%", key: true }, { k: "穿透值", r: "", v: "9", key: false }] },
      { id: "s4_5", slot: 4, setId: "star_monument", setName: "星之碑", img: "media/hailfall_star_palace.png", lvl: "S +15", mainStat: "防御力%", mainVal: "30%", eff: 4, seq: "#51", status: { text: "公共", cls: "" }, subs: [{ k: "暴击率", r: "+2", v: "7.2%", key: true }, { k: "暴击伤害", r: "+1", v: "9.6%", key: true }, { k: "生命值", r: "+1", v: "224", key: false }, { k: "攻击力%", r: "+1", v: "6%", key: false }] },
      { id: "s4_6", slot: 4, setId: "polar", setName: "极地重金属", img: "media/polar_metal.png", lvl: "S +15", mainStat: "暴击率", mainVal: "24%", eff: 4, seq: "#64", status: { text: "公共", cls: "" }, subs: [{ k: "暴击伤害", r: "+2", v: "14.4%", key: true }, { k: "攻击力%", r: "+2", v: "9%", key: false }, { k: "防御力", r: "+1", v: "30", key: true }, { k: "生命值%", r: "", v: "3%", key: false }] },
      { id: "s4_7", slot: 4, setId: "hormone", setName: "激素朋克", img: "media/hormone_punk.webp", lvl: "S +15", mainStat: "暴击伤害", mainVal: "48%", eff: 3, seq: "#73", status: { text: "公共", cls: "" }, subs: [{ k: "暴击率", r: "+1", v: "4.8%", key: true }, { k: "防御力%", r: "+1", v: "9.6%", key: true }, { k: "异常精通", r: "+2", v: "27", key: false }, { k: "生命值", r: "+1", v: "224", key: false }] },
      { id: "s4_8", slot: 4, setId: "astral", setName: "静听嘉音", img: "media/astral_voice.webp", lvl: "S +15", mainStat: "暴击率", mainVal: "24%", eff: 3, seq: "#89", status: { text: "公共", cls: "" }, subs: [{ k: "暴击伤害", r: "+1", v: "9.6%", key: true }, { k: "防御力", r: "+1", v: "30", key: true }, { k: "攻击力%", r: "+2", v: "9%", key: false }, { k: "生命值%", r: "", v: "3%", key: false }] },
    ];
    const slotMeta = {
      1: { mainStat: "生命值", mainVal: "2200", setId: "thorny_rose", setName: "荆棘玫瑰", img: "media/fanged_metal.png" },
      2: { mainStat: "攻击力", mainVal: "316", setId: "thorny_rose", setName: "荆棘玫瑰", img: "media/fanged_metal.png" },
      3: { mainStat: "防御力", mainVal: "184", setId: "thorny_rose", setName: "荆棘玫瑰", img: "media/fanged_metal.png" },
      5: { mainStat: "防御力%", mainVal: "48%", setId: "puffer", setName: "河豚电音", img: "media/woodpecker_electro.webp" },
      6: { mainStat: "防御力%", mainVal: "48%", setId: "puffer", setName: "河豚电音", img: "media/woodpecker_electro.webp" },
    };
    const others = [];
    Object.entries(slotMeta).forEach(([slotStr, m]) => {
      const slot = Number(slotStr);
      others.push(
        { id: `s${slot}_1`, slot, setId: m.setId, setName: m.setName, img: m.img, lvl: "S +15", mainStat: m.mainStat, mainVal: m.mainVal, eff: 6, seq: `#1${slot}`, status: { text: "当前预设 · 挽昼", cls: "m-badge--green" }, subs: [{ k: "暴击率", r: "+2", v: "7.2%", key: true }, { k: "暴击伤害", r: "+2", v: "14.4%", key: true }, { k: "防御力%", r: "+1", v: "9.6%", key: true }, { k: "攻击力", r: "", v: "19", key: false }] },
        { id: `s${slot}_2`, slot, setId: "star_monument", setName: "星之碑", img: "media/hailfall_star_palace.png", lvl: "S +15", mainStat: slot === 5 ? "火属性伤害" : m.mainStat, mainVal: slot === 5 ? "30%" : m.mainVal, eff: 5, seq: `#4${slot}`, status: { text: "公共", cls: "" }, subs: [{ k: "暴击伤害", r: "+2", v: "14.4%", key: true }, { k: "防御力%", r: "+2", v: "14.4%", key: true }, { k: "暴击率", r: "", v: "2.4%", key: true }, { k: "生命值", r: "+1", v: "224", key: false }] }
      );
    });
    return [...base4, ...others];
  }

  const DISC_INVENTORY = buildDiscInventory();
  const clone = v => JSON.parse(JSON.stringify(v));

  function makeOptForRole(roleKey) {
    const prof = ROLE_PROFILES[roleKey] || ROLE_PROFILES.sharp;
    return {
      algorithm: "exact-super-bound",
      fourPieceMode: "manual",
      fourPieceBuffs: clone(prof.fourPieceBuffs),
      mainStats: clone(prof.defaultMainStats),
      minimums: roleKey === "sharp"
        ? { def: 2600, critRate: 90, critDmg: null, lacerationDmg: null }
        : { atk: 2800, anomalyProficiency: null, critRate: 85, critDmg: null },
    };
  }

  function buildInitial() {
    const appearance = String(getProp("defaultMode", "light"));
    const modal = String(getProp("modal", "optimizer-config"));
    const role = String(getProp("role", "sharp"));
    const setMode = String(getProp("setMode", "four"));

    const committedOptByRole = {
      sharp: makeOptForRole("sharp"),
      normal: makeOptForRole("normal"),
    };

    return {
      appearance,
      activeModal: modal,
      role,
      // 计算配置按角色区分
      committedOptByRole,
      optDraft: clone(committedOptByRole[role]),
      // 限定套装：4 件套与 2 件套独立草稿
      setMode,
      committedFourSets: ["star_monument", "thorny_rose"],
      committedTwoSets: [],
      fourDraftIds: ["star_monument", "thorny_rose"],
      twoDraftIds: [],
      setQuery: "",
      // 选择驱动盘（支持 1..6 任意槽位 + 多选套装 + 分页）
      activeDiscSlot: 4,
      equippedBySlot: { 1: "s1_1", 2: "s2_1", 3: "s3_1", 4: "s4_1", 5: "s5_1", 6: "s6_1" },
      discSort: "effective",
      discSetFilters: [],
      discMainFilter: "",
      discSearch: "",
      discPage: 1,
      discPageSize: 6,
      // Boss 防御/抗性（即时写入）
      bossPreset: "normal",
      bossDef: 953,
      bossStun: 150,
      bossRes: 0,
      // 空队确认态
      isEmptyTeamScenario: modal === "empty-team",
      singleAgentConfirmed: false,
      optimizerStatusText: "",
      // 耀变参数（即时写入）
      lumAtk: 2800,
      lumShare: 50,
      lumInvalidDemo: false,
      lastTriggerSelector: "",
      isComposing: false,
    };
  }

  let state = buildInitial();

  function currentDraftSetIds() {
    return state.setMode === "four" ? state.fourDraftIds : state.twoDraftIds;
  }

  function setCurrentDraftSetIds(ids) {
    if (state.setMode === "four") state.fourDraftIds = ids;
    else state.twoDraftIds = ids;
  }

  function committedSetIds() {
    return state.setMode === "four" ? state.committedFourSets : state.committedTwoSets;
  }

  function isOptDirty() {
    return JSON.stringify(state.optDraft) !== JSON.stringify(state.committedOptByRole[state.role]);
  }

  function isSetDirty() {
    return [...currentDraftSetIds()].sort().join(",") !== [...committedSetIds()].sort().join(",");
  }

  function filteredSlotDiscs() {
    const q = state.discSearch.trim().toLowerCase();
    const curEquipped = state.equippedBySlot[state.activeDiscSlot] || "";
    return DISC_INVENTORY
      .filter(d => d.slot === state.activeDiscSlot)
      .filter(d => (!state.discSetFilters.length || state.discSetFilters.includes(d.setId))
        && (!state.discMainFilter || d.mainStat === state.discMainFilter)
        && (!q || d.setName.toLowerCase().includes(q) || d.mainStat.toLowerCase().includes(q) || d.seq.toLowerCase().includes(q) || d.subs.some(s => s.k.toLowerCase().includes(q))))
      .sort((a, b) => {
        if (a.id === curEquipped) return -1;
        if (b.id === curEquipped) return 1;
        return state.discSort === "effective" ? b.eff - a.eff : a.setName.localeCompare(b.setName, "zh-CN");
      });
  }

  function renderSetGridHtml() {
    const q = state.setQuery.trim().toLowerCase();
    const filtered = SETS.filter(s => !q || s.name.toLowerCase().includes(q) || s.twoPc.toLowerCase().includes(q));
    const draftIds = currentDraftSetIds();
    if (!filtered.length) {
      return `<div style="grid-column:1 / -1;padding:24px;text-align:center;color:var(--mut)">无匹配套装</div>`;
    }
    return filtered.map(s => {
      const checked = draftIds.includes(s.id);
      return `
        <label class="set-card">
          <input class="sr-only" type="checkbox" ${checked ? "checked" : ""} data-toggle-set-id="${esc(s.id)}">
          <img src="${esc(s.img)}" alt="">
          <span class="set-card-copy">
            <strong>${esc(s.name)}</strong>
            <small>2 件套：${esc(s.twoPc)}</small>
          </span>
          <span class="set-card-check" aria-hidden="true">✓</span>
        </label>
      `;
    }).join("");
  }

  function renderDiscListHtml() {
    const list = filteredSlotDiscs();
    const totalPages = Math.max(1, Math.ceil(list.length / state.discPageSize));
    if (state.discPage > totalPages) state.discPage = totalPages;
    const start = (state.discPage - 1) * state.discPageSize;
    const pageItems = list.slice(start, start + state.discPageSize);
    const curEquipped = state.equippedBySlot[state.activeDiscSlot] || "";

    if (!pageItems.length) {
      return `
        <div style="grid-column:1 / -1;padding:28px 12px;text-align:center;display:grid;gap:8px;justify-items:center;color:var(--mut)">
          <strong style="color:var(--ink)">当前筛选条件下没有匹配的 ${state.activeDiscSlot} 号位驱动盘</strong>
          <button type="button" class="m-btn m-btn--sm" data-disc-clear-filters>清空筛选条件</button>
        </div>
      `;
    }

    return pageItems.map(d => {
      const isSelected = d.id === curEquipped;
      return `
        <button type="button" class="m-disc-card ${isSelected ? "is-selected" : ""}" data-pick-disc="${esc(d.id)}">
          <div class="m-disc-left">
            <div class="m-disc-head">
              <span class="m-disc-slot">${d.slot}</span>
              <span class="m-disc-set-name">${esc(d.setName)}</span>
              <span class="m-disc-lvl">${esc(d.lvl)}</span>
            </div>
            <div class="m-disc-main-row">
              <img src="${esc(d.img)}" alt="">
              <div class="m-disc-main-copy">
                <small>${esc(d.mainStat)}</small>
                <strong>${esc(d.mainVal)}</strong>
              </div>
            </div>
            <div class="m-disc-tags">
              <span class="m-badge m-badge--accent">有效 ${d.eff}</span>
              <span class="m-badge">扫描 ${esc(d.seq)}</span>
              <span class="m-badge ${d.status.cls}">${esc(d.status.text)}</span>
            </div>
          </div>
          <div class="m-disc-divider" aria-hidden="true"></div>
          <div class="m-disc-subs">
            ${d.subs.map(s => `
              <div class="m-sub-line ${s.key ? "is-key" : ""}">
                <span>${esc(s.k)}</span>
                <span class="m-sub-roll">${esc(s.r)}</span>
                <span class="m-sub-val">${esc(s.v)}</span>
              </div>
            `).join("")}
          </div>
        </button>
      `;
    }).join("");
  }

  /* =========================
   * 1. 计算配置弹窗（M 860px · 草稿提交）
   * ========================= */
  function renderOptimizerConfigModal() {
    const prof = ROLE_PROFILES[state.role] || ROLE_PROFILES.sharp;
    const d = state.optDraft;
    const totalMainCount = Object.values(d.mainStats).reduce((s, arr) => s + arr.length, 0);

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--m" style="--modal-w:860px" role="dialog" aria-modal="true" aria-label="计算配置">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">计算配置</h2>
              <span class="m-badge">${esc(prof.name)} · ${esc(prof.meta)}</span>
            </div>
            <div class="m-header-right">
              <div class="m-seg" style="padding:2px">
                <button type="button" class="m-seg-btn ${state.role === "sharp" ? "is-active" : ""}" style="height:24px;padding:0 8px;font-size:11.5px" data-opt-role="sharp">锋御 4 项</button>
                <button type="button" class="m-seg-btn ${state.role === "normal" ? "is-active" : ""}" style="height:24px;padding:0 8px;font-size:11.5px" data-opt-role="normal">常规 4 项</button>
              </div>
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body m-body--scroll" data-scroll-id="opt-body">
            <div class="ops-two-col">
              <div class="ops-card-block">
                <label class="m-field">
                  <span class="m-field-label">搜索算法</span>
                  <select class="m-select m-select--sm" data-opt-algo>
                    <option value="exact-super-bound" ${d.algorithm === "exact-super-bound" ? "selected" : ""}>精确搜索（超界剪枝）</option>
                    <option value="heuristic-potential" ${d.algorithm === "heuristic-potential" ? "selected" : ""}>启发式潜力</option>
                    <option value="exact-legacy" ${d.algorithm === "exact-legacy" ? "selected" : ""}>旧版精确</option>
                  </select>
                </label>
              </div>

              <div class="ops-card-block">
                <span class="m-field-label">4 件套 Buff 模式</span>
                <div class="m-seg" style="width:fit-content">
                  <button type="button" class="m-seg-btn ${d.fourPieceMode === "auto" ? "is-active" : ""}" data-opt-4pc-mode="auto">自动默认参数</button>
                  <button type="button" class="m-seg-btn ${d.fourPieceMode === "manual" ? "is-active" : ""}" data-opt-4pc-mode="manual">手动配置触发参数</button>
                </div>
              </div>
            </div>

            ${d.fourPieceMode === "manual" ? `
              <div style="display:grid;gap:7px">
                ${d.fourPieceBuffs.map((fp, idx) => `
                  <article class="m-buff ${fp.enabled ? "is-selected" : ""} is-expanded">
                    <div class="m-buff-head">
                      <label class="m-buff-check-wrap">
                        <input class="sr-only" type="checkbox" ${fp.enabled ? "checked" : ""} data-opt-fp-toggle="${idx}">
                        <span class="m-buff-checkbox-ui">${fp.enabled ? "✓" : ""}</span>
                      </label>
                      <span class="m-buff-name">${esc(fp.name)}</span>
                      <span class="m-buff-summary">${esc(fp.summary)}</span>
                      <span class="m-badge">${esc(fp.part)}</span>
                    </div>
                    <div class="m-buff-detail">
                      <div class="m-runtime-row">
                        <label class="m-inline-param">
                          <span>覆盖率</span>
                          <input type="number" min="0" max="1" step="0.05" value="${fp.cov}" ${fp.enabled ? "" : "disabled"} data-opt-fp-cov="${idx}">
                        </label>
                        ${fp.maxStacks > 1 ? `
                          <label class="m-inline-param">
                            <span>叠层（0-${fp.maxStacks}）</span>
                            <input type="number" min="0" max="${fp.maxStacks}" step="1" value="${fp.stacks}" ${fp.enabled ? "" : "disabled"} data-opt-fp-stacks="${idx}">
                          </label>
                        ` : ""}
                      </div>
                    </div>
                  </article>
                `).join("")}
              </div>
            ` : ""}

            <div class="ops-card-block">
              <div class="m-section-head" style="margin:0">
                <h3 class="m-section-title">主词条限定 <span class="m-badge">已限 ${totalMainCount} 项</span></h3>
                <span style="font-size:11.5px;color:var(--mut)">未勾选表示该号位不限主词条</span>
              </div>
              <div class="ops-mainstat-grid">
                ${["4", "5", "6"].map(slot => `
                  <div style="padding:8px 10px;border:1px solid var(--edge);border-radius:8px;background:var(--paper);display:grid;gap:7px">
                    <div class="m-field-label">
                      <span style="color:var(--ink)">${slot} 号位主词条</span>
                      <button type="button" class="m-btn m-btn--xs m-btn--ghost" ${d.mainStats[slot].length ? "" : "disabled"} data-clear-slot-main="${slot}">清空</button>
                    </div>
                    <div class="m-chip-group">
                      ${MAIN_STATS[slot].map(stat => {
                        const checked = d.mainStats[slot].includes(stat);
                        return `
                          <label class="m-check-pill">
                            <input class="sr-only" type="checkbox" ${checked ? "checked" : ""} data-main-slot="${slot}" data-main-stat="${esc(stat)}">
                            <span class="m-check-pill-face">${esc(stat)}</span>
                          </label>
                        `;
                      }).join("")}
                    </div>
                  </div>
                `).join("")}
              </div>
            </div>

            <div class="ops-card-block">
              <div class="m-section-head" style="margin:0">
                <h3 class="m-section-title">局外面板最低值</h3>
                <span style="font-size:11.5px;color:var(--mut)">按局外面板判断，不计入局内 Buff</span>
              </div>
              <div class="ops-minimum-grid">
                ${prof.minimumDefs.map(f => `
                  <label class="m-field">
                    <span class="m-field-label">${esc(f.label)}</span>
                    <input class="m-input m-input--sm num" type="number" min="0" step="${f.step}" placeholder="不限定" value="${d.minimums[f.key] ?? ""}" data-opt-min="${esc(f.key)}">
                  </label>
                `).join("")}
              </div>
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              <span>主词条 <strong>${totalMainCount}</strong> 项 · 4 件套 <strong>${d.fourPieceMode === "manual" ? "手动" : "自动"}</strong></span>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${isOptDirty() ? "" : "disabled"} data-save-opt>保存配置</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 2. 限定 4 件套 / 额外 2 件套（M 820px · 独立草稿）
   * ========================= */
  function renderSetChoiceModal() {
    const isFour = state.setMode === "four";
    const draftIds = currentDraftSetIds();
    const selectedSets = draftIds.map(id => SETS.find(s => s.id === id)).filter(Boolean);
    const invalidEmpty = isFour && draftIds.length === 0;
    const canApply = isSetDirty() && !invalidEmpty;

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--m" style="--modal-w:820px" role="dialog" aria-modal="true" aria-label="${isFour ? "选择限定 4 件套" : "选择额外 2 件套"}">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">${isFour ? "选择限定 4 件套" : "选择额外 2 件套"}</h2>
              <span class="m-badge m-badge--accent">已选 ${selectedSets.length} 套</span>
            </div>
            <div class="m-header-right">
              <div class="m-seg" style="padding:2px">
                <button type="button" class="m-seg-btn ${isFour ? "is-active" : ""}" style="height:24px;padding:0 8px;font-size:11.5px" data-switch-set-mode="four">限定 4 件套</button>
                <button type="button" class="m-seg-btn ${!isFour ? "is-active" : ""}" style="height:24px;padding:0 8px;font-size:11.5px" data-switch-set-mode="two">额外 2 件套</button>
              </div>
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <input class="m-input m-input--sm" style="flex:1 1 220px" type="text" placeholder="搜索套装名称或 2 件套效果..." value="${esc(state.setQuery)}" data-set-query>
              <button type="button" class="m-btn m-btn--sm" ${selectedSets.length ? "" : "disabled"} data-set-clear>清空选择</button>
            </div>

            ${invalidEmpty ? `
              <div class="m-banner m-banner--amber">
                <span><strong>限定 4 件套至少需要选择 1 套</strong>，请点选下方套装后再应用。</span>
              </div>
            ` : selectedSets.length ? `
              <div class="m-chip-group">
                ${selectedSets.map(s => `
                  <span class="m-badge m-badge--accent" style="padding:3px 8px;gap:6px">
                    ${esc(s.name)}
                    <button type="button" style="border:0;background:transparent;color:inherit;cursor:pointer;padding:0;font-weight:800" data-toggle-set-id="${esc(s.id)}" aria-label="移除 ${esc(s.name)}">×</button>
                  </span>
                `).join("")}
              </div>
            ` : `
              <div class="m-banner" style="padding:6px 10px">
                <span style="color:var(--mut)">未限定额外 2 件套：优化时将自动匹配任意 2 件套。</span>
              </div>
            `}

            <div class="m-scroll set-choice-grid" data-scroll-id="set-grid" data-list-region="sets" style="align-content:start">
              ${renderSetGridHtml()}
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              <span>${invalidEmpty ? "至少选择 1 套后可应用" : !isSetDirty() ? "当前选择未变化" : `已选 ${selectedSets.length} 套，点击应用生效`}</span>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${canApply ? "" : "disabled"} data-save-sets>应用选择</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 3. 选择驱动盘（L 1020px · 1-6 槽位 + 多选套装 + 分页 + 整卡点选）
   * ========================= */
  function renderDiscPickerModal() {
    const slotAll = DISC_INVENTORY.filter(d => d.slot === state.activeDiscSlot);
    const list = filteredSlotDiscs();
    const totalPages = Math.max(1, Math.ceil(list.length / state.discPageSize));
    const hasFilter = state.discSetFilters.length > 0 || Boolean(state.discMainFilter) || Boolean(state.discSearch.trim());
    const availableSets = [...new Map(slotAll.map(d => [d.setId, d.setName])).entries()];
    const availableMains = [...new Set(slotAll.map(d => d.mainStat))];
    const curEquipped = state.equippedBySlot[state.activeDiscSlot] || "";

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--l" style="--modal-w:1020px" role="dialog" aria-modal="true" aria-label="选择 ${state.activeDiscSlot} 号位驱动盘">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">选择 ${state.activeDiscSlot} 号位驱动盘</h2>
              <span class="m-badge m-badge--accent">${list.length} 件可选</span>
            </div>
            <div class="m-header-right">
              <div class="m-seg" style="padding:2px">
                <button type="button" class="m-seg-btn ${state.discSort === "effective" ? "is-active" : ""}" style="height:26px;padding:0 10px;font-size:12px" data-disc-sort="effective">有效词条优先</button>
                <button type="button" class="m-seg-btn ${state.discSort === "set" ? "is-active" : ""}" style="height:26px;padding:0 10px;font-size:12px" data-disc-sort="set">按套装排序</button>
              </div>
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <select class="m-select m-select--sm" style="width:140px" data-disc-main-filter aria-label="筛选主词条">
                <option value="">全部主词条</option>
                ${availableMains.map(m => `<option value="${esc(m)}" ${state.discMainFilter === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
              </select>
              <input class="m-input m-input--sm" style="flex:1 1 200px" type="text" placeholder="搜索套装、主副词条或扫描序号..." value="${esc(state.discSearch)}" data-disc-search>
              ${hasFilter ? `<button type="button" class="m-btn m-btn--sm" data-disc-clear-filters>清空筛选</button>` : ""}
            </div>

            <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
              <span style="font-size:11.5px;color:var(--mut)">套装多选：</span>
              ${availableSets.map(([id, name]) => `
                <button type="button" class="m-filter-pill ${state.discSetFilters.includes(id) ? "is-active" : ""}" data-disc-set-chip="${esc(id)}">${esc(name)}</button>
              `).join("")}
            </div>

            <div class="m-scroll disc-picker-grid" data-scroll-id="disc-grid" data-list-region="discs" style="align-content:start">
              ${renderDiscListHtml()}
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left" style="flex-wrap:wrap">
              <span>点击整卡立即装备</span>
              ${totalPages > 1 ? `
                <div style="display:inline-flex;align-items:center;gap:5px">
                  <button type="button" class="m-btn m-btn--xs" ${state.discPage <= 1 ? "disabled" : ""} data-disc-page="${state.discPage - 1}">上一页</button>
                  <span class="num">${state.discPage} / ${totalPages}</span>
                  <button type="button" class="m-btn m-btn--xs" ${state.discPage >= totalPages ? "disabled" : ""} data-disc-page="${state.discPage + 1}">下一页</button>
                </div>
              ` : ""}
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn m-btn--danger" ${curEquipped ? "" : "disabled"} data-unequip-disc>卸下此槽位</button>
              <button type="button" class="m-btn" data-close-modal>关闭</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 4. S 档轻弹窗（Boss 防御与抗性 / 空队确认 / 耀变参数）
   * ========================= */
  function renderSmallModal() {
    const prof = ROLE_PROFILES[state.role] || ROLE_PROFILES.sharp;
    if (state.activeModal === "enemy-target") {
      const defDisplay = state.bossPreset === "normal" ? 953 : state.bossPreset === "high" ? 1200 : state.bossDef;
      return `
        <div class="m-backdrop" data-backdrop-close>
          <section class="m-dialog m-dialog--s" style="--modal-w:500px" role="dialog" aria-modal="true" aria-label="Boss 防御与抗性">
            <header class="m-header">
              <div class="m-header-left">
                <h2 class="m-title">Boss 防御与抗性</h2>
                <span class="m-badge">即时生效</span>
              </div>
              <div class="m-header-right">
                <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
              </div>
            </header>
            <div class="m-body" style="gap:10px">
              <label class="m-field">
                <span class="m-field-label">防御预设</span>
                <select class="m-select" data-boss-preset>
                  <option value="normal" ${state.bossPreset === "normal" ? "selected" : ""}>953（正常 Boss）</option>
                  <option value="high" ${state.bossPreset === "high" ? "selected" : ""}>1200（高防 Boss）</option>
                  <option value="custom" ${state.bossPreset === "custom" ? "selected" : ""}>自定义</option>
                </select>
              </label>
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
                <label class="m-field">
                  <span class="m-field-label">防御值</span>
                  ${state.bossPreset === "custom"
                    ? `<input class="m-input num" type="number" step="50" value="${state.bossDef}" data-boss-def>`
                    : `<div class="calc-readonly-box num">${defDisplay}</div>`}
                </label>
                <label class="m-field">
                  <span class="m-field-label">初始失衡倍率 (%)</span>
                  <input class="m-input num" type="number" step="5" value="${state.bossStun}" data-boss-stun>
                </label>
              </div>
              <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:end">
                <label class="m-field">
                  <span class="m-field-label">${esc(prof.resLabel)} (%)</span>
                  <input class="m-input num" type="number" min="-100" max="100" step="5" value="${state.bossRes}" data-boss-res>
                </label>
                <div style="display:flex;gap:5px">
                  ${[0, 20, -20].map(v => `<button type="button" class="m-btn m-btn--sm ${state.bossRes === v ? "m-btn--primary" : ""}" data-boss-res-quick="${v}">${v}%</button>`).join("")}
                </div>
              </div>
            </div>
            <footer class="m-footer">
              <div class="m-footer-left"><span>防御 ${defDisplay} · 失衡 ${state.bossStun}% · 抗性 ${state.bossRes}%</span></div>
              <div class="m-footer-actions">
                <button type="button" class="m-btn m-btn--primary" data-close-modal>完成</button>
              </div>
            </footer>
          </section>
        </div>
      `;
    }

    if (state.activeModal === "empty-team") {
      return `
        <div class="m-backdrop" data-backdrop-close>
          <section class="m-dialog m-dialog--s" style="--modal-w:460px" role="dialog" aria-modal="true" aria-label="尚未配置队友">
            <header class="m-header">
              <div class="m-header-left">
                <h2 class="m-title">尚未配置队友</h2>
              </div>
              <div class="m-header-right">
                <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
              </div>
            </header>
            <div class="m-body">
              <p style="margin:0;color:var(--sub);font-size:13px;line-height:1.6">
                当前未选择队友或队友增益，继续优化将按单人面板计算驱动盘方案。本次页面继续后不再重复提示。
              </p>
            </div>
            <footer class="m-footer">
              <div class="m-footer-left">
                <button type="button" class="m-btn" data-close-modal>取消</button>
              </div>
              <div class="m-footer-actions">
                <button type="button" class="m-btn" data-empty-continue>不带队友，继续优化</button>
                <button type="button" class="m-btn m-btn--primary" data-empty-go-team>去配置队友</button>
              </div>
            </footer>
          </section>
        </div>
      `;
    }

    const invalid = state.lumInvalidDemo || !state.lumAtk || !state.lumShare;
    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--s" style="--modal-w:500px" role="dialog" aria-modal="true" aria-label="队伍评分参数">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">队伍评分参数（耀变）</h2>
              <span class="m-badge">即时生效</span>
            </div>
            <div class="m-header-right">
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>
          <div class="m-body">
            ${invalid ? `<div class="m-banner m-banner--red"><span>请填写有效的队友初始攻击力与耀变伤害占比后再开始优化。</span></div>` : ""}
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
              <label class="m-field">
                <span class="m-field-label">队友初始攻击力</span>
                <input class="m-input num" type="number" step="50" value="${state.lumInvalidDemo ? "" : state.lumAtk}" data-lum-atk>
              </label>
              <label class="m-field">
                <span class="m-field-label">耀变在队伍总伤占比 (%)</span>
                <input class="m-input num" type="number" min="1" max="100" step="5" value="${state.lumShare}" data-lum-share>
              </label>
            </div>
          </div>
          <footer class="m-footer">
            <div class="m-footer-left">
              <button type="button" class="m-btn m-btn--xs" data-toggle-lum-err>${state.lumInvalidDemo ? "恢复有效值" : "预览缺必填校验"}</button>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn m-btn--primary" data-close-modal>完成</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  function closeModal(restoreFocus = true) {
    state.activeModal = "";
    render();
    if (restoreFocus && state.lastTriggerSelector) {
      document.querySelector(state.lastTriggerSelector)?.focus?.();
    }
  }

  function patchListRegion(region) {
    const app = document.getElementById("app");
    const host = app.querySelector(`[data-list-region="${region}"]`);
    if (!host) return;
    if (region === "sets") host.innerHTML = renderSetGridHtml();
    else if (region === "discs") host.innerHTML = renderDiscListHtml();
    bindRegionEvents(host);
  }

  function bindRegionEvents(scopeEl) {
    scopeEl.querySelectorAll("[data-toggle-set-id]").forEach(el => {
      const evt = el.tagName === "INPUT" ? "change" : "click";
      el.addEventListener(evt, () => {
        const id = el.getAttribute("data-toggle-set-id");
        const set = new Set(currentDraftSetIds());
        set.has(id) ? set.delete(id) : set.add(id);
        setCurrentDraftSetIds([...set]);
        render();
      });
    });
    scopeEl.querySelectorAll("[data-pick-disc]").forEach(btn => btn.addEventListener("click", () => {
      state.equippedBySlot[state.activeDiscSlot] = btn.getAttribute("data-pick-disc");
      closeModal(true);
    }));
    scopeEl.querySelectorAll("[data-disc-clear-filters]").forEach(btn => btn.addEventListener("click", () => {
      state.discSetFilters = [];
      state.discMainFilter = "";
      state.discSearch = "";
      state.discPage = 1;
      render();
    }));
  }

  function render() {
    const app = document.getElementById("app");
    const scrollMap = captureScrollPositions(app);
    setAppearance(state.appearance);

    const prof = ROLE_PROFILES[state.role] || ROLE_PROFILES.sharp;
    const fourNames = state.committedFourSets.map(id => SETS.find(s => s.id === id)?.name).filter(Boolean).join(" / ");
    const twoNames = state.committedTwoSets.map(id => SETS.find(s => s.id === id)?.name).filter(Boolean).join(" / ");
    const defDisplay = state.bossPreset === "normal" ? 953 : state.bossPreset === "high" ? 1200 : state.bossDef;

    const backdropDiscs = [1, 6, 2, 5, 3, 4].map(slot => {
      const id = state.equippedBySlot[slot];
      const disc = DISC_INVENTORY.find(d => d.id === id);
      if (!disc) return { slot, set: "空槽位", main: "点击选盘", eff: "-" };
      return { slot, set: disc.setName, main: `${disc.mainStat} ${disc.mainVal}`, eff: `有效 ${disc.eff}` };
    });

    let modalHtml = "";
    if (state.activeModal === "optimizer-config") modalHtml = renderOptimizerConfigModal();
    else if (state.activeModal === "set-choice") modalHtml = renderSetChoiceModal();
    else if (state.activeModal === "disc-picker") modalHtml = renderDiscPickerModal();
    else if (["enemy-target", "empty-team", "luminescence"].includes(state.activeModal)) modalHtml = renderSmallModal();

    app.innerHTML = `
      <div class="wb-stage">
        ${renderWorkbenchBackdrop({
          appearance: state.appearance,
          activeAgent: {
            name: prof.name,
            meta: prof.meta,
            img: prof.img,
            level: 60, cinema: state.role === "sharp" ? 2 : 1,
            potential: state.role === "normal" ? 6 : null,
            core: "F", wEngineName: prof.wEngineName, wEngineLevel: 60,
            refine: 1, skills: [12, 11, 12, 12, 12], enabledBuffCount: 4,
          },
          teamSlots: state.isEmptyTeamScenario
            ? [null, null]
            : [
                { name: "琉音", img: "media/liuyin.png", cinema: 0 },
                { name: "千夏", img: "media/qianxia.png", cinema: 2 },
              ],
          sharedCount: state.isEmptyTeamScenario ? 0 : 2,
          envSummary: { active: true, badge: "已启用 2 类", text: "场地：炽焰回响 · Boss：提丰" },
          fourPieceSummary: fourNames || "未选择",
          twoPieceSummary: twoNames || "自动匹配任意 2 件套",
          bossSummary: `Boss · 防御 ${defDisplay} · 失衡 ${state.bossStun}% · 抗性 ${state.bossRes}%`,
          optimizerStatusText: state.optimizerStatusText,
          discs: backdropDiscs,
          activeModal: state.activeModal,
          supportedModals: ["optimizer-config", "set-choice", "disc-picker", "enemy-target", "empty-team", "luminescence"],
          modalButtons: [
            { id: "optimizer-config", label: "计算配置" },
            { id: "set-choice", label: "限定套装" },
            { id: "disc-picker", label: "选择驱动盘" },
            { id: "enemy-target", label: "Boss 设置" },
            { id: "empty-team", label: "空队确认" },
            { id: "luminescence", label: "耀变参数" },
          ],
        })}
        ${modalHtml}
      </div>
    `;
    restoreScrollPositions(app, scrollMap);
    bindEvents();
  }

  function bindSearch(el, onVal) {
    if (!el) return;
    el.addEventListener("compositionstart", () => { state.isComposing = true; });
    el.addEventListener("compositionend", e => { state.isComposing = false; onVal(e.target.value); });
    el.addEventListener("input", e => { if (!e.isComposing && !state.isComposing) onVal(e.target.value); });
  }

  function bindEvents() {
    const app = document.getElementById("app");
    app.querySelector("[data-toggle-theme]")?.addEventListener("click", () => {
      state.appearance = state.appearance === "dark" ? "light" : "dark"; render();
    });
    app.querySelector("[data-reset-demo]")?.addEventListener("click", () => {
      state = buildInitial(); render();
    });

    app.querySelectorAll("[data-open-modal]").forEach(btn => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-open-modal");
      state.lastTriggerSelector = `[data-open-modal="${id}"]`;
      if (id === "set-choice-four") {
        state.setMode = "four";
        state.fourDraftIds = [...state.committedFourSets];
        state.activeModal = "set-choice";
      } else if (id === "set-choice-two") {
        state.setMode = "two";
        state.twoDraftIds = [...state.committedTwoSets];
        state.activeModal = "set-choice";
      } else if (id === "empty-team") {
        state.isEmptyTeamScenario = true;
        state.singleAgentConfirmed = false;
        state.activeModal = "empty-team";
      } else if (["optimizer-config", "set-choice", "disc-picker", "enemy-target", "luminescence"].includes(id)) {
        if (id === "optimizer-config") state.optDraft = clone(state.committedOptByRole[state.role]);
        if (id === "set-choice") {
          state.fourDraftIds = [...state.committedFourSets];
          state.twoDraftIds = [...state.committedTwoSets];
        }
        state.activeModal = id;
      }
      render();
    }));

    app.querySelector("[data-start-optimize]")?.addEventListener("click", () => {
      state.lastTriggerSelector = "[data-start-optimize]";
      if (state.isEmptyTeamScenario && !state.singleAgentConfirmed) {
        state.activeModal = "empty-team";
      } else {
        state.optimizerStatusText = state.isEmptyTeamScenario
          ? "已按单人面板完成优化（本次不再重复提醒），找到 10 套方案。"
          : "优化完成，找到 10 套最优方案。";
      }
      render();
    });

    app.querySelectorAll("[data-open-disc-slot]").forEach(btn => btn.addEventListener("click", () => {
      const slot = Number(btn.getAttribute("data-open-disc-slot"));
      state.lastTriggerSelector = `[data-open-disc-slot="${slot}"]`;
      state.activeDiscSlot = slot;
      state.discSetFilters = [];
      state.discMainFilter = "";
      state.discSearch = "";
      state.discPage = 1;
      state.activeModal = "disc-picker";
      render();
    }));

    // 全量绑定所有关闭/取消/完成按钮
    app.querySelectorAll("[data-close-modal]").forEach(btn => btn.addEventListener("click", () => closeModal(true)));
    app.querySelector("[data-backdrop-close]")?.addEventListener("click", e => {
      if (e.target === e.currentTarget) closeModal(true);
    });

    // 空队确认独立动作
    app.querySelector("[data-empty-continue]")?.addEventListener("click", () => {
      state.singleAgentConfirmed = true;
      state.optimizerStatusText = "已确认单人优化（本页后续不再提醒）：正在按单人面板计算最优 6 盘方案。";
      closeModal(true);
    });
    app.querySelector("[data-empty-go-team]")?.addEventListener("click", () => {
      location.href = `modals-core.html?defaultMode=${encodeURIComponent(state.appearance)}&modal=team&scenario=empty-team&teamTarget=slot1`;
    });

    // 计算配置
    app.querySelectorAll("[data-opt-role]").forEach(btn => btn.addEventListener("click", () => {
      state.role = btn.getAttribute("data-opt-role");
      state.optDraft = clone(state.committedOptByRole[state.role]);
      render();
    }));
    app.querySelector("[data-opt-algo]")?.addEventListener("change", e => { state.optDraft.algorithm = e.target.value; render(); });
    app.querySelectorAll("[data-opt-4pc-mode]").forEach(btn => btn.addEventListener("click", () => { state.optDraft.fourPieceMode = btn.getAttribute("data-opt-4pc-mode"); render(); }));
    app.querySelectorAll("[data-opt-fp-toggle]").forEach(inp => inp.addEventListener("change", e => {
      state.optDraft.fourPieceBuffs[Number(inp.getAttribute("data-opt-fp-toggle"))].enabled = e.target.checked; render();
    }));
    app.querySelectorAll("[data-opt-fp-cov]").forEach(inp => inp.addEventListener("change", e => {
      state.optDraft.fourPieceBuffs[Number(inp.getAttribute("data-opt-fp-cov"))].cov = Math.max(0, Math.min(1, Number(e.target.value) || 0)); render();
    }));
    app.querySelectorAll("[data-opt-fp-stacks]").forEach(inp => inp.addEventListener("change", e => {
      state.optDraft.fourPieceBuffs[Number(inp.getAttribute("data-opt-fp-stacks"))].stacks = Math.max(0, Number(e.target.value) || 0); render();
    }));
    app.querySelectorAll("[data-main-slot]").forEach(inp => inp.addEventListener("change", () => {
      const slot = inp.getAttribute("data-main-slot");
      const stat = inp.getAttribute("data-main-stat");
      const set = new Set(state.optDraft.mainStats[slot]);
      set.has(stat) ? set.delete(stat) : set.add(stat);
      state.optDraft.mainStats[slot] = [...set];
      render();
    }));
    app.querySelectorAll("[data-clear-slot-main]").forEach(btn => btn.addEventListener("click", () => {
      state.optDraft.mainStats[btn.getAttribute("data-clear-slot-main")] = []; render();
    }));
    app.querySelectorAll("[data-opt-min]").forEach(inp => inp.addEventListener("change", e => {
      const k = inp.getAttribute("data-opt-min");
      state.optDraft.minimums[k] = e.target.value === "" ? null : Number(e.target.value);
      render();
    }));
    app.querySelector("[data-save-opt]")?.addEventListener("click", () => {
      state.committedOptByRole[state.role] = clone(state.optDraft);
      closeModal(true);
    });

    // 限定套装（保留两套独立草稿）
    app.querySelectorAll("[data-switch-set-mode]").forEach(btn => btn.addEventListener("click", () => {
      state.setMode = btn.getAttribute("data-switch-set-mode");
      state.setQuery = "";
      render();
    }));
    bindSearch(app.querySelector("[data-set-query]"), val => {
      state.setQuery = val;
      patchListRegion("sets");
    });
    app.querySelector("[data-set-clear]")?.addEventListener("click", () => { setCurrentDraftSetIds([]); render(); });
    app.querySelector("[data-save-sets]")?.addEventListener("click", () => {
      if (state.setMode === "four") state.committedFourSets = [...state.fourDraftIds];
      else state.committedTwoSets = [...state.twoDraftIds];
      closeModal(true);
    });

    // 选择驱动盘
    app.querySelectorAll("[data-disc-sort]").forEach(btn => btn.addEventListener("click", () => { state.discSort = btn.getAttribute("data-disc-sort"); state.discPage = 1; render(); }));
    app.querySelector("[data-disc-main-filter]")?.addEventListener("change", e => { state.discMainFilter = e.target.value; state.discPage = 1; render(); });
    app.querySelectorAll("[data-disc-set-chip]").forEach(btn => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-disc-set-chip");
      const set = new Set(state.discSetFilters);
      set.has(id) ? set.delete(id) : set.add(id);
      state.discSetFilters = [...set];
      state.discPage = 1;
      render();
    }));
    bindSearch(app.querySelector("[data-disc-search]"), val => {
      state.discSearch = val;
      state.discPage = 1;
      patchListRegion("discs");
    });
    app.querySelectorAll("[data-disc-page]").forEach(btn => btn.addEventListener("click", () => {
      state.discPage = Number(btn.getAttribute("data-disc-page")); render();
    }));
    app.querySelector("[data-unequip-disc]")?.addEventListener("click", () => {
      state.equippedBySlot[state.activeDiscSlot] = "";
      closeModal(true);
    });

    // Boss & 耀变
    app.querySelector("[data-boss-preset]")?.addEventListener("change", e => { state.bossPreset = e.target.value; render(); });
    app.querySelector("[data-boss-def]")?.addEventListener("change", e => { state.bossDef = Number(e.target.value) || 0; render(); });
    app.querySelector("[data-boss-stun]")?.addEventListener("change", e => { state.bossStun = Number(e.target.value) || 0; render(); });
    app.querySelector("[data-boss-res]")?.addEventListener("change", e => { state.bossRes = Number(e.target.value) || 0; render(); });
    app.querySelectorAll("[data-boss-res-quick]").forEach(btn => btn.addEventListener("click", () => { state.bossRes = Number(btn.getAttribute("data-boss-res-quick")); render(); }));
    app.querySelector("[data-lum-atk]")?.addEventListener("change", e => { state.lumAtk = Number(e.target.value) || 0; state.lumInvalidDemo = false; render(); });
    app.querySelector("[data-lum-share]")?.addEventListener("change", e => { state.lumShare = Number(e.target.value) || 0; render(); });
    app.querySelector("[data-toggle-lum-err]")?.addEventListener("click", () => { state.lumInvalidDemo = !state.lumInvalidDemo; render(); });

    bindRegionEvents(app);
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && state.activeModal) {
      e.preventDefault();
      closeModal(true);
    }
  });

  render();
})();
