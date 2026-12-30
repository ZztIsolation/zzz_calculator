import { attributeLabel, entitySearchText, labelOf, specialtyLabel } from "@/utils/format"

export const SPECIALTY_ORDER = ["attack", "anomaly", "rupture", "armorer", "stun", "support", "defense"] as const
export const TEAMMATE_SPECIALTY_ORDER = ["support", "stun", "defense", "anomaly", "attack", "rupture", "armorer"] as const
export const ATTRIBUTE_ORDER = ["fire", "ice", "electric", "ether", "physical", "wind", "lumiflux"] as const

// 仅用于筛选与搜索归类：燎源→火、烈霜→冰、玄墨→以太、凛刃→物理；卡片展示与伤害结算仍保持原始属性。
export const ATTRIBUTE_GROUPS: ReadonlyMap<string, string> = new Map([
  ["liaoyuan", "fire"],
  ["frost", "ice"],
  ["xuanmo", "ether"],
  ["honed_edge", "physical"],
])

export const ATTRIBUTE_COLORS: Record<string, string> = {
  fire: "#f97316",
  liaoyuan: "#f97316",
  ice: "#38bdf8",
  frost: "#60a5fa",
  electric: "#eab308",
  ether: "#c084fc",
  physical: "#94a3b8",
  wind: "#34d399",
  honed_edge: "#fb7185",
  xuanmo: "#a78bfa",
  lumiflux: "#facc15",
}

// 全角色（主控 + 仅队友目录角色）统一拼音、首字母与常用别称检索表
export const AGENT_SEARCH_ALIASES: Record<string, string> = {
  sunbringer: "wanzhou wz 挽昼",
  ellen_joe: "ailian al 艾莲 鲨鱼妹",
  hoshimi_miyabi: "xingjianya xjy ya 星见雅 雅",
  ye_shunguang: "yeshunguang ysg 叶瞬光",
  yixuan: "yixuan yx 仪玄",
  yidhari: "yidehaili ydhl yidhari 伊德海莉 伊德海莉·墨菲 伊德海莉墨菲",
  banyue: "banyue by 般岳",
  alice_thymefield: "ailisi als 爱丽丝",
  aria: "airui ar 爱芮",
  remielle_dan: "leimi'erdan leimierdan lmed dan 蕾米埃尔 丹",
  sigrid: "xigelide xgld 希格莉德",
  soldier_11: "11hao shiyihao 11 11号 十一号",
  starlight_billy: "xinghuibili bili xhb bl billy 星徽·比利·奇德 星徽比利 比利奇德 星辉骑士比利",
  vivian: "weiweian wwa 薇薇安",
  claret: "kelalei kll 克拉蕾",
  pyrois: "peiluoyisi plys 佩洛伊斯",
  velina: "weilinna wln 维琳娜",
  jane_doe: "jiandu jd jian 简 简杜",
  nangongyu: "nangongyu ngy 南宫羽",
  fioni: "feiouni fon 菲欧妮",
  evelyn_chevalier: "yifulin yfl 伊芙琳",
  severian_lowell: "saiweilian swl 赛维里安",
  burnice_white: "bonisi bns 柏妮思",
  promeia: "puluomiya plmy 普罗米娅",
  tsukishiro_yanagi: "yuechengliu ycl liu 月城柳 柳",
  anby_demara: "anbi ab 安比",
  nekomata: "maoyou my 猫又",
  asaba_harumasa: "qianyuyouzhen qyyz youzhen 浅羽悠真 悠真",
  roxy: "luokexi lkx 洛克茜",
  qianxia: "qianxia qx 千夏",
  liuyin: "liuyin ly 琉音",
  zhao: "zhao z 照",
  youye: "fuboyouye youye fbyy yy 浮波柚叶 柚叶",
  yaojiayin: "yaojiayin yjy astra 耀嘉音 嘉音",
  rina: "lina ln 丽娜",
  koleda: "keleida kld 珂蕾妲",
  lucy: "luxi lx 露西",
  nicole: "nike nk 妮可",
  soukaku: "cangjiao cj 苍角",
  lighter: "laite lt 莱特",
  lycaon: "fenglaikaen laikaen lke 莱卡恩 狼哥",
  qingyi: "qingyi qy 青衣",
  trigger: "banji bj 扳机",
  juhufu: "jufufu jff 橘福福",
  caesar_king: "kaisa ks 凯撒",
  xixifu: "xixifu xxf 希希芙",
  orphie_magusa: "aofeisi guihuo afs gh 奥菲丝 鬼火",
  soldier_0_anby: "linghaoanbi daanbi lhab dab anby 零号安比 大安比 零号·安比 银安比",
  grace_howard: "gelisi gls grace 格莉丝 格莉丝·霍华德 格莉丝霍华德",
  seed: "xide xd flora 席德",
  zhu_yuan: "zhuyuan zy 朱鸢",
  lucia_elowen: "luxiya lxy 卢西娅",
  pan_yinhu: "panyinhu pyh 潘引壶",
  norma_hollowell: "nuomu nm 诺姆",
  robin: "zhigengniao zgn 知更鸟",
  kafka: "kafuka kfk kafka 卡芙卡",
}

