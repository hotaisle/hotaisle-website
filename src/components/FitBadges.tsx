import type { ModelChoice } from '@/lib/fit-directory.ts';
import { TOOL_LABELS } from '@/lib/fit-tools.ts';

export type FitBadgeProps = Pick<ModelChoice, 'testedAt' | 'testedVersion' | 'tools'>;

export function FitBadges({ testedAt, testedVersion, tools }: FitBadgeProps) {
	return (
		<>
			{!!testedVersion && (
				<>
					{' '}
					<strong className="fit-tested" data-tested-at={testedAt}>
						Tested: {testedVersion}
					</strong>
				</>
			)}
			{!!tools && (
				<>
					{' '}
					<strong className="fit-tools">{TOOL_LABELS[tools]}</strong>
				</>
			)}
		</>
	);
}
