const assert = require('node:assert/strict');

const BREACH_MARKER = '[maintenance-breach]';
const RECOVERY_MARKER = '[maintenance-recovery]';

function selectBreachAction(openIssueCreatedAgesHours, cooldownHours = 24) {
  // If any open alert exists inside cooldown, comment instead of creating.
  const hasRecent = openIssueCreatedAgesHours.some(ageHours => ageHours < cooldownHours);
  if (hasRecent) {
    return 'comment-recent';
  }

  // If alerts exist but are outside cooldown, comment existing alert cycle.
  if (openIssueCreatedAgesHours.length > 0) {
    return 'comment-existing';
  }

  // Otherwise start a new alert cycle.
  return 'create-new';
}

function pickRecentIssueIndex(openIssueCreatedAgesHours, cooldownHours = 24) {
  const recent = openIssueCreatedAgesHours
    .map((ageHours, index) => ({ ageHours, index }))
    .filter(issue => issue.ageHours < cooldownHours)
    .sort((a, b) => a.ageHours - b.ageHours);

  return recent.length > 0 ? recent[0].index : -1;
}

function pickSameTitleIssueIndexOutsideCooldown(openIssueCreatedAgesHours, cooldownHours = 24) {
  const stale = openIssueCreatedAgesHours
    .map((ageHours, index) => ({ ageHours, index }))
    .filter(issue => issue.ageHours >= cooldownHours)
    .sort((a, b) => a.ageHours - b.ageHours);

  return stale.length > 0 ? stale[0].index : -1;
}

function countRecoveriesSinceLatestBreach(eventBodies) {
  let lastBreachIndex = -1;
  eventBodies.forEach((body, index) => {
    if (typeof body === 'string' && body.includes(BREACH_MARKER)) {
      lastBreachIndex = index;
    }
  });

  return eventBodies
    .slice(lastBreachIndex + 1)
    .filter(body => typeof body === 'string' && body.includes(RECOVERY_MARKER)).length;
}

function shouldCloseAfterCurrentHealthyRun(eventBodies, requiredRecoverySignals = 2) {
  const priorRecoveryCount = countRecoveriesSinceLatestBreach(eventBodies);
  const newCount = priorRecoveryCount + 1;
  return newCount >= requiredRecoverySignals;
}

function run() {
  // Cooldown policy: no existing alerts should create a new issue.
  assert.equal(selectBreachAction([]), 'create-new');

  // Cooldown policy: recent alert should receive a comment, not a new issue.
  assert.equal(selectBreachAction([2]), 'comment-recent');

  // Cooldown policy: only stale alerts should be commented for continuity.
  assert.equal(selectBreachAction([30, 72]), 'comment-existing');

  // Cooldown boundary: exactly 24h old alert is outside cooldown window.
  assert.equal(selectBreachAction([24]), 'comment-existing');

  // When multiple recent alerts exist, select the most recent one (smallest age).
  assert.equal(pickRecentIssueIndex([10, 2, 5]), 1);

  // Outside cooldown, pick newest stale alert for same-title continuity.
  assert.equal(pickSameTitleIssueIndexOutsideCooldown([72, 30, 24]), 2);

  // First healthy run after breach should not close.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Cleanup candidates exceeded threshold.`,
    ]),
    false,
  );

  // Second consecutive healthy run after breach should close.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Cleanup candidates exceeded threshold.`,
      `${RECOVERY_MARKER} Cleanup candidates are below threshold.`,
    ]),
    true,
  );

  // Historical recovery comments before a re-breach must not count toward closure.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Initial threshold breach.`,
      `${RECOVERY_MARKER} Healthy run 1.`,
      `${RECOVERY_MARKER} Healthy run 2.`,
      `${BREACH_MARKER} Threshold breached again.`,
    ]),
    false,
  );

  // After re-breach and one recovery, next healthy run should close.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Initial threshold breach.`,
      `${RECOVERY_MARKER} Healthy run 1.`,
      `${RECOVERY_MARKER} Healthy run 2.`,
      `${BREACH_MARKER} Threshold breached again.`,
      `${RECOVERY_MARKER} Healthy run after re-breach.`,
    ]),
    true,
  );

  // If no breach marker exists, still count from start and close only at required threshold.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${RECOVERY_MARKER} Healthy run 1.`,
    ]),
    true,
  );

  // Combined sequence: cooldown comment on re-breach resets streak, requiring two fresh healthy runs.
  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Initial threshold breach.`,
      `${RECOVERY_MARKER} Healthy run 1.`,
      `${RECOVERY_MARKER} Healthy run 2.`,
      `${BREACH_MARKER} Threshold breach re-detected within cooldown window.`,
    ]),
    false,
  );

  assert.equal(
    shouldCloseAfterCurrentHealthyRun([
      `${BREACH_MARKER} Initial threshold breach.`,
      `${RECOVERY_MARKER} Healthy run 1.`,
      `${RECOVERY_MARKER} Healthy run 2.`,
      `${BREACH_MARKER} Threshold breach re-detected within cooldown window.`,
      `${RECOVERY_MARKER} Healthy run after cooldown breach.`,
    ]),
    true,
  );

  console.log('maintenance lifecycle simulation tests passed');
}

run();