/** Public snapshot is immutable. No HTML, credentials, contacts or internal experiment results. */
export const siteSections = [
  "hero",
  "ai",
  "before",
  "capacity",
  "operations",
  "builder",
  "group",
  "inventory",
  "delivery",
  "marketing",
  "analytics",
  "photos",
  "fiscal",
  "savings",
  "pricing",
  "chains",
  "catalog",
  "faq",
  "contact",
  "final",
] as const;
export type SiteKey = (typeof siteSections)[number];
export type SitePlanId = "essential" | "grow" | "complete";
export type SitePlan = {
  id: SitePlanId;
  name: string;
  description: string;
  priceCents: number;
  availability: "trial" | "waitlist";
  verifications: number;
  emails: number | null;
  photos: number | null;
};
export type SiteFeature = {
  id: string;
  name: string;
  description: string;
  category: string;
  plan: SitePlanId;
  upcoming: boolean;
};
export type SiteSection = {
  id: SiteKey;
  title: string;
  subtitle: string;
  visible: boolean;
  original: boolean;
  image: string;
  cta: string;
  href: string;
};
export type SiteExperiment = {
  id: string;
  name: string;
  section: SiteKey;
  active: boolean;
  archived?: boolean;
  winner: string | null;
  variants: {
    id: string;
    weight: number;
    title: string;
    subtitle: string;
    image: string;
    cta: string;
    href: string;
    original: boolean;
  }[];
};
export const topicIds = ["asporto", "ordini", "forno", "online", "consegne", "delivery", "ai", "marketing"] as const;
export type TopicId = typeof topicIds[number];
export function isTopicImage(value: string) {
  if (!value) return true;
  if (/[\s\\\p{Cc}]/u.test(value)) return false;
  try {
    if (value.startsWith("/images/"))
      return new URL(value, "https://local.invalid").pathname.startsWith("/images/");
    if (!/^https?:\/\//.test(value)) return false;
    const url = new URL(value);
    return !url.username && !url.password && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
  } catch {
    return false;
  }
}

export type TopicPage = {
  id: TopicId;
  visible: boolean;
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  intro: string;
  sections: { title: string; text: string; image: string; alt: string }[];
  faq: { question: string; answer: string }[];
  related: TopicId[];
};

export type SiteContent = {
  /** Superadmin full saves require all eight IDs and unique slugs under the expected site snapshot.
   * Hidden by default on historical reads. Public reads exclude hidden pages and links.
   * Same revision, merge, explicit publication and recovery rules as sections. No nulls. */
  pages: TopicPage[];
  /** Independent from sections.capacity.visible (platform). Existing snapshots default to true.
   * Required boolean in full saves. Only super admins may change the draft with its
   * expected snapshot. Disjoint fields merge under lock, publication checks both revisions. */
  capacityStoryVisible: boolean;
  sections: SiteSection[];
  plans: SitePlan[];
  trialMonths: number;
  features: SiteFeature[];
  faq: { category: string; question: string; answer: string }[];
  seo: { title: string; description: string; image: string };
  contact: { email: string; phone: string; whatsapp: string; socials: { name: string; url: string }[] };
  experiments: SiteExperiment[];
};
export type SiteSnapshot = { revision: number; content: SiteContent };
export type SiteAssignment = { experiment: string; variant: string };
export type SiteAttribution = {
  revision: number;
  assignments: SiteAssignment[];
  source?: string;
  medium?: string;
  campaign?: string;
  cta?: string;
  plan?: SitePlanId;
};
export type SiteLeadInput = {
  requestId: string;
  kind: "contact" | "demo" | "chains" | "waitlist";
  name: string;
  contact: string;
  message: string;
  store?: string;
  phone?: string;
  stores?: number;
  interests?: string;
  attribution?: SiteAttribution;
};
export type SiteLead = SiteLeadInput & {
  id: string;
  createdAt: string;
  status: "new" | "contacted" | "closed";
  notes: string;
  revision: number;
};
export type SiteMetric = {
  experiment: string;
  variant: string;
  views: number;
  clicks: number;
  leads: number;
  signups: number;
  subscriptions: number;
  revenueCents: number;
};
export type SiteConsole = {
  leadsCursor?: string;
  historyCursor?: number;
  draft: SiteSnapshot;
  published: SiteSnapshot;
  history: { revision: number; createdAt: string; author: string }[];
  leads: SiteLead[];
  metrics: SiteMetric[];
};
export type SiteMutation =
  | { action: "save"; expected: SiteSnapshot; content: SiteContent }
  | { action: "publish"; draftRevision: number; publishedRevision: number }
  | { action: "restore"; revision: number; draftRevision: number }
  | { action: "lead"; id: string; revision: number; status: SiteLead["status"]; notes: string };
export type SiteEvent = { requestId: string; kind: "view" | "click"; attribution: SiteAttribution };
