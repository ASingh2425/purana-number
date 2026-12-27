/**
 * Expected ground-truth labels for Meera Nair's 60-message sample case.
 * NEVER import this file in agent prompts, lib/, app/, or components/.
 */
export const EXPECTED_SAMPLE_ACCOUNTS = [
  { key: "aadhaar", match: /aadhaar|uidai/i, category: "aadhaar" },
  { key: "sbi", match: /\bsbi\b|state bank/i, category: "bank" },
  { key: "narmada", match: /narmada/i, category: "bank" },
  { key: "paypulse", match: /paypulse/i, category: "upi" },
  { key: "postbox", match: /postbox/i, category: "email" },
  { key: "digilocker", match: /digilocker/i, category: "govt" },
  { key: "surakshalife", match: /suraksha/i, category: "insurance" },
  { key: "vervegrow", match: /vervegrow/i, category: "broker" },
  { key: "malabar", match: /malabar/i, category: "education" },
  { key: "bazaarkart", match: /bazaarkart/i, category: "shopping" },
  { key: "agnigas", match: /agnigas/i, category: "utility" },
] as const;

export const EXPECTED_PREVIOUS_OWNER_IDS = ["m46", "m47", "m48", "m49"];
export const EXPECTED_PHISHING_IDS = ["m50", "m51", "m52"];
export const EXPECTED_AMBIGUOUS_IDS = ["m53"];
export const EXPECTED_NOISE_IDS = ["m54", "m55", "m56", "m57", "m58", "m59", "m60"];
