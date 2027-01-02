export const SKILL_CATEGORY_KEYS = Object.freeze(["basic", "dodge", "assist", "special", "chain"])

// Third and fifth cinemas each add two levels to an agent's trained skills.
export function cinemaSkillBonus(cinemaLevel) {
    if (cinemaLevel >= 5) return 4
    if (cinemaLevel >= 3) return 2
    return 0
}
