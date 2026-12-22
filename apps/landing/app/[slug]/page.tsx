import { page } from "@/features/showcase/route";
import { readSite, siteMetadata } from "@/features/showcase/server";
import { notFound } from "next/navigation";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function published(params: Props["params"]) {
  const { slug } = await params;
  const { content } = await readSite();
  const topic = content.pages.find(item => item.visible && item.slug === slug);
  if (!topic) notFound();
  return topic;
}

export async function generateMetadata({ params, searchParams }: Props) {
  const topic = await published(params);
  const metadata = await siteMetadata(false, false, topic);
  if ((await searchParams).preview === "1") metadata.robots = { index: false, follow: false };
  return metadata;
}

export default async function TopicRoute(props: Props) {
  const topic = await published(props.params);
  return page(false, false, topic)(props);
}
