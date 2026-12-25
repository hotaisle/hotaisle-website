import { INQUIRY_FIELDS } from '@/lib/agent-inquiry.ts';
import type { WebMcpTool } from '@/scripts/webmcp-tools.ts';
import { isRecord, LINE_BREAK, validEmail } from '@/worker/form-request.ts';

function validField(key: string, value: string, maxLength: number) {
	if (value.length > maxLength || (key !== 'message' && LINE_BREAK.test(value))) {
		return false;
	}
	if (key === 'email') {
		return validEmail(value);
	}
	return key === 'organization' || value.trim().length > 0;
}

// Validate the whole draft before changing any field so a conflict leaves the form intact.
function draftUpdates(fields: HTMLFieldSetElement, input: Record<string, unknown>) {
	const updates = new Map<HTMLInputElement | HTMLTextAreaElement, string>();
	for (const [key, value] of Object.entries(input)) {
		if (key === 'topic') {
			continue;
		}
		if (!Object.hasOwn(INQUIRY_FIELDS, key) || typeof value !== 'string') {
			return { error: 'Only provide the listed form fields.' };
		}
		const field = fields.querySelector<HTMLInputElement | HTMLTextAreaElement>(
			`#inquiry-${key}`
		);
		if (!(field && validField(key, value, field.maxLength))) {
			return { error: `Check the ${key} field.` };
		}
		if (field.value && field.value !== value) {
			return {
				error: 'The form already contains a different draft. Leave it for the user to edit.',
			};
		}
		updates.set(field, value);
	}
	return updates;
}

export function webInquiryTool(form: HTMLFormElement): WebMcpTool {
	const choices = Array.from(
		form.querySelectorAll<HTMLInputElement>('input[name="intent"], input[name="topic"]')
	);
	const topics = choices.map(({ value }) => value);
	const { topic, name, email, organization, message } = INQUIRY_FIELDS;
	const properties = {
		topic: { ...topic, enum: topics },
		name,
		email,
		...(form.querySelector('#inquiry-organization') ? { organization } : {}),
		message,
	};

	function fill(input: unknown) {
		if (!isRecord(input)) {
			return { error: 'Provide the inquiry fields.' };
		}
		const choice = choices.find(({ value }) => value === input.topic);
		if (!choice) {
			return {
				error: 'Choose a topic on this form or use hotaisle_contact_team to open the right form.',
			};
		}
		const fields = form.querySelector('fieldset');
		if (form.hidden || !fields || fields.disabled) {
			return { error: 'The form is not available. Nothing was filled.' };
		}
		const updates = draftUpdates(fields, input);
		if ('error' in updates) {
			return updates;
		}
		if (choice.type === 'radio' && !choice.checked) {
			if (fields.querySelector('textarea')?.value) {
				return {
					error: 'The form already has a message for another topic. Leave it for the user to edit.',
				};
			}
			choice.checked = true;
		}
		for (const [field, value] of updates) {
			field.value = value;
		}
		const first =
			fields.querySelector<HTMLElement>(':required:invalid') ??
			fields.querySelector('textarea');
		first?.focus({ preventScroll: true });
		form.scrollIntoView({ block: 'center' });
		return {
			filled: true,
			sent: false,
			content:
				'The form is ready for the user to review, edit and send. Do not submit it for them.',
		};
	}

	return {
		name: 'hotaisle_fill_inquiry',
		description:
			'Fill the visible Hot Aisle form for the user to review and send. Only include known details. Leave missing fields for the user. Never include secrets or confidential information. This does not send anything.',
		inputSchema: {
			type: 'object',
			properties,
			required: ['topic'],
			additionalProperties: false,
		},
		annotations: { readOnlyHint: false },
		execute: (input, options) =>
			Promise.resolve(options?.signal?.aborted ? { error: 'Cancelled.' } : fill(input)),
	};
}
