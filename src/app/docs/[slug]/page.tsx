import { notFound } from "next/navigation";
import { DocsFrame } from "@/components/site/DocsFrame";
import { DOCS } from "@/config/nav";
import { pageMeta } from "@/lib/page";
import { PAGES } from "../content";

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(PAGES).filter(Boolean).map((slug) => ({ slug }));
type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => DOCS.find((d) => d.href === `/docs/${slug}`);

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const d = find(slug);
  return d ? pageMeta(d.href, d.title, PAGES[slug].intro) : {};
}
export default async function Doc({ params }: Props) {
  const { slug } = await params;
  const d = find(slug);
  if (!d) notFound();
  return <DocsFrame href={d.href} {...PAGES[slug]} />;
}
