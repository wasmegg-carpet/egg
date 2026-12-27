# Regression specs

Each spec pins one defect found by deliberately trying to break the optimizer, and is named for it: `sol-` for the solver,
`sta-` for the store, the page and the worker client. The ids are cited from the code and from
`lib/mission-optimizer/solver/SPEC.md` where a fix would otherwise look arbitrary. A spec states the behaviour that is
right, so all of them pass; the gaps in the numbering are suspected defects that were not reproduced, belonged to a
feature that has since been removed, or are held by a unit spec.
