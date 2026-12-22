/** Changing a snapshot must never silently edit the student's chosen plan. */
export function assertPlannerSelectionPresent(
  expected: { courseCodes: string[]; sectionIds: string[] },
  data: {
    courses: { code: string; aliases: string[] }[];
    sections: { id: string }[];
  },
) {
  const missingCourses = expected.courseCodes.filter(
    (code) =>
      !data.courses.some(
        (course) => course.code === code || course.aliases.includes(code),
      ),
  );
  const missingSections = expected.sectionIds.filter(
    (id) => !data.sections.some((section) => section.id === id),
  );
  if (missingCourses.length || missingSections.length)
    throw new Error(
      `The newer snapshot is missing ${[
        missingCourses.length ? `courses ${missingCourses.join(", ")}` : "",
        missingSections.length ? `sections ${missingSections.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join(
          " and ",
        )}. Your plan was kept unchanged. Review or remove these choices explicitly before loading that snapshot.`,
    );
}
