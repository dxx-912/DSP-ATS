// How a cutoff turns into who moves on. Used by the cut screen. The database checks the
// same rule again: anyone not chosen by hand has to follow the ranking.

export type Ranked = { id: string; score: number };
export type Choice = "in" | "out" | "undecided";
export type Plan<T extends Ranked> = {
  rows: { row: T; rank: number; choice: Choice; byHand: boolean; tied: boolean }[];
  in: number;
  out: number;
  undecided: number;
  // The score the cutoff lands in the middle of, if it does.
  tie: number | null;
};

export const byScore = (a: Ranked, b: Ranked) => b.score - a.score;

// `rows` must be sorted by score, highest first. A tie at the cutoff is never broken
// here: those people stay undecided until an admin chooses for each.
export function planCut<T extends Ranked>(rows: T[], cutoff: number, byHand: ReadonlyMap<string, boolean>): Plan<T> {
  const line = rows[cutoff - 1]?.score;
  const tie = cutoff > 0 && cutoff < rows.length && rows[cutoff].score === line ? line : null;
  const count = { in: 0, out: 0, undecided: 0 };
  let rank = 0;
  const planned = rows.map((row, i) => {
    if (i === 0 || row.score !== rows[i - 1].score) rank = i + 1;
    const hand = byHand.get(row.id);
    const choice: Choice =
      hand !== undefined ? (hand ? "in" : "out")
      : row.score === tie ? "undecided"
      : i < cutoff ? "in" : "out";
    count[choice]++;
    return { row, rank, choice, byHand: hand !== undefined, tied: row.score === tie };
  });
  return { rows: planned, ...count, tie };
}

// Where the cut screen starts when a cut was already saved.
export function fromDecisions(rows: Ranked[], decisions: { rushee_id: string; advance: boolean; by_hand: boolean }[]) {
  const byHand = new Map(decisions.filter((d) => d.by_hand).map((d) => [d.rushee_id, d.advance]));
  const auto = new Set(decisions.filter((d) => d.advance && !d.by_hand).map((d) => d.rushee_id));
  const lowest = Math.min(...rows.filter((r) => auto.has(r.id)).map((r) => r.score));
  return { cutoff: auto.size ? rows.filter((r) => r.score >= lowest).length : 0, byHand };
}
