const assert = require('node:assert/strict');

const TITLE_PREFIX = '[Maintenance Alert] Refresh token cleanup candidates exceeded threshold';
const BREACH_MARKER = '[maintenance-breach]';
const RECOVERY_MARKER = '[maintenance-recovery]';

function pickRecentIssue(issues, nowIso, cooldownHours = 24) {
  const nowMs = Date.parse(nowIso);
  const cooldownMs = cooldownHours * 60 * 60 * 1000;

  const sameAlertIssues = issues.filter(issue => issue.title.startsWith(TITLE_PREFIX));
  const newestFirst = [...sameAlertIssues].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );

  return newestFirst.find(issue => (nowMs - Date.parse(issue.created_at)) < cooldownMs) || null;
}

function pickSameTitleIssue(issues, title) {
  const newestFirst = [...issues].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
  return newestFirst.find(issue => issue.title === title) || null;
}

function countRecoveriesSinceLatestBreach(issueBody, comments) {
  const eventBodies = [
    typeof issueBody === 'string' ? issueBody : '',
    ...comments.map(comment => (typeof comment.body === 'string' ? comment.body : '')),
  ];

  let lastBreachIndex = -1;
  eventBodies.forEach((body, index) => {
    if (body.includes(BREACH_MARKER)) {
      lastBreachIndex = index;
    }
  });

  return eventBodies
    .slice(lastBreachIndex + 1)
    .filter(body => body.includes(RECOVERY_MARKER)).length;
}

function run() {
  const now = '2026-03-12T10:00:00.000Z';
  const title = `${TITLE_PREFIX} (12000 > 10000)`;

  const issues = [
    {
      number: 101,
      title,
      created_at: '2026-03-11T01:00:00.000Z',
    },
    {
      number: 202,
      title,
      created_at: '2026-03-12T08:00:00.000Z',
    },
    {
      number: 303,
      title: '[Maintenance Alert] Other alert',
      created_at: '2026-03-12T09:00:00.000Z',
    },
  ];

  // Most recent within cooldown should be selected.
  assert.equal(pickRecentIssue(issues, now)?.number, 202);

  // When there is no issue in cooldown, selection should be null.
  assert.equal(
    pickRecentIssue(
      [
        {
          number: 404,
          title,
          created_at: '2026-03-10T08:00:00.000Z',
        },
      ],
      now,
    ),
    null,
  );

  // Same-title selection outside cooldown should still pick newest matching issue.
  assert.equal(
    pickSameTitleIssue(
      [
        {
          number: 1,
          title,
          created_at: '2026-03-08T08:00:00.000Z',
        },
        {
          number: 2,
          title,
          created_at: '2026-03-09T08:00:00.000Z',
        },
      ],
      title,
    )?.number,
    2,
  );

  // Recovery count should ignore signals before latest breach marker.
  assert.equal(
    countRecoveriesSinceLatestBreach(
      `${BREACH_MARKER} Initial breach.`,
      [
        { body: `${RECOVERY_MARKER} Healthy run 1.` },
        { body: `${RECOVERY_MARKER} Healthy run 2.` },
        { body: `${BREACH_MARKER} Re-breach in cooldown.` },
        { body: `${RECOVERY_MARKER} Healthy run after re-breach.` },
      ],
    ),
    1,
  );

  console.log('maintenance issue-object simulation tests passed');
}

run();