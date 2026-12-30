# Career knowledge library

Checked, India-specific facts about careers. The AI looks entries up here before it answers:

- **During a call**, the `career_insight` tool adds the matching entries (up to three) to its question,
  so routes, exams and subjects come from this library instead of the model's memory.
- **After a call**, the analysis gets the entries for careers mentioned in the call, and each
  recommended career gets the library's **official links**. Links the AI writes itself are removed
  unless they are on the official list.

```
knowledge/
  sources.json          official sources (one place for every link)
  careers/*.json        one file per area, one entry per career
```

## What an entry holds

| Field | What to write |
|---|---|
| `id` | Lowercase with hyphens, never changed once used (`software-engineer`) |
| `title`, `aliases` | The name, plus names students use, including Hindi/Hinglish (`vakil`) |
| `cluster` | One of: science_research, health, engineering_tech, design_arts, media_performing, business_finance, law_public_service, education_communication, sports_fitness, vocational, agriculture_environment |
| `summary`, `dayToDay` | What the work is, in words a 14-year-old understands |
| `goodFitIf` | Interests and traits that often go with enjoying it (never requirements) |
| `streams`, `subjects` | Class 11-12 streams; subjects that help and any the common routes require |
| `skills` | Skills to build |
| `routes`, `exams`, `otherRoutes` | Main education routes in India in general terms; exams by name; diplomas, ITI, apprenticeships |
| `licensing` | Registration needed to practise, if any |
| `tryThisMonth` | Small, safe things a school student can try now |
| `goodToKnow` | Myths to correct gently |
| `keywords` | Words that should find this entry |
| `related` | Ids of related careers |
| `sources` | Ids from `sources.json` |
| `review` | `draft` until a counsellor checks it (see below) |

## Rules

1. **Stable facts only.** No fees, salaries, cut-offs, seat counts, percentages or years. They change
   every year; the AI tells students to check them on the official source. The checker refuses them.
2. **Official sources only**: government bodies, regulators, statutory institutes, the body that runs
   an exam. No coaching sites, blogs or news. Add a source to `sources.json` once, then refer to its id.
3. **General routes, not promises.** "Admission through NEET-UG", not detailed eligibility rules.
4. **Plain, encouraging words.** No career is "only for toppers".

## Commands (in the `backend` folder)

```bash
npm run careers:check                # checks every entry; run after any edit
npm run careers:check -- --links     # also opens every official link (needs internet)
npm run careers:export               # writes career-library-review.csv for a reviewer
```

The tests also run the checker, so a broken entry fails the test run.

## Review by a counsellor

Every entry starts as `"review": { "status": "draft" }`, written by the team with AI help. The AI
already uses drafts, but tells itself they are unreviewed. To review:

1. Run `npm run careers:export` and share the spreadsheet with the counsellor.
2. They mark each row **OK**, **Change** or **Remove**, with notes.
3. Make the changes in the JSON. For each approved entry, set:
   ```json
   "review": { "status": "reviewed", "reviewedBy": "Name, role", "reviewedOn": "YYYY-MM-DD" }
   ```
4. Run `npm run careers:check`, commit, and the next deploy uses it.

Review the whole library at least once a year, and whenever an exam or regulator changes.
