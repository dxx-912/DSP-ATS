import type { Enums } from "@/lib/database.types";
import type { Tone } from "@/components/ui";

export type ReleasedStatus = Enums<"released_status">;
export type InternalStatus = Enums<"rushee_internal_status">;
export type VotingState = Enums<"voting_state">;

// What rushees see. Labels are deliberately neutral.
export const RELEASED: Record<ReleasedStatus, { label: string; tone: Tone }> = {
  registered: { label: "Registered", tone: "purple" },
  invited_next_round: { label: "Invited", tone: "gold" },
  not_moving_forward: { label: "Not moving forward", tone: "neutral" },
  application_open: { label: "Application open", tone: "gold" },
  interview_booked: { label: "Interview booked", tone: "success" },
  final_decision: { label: "Final decision", tone: "purple" },
};

// Internal pipeline status. Member screens only.
export const INTERNAL: Record<InternalStatus, { label: string; tone: Tone }> = {
  active: { label: "In pipeline", tone: "success" },
  cut: { label: "Cut", tone: "neutral" },
  bid: { label: "Bid", tone: "gold" },
  no_bid: { label: "No bid", tone: "neutral" },
};

export const VOTING: Record<VotingState, { label: string; tone: Tone }> = {
  not_started: { label: "Not started", tone: "neutral" },
  open: { label: "Voting open", tone: "success" },
  closed: { label: "Voting closed", tone: "neutral" },
};

export const YEARS = ["First year", "Second year", "Third year", "Fourth year", "Fifth year or more"] as const;
export type Year = (typeof YEARS)[number];
