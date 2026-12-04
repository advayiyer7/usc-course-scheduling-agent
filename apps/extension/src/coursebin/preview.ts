import { z } from "zod";
import {
  planningContext,
  proposalInput,
  protectConstraints,
  type Proposal,
} from "../../../../packages/contracts/src/companion.js";
import { sectionId } from "../../../../packages/contracts/src/coursebin.js";

const finding = z.object({
  code: z.string().max(100),
  message: z.string().max(4000),
});
const preview = z.object({
  ticket: z.string().uuid(),
  expires_at: z.number().int().positive(),
  selection: proposalInput,
  sections: z
    .array(
      z.object({
        section_id: sectionId,
        course_code: z.string().min(1).max(100),
        type: z.string().min(1).max(100),
        meetings: z.array(z.string().max(1000)).max(100),
      }),
    )
    .min(1)
    .max(100),
  blockers: z.array(finding).max(10000),
  warnings: z.array(finding).max(10000),
  already_present: z.array(sectionId).max(100),
});

/** A confirmation must show precisely the selection that requested its ticket. */
export function parseCoursebinPreview(
  raw: unknown,
  draft: Proposal,
  context: z.infer<typeof planningContext>,
) {
  const parsed = preview.safeParse(raw);
  const expected = protectConstraints(draft.selection, context);
  if (!parsed.success)
    throw new Error(
      "The coursebin review could not be verified. Request a new review.",
    );
  const value = parsed.data;
  const ids = value.sections.map((section) => section.section_id);
  if (
    JSON.stringify(value.selection) !== JSON.stringify(expected) ||
    ids.length !== expected.section_ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !expected.section_ids.includes(id)) ||
    new Set(value.already_present).size !== value.already_present.length ||
    value.already_present.some((id) => !ids.includes(id))
  )
    throw new Error(
      "The coursebin review differs from your exact plan. Request a new review before confirming.",
    );
  return value;
}
