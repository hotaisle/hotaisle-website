import type { MarkdownHeading } from 'astro';
import { AppLink } from '@/components/AppLink.tsx';
import type { PageData } from '@/lib/content.ts';
import { createPageMetadata } from '@/lib/metadata.ts';

const LAST_MODIFIED_FORMATTER = new Intl.DateTimeFormat('en-US', {
	dateStyle: 'long',
	timeZone: 'UTC',
});

interface PolicySection {
	heading: MarkdownHeading;
	subsections: MarkdownHeading[];
}

function getPolicySections(headings: readonly MarkdownHeading[]): PolicySection[] {
	const sections: PolicySection[] = [];
	let parent: PolicySection | undefined;
	for (const heading of headings) {
		if (heading.depth === 2) {
			parent = { heading, subsections: [] };
			sections.push(parent);
		} else if (heading.depth === 3) {
			if (parent) {
				parent.subsections.push(heading);
			} else {
				sections.push({ heading, subsections: [] });
			}
		}
	}
	return sections;
}

function PolicySectionLink({ heading }: { heading: MarkdownHeading }) {
	return (
		<a
			className="text-muted-foreground hover:text-hot-orange-contrast focus-visible:text-hot-orange-contrast block min-h-7 py-1 leading-snug hover:underline"
			href={`#${encodeURIComponent(heading.slug)}`}
		>
			{heading.text}
		</a>
	);
}

function PolicyContents({ sections }: { sections: readonly PolicySection[] }) {
	return (
		<ul className="policy-contents text-sm">
			{sections.map(({ heading, subsections }) => (
				<li key={heading.slug}>
					<PolicySectionLink heading={heading} />
					{subsections.length > 0 ? (
						<ul className="ps-4">
							{subsections.map((subheading) => (
								<li key={subheading.slug}>
									<PolicySectionLink heading={subheading} />
								</li>
							))}
						</ul>
					) : null}
				</li>
			))}
		</ul>
	);
}

export function generateMetadata(page: PageData) {
	const title = page.metaTitle ?? page.title;
	const description = page.metaDescription ?? page.description ?? '';

	return createPageMetadata({
		description,
		path: `/policies/${page.slug}`,
		title,
		type: 'article',
	});
}

export default function PolicyPage({
	page,
}: {
	page: PageData & { headings: readonly MarkdownHeading[]; lastModified: string };
}) {
	const sections = getPolicySections(page.headings);

	return (
		<div className="policy-layout bg-background text-foreground">
			<div className="container mx-auto grid max-w-6xl gap-x-12 gap-y-8 px-6 py-12 md:pt-14 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:items-start">
				<aside className="policy-sidebar">
					<AppLink
						className="border-border text-foreground hover:bg-muted inline-flex shrink-0 self-start border px-4 py-2 text-sm font-medium transition-colors"
						href="/policies"
					>
						All policies
					</AppLink>
					{sections.length > 0 ? (
						<>
							<nav
								aria-labelledby="policy-contents-label"
								className="mt-6 hidden min-h-0 lg:flex lg:flex-col"
							>
								<p
									className="mb-2 shrink-0 text-sm font-semibold"
									id="policy-contents-label"
								>
									On this page
								</p>
								<div
									className="-m-1 overflow-y-auto p-1 pe-3"
									data-policy-contents-scroll
								>
									<PolicyContents sections={sections} />
								</div>
							</nav>
							<details className="bg-muted mt-4 px-3 lg:hidden">
								<summary className="cursor-pointer py-2 text-sm font-semibold">
									On this page
								</summary>
								<nav aria-label="On this page" className="pb-2">
									<PolicyContents sections={sections} />
								</nav>
							</details>
						</>
					) : null}
				</aside>

				<article className="min-w-0">
					<header className="border-border border-b pb-8 md:pb-10">
						<h1 className="text-foreground text-4xl font-black tracking-tighter sm:text-5xl md:text-7xl">
							{page.title}
						</h1>
						{page.description ? (
							<p className="text-muted-foreground mt-6 max-w-2xl text-lg leading-relaxed md:text-xl">
								{page.description}
							</p>
						) : null}
						<p className="mt-4 text-base">
							Last modified:{' '}
							<time className="font-semibold" dateTime={page.lastModified}>
								{LAST_MODIFIED_FORMATTER.format(new Date(page.lastModified))}
							</time>
						</p>
					</header>

					<div className="policy-document prose prose-lg dark:prose-invert prose-code:bg-muted prose-a:text-hot-orange prose-code:text-hot-orange prose-headings:text-foreground prose-li:text-foreground prose-p:text-foreground prose-strong:text-foreground prose-td:text-foreground prose-th:text-foreground hover:prose-a:underline max-w-none pt-8 md:pt-10">
						{/** biome-ignore lint/security/noDangerouslySetInnerHtml: policy content is generated from trusted local Markdown. */}
						<div dangerouslySetInnerHTML={{ __html: page.contentHtml }} />
					</div>
				</article>
			</div>
		</div>
	);
}
