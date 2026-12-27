import type { ModelChoice } from '@/lib/fit-directory.ts';
import { TOOL_LABELS } from '@/lib/fit-tools.ts';

export type FitBadgeProps = Pick<ModelChoice, 'testedVersion' | 'tools'>;

export function FitBadges({ testedVersion, tools }: FitBadgeProps) {
	return (
		<>
			{!!testedVersion && (
				<>
					{' '}
					<strong className="fit-tested">Tested: {testedVersion}</strong>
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