export function canonicalFilterAttribute(rawAttribute: unknown): string {
  const value = String(rawAttribute ?? "").trim()
  return ATTRIBUTE_GROUPS.get(value) ?? value
}

export function filterAttributeForAgent(agent: any): string {
  return canonicalFilterAttribute(agent?.attribute)
}

export function shortAttributeLabel(value: string): string {
  return attributeLabel(value).replace(/属性$/, "")
}

export function attributeFilterIcon(value: string): string {
  const canonical = canonicalFilterAttribute(value)
  return (ATTRIBUTE_ORDER as readonly string[]).includes(canonical)
    ? `/assets/agent-filters/${canonical}.png`
    : ""
}

export function specialtyFilterIcon(value: string): string {
  const normalized = String(value ?? "").trim()
  return (SPECIALTY_ORDER as readonly string[]).includes(normalized)
    ? `/assets/agent-filters/${normalized}.png`
    : ""
}

export function attributeDotColor(rawOrEntity: unknown): string {
  const raw = rawOrEntity && typeof rawOrEntity === "object"
    ? (rawOrEntity as { attribute?: unknown }).attribute
    : rawOrEntity
  return ATTRIBUTE_COLORS[String(raw ?? "").trim()] ?? "var(--app-muted)"
}

export function buildAttributeFilterOptions(attributes: Iterable<unknown>) {
  const present = new Set<string>()
  for (const raw of attributes) {
    const attr = canonicalFilterAttribute(raw)
    if (attr) present.add(attr)
  }
  const ordered = [
    ...(ATTRIBUTE_ORDER as readonly string[]).filter(attr => present.has(attr)),
    ...[...present].filter(attr => !(ATTRIBUTE_ORDER as readonly string[]).includes(attr)),
  ]
  return ordered.map(value => ({
    value,
    label: shortAttributeLabel(value),
    fullLabel: attributeLabel(value),
    icon: attributeFilterIcon(value),
  }))
}

export function buildSpecialtyFilterOptions(
  specialties: Iterable<unknown>,
  order: readonly string[] = SPECIALTY_ORDER,
  includeEmptyAsOther = false,
) {
  const present = new Set<string>()
  let hasEmpty = false
  for (const raw of specialties) {
    const spec = String(raw ?? "").trim()
    if (spec) present.add(spec)
    else hasEmpty = true
  }
  const ordered = [
    ...order.filter(spec => present.has(spec)),
    ...[...present].filter(spec => !order.includes(spec)),
  ]
  const list = ordered.map(value => ({
    value,
    label: specialtyLabel(value) || value,
    icon: specialtyFilterIcon(value),
  }))
  if (includeEmptyAsOther && hasEmpty) {
    list.push({ value: "__other__", label: "其他", icon: "" })
  }
  return list
}

export function agentSearchHaystack(item: any, extraTokens = ""): string {
  const id = String(item?.id ?? item?.value ?? "").trim()
  const rawAttr = String(item?.attribute ?? "").trim()
  const groupAttr = canonicalFilterAttribute(rawAttr)
  const spec = String(item?.specialty ?? "").trim()
  const alias = AGENT_SEARCH_ALIASES[id] ?? ""
  const extraAliases = Array.isArray(item?.aliases) ? item.aliases.join(" ") : ""
  const baseText = item?.name ? entitySearchText(item) : `${item?.label ?? labelOf(item)} ${id}`
  const rawAttrText = rawAttr ? `${rawAttr} ${attributeLabel(rawAttr)}` : ""
  const groupAttrText = groupAttr && groupAttr !== rawAttr ? `${groupAttr} ${attributeLabel(groupAttr)}` : ""
  const specText = spec ? `${spec} ${specialtyLabel(spec)}` : ""
  return `${baseText} ${rawAttrText} ${groupAttrText} ${specText} ${alias} ${extraAliases} ${extraTokens}`.toLocaleLowerCase()
}
