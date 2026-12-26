import { BookOpen, Calculator } from 'lucide-react';
import { AppLink, SECONDARY_LINK } from '@/components/AppLink.tsx';
import { PRIVATE_INFERENCE } from '@/lib/inference-recipes.ts';

const ACTION = `${SECONDARY_LINK} justify-center gap-2 p-3 text-center text-base`;

export function InferenceLinks({ modelFitHref }: { modelFitHref: string }) {
	return (
		<>
			<AppLink className={ACTION} href={modelFitHref}>
				<Calculator aria-hidden="true" className="size-5 shrink-0" />
				Will my model fit?
			</AppLink>
			<AppLink className={ACTION} href={PRIVATE_INFERENCE.href}>
				<BookOpen aria-hidden="true" className="size-5 shrink-0" />
				{PRIVATE_INFERENCE.label}
			</AppLink>
		</>
	);
}
