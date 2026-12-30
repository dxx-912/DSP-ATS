// Shared by the form and the server. No server imports here.

export const FILE_KINDS = ["resume", "transcript"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Answers = Record<string, string>;
export type SaveReply = { status: "saved" } | { status: "refused"; message: string };

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// What to tell the rushee when the database refuses. Null means it was not a refusal, so
// it is worth trying again.
export function refusal(message: string): string | null {
  if (/already submitted/i.test(message)) return "This application is already submitted. Reload the page.";
  if (/deadline has passed/i.test(message)) return "The deadline has passed.";
  if (/answer every question/i.test(message)) return "Answer every question before you submit.";
  if (/too long/i.test(message)) return "One of your answers is too long.";
  if (/add your resume/i.test(message)) return "Add your resume before you submit.";
  if (/add your transcript/i.test(message)) return "Add your transcript before you submit.";
  if (/not open|invalid answers/i.test(message)) return "Your application cannot be changed right now. Reload the page.";
  if (/someone else|permission denied|jwt/i.test(message)) return "You are signed out. Sign in again to continue.";
  return null;
}
