/**
 * Checks the career knowledge library (backend/knowledge):
 *   npm run careers:check              shape, ids, sources, related careers, no money/years/changing numbers
 *   npm run careers:check -- --links   also opens every official source link (needs internet)
 * Exits with an error when something needs fixing, so it can run before every change.
 */
import { readLibraryFiles, validateLibrary } from '../src/services/careerLibrary';

async function checkLinks(urls: { id: string; url: string }[]) {
  const broken: string[] = [];
  await Promise.all(
    urls.map(async ({ id, url }) => {
      try {
        let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(20_000) });
        // Some government sites refuse HEAD; try a normal request before calling it broken.
        if (!res.ok) res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
        if (!res.ok) broken.push(`${id}: ${url} answered ${res.status}`);
      } catch (err) {
        broken.push(`${id}: ${url} could not be opened (${(err as Error).message})`);
      }
    }),
  );
  return broken;
}

async function main() {
  const { problems, library } = validateLibrary(readLibraryFiles());
  const reviewed = library.careers.filter((c) => c.review.status === 'reviewed').length;
  console.log(`Career library: ${library.careers.length} careers (${reviewed} reviewed, ${library.careers.length - reviewed} drafts), ${library.sources.size} official sources.`);

  const unused = [...library.sources.keys()].filter((id) => !library.careers.some((c) => c.sources.includes(id)));
  if (unused.length) console.log(`Sources not used by any career yet: ${unused.join(', ')}`);

  if (process.argv.includes('--links')) {
    console.log('Opening every source link…');
    const broken = await checkLinks([...library.sources.values()]);
    if (broken.length) problems.push(...broken.map((b) => `link: ${b}`));
    else console.log('All source links opened.');
  }

  if (problems.length) {
    console.error(`\n${problems.length} problem(s) to fix:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('No problems found.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
