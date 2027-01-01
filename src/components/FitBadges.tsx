import type { ModelChoice } from '@/lib/fit-directory.ts';
import { TOOL_LABELS } from '@/lib/fit-tools.ts';

type FitBadgeProps = Pick<ModelChoice, 'testedAt' | 'testedVersion' | 'tools'>;

export function FitBadges({
	testedAt,
	testedVersion,
	tools,
	compact,
}: FitBadgeProps & { compact?: boolean }) {
	return (
		<>
			{!!testedVersion && (
				<>
					{' '}
					<strong className="fit-tested" data-tested-at={testedAt}>
						{compact ? 'Tested' : `Tested: ${testedVersion}`}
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
