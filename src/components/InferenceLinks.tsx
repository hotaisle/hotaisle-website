import { BookOpen, Calculator } from 'lucide-react';
import { AppLink, SECONDARY_LINK } from '@/components/AppLink.tsx';

const ACTION = `${SECONDARY_LINK} justify-center gap-2 px-3 py-3 text-base xl:px-6 xl:text-lg`;

export function InferenceLinks({ modelFitHref }: { modelFitHref: string }) {
	return (
		<>
			<AppLink className={ACTION} href={modelFitHref}>
				<Calculator aria-hidden="true" className="size-5 shrink-0" />
				Will my model fit?
			</AppLink>
			<AppLink className={ACTION} href="/recipes">
				<BookOpen aria-hidden="true" className="size-5 shrink-0" />
				Try a model recipe
			</AppLink>
		</>
	);
}
