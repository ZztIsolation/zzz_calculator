/* 绝区零计算器 v3.1 弹窗画板公共模块：
 * - 统一 props 解析、HTML 转义、双主题切换
 * - 渲染一期真实 Vue 工作台底图：跨页未实现的入口显式禁用，绝不空点
 * - 统一 Esc 关闭、焦点返回与滚动位置保留工具
 */
(function () {
  function getProp(key, fallback) {
    const qs = new URLSearchParams(location.search);
    const raw = window.ryugiProps || {};
    if (qs.has(key)) {
      const v = qs.get(key);
      if (v === "true") return true;
      if (v === "false") return false;
      if (v !== "" && !Number.isNaN(Number(v))) return Number(v);
      return v;
    }
    return raw[key] !== undefined ? raw[key] : fallback;
  }

  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function setAppearance(mode) {
    const resolved = mode === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-appearance", resolved);
    const shell = document.querySelector("ryugi-ios-shell");
    if (shell) shell.setAttribute("appearance", resolved);
    return resolved;
  }

  function captureScrollPositions(root) {
    const map = {};
    root.querySelectorAll("[data-scroll-id]").forEach(el => {
      map[el.getAttribute("data-scroll-id")] = el.scrollTop;
    });
    return map;
  }

  function restoreScrollPositions(root, map) {
    if (!map) return;
    Object.entries(map).forEach(([id, top]) => {
      const el = root.querySelector(`[data-scroll-id="${id}"]`);
      if (el) el.scrollTop = top;
    });
  }

  function renderWorkbenchBackdrop(ctx) {
    const {
      appearance,
      activeAgent,
      teamSlots,
      sharedCount,
      envSummary,
      fourPieceSummary,
      twoPieceSummary,
      bossSummary,
      cycleSummary,
      optimizerStatusText = "",
      discs = null,
      modalButtons = [],
      activeModal,
      supportedModals = [],
      extraToolsHtml = "",
    } = ctx;

    const supported = new Set(supportedModals);
    const canOpen = id => supported.has(id);
    const disAttr = id => canOpen(id) ? "" : `disabled title="请切换对应画板页体验此弹窗"`;

    const slotCard = (idx) => {
      const mate = teamSlots[idx];
      const disabled = canOpen("team") ? "" : `disabled title="请切换核心三配置页体验队伍弹窗"`;
      if (!mate) {
        return `<button type="button" class="wb-team-mini-slot" data-open-team-slot="${idx}" ${disabled}>+ 选择队友 ${idx + 1}</button>`;
      }
      return `<button type="button" class="wb-team-mini-slot is-filled" data-open-team-slot="${idx}" ${disabled}>
        <img src="${esc(mate.img)}" alt="">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(mate.name)} · ${mate.cinema}影</span>
      </button>`;
    };

    const defaultDiscs = discs || [
      { slot: 1, set: "荆棘玫瑰", main: "生命值 2200", eff: "暴率+2 / 防御+3" },
      { slot: 6, set: "河豚电音", main: "防御力 48%", eff: "暴率+2 / 穿透+1" },
      { slot: 2, set: "荆棘玫瑰", main: "攻击力 316", eff: "暴率+2 / 防御+2" },
      { slot: 5, set: "河豚电音", main: "防御力 48%", eff: "暴伤+2 / 暴率+2" },
      { slot: 3, set: "荆棘玫瑰", main: "防御力 184", eff: "暴伤+4 / 暴率" },
      { slot: 4, set: "荆棘玫瑰", main: "暴击率 24%", eff: "暴伤+3 / 防御+2" },
    ];

    const potentialBit = activeAgent.potential !== undefined && activeAgent.potential !== null ? ` / P${activeAgent.potential}` : "";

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
          ${modalButtons.map(b => `<button type="button" class="wb-tool-btn ${activeModal === b.id ? "is-active" : ""}" data-open-modal="${esc(b.id)}">${esc(b.label)}</button>`).join("")}
          ${extraToolsHtml}
          <button type="button" class="wb-tool-btn" data-toggle-theme>${appearance === "dark" ? "切浅色" : "切深色"}</button>
          <button type="button" class="wb-tool-btn" data-reset-demo>还原</button>
        </div>
      </header>

      <main class="wb-shell">
        <div class="wb-grid">
          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">1</span>角色与装备</span>
                <span class="m-badge">${esc(activeAgent.meta)}</span>
              </div>
              <div class="wb-agent-strip">
                <img class="wb-avatar" src="${esc(activeAgent.img)}" alt="">
                <div style="flex:1;min-width:0;display:grid;gap:2px">
                  <strong style="font-size:13.5px">${esc(activeAgent.name)} · Lv.${activeAgent.level} / ${activeAgent.cinema}影${esc(potentialBit)} / 核心${esc(activeAgent.core)}</strong>
                  <span style="font-size:12px;color:var(--mut)">${esc(activeAgent.wEngineName)}（Lv.${activeAgent.wEngineLevel ?? 60} · ${activeAgent.refine}精）</span>
                </div>
              </div>
              <button type="button" class="wb-entry-btn" data-open-modal="character" ${disAttr("character")}>
                <span>技能 ${esc(activeAgent.skills.join("/"))} · 自身/音擎 ${activeAgent.enabledBuffCount} 项</span>
                <span style="color:${canOpen("character") ? "var(--accent)" : "var(--mut)"}">详情配置 ›</span>
              </button>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">2</span>队伍配置</span>
                <span class="m-badge ${teamSlots.some(Boolean) || sharedCount > 0 ? "m-badge--green" : "m-badge--amber"}">
                  ${teamSlots.filter(Boolean).length ? `${teamSlots.filter(Boolean).length} 名队友${sharedCount ? ` · 共享 ${sharedCount}` : ""}` : (sharedCount ? `仅共享装备 ${sharedCount} 项` : "未选队友")}
                </span>
              </div>
              <div class="wb-team-mini-grid">
                ${slotCard(0)}
                ${slotCard(1)}
              </div>
              <button type="button" class="wb-entry-btn" data-open-modal="team" ${disAttr("team")}>
                <span>配置队友与队友增益</span>
                <span style="color:${canOpen("team") ? "var(--accent)" : "var(--mut)"}">→</span>
              </button>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">3</span>环境与其他 Buff</span>
                <span class="m-badge ${envSummary.active ? "m-badge--accent" : ""}">${esc(envSummary.badge)}</span>
              </div>
              <button type="button" class="wb-entry-btn" data-open-modal="environment" ${disAttr("environment")}>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(envSummary.text)}</span>
                <span style="color:${canOpen("environment") ? "var(--accent)" : "var(--mut)"}">配置 ›</span>
              </button>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title"><span class="wb-step-num">4</span>战斗与目标</span>
                <span class="m-badge">期望</span>
              </div>
              <button type="button" class="wb-entry-btn" data-open-modal="calculation-config" ${disAttr("calculation-config")}>
                <span>${esc(cycleSummary || "默认循环 · 5 项配置 · 另有 2 段烬灭")}</span>
                <span style="color:${canOpen("calculation-config") ? "var(--accent)" : "var(--mut)"}">配置循环 ›</span>
              </button>
              <button type="button" class="wb-entry-btn" data-open-modal="enemy-target" ${disAttr("enemy-target")}>
                <span>${esc(bossSummary || "正常 Boss · 防御 953 · 失衡 150% · 火抗 0%")}</span>
                <span style="color:${canOpen("enemy-target") ? "var(--accent)" : "var(--mut)"}">Boss 设置</span>
              </button>
            </section>
          </div>

          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">驱动盘优化</span>
                <div style="display:flex;gap:6px">
                  <button type="button" class="m-btn m-btn--sm" data-open-modal="optimizer-config" ${disAttr("optimizer-config")}>计算配置</button>
                  <button type="button" class="m-btn m-btn--sm m-btn--primary" data-start-optimize ${disAttr("empty-team")}>开始优化</button>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
                <button type="button" class="wb-entry-btn" data-open-modal="set-choice-four" ${disAttr("set-choice")}>
                  <span>限定 4 件套：${esc(fourPieceSummary || "星之碑 / 荆棘玫瑰")}</span>
                  <span style="color:${canOpen("set-choice") ? "var(--accent)" : "var(--mut)"}">选择</span>
                </button>
                <button type="button" class="wb-entry-btn" data-open-modal="set-choice-two" ${disAttr("set-choice")}>
                  <span>额外 2 件套：${esc(twoPieceSummary || "自动匹配任意 2 件套")}</span>
                  <span style="color:${canOpen("set-choice") ? "var(--accent)" : "var(--mut)"}">选择</span>
                </button>
              </div>
              ${optimizerStatusText ? `<div class="m-banner m-banner--accent" style="padding:6px 10px"><span>${esc(optimizerStatusText)}</span></div>` : ""}
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">驱动盘方案</span>
                <div style="display:flex;gap:6px">
                  <button type="button" class="m-btn m-btn--sm" data-open-modal="disc-analysis" ${disAttr("disc-analysis")}>词条分析</button>
                </div>
              </div>
              <div class="wb-discs-mini">
                ${defaultDiscs.map(d => `
                  <button type="button" class="wb-disc-mini" data-open-disc-slot="${d.slot}" ${disAttr("disc-picker")}>
                    <div style="display:grid;gap:2px;min-width:0">
                      <span style="font-size:12px;font-weight:750">${d.slot} 号位 · ${esc(d.set)}</span>
                      <strong class="num" style="font-size:13.5px">${esc(d.main)}</strong>
                    </div>
                    <span style="font-size:11.5px;color:var(--hot);white-space:nowrap">${esc(d.eff)}</span>
                  </button>
                `).join("")}
              </div>
            </section>
          </div>

          <div class="wb-col">
            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">当前总伤害</span>
                <strong class="num" style="font-size:24px;color:var(--accent)">9,369,557</strong>
              </div>
              <div style="display:grid;gap:5px;font-size:12px;color:var(--mut)">
                <div style="display:flex;justify-content:space-between"><span>局内防御力</span><strong class="num" style="color:var(--hot)">2,961</strong></div>
                <div style="display:flex;justify-content:space-between"><span>局内暴击率</span><strong class="num" style="color:var(--hot)">197.9%</strong></div>
                <div style="display:flex;justify-content:space-between"><span>局内锐暴伤害</span><strong class="num" style="color:var(--hot)">175%</strong></div>
              </div>
            </section>

            <section class="wb-card">
              <div class="wb-card-head">
                <span class="wb-step-title">伤害白盒（一期已落地）</span>
                <span style="font-size:11.5px;color:var(--mut);font-weight:650">查看详情 ↗</span>
              </div>
              <div class="wb-whitebox-mini">
                <div class="wb-tile-mini"><small>局内防御力</small><strong>2960.96</strong></div>
                <div class="wb-tile-mini"><small>技能倍率</small><strong>1961.8%</strong></div>
                <div class="wb-tile-mini"><small>锐暴乘区</small><strong>7.4595</strong></div>
                <div class="wb-tile-mini"><small>普通增伤区</small><strong>1.35</strong></div>
                <div class="wb-tile-mini"><small>防御乘区</small><strong>0.5578</strong></div>
                <div class="wb-tile-mini"><small>抗性乘区</small><strong>1.15</strong></div>
              </div>
              <div class="wb-result-strip-mini">
                <span><strong>本事件 619,162</strong> · 占比 6.6%</span>
                <span style="color:var(--mut)">本次积攒烬痕 <strong>501,521</strong></span>
              </div>
            </section>
          </div>
        </div>
      </main>
    `;
  }

  window.ModalsV31 = {
    getProp,
    esc,
    setAppearance,
    captureScrollPositions,
    restoreScrollPositions,
    renderWorkbenchBackdrop,
  };
})();
