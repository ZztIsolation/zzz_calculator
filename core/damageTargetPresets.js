export const DEFAULT_TARGET_DEFENSE = 952.8
export const DAMAGE_TARGET_PRESETS = Object.freeze([
    {
        id: "wandering-hunter",
        name: {
            zhCN: "彷徨猎手",
            en: "Wandering Hunter",
        },
        defense: 1588,
    },
    {
        id: "taichu-nightmare",
        name: {
            zhCN: "低防怪如太初梦魇",
            en: "Low DEF Enemy such as Taichu Nightmare",
        },
        defense: 476.4,
    },
    {
        id: "normal-boss",
        name: {
            zhCN: "正常boss",
            en: "Normal Boss",
        },
        defense: DEFAULT_TARGET_DEFENSE,
    },
])

export const DEFAULT_DAMAGE_TARGET_PRESET_ID = "normal-boss"
export const DEFAULT_DAMAGE_LEVEL_COEFFICIENT = 794
export const DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT = 150
