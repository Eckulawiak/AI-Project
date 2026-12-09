// Every time limit for slow outside services in one place, so they can be
// tuned together. The school server is slower than a laptop, so these are
// longer than they were (Dec 2026 test report). Set TIMEOUT_MULTIPLIER in
// BACKEND/.env (e.g. 1.5) to stretch them all without a code change.
//
// Keep the AI totals under Nginx's proxy_read_timeout (120 s in the
// deployment guide), or Nginx gives up on the request first.

const multiplier = (() => {
  const n = Number(process.env.TIMEOUT_MULTIPLIER);
  return Number.isFinite(n) && n > 0 ? n : 1;
})();

// Whole milliseconds: AbortSignal.timeout rejects fractions.
const ms = (base: number) => Math.floor(base * multiplier);

export const TIMEOUTS = {
  // AI gateway defaults: per model (was 15 s) and for the whole cascade
  // (was unlimited, which could outlast Nginx)
  aiModel: ms(30_000),
  aiTotal: ms(100_000),
  // resume bullet points, per model (was 20 s) and in total (was 45 s)
  resumeModel: ms(35_000),
  resumeTotal: ms(100_000),
  // AI roadmap skill suggestions: long JSON from slow free models,
  // per model (was 40 s) and in total (was unlimited)
  skillSuggestModel: ms(60_000),
  skillSuggestTotal: ms(110_000),
  // internship listings and O*NET career data (was 8 s)
  externalApi: ms(15_000),
};
