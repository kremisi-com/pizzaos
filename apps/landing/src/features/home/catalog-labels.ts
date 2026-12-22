import type { SiteContent } from "@pizzaos/domain";

export function catalogLabels({ features, plans, sections }: Pick<SiteContent, "features" | "plans" | "sections">) {
  const visible = sections.some(s => s.visible && (s.id === "pricing" || s.id === "catalog"));
  function label(id: string, explain = false, includePlan = false) {
    if (!visible) return "";
    const feature = features.find(item => item.id === id);
    if (!feature) return "";
    const plan = plans.find(item => item.id === feature.plan);
    if (feature.upcoming || plan?.availability === "waitlist")
      return feature.name + " · In arrivo" + (includePlan && plan ? " con " + plan.name : "");
    return feature.name + (explain ? " · " + feature.description : "");
  }
  return {
    deliveroo: label("f2"),
    suggestions: label("f6", false, true),
    suggestionText: visible ? features.find(f => f.id === "f6")?.description : undefined,
    trends: label("f8", false, true),
    performance: label("f5", false, true),
    printer: label("f11"),
    display: label("f12"),
    tracking: label("f21", true),
    routes: label("f22", true),
  };
}

export type CatalogLabels = ReturnType<typeof catalogLabels>;
