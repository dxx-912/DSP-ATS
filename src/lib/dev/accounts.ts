// Seeded accounts the dev role switcher offers. Shared by scripts/seed.ts and the switcher.
// Local development only. These users exist only in the local seed.
export const DEV_ACCOUNTS = [
  { role: "Admin", email: "seed.admin001@g.ucla.edu", note: "Runs the cycle" },
  { role: "Active", email: "seed.active020@g.ucla.edu", note: "Approved member" },
  { role: "New initiate", email: "seed.active001@g.ucla.edu", note: "Active, makes rejection calls" },
  { role: "Pending", email: "seed.pending001@g.ucla.edu", note: "Waiting for approval" },
  { role: "Rushee", email: "seed.rushee001@g.ucla.edu", note: "Registered, has a photo" },
  { role: "Rushee", email: "seed.rushee195@g.ucla.edu", note: "Registered, no photo yet" },
  { role: "New user", email: "seed.new001@g.ucla.edu", note: "Signed in, no role yet" },
] as const;

export const SEED_EMAIL = /^seed\.[a-z]+\d{3}@g\.ucla\.edu$/;
