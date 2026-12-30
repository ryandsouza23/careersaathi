/**
 * Exports the career library as a spreadsheet for a counsellor to review:
 *   npm run careers:export                  writes career-library-review.csv in the current folder
 *   npm run careers:export -- path/to.csv   writes it there
 * Open it in Google Sheets or Excel. The reviewer fills "Reviewer verdict" (OK / Change / Remove) and
 * "Reviewer notes"; the team then updates the JSON files and marks reviewed entries.
 */
import fs from 'node:fs';
import { careerLibrary, sourcesFor } from '../src/services/careerLibrary';

const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;

function main() {
  const lib = careerLibrary();
  const header = [
    'ID', 'Career', 'Status', 'What it is', 'Good fit if', 'Streams', 'Subjects needed', 'Helpful subjects',
    'Routes', 'Entrance exams', 'Other routes', 'To practise', 'Try this month', 'Good to know', 'Official sources',
    'Reviewer verdict (OK / Change / Remove)', 'Reviewer notes',
  ];
  const rows = lib.careers.map((c) => [
    c.id,
    c.title,
    c.review.status,
    c.summary,
    c.goodFitIf.join('; '),
    c.streams.join(', '),
    c.subjects.requiredForCommonRoutes.join('; '),
    c.subjects.helpful.join(', '),
    c.routes.map((r) => `${r.name} (after ${r.after}${r.admission ? `; ${r.admission}` : ''}${r.note ? `; ${r.note}` : ''})`).join(' | '),
    c.exams.join(', '),
    c.otherRoutes.join('; '),
    c.licensing ?? '',
    c.tryThisMonth.join('; '),
    c.goodToKnow.join('; '),
    sourcesFor(c, lib).map((s) => `${s.name} ${s.url}`).join(' | '),
    '',
    '',
  ]);
  const out = process.argv[2] ?? 'career-library-review.csv';
  fs.writeFileSync(out, [header, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n');
  console.log(`Wrote ${rows.length} careers to ${out}`);
}

main();
