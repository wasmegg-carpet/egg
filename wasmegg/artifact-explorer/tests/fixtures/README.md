# Plan fixtures

- `ascension-plan.json`: an ascension planner plan, limited to the fields
  `lib/mission-optimizer/plan/read.ts` looks at.
- `solved-visits.json`: the answers for its two Humility visits, as
  `projectSolvedVisit` (`lib/mission-optimizer/plan/write.ts`) hands them to the
  planner to stage.

Both halves are tested against these same two files: `tests/unit/plan-visits.spec.ts`
here, and `humilityMissions.spec.ts`, `humilityOptimizer.spec.ts` and
`humilityOptimizerEngine.spec.ts` in `wasmegg/ascension-planner/src/lib`. Neither file is
generated: a change to what crosses is made to both by hand, or the matching spec fails.
