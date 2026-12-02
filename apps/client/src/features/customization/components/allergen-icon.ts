import { menuAllergenKey, type MENU_ALLERGENS } from "@pizzaos/domain";

const icons: Record<typeof MENU_ALLERGENS[number], string> = {
  Glutine: "🌾", Crostacei: "🦐", Uova: "🥚", Pesce: "🐟", Arachidi: "🥜",
  Soia: "🫘", Latte: "🥛", "Frutta a guscio": "🌰", Sedano: "🥬", Senape: "🌼",
  Sesamo: "🌱", Solfiti: "🍷", Lupini: "🫘", Molluschi: "🦪", Lattosio: "🥛"
};
const iconByKey = new Map(Object.entries(icons).map(([label, icon]) => [menuAllergenKey(label), icon]));

export function allergenSymbol(label: string): string {
  return iconByKey.get(menuAllergenKey(label)) ?? "❓";
}
