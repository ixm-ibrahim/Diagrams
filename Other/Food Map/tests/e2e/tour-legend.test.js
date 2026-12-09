import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp, waitFor } from '../lib/app-driver.js';

const LONG = { timeout: 240000 };

const scoreNote = (app) => app.$('#legend .legend-score-note');

/* What the color guide says about Score mode ("true" while something is
 * ranked), once it says anything. */
const ranksShown = (app) => (scoreNote(app) ? scoreNote(app).dataset.scoreRanks : null);

const tableRows = (app) => app.$$('.data-table tbody tr');

/* Whether the table tints its rows by score. The table decides that by
 * itself, so the color guide agreeing with it is not the guide agreeing with
 * its own arithmetic. */
async function tableTinted(app, expected) {
  // Time for the table to repaint first: rows that are untinted only because
  // they have not been redrawn yet would otherwise pass for "untinted".
  await app.settle();
  await waitFor(() => {
    const rows = tableRows(app);
    return rows.length > 0 && rows.some(row => row.classList.contains('is-scored')) === expected;
  }, { label: `the table rows to be ${expected ? 'tinted' : 'untinted'}` });
}

test('in Score mode the color guide says whether anything is ranked, and agrees with the table', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    const nutrient = Object.keys(app.get('thresholds'))[0];
    const start = app.get('thresholds')[nutrient];
    const narrowed = { ...app.get('thresholds'), [nutrient]: { min: start.min, max: (start.min + start.max) / 2 } };
    const widened = { ...app.get('thresholds'), [nutrient]: { min: start.min, max: start.max * 2 + 1 } };

    // No slider moved: nothing to rank by, and the guide says what to do.
    app.set({ thresholdMode: 'score', view: 'table' });
    await waitFor(() => ranksShown(app) !== null, { label: 'the color guide to show Score mode' });
    assertEqual(ranksShown(app), 'false', 'with no slider moved nothing is ranked');
    assert(/move a slider/i.test(scoreNote(app).textContent), `the guide says to move a slider (got: ${scoreNote(app).textContent})`);
    assert(!/\bRMS\b/.test(app.$('#legend').textContent), 'the guide no longer describes the old scoring');
    assert(app.$('#legend .legend-gradient.is-idle') !== null, 'the gradient is shown as not in use');
    await tableTinted(app, false);

    // One slider pulled in: ranked, by that slider only.
    app.set({ thresholds: narrowed });
    await waitFor(() => ranksShown(app) === 'true', { label: 'the color guide to say the items are ranked' });
    assert(/sliders you moved/i.test(scoreNote(app).textContent), `the guide says only moved sliders count (got: ${scoreNote(app).textContent})`);
    assert(app.$('#legend .legend-gradient.is-idle') === null, 'the gradient is in use');
    await tableTinted(app, true);

    // The other unit has its own sliders, and none of those was moved.
    app.set({ nutrientUnit: 'serving' });
    await waitFor(() => ranksShown(app) === 'false', { label: 'the color guide to follow the unit' });
    await tableTinted(app, false);
    app.set({ nutrientUnit: '100g' });
    await waitFor(() => ranksShown(app) === 'true', { label: 'the color guide to follow the unit back' });
    await tableTinted(app, true);

    // A range wider than the slider's own is not a preference either.
    app.set({ thresholds: widened });
    await waitFor(() => ranksShown(app) === 'false', { label: 'the color guide to ignore a widened range' });
    await tableTinted(app, false);

    // The way out of Score mode names the colors the dots go back to, in the
    // guide's own words for its two schemes, here and in the thresholds section.
    const restoreTitle = (scope) => app.$(`${scope} .threshold-restore-coloring`).title;
    for (const [scheme, word, other] of [['rgb', 'A/P/D', 'Food group'], ['food_group', 'Food group', 'A/P/D']]) {
      app.set({ colorScheme: scheme });
      await app.settle(150);
      for (const scope of ['#legend', '#section-thresholds']) {
        const title = restoreTitle(scope);
        assert(title.includes(word) && !title.includes(other) && /Filter/.test(title),
          `${scope}, ${scheme} scheme: the hover text names its colors (got: ${title})`);
      }
    }

    // The way out of Score mode that the panel offers.
    app.click('#legend .threshold-restore-coloring');
    assertEqual(app.get('thresholdMode'), 'filter', 'the button switches back to Filter mode');
    assert(scoreNote(app) === null && app.$('#legend .legend-scheme') !== null, 'the guide shows the color schemes again');
    app.assertHealthy('after the Score mode checks');
  });
}, LONG);
