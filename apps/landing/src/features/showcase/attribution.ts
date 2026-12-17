import type { SiteAssignment, SiteContent, SiteEvent } from "@pizzaos/domain";

export function personalize(
  content: SiteContent,
  seed: string,
  catalog = false,
) {
  const assignments: SiteAssignment[] = [];
  const sections = content.sections.map((section) => {
    if (!section.visible || (catalog && section.id !== "catalog"))
      return section;
    if (!catalog && !["hero", "ai", "pricing"].includes(section.id))
      return section;
    const experiment = content.experiments.find(
      (item) =>
        !item.archived &&
        item.section === section.id &&
        (item.active || item.winner),
    );
    if (!experiment) return section;
    let hash = 2166136261;
    for (const c of experiment.id + seed)
      hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
    let bucket =
      ((hash >>> 0) / 4294967296) *
      experiment.variants.reduce((total, x) => total + x.weight, 0);
    const variant = experiment.variants.find((item) =>
      experiment.winner
        ? item.id === experiment.winner
        : (bucket -= item.weight) < 0,
    );
    if (!variant) return section;
    if (!experiment.winner)
      assignments.push({ experiment: experiment.id, variant: variant.id });
    return {
      ...section,
      original: section.original || variant.original,
      title: variant.title || section.title,
      subtitle: variant.subtitle || section.subtitle,
      image: variant.image || section.image,
      cta: variant.cta || section.cta,
      href: variant.href || section.href,
    };
  });
  return { content: { ...content, sections }, assignments };
}

export function record(
  kind: SiteEvent["kind"],
  attribution: SiteEvent["attribution"],
) {
  if (!attribution.assignments.length) return;
  const event: SiteEvent = {
    requestId: crypto.randomUUID(),
    kind,
    attribution,
  };
  void fetch("/api/site/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(event),
    keepalive: true,
  }).catch(() => undefined);
}
