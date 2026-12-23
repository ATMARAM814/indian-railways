/**
 * Half-Yearly Rolling Tenure Utility (Dynamic for all years, IST Asia/Kolkata)
 *
 * Indian Railways Operational Calendar:
 *   - Real calendar 1 Jan Y  .. 30 Jun Y  -> Active system tenure is (Y - 1, Phase 2) [1 Jul (Y-1) .. 31 Dec (Y-1)]
 *   - Real calendar 1 Jul Y  .. 31 Dec Y  -> Active system tenure is (Y,     Phase 1) [1 Jan Y     .. 30 Jun Y]
 *
 * Scheduling, attempting, evaluating, approving, counseling, reports, and dashboards
 * ALL operate strictly on the active (previous) tenure for the entire 6 months.
 */

const { AsyncLocalStorage } = require("async_hooks");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const tenureStorage = new AsyncLocalStorage();

/**
 * Returns the tenure scoped to the current HTTP request (from ?tenureYear=&tenurePhase=),
 * or falls back to the currently active IST tenure if called outside a request.
 */
function getRequestTenure() {
  return tenureStorage.getStore() || getActiveTenure();
}

/**
 * Express middleware that resolves and attaches the request's viewing tenure.
 * Current/future unstarted calendar phases are automatically rejected and replaced
 * with the active tenure.
 */
function tenureContextMiddleware(req, res, next) {
  const tenure = resolveRequestedTenure(req.query);
  req.tenure = tenure;
  res.setHeader("X-Active-Tenure", getActiveTenure().key);
  res.setHeader("X-Selected-Tenure", tenure.key);
  tenureStorage.run(tenure, () => next());
}

function getIstComponents(date = new Date()) {
  const istDate = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: istDate.getUTCFullYear(),
    month: istDate.getUTCMonth() + 1, // 1..12
    day: istDate.getUTCDate(),
  };
}

function getTenureDateRange(year, phase) {
  const y = Number(year);
  const p = Number(phase);
  if (p === 1) {
    return {
      startDate: `${y}-01-01`,
      endDate: `${y}-06-30`,
      periodLabel: `1 Jan ${y} – 30 Jun ${y}`,
      windowLabel: `1 Jul ${y} – 31 Dec ${y}`,
    };
  }
  return {
    startDate: `${y}-07-01`,
    endDate: `${y}-12-31`,
    periodLabel: `1 Jul ${y} – 31 Dec ${y}`,
    windowLabel: `1 Jan ${y + 1} – 30 Jun ${y + 1}`,
  };
}

function formatTenureObject(year, phase, isActive = false) {
  const y = Number(year);
  const p = Number(phase);
  const range = getTenureDateRange(y, p);
  return {
    year: y,
    phase: p,
    key: `${y}-P${p}`,
    label: `Phase ${p} · ${y}`,
    fullLabel: `Phase ${p}, ${y} (${range.periodLabel})`,
    ...range,
    isActive,
    isReadOnly: !isActive,
  };
}

/**
 * Returns the currently ACTIVE working tenure based on IST clock.
 */
function getActiveTenure(date = new Date()) {
  const { year, month } = getIstComponents(date);
  if (month >= 7) {
    // Jul..Dec Y => Active tenure is (Y, Phase 1)
    return formatTenureObject(year, 1, true);
  }
  // Jan..Jun Y => Active tenure is (Y - 1, Phase 2)
  return formatTenureObject(year - 1, 2, true);
}

/**
 * Checks whether (year, phase) is strictly the currently active tenure.
 */
function isActiveTenure(year, phase, date = new Date()) {
  const active = getActiveTenure(date);
  return Number(year) === active.year && Number(phase) === active.phase;
}

/**
 * Checks whether (year, phase) is strictly in the past (closed) or equal to active.
 * Current/future unstarted calendar phases are NEVER allowed.
 */
function isAllowedTenure(year, phase, date = new Date()) {
  const y = Number(year);
  const p = Number(phase);
  if (!Number.isInteger(y) || (p !== 1 && p !== 2)) return false;
  const active = getActiveTenure(date);
  return y < active.year || (y === active.year && p <= active.phase);
}

/**
 * Parses tenure from Express req.query or returns the active tenure.
 * Rejects future/unstarted tenures by falling back to active tenure.
 */
function resolveRequestedTenure(query = {}, date = new Date()) {
  const active = getActiveTenure(date);
  const rawYear = query.tenureYear ?? query.year;
  const rawPhase = query.tenurePhase ?? query.phase;

  if (rawYear !== undefined && rawYear !== "" && rawPhase !== undefined && rawPhase !== "") {
    const y = Number(rawYear);
    const p = Number(rawPhase);
    if (isAllowedTenure(y, p, date)) {
      return formatTenureObject(y, p, y === active.year && p === active.phase);
    }
  }
  return active;
}

/**
 * Asserts a DB record belongs to the currently active tenure (pure in-memory check, 0 DB queries).
 */
function assertRecordInActiveTenure(record, entityLabel = "record") {
  if (!record) return;
  const active = getActiveTenure();
  if (
    record.tenure_year != null &&
    record.tenure_phase != null &&
    (Number(record.tenure_year) !== active.year || Number(record.tenure_phase) !== active.phase)
  ) {
    const err = new Error(
      `This ${entityLabel} belongs to a closed tenure (Phase ${record.tenure_phase}, ${record.tenure_year}) and cannot be modified.`
    );
    err.statusCode = 403;
    throw err;
  }
}

module.exports = {
  getActiveTenure,
  getRequestTenure,
  tenureContextMiddleware,
  getTenureDateRange,
  formatTenureObject,
  isActiveTenure,
  isAllowedTenure,
  resolveRequestedTenure,
  assertRecordInActiveTenure,
};
