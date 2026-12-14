/* v3.1 专业分析弹窗画板：配置技能循环与目标 / 驱动盘词条分析
 * 第二轮精修：
 * - 全量绑定所有 [data-close-modal] + Esc 关闭 + 焦点返回；跨页入口显式禁用
 * - 默认循环（不可变只读）与自定义循环独立保存事件数组，来回切换互不污染且保留自定义草稿
 * - 异常事件渲染真实异常表单（结算类型/异常类型/异常变体/触发次数/失衡），绝不混显锐暴/普攻/烬痕
 * - 390 移动端自定义模式提供可见可点的新增事件栏（.m-mobile-calc-actions）
 * - 去除重复「默认循环 · 只读」徽标；挽昼使用 sunbringer.webp
 * - 词条收益曲线与表格共用同一组 1..10 条真实采样数组（第 1 条从 2.48% 起而非 0%，10 节点精准对齐）
 * - 词条差异页补齐完整副词条对照表（当前条数 / 当前最后一条 / 新增一条）与已有副词条替换参考表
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

  const DEFAULT_EVENTS = Object.freeze([
    { id: "d1", title: "普通攻击 · 执旋斩", kind: "锐化", mult: "1961.8%", count: 2, stunned: true, cat: "普通攻击", move: "执旋斩（满烬痕）", row: "总倍率", critMode: "期望" },
    { id: "d2", title: "强化特殊技 · 炽焰重劈", kind: "锐化", mult: "1482.4%", count: 2, stunned: true, cat: "特殊技", move: "炽焰重劈", row: "伤害倍率", critMode: "期望" },
    { id: "d3", title: "连携技 · 熔锋贯袭", kind: "锐化", mult: "1124.0%", count: 1, stunned: true, cat: "连携与终结", move: "熔锋贯袭", row: "伤害倍率", critMode: "期望" },
    { id: "d4", title: "终结技 · 烬海裁决", kind: "锐化", mult: "3640.5%", count: 1, stunned: true, cat: "连携与终结", move: "烬海裁决", row: "总倍率", critMode: "期望" },
    { id: "d5", title: "普通攻击 · 站场衔接", kind: "锐化", mult: "842.6%", count: 3, stunned: false, cat: "普通攻击", move: "三段连斩", row: "总倍率", critMode: "期望" },
  ]);

  // 与 SVG 曲线、表格 100% 共享的 1..10 词条收益数据（基准总伤 9,369,557）
  const BASE_DMG = 9369557;
  const GAIN_SERIES_DATA = [
    {
      stat: "critDmg", name: "暴击伤害", color: "var(--accent)",
      // 1..10 条累计提升 (%)
      cumPct: [2.48, 4.91, 7.28, 9.60, 11.86, 14.07, 16.22, 18.32, 20.36, 22.14],
    },
    {
      stat: "defPct", name: "防御力%", color: "var(--hot)",
      cumPct: [2.12, 4.20, 6.23, 8.21, 10.15, 12.05, 13.91, 15.73, 17.52, 19.46],
    },
    {
      stat: "critRate", name: "暴击率", color: "var(--green)",
      // 已近满暴，仅第 1 条收益 +0.62%，第 2..10 条溢出边际 0%
      cumPct: [0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 0.62],
    },
    {
      stat: "pen", name: "穿透值", color: "var(--amber)",
      cumPct: [0.49, 0.98, 1.46, 1.94, 2.42, 2.89, 3.36, 3.83, 4.29, 4.75],
    },
  ];

  function marginalOf(cumArr) {
    return cumArr.map((v, i) => Number((i === 0 ? v : v - cumArr[i - 1]).toFixed(2)));
  }

  const clone = v => JSON.parse(JSON.stringify(v));

  function buildInitial() {
    const mode = String(getProp("calcMode", "adminDefault"));
    const initialCustom = clone(DEFAULT_EVENTS).map((e, i) => ({ ...e, id: `c${i + 1}` }));
    return {
      appearance: String(getProp("defaultMode", "light")),
      activeModal: String(getProp("modal", "calculation-config")),
      // 默认循环事件不可变，自定义循环独立草稿与独立提交态
      calcMode: mode,
      customEvents: clone(initialCustom),
      selectedDefaultId: "d1",
      selectedCustomId: "c1",
      committedMode: mode,
      committedCustomEvents: clone(initialCustom),
      // 词条分析
      analysisTab: String(getProp("analysisTab", "diff")),
      gainMode: "cumulative",
      diffBarMode: "add",
      lastTriggerSelector: "",
    };
  }

  let state = buildInitial();

  function activeEventList() {
    return state.calcMode === "adminDefault" ? DEFAULT_EVENTS : state.customEvents;
  }

  function activeEventId() {
    return state.calcMode === "adminDefault" ? state.selectedDefaultId : state.selectedCustomId;
  }

  function setActiveEventId(id) {
    if (state.calcMode === "adminDefault") state.selectedDefaultId = id;
    else state.selectedCustomId = id;
  }

  function isCalcDirty() {
    return state.calcMode !== state.committedMode
      || (state.calcMode !== "adminDefault" && JSON.stringify(state.customEvents) !== JSON.stringify(state.committedCustomEvents));
  }

  /* =========================
   * 1. 配置技能循环与目标（L 1080px 主从双栏 · 草稿提交）
   * ========================= */
  function renderCalcConfigModal() {
    const isReadonly = state.calcMode === "adminDefault";
    const list = activeEventList();
    const curId = activeEventId();
    const active = list.find(e => e.id === curId) || list[0];
    const isAnomaly = active?.kind === "异常";

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--l m-dialog--fixed-h" style="--modal-w:1080px" role="dialog" aria-modal="true" aria-label="配置技能循环与目标">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">配置技能循环与目标</h2>
              <span class="m-badge ${isReadonly ? "m-badge--accent" : "m-badge--green"}">${isReadonly ? "默认循环 · 只读" : "自定义可编辑"}</span>
            </div>
            <div class="m-header-right">
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            <div class="m-split">
              <aside class="m-split-rail">
                <label class="m-field">
                  <span class="m-field-label">计算方式</span>
                  <select class="m-select m-select--sm" data-calc-mode>
                    <option value="adminDefault" ${state.calcMode === "adminDefault" ? "selected" : ""}>默认循环（0 影失衡内双投）</option>
                    <option value="custom" ${state.calcMode === "custom" ? "selected" : ""}>自定义循环</option>
                    <option value="sharp" ${state.calcMode === "sharp" ? "selected" : ""}>最大化单个锐化伤害</option>
                  </select>
                </label>

                <div class="m-rail-divider">
                  <span>目标事件</span>
                  <span>${list.length} 项</span>
                </div>

                <div class="m-rail-list m-rail-list--scroll-x" data-scroll-id="calc-rail" style="flex:1;min-height:0">
                  ${list.map((ev, idx) => `
                    <div class="m-nav-item ${ev.id === active?.id ? "is-active" : ""}" style="padding:7px 9px;gap:8px;cursor:pointer" data-select-event="${esc(ev.id)}">
                      <span class="m-disc-slot" style="width:22px;height:22px;font-size:11px">#${idx + 1}</span>
                      <span class="m-nav-copy">
                        <span class="m-nav-title">${esc(ev.title)}</span>
                        <span class="m-nav-sub">${esc(ev.mult)} · ×${ev.count} · ${ev.stunned ? "失衡" : "非失衡"}</span>
                      </span>
                      ${!isReadonly ? `
                        <span style="display:flex;gap:3px;flex:0 0 auto">
                          <button type="button" class="m-btn m-btn--xs m-btn--ghost" style="padding:0 5px" data-dup-event="${esc(ev.id)}" title="复制">＋</button>
                          <button type="button" class="m-btn m-btn--xs m-btn--ghost" style="padding:0 5px;color:var(--red)" data-del-event="${esc(ev.id)}" title="删除">×</button>
                        </span>
                      ` : ""}
                    </div>
                  `).join("")}
                </div>

                ${!isReadonly ? `
                  <div class="m-rail-footer">
                    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
                      <button type="button" class="m-btn m-btn--xs" data-add-event="sharp">+ 锐化技能</button>
                      <button type="button" class="m-btn m-btn--xs" data-add-event="anomaly">+ 异常事件</button>
                    </div>
                  </div>
                ` : `
                  <div class="m-rail-footer">
                    <span style="font-size:11px;color:var(--mut);line-height:1.4">当前使用推荐默认循环；切换为「自定义循环」即可增删和修改事件。</span>
                  </div>
                `}
              </aside>

              <div class="m-split-main" data-scroll-id="calc-main">
                ${!isReadonly ? `
                  <div class="m-mobile-calc-actions">
                    <span style="font-size:11.5px;color:var(--mut)">添加自定义事件</span>
                    <div style="display:flex;gap:6px">
                      <button type="button" class="m-btn m-btn--xs" data-add-event="sharp">+ 锐化技能</button>
                      <button type="button" class="m-btn m-btn--xs" data-add-event="anomaly">+ 异常事件</button>
                    </div>
                  </div>
                ` : ""}

                ${active ? `
                  <div class="m-section-head" style="margin:0;padding-bottom:8px;border-bottom:1px solid var(--edge)">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                      <strong style="font-size:14.5px">${esc(active.title)}</strong>
                      <span class="m-badge">${esc(active.kind)}伤害</span>
                    </div>
                    <strong class="num" style="font-size:16px;color:var(--accent)">倍率 ${esc(active.mult)}</strong>
                  </div>

                  <div class="m-scroll" data-scroll-id="calc-editor" style="display:grid;gap:12px;align-content:start">
                    ${isAnomaly ? `
                      <!-- 真实异常结算表单（无锐暴/普攻/烬痕串项） -->
                      <div class="ops-card-block" style="background:var(--paper)">
                        <h3 class="m-section-title">异常结算方式</h3>
                        <div class="m-seg" style="width:fit-content">
                          ${["属性异常", "乱流", "紊乱结算", "异放"].map(st => `
                            <button type="button" class="m-seg-btn ${(active.settlementType || "属性异常") === st ? "is-active" : ""}" style="height:26px" data-ev-settlement="${esc(st)}">${esc(st)}</button>
                          `).join("")}
                        </div>
                        <div class="calc-param-grid">
                          <label class="m-field">
                            <span class="m-field-label">异常类型</span>
                            <select class="m-select m-select--sm" data-ev-anom-effect>
                              ${["灼烧", "感电", "碎冰", "强击", "侵蚀"].map(ef => `<option value="${esc(ef)}" ${(active.anomalyEffect || "灼烧") === ef ? "selected" : ""}>${esc(ef)}</option>`).join("")}
                            </select>
                          </label>
                          <label class="m-field">
                            <span class="m-field-label">异常变体</span>
                            <select class="m-select m-select--sm" data-ev-anom-variant>
                              ${["普通异常", "极性强击"].map(v => `<option value="${esc(v)}" ${(active.anomalyVariant || "普通异常") === v ? "selected" : ""}>${esc(v)}</option>`).join("")}
                            </select>
                          </label>
                          <label class="m-field">
                            <span class="m-field-label">触发次数</span>
                            <input class="m-input m-input--sm num" type="number" min="1" max="20" value="${active.count}" data-ev-count>
                          </label>
                          <div class="m-field">
                            <span class="m-field-label">是否处于失衡</span>
                            <div class="m-seg" style="width:fit-content">
                              <button type="button" class="m-seg-btn ${active.stunned ? "is-active" : ""}" style="height:26px" data-ev-stun="1">是</button>
                              <button type="button" class="m-seg-btn ${!active.stunned ? "is-active" : ""}" style="height:26px" data-ev-stun="0">否</button>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div class="m-banner" style="background:var(--paper)">
                        <span>属性异常结算使用局内攻击力、异常精通区、等级区与异常增伤区计算，不参与暴击/锐暴乘区（除非存在异常暴击增益）。</span>
                      </div>
                    ` : `
                      <!-- 锐化 / 直伤技能表单 -->
                      <div class="ops-card-block" style="background:var(--paper)">
                        <h3 class="m-section-title">基础触发参数</h3>
                        <div class="calc-param-grid">
                          <label class="m-field">
                            <span class="m-field-label">事件次数</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box num">×${active.count}</div>`
                              : `<input class="m-input m-input--sm num" type="number" min="1" max="20" value="${active.count}" data-ev-count>`}
                          </label>
                          <div class="m-field">
                            <span class="m-field-label">是否处于失衡</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box">${active.stunned ? "是（失衡期）" : "否（非失衡）"}</div>`
                              : `<div class="m-seg" style="width:fit-content">
                                  <button type="button" class="m-seg-btn ${active.stunned ? "is-active" : ""}" style="height:26px" data-ev-stun="1">是</button>
                                  <button type="button" class="m-seg-btn ${!active.stunned ? "is-active" : ""}" style="height:26px" data-ev-stun="0">否</button>
                                </div>`}
                          </div>
                          <label class="m-field">
                            <span class="m-field-label">暴击/锐暴模式</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box">${esc(active.critMode)}</div>`
                              : `<select class="m-select m-select--sm" data-ev-crit>
                                  ${["期望", "不触发锐暴", "一次锐暴", "二次锐暴"].map(m => `<option value="${esc(m)}" ${active.critMode === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
                                </select>`}
                          </label>
                        </div>
                      </div>

                      <div class="ops-card-block" style="background:var(--paper)">
                        <h3 class="m-section-title">技能倍率定位</h3>
                        <div class="calc-param-grid">
                          <label class="m-field">
                            <span class="m-field-label">技能大类</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box">${esc(active.cat)}</div>`
                              : `<select class="m-select m-select--sm" data-ev-cat>
                                  ${["普通攻击", "特殊技", "连携与终结", "支援技"].map(c => `<option value="${esc(c)}" ${active.cat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
                                </select>`}
                          </label>
                          <label class="m-field">
                            <span class="m-field-label">具体招式</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box">${esc(active.move)}</div>`
                              : `<input class="m-input m-input--sm" type="text" value="${esc(active.move)}" data-ev-move>`}
                          </label>
                          <label class="m-field">
                            <span class="m-field-label">倍率行</span>
                            ${isReadonly
                              ? `<div class="calc-readonly-box">${esc(active.row)}</div>`
                              : `<select class="m-select m-select--sm" data-ev-row>
                                  ${["总倍率", "伤害倍率", "强化段倍率"].map(r => `<option value="${esc(r)}" ${active.row === r ? "selected" : ""}>${esc(r)}</option>`).join("")}
                                </select>`}
                          </label>
                        </div>
                      </div>

                      <div class="m-banner" style="background:var(--paper)">
                        <span>该锐化事件命中按核心被动积攒烬痕，并在循环节点额外生成 <strong>2 段烬灭结算</strong>。</span>
                      </div>
                    `}
                  </div>
                ` : `<div style="padding:32px;text-align:center;color:var(--mut)">暂无目标事件，请添加事件。</div>`}
              </div>
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              <span>${isReadonly ? "默认循环 · 5 项配置（另有 2 段烬灭）" : `自定义循环 · 共 ${list.length} 项事件`}</span>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn" data-close-modal>取消</button>
              <button type="button" class="m-btn m-btn--primary" ${isCalcDirty() ? "" : "disabled"} data-save-calc>保存配置</button>
            </div>
          </footer>
        </section>
      </div>
    `;
  }

  /* =========================
   * 2. 驱动盘词条分析（L 1020px · 只读关闭）
   * ========================= */
  function renderAnalysisModal() {
    let tabHtml = "";

    if (state.analysisTab === "substats") {
      const rows = [
        { stat: "暴击率", rolls: 14, pct: "34.1%", val: "33.6%" },
        { stat: "暴击伤害", rolls: 11, pct: "26.8%", val: "52.8%" },
        { stat: "防御力%", rolls: 8, pct: "19.5%", val: "38.4%" },
        { stat: "穿透值", rolls: 5, pct: "12.2%", val: "45" },
        { stat: "防御力", rolls: 3, pct: "7.3%", val: "45" },
      ];
      tabHtml = `
        <div class="ops-card-block">
          <div class="m-section-head" style="margin:0">
            <h3 class="m-section-title">有效副词条分布</h3>
            <strong class="num" style="font-size:14.5px;color:var(--accent)">总计 41 条（不含穿透值 36 条）</strong>
          </div>
          <div style="display:flex;height:14px;border-radius:999px;overflow:hidden;gap:2px">
            <span style="width:34%;background:var(--accent)" title="暴击率 14"></span>
            <span style="width:27%;background:var(--hot)" title="暴击伤害 11"></span>
            <span style="width:20%;background:var(--green)" title="防御力% 8"></span>
            <span style="width:12%;background:var(--amber)" title="穿透值 5"></span>
            <span style="width:7%;background:var(--faint)" title="防御力 3"></span>
          </div>
          <div class="analysis-table-wrap">
            <table class="analysis-table">
              <thead><tr><th>副词条</th><th class="num">有效条数</th><th class="num">占比</th><th class="num">累计面板加成</th></tr></thead>
              <tbody>
                ${rows.map(r => `<tr><td><strong>${esc(r.stat)}</strong></td><td class="num">${r.rolls}</td><td class="num">${r.pct}</td><td class="num">${r.val}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (state.analysisTab === "gains") {
      const isMarg = state.gainMode === "marginal";
      const maxY = isMarg ? 3.0 : 25.0;
      const plotL = 46;
      const plotR = 492;
      const plotT = 22;
      const plotB = 136;
      const xFor = i => plotL + (i / 9) * (plotR - plotL);
      const yFor = val => plotB - (val / maxY) * (plotB - plotT);

      const computedSeries = GAIN_SERIES_DATA.map(s => {
        const vals = isMarg ? marginalOf(s.cumPct) : s.cumPct;
        const pts = vals.map((v, idx) => `${xFor(idx).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");
        const onePct = vals[0];
        const tenPct = vals[9];
        const oneAbs = Math.round((s.cumPct[0] / 100) * BASE_DMG);
        return {
          ...s,
          pts,
          oneText: `${onePct.toFixed(2)}%`,
          tenText: `${tenPct.toFixed(2)}%`,
          absText: `+${oneAbs.toLocaleString("en-US")}`,
        };
      });

      const yTicks = isMarg ? [3.0, 2.0, 1.0, 0] : [25, 16, 8, 0];

      tabHtml = `
        <div class="chart-card">
          <div class="m-section-head" style="margin:0">
            <h3 class="m-section-title">副词条收益趋势（1 ~ 10 词条 · 10 点精准采样）</h3>
            <div class="m-seg" style="padding:2px">
              <button type="button" class="m-seg-btn ${!isMarg ? "is-active" : ""}" style="height:24px;padding:0 9px;font-size:11.5px" data-gain-mode="cumulative">累计提升</button>
              <button type="button" class="m-seg-btn ${isMarg ? "is-active" : ""}" style="height:24px;padding:0 9px;font-size:11.5px" data-gain-mode="marginal">单条边际</button>
            </div>
          </div>
          <svg viewBox="0 0 512 164" style="width:100%;height:185px;display:block;border-radius:8px;background:var(--paper);border:1px solid var(--edge)">
            ${yTicks.map(t => {
              const y = yFor(t).toFixed(1);
              return `
                <line x1="${plotL}" y1="${y}" x2="${plotR}" y2="${y}" stroke="var(--edge)" stroke-width="1" stroke-dasharray="3 3"/>
                <text x="${plotL - 6}" y="${Number(y) + 3.5}" text-anchor="end" fill="var(--faint)" font-size="10.5" font-family="var(--fig)">${t}%</text>
              `;
            }).join("")}
            ${[0, 3, 6, 9].map(idx => `
              <text x="${xFor(idx).toFixed(1)}" y="153" text-anchor="${idx === 0 ? "start" : idx === 9 ? "end" : "middle"}" fill="var(--faint)" font-size="10.5" font-family="var(--fig)">${idx + 1} 条</text>
            `).join("")}
            ${computedSeries.map(s => `
              <polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${s.pts}"/>
              <circle cx="${xFor(0).toFixed(1)}" cy="${yFor((isMarg ? marginalOf(s.cumPct) : s.cumPct)[0]).toFixed(1)}" r="3.2" fill="${s.color}"/>
            `).join("")}
          </svg>
          <div class="chart-legend">
            ${computedSeries.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}
          </div>
        </div>
        <div class="analysis-table-wrap">
          <table class="analysis-table">
            <thead>
              <tr>
                <th>副词条</th>
                <th class="num">${isMarg ? "第 1 条边际收益" : "1 词条提升"}</th>
                <th class="num">${isMarg ? "第 10 条边际收益" : "10 词条提升"}</th>
                <th class="num">1 词条伤害差值</th>
              </tr>
            </thead>
            <tbody>
              ${computedSeries.map(s => `<tr><td><strong>${esc(s.name)}</strong></td><td class="num">${s.oneText}</td><td class="num">${s.tenText}</td><td class="num diff-pos">${s.absText}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      const isLast = state.diffBarMode === "last";
      const diffRows = [
        { name: "暴击伤害", rolls: "11 条", lastPct: "+2.54%", lastAbs: "+237,987", addPct: "+2.48%", addAbs: "+232,365", wAdd: "100%", wLast: "100%", best: true },
        { name: "防御力%", rolls: "8 条", lastPct: "+2.17%", lastAbs: "+203,319", addPct: "+2.12%", addAbs: "+198,634", wAdd: "85%", wLast: "85%", best: false },
        { name: "防御力", rolls: "3 条", lastPct: "+0.74%", lastAbs: "+69,335", addPct: "+0.72%", addAbs: "+67,461", wAdd: "29%", wLast: "29%", best: false },
        { name: "暴击率", rolls: "14 条", lastPct: "+0.65%", lastAbs: "+60,902", addPct: "+0.62%", addAbs: "+58,091", wAdd: "25%", wLast: "26%", best: false },
        { name: "穿透值", rolls: "5 条", lastPct: "+0.50%", lastAbs: "+46,848", addPct: "+0.49%", addAbs: "+45,910", wAdd: "20%", wLast: "20%", best: false },
      ];
      const replacements = [
        { from: "穿透值（1 条）", to: "暴击伤害", pct: "+1.98%", abs: "+185,517" },
        { from: "暴击率（溢出 1 条）", to: "暴击伤害", pct: "+1.83%", abs: "+171,463" },
        { from: "防御力（1 条）", to: "暴击伤害", pct: "+1.74%", abs: "+163,030" },
      ];
      const mainDiffs = [
        { slot: 4, cur: "暴击率 24%", rows: [{ to: "暴击伤害 48%", pct: "+3.42%", abs: "+320,438", pos: true }, { to: "防御力 30%", pct: "-1.15%", abs: "-107,750", pos: false }] },
        { slot: 5, cur: "防御力 48%", rows: [{ to: "火属性伤害 30%", pct: "+1.86%", abs: "+174,273", pos: true }, { to: "穿透率 24%", pct: "-2.34%", abs: "-219,248", pos: false }] },
        { slot: 6, cur: "防御力 48%", rows: [{ to: "攻击力 30%", pct: "-12.6%", abs: "-1,180,564", pos: false }] },
      ];
      tabHtml = `
        <div class="ops-card-block">
          <div class="m-section-head" style="margin:0">
            <h3 class="m-section-title">副词条差异计算</h3>
            <div class="m-seg" style="padding:2px">
              <button type="button" class="m-seg-btn ${!isLast ? "is-active" : ""}" style="height:24px;padding:0 9px;font-size:11.5px" data-diff-mode="add">新增一条</button>
              <button type="button" class="m-seg-btn ${isLast ? "is-active" : ""}" style="height:24px;padding:0 9px;font-size:11.5px" data-diff-mode="last">当前最后一条</button>
            </div>
          </div>
          <div class="gain-bar-list">
            ${diffRows.map(b => `
              <div class="gain-bar-item">
                <span style="font-weight:650">${esc(b.name)}</span>
                <span class="gain-track"><span class="gain-fill ${b.best ? "gain-fill--best" : ""}" style="width:${isLast ? b.wLast : b.wAdd}"></span></span>
                <span class="num" style="text-align:right;font-weight:750;color:${b.best ? "var(--hot)" : "var(--ink)"}">${isLast ? b.lastPct : b.addPct}</span>
              </div>
            `).join("")}
          </div>
          <div class="analysis-table-wrap">
            <table class="analysis-table">
              <thead>
                <tr><th>候选副词条</th><th class="num">当前词条数</th><th class="num">当前最后一条</th><th class="num">新增一条</th></tr>
              </thead>
              <tbody>
                ${diffRows.map(r => `
                  <tr>
                    <td><strong>${esc(r.name)}</strong></td>
                    <td class="num">${esc(r.rolls)}</td>
                    <td class="num"><span class="diff-pair"><span class="diff-pos">${r.lastPct}</span><small>${r.lastAbs}</small></span></td>
                    <td class="num"><span class="diff-pair"><span class="diff-pos">${r.addPct}</span><small>${r.addAbs}</small></span></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="ops-card-block">
          <h3 class="m-section-title">已有副词条替换参考</h3>
          <div class="analysis-table-wrap">
            <table class="analysis-table">
              <thead><tr><th>已有词条</th><th>最优替换</th><th class="num">替换收益</th></tr></thead>
              <tbody>
                ${replacements.map(r => `
                  <tr>
                    <td>${esc(r.from)}</td>
                    <td><strong>${esc(r.to)}</strong></td>
                    <td class="num"><span class="diff-pos">${r.pct}</span> <small style="color:var(--mut)">${r.abs}</small></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="ops-card-block">
          <h3 class="m-section-title">主词条差异计算（4 / 5 / 6 号位）</h3>
          <div class="analysis-slot-grid">
            ${mainDiffs.map(s => `
              <div style="border:1px solid var(--edge);border-radius:9px;background:var(--paper);overflow:hidden">
                <div style="display:flex;justify-content:space-between;padding:7px 10px;background:var(--soft);border-bottom:1px solid var(--edge);font-size:12px">
                  <strong>${s.slot} 号位</strong>
                  <span style="color:var(--mut)">当前：${esc(s.cur)}</span>
                </div>
                <table class="analysis-table">
                  <tbody>
                    ${s.rows.map(r => `
                      <tr>
                        <td>${esc(r.to)}</td>
                        <td class="num"><span class="${r.pos ? "diff-pos" : "diff-neg"}">${r.pct}</span> <small style="color:var(--mut)">${r.abs}</small></td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    return `
      <div class="m-backdrop" data-backdrop-close>
        <section class="m-dialog m-dialog--l m-dialog--fixed-h" style="--modal-w:1020px" role="dialog" aria-modal="true" aria-label="驱动盘词条分析">
          <header class="m-header">
            <div class="m-header-left">
              <h2 class="m-title">驱动盘词条分析</h2>
              <span class="m-badge">挽昼 · 当前 6 盘</span>
            </div>
            <div class="m-header-right">
              <button type="button" class="m-close" data-close-modal aria-label="关闭">×</button>
            </div>
          </header>

          <div class="m-body">
            <div class="m-seg" role="tablist" style="width:fit-content">
              <button type="button" role="tab" class="m-seg-btn ${state.analysisTab === "substats" ? "is-active" : ""}" data-analysis-tab="substats">有效词条统计</button>
              <button type="button" role="tab" class="m-seg-btn ${state.analysisTab === "gains" ? "is-active" : ""}" data-analysis-tab="gains">词条收益曲线</button>
              <button type="button" role="tab" class="m-seg-btn ${state.analysisTab === "diff" ? "is-active" : ""}" data-analysis-tab="diff">词条差异计算</button>
            </div>

            <div class="m-scroll" data-scroll-id="analysis-scroll" style="display:grid;gap:10px;align-content:start">
              ${tabHtml}
            </div>
          </div>

          <footer class="m-footer">
            <div class="m-footer-left">
              <span>总伤 <strong class="num">9,369,557</strong> · 有效 <strong class="num">41</strong>（不含穿透 36）</span>
            </div>
            <div class="m-footer-actions">
              <button type="button" class="m-btn m-btn--primary" data-close-modal>关闭</button>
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

  function render() {
    const app = document.getElementById("app");
    const scrollMap = captureScrollPositions(app);
    setAppearance(state.appearance);

    const modalHtml = state.activeModal === "calculation-config"
      ? renderCalcConfigModal()
      : state.activeModal === "disc-analysis"
        ? renderAnalysisModal()
        : "";

    app.innerHTML = `
      <div class="wb-stage">
        ${renderWorkbenchBackdrop({
          appearance: state.appearance,
          activeAgent: {
            name: "挽昼", meta: "S · 火 · 锋御", img: "media/sunbringer.webp",
            level: 60, cinema: 2, core: "F", wEngineName: "烬炎梦火", wEngineLevel: 60, refine: 1,
            skills: [12, 11, 12, 12, 12], enabledBuffCount: 4,
          },
          teamSlots: [
            { name: "琉音", img: "media/liuyin.png", cinema: 0 },
            { name: "千夏", img: "media/qianxia.png", cinema: 2 },
          ],
          sharedCount: 2,
          envSummary: { active: true, badge: "已启用 2 类", text: "场地：炽焰回响 · Boss：提丰" },
          cycleSummary: state.committedMode === "adminDefault" ? "默认循环 · 5 项配置 · 另有 2 段烬灭" : `自定义循环 · ${state.committedCustomEvents.length} 项事件`,
          activeModal: state.activeModal,
          supportedModals: ["calculation-config", "disc-analysis"],
          modalButtons: [
            { id: "calculation-config", label: "技能循环与目标" },
            { id: "disc-analysis", label: "驱动盘词条分析" },
          ],
        })}
        ${modalHtml}
      </div>
    `;
    restoreScrollPositions(app, scrollMap);
    bindEvents();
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
      if (!["calculation-config", "disc-analysis"].includes(id)) return;
      state.lastTriggerSelector = `[data-open-modal="${id}"]`;
      if (id === "calculation-config") {
        state.calcMode = state.committedMode;
        state.customEvents = clone(state.committedCustomEvents);
      }
      state.activeModal = id;
      render();
    }));

    // 全量绑定关闭/取消
    app.querySelectorAll("[data-close-modal]").forEach(btn => btn.addEventListener("click", () => closeModal(true)));
    app.querySelector("[data-backdrop-close]")?.addEventListener("click", e => {
      if (e.target === e.currentTarget) closeModal(true);
    });

    // 循环编辑
    app.querySelector("[data-calc-mode]")?.addEventListener("change", e => { state.calcMode = e.target.value; render(); });
    app.querySelectorAll("[data-select-event]").forEach(el => el.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      setActiveEventId(el.getAttribute("data-select-event")); render();
    }));
    app.querySelectorAll("[data-dup-event]").forEach(btn => btn.addEventListener("click", () => {
      const src = state.customEvents.find(x => x.id === btn.getAttribute("data-dup-event"));
      if (src) {
        const copy = { ...clone(src), id: `c_${Date.now()}` };
        state.customEvents.push(copy);
        state.selectedCustomId = copy.id;
        render();
      }
    }));
    app.querySelectorAll("[data-del-event]").forEach(btn => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-del-event");
      state.customEvents = state.customEvents.filter(x => x.id !== id);
      if (state.selectedCustomId === id) state.selectedCustomId = state.customEvents[0]?.id || "";
      render();
    }));
    app.querySelectorAll("[data-add-event]").forEach(btn => btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-add-event");
      const ev = kind === "anomaly"
        ? { id: `c_${Date.now()}`, title: "属性异常 · 灼烧结算", kind: "异常", mult: "1000%", count: 1, stunned: true, settlementType: "属性异常", anomalyEffect: "灼烧", anomalyVariant: "普通异常" }
        : { id: `c_${Date.now()}`, title: "新增锐化技能", kind: "锐化", mult: "1200%", count: 1, stunned: true, cat: "普通攻击", move: "执旋斩", row: "总倍率", critMode: "期望" };
      state.customEvents.push(ev);
      state.selectedCustomId = ev.id;
      render();
    }));

    const curEv = () => state.customEvents.find(x => x.id === state.selectedCustomId);
    app.querySelector("[data-ev-count]")?.addEventListener("change", e => { const ev = curEv(); if (ev) { ev.count = Math.max(1, Number(e.target.value) || 1); render(); } });
    app.querySelectorAll("[data-ev-stun]").forEach(btn => btn.addEventListener("click", () => { const ev = curEv(); if (ev) { ev.stunned = btn.getAttribute("data-ev-stun") === "1"; render(); } }));
    app.querySelector("[data-ev-crit]")?.addEventListener("change", e => { const ev = curEv(); if (ev) { ev.critMode = e.target.value; render(); } });
    app.querySelector("[data-ev-cat]")?.addEventListener("change", e => { const ev = curEv(); if (ev) { ev.cat = e.target.value; ev.title = `${ev.cat} · ${ev.move}`; render(); } });
    app.querySelector("[data-ev-move]")?.addEventListener("change", e => { const ev = curEv(); if (ev) { ev.move = e.target.value; ev.title = `${ev.cat} · ${ev.move}`; render(); } });
    app.querySelector("[data-ev-row]")?.addEventListener("change", e => { const ev = curEv(); if (ev) { ev.row = e.target.value; render(); } });
    app.querySelectorAll("[data-ev-settlement]").forEach(btn => btn.addEventListener("click", () => {
      const ev = curEv();
      if (ev) {
        ev.settlementType = btn.getAttribute("data-ev-settlement");
        ev.title = `${ev.settlementType} · ${ev.anomalyEffect || "灼烧"}`;
        render();
      }
    }));
    app.querySelector("[data-ev-anom-effect]")?.addEventListener("change", e => {
      const ev = curEv();
      if (ev) {
        ev.anomalyEffect = e.target.value;
        ev.title = `${ev.settlementType || "属性异常"} · ${ev.anomalyEffect}`;
        render();
      }
    });
    app.querySelector("[data-ev-anom-variant]")?.addEventListener("change", e => {
      const ev = curEv();
      if (ev) { ev.anomalyVariant = e.target.value; render(); }
    });
    app.querySelector("[data-save-calc]")?.addEventListener("click", () => {
      state.committedMode = state.calcMode;
      if (state.calcMode !== "adminDefault") state.committedCustomEvents = clone(state.customEvents);
      closeModal(true);
    });

    // 词条分析
    app.querySelectorAll("[data-analysis-tab]").forEach(btn => btn.addEventListener("click", () => { state.analysisTab = btn.getAttribute("data-analysis-tab"); render(); }));
    app.querySelectorAll("[data-gain-mode]").forEach(btn => btn.addEventListener("click", () => { state.gainMode = btn.getAttribute("data-gain-mode"); render(); }));
    app.querySelectorAll("[data-diff-mode]").forEach(btn => btn.addEventListener("click", () => { state.diffBarMode = btn.getAttribute("data-diff-mode"); render(); }));
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && state.activeModal) {
      e.preventDefault();
      closeModal(true);
    }
  });

  render();
})();
