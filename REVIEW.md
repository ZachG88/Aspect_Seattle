# Review checklist

For every pull request into `dev`. The reviewer must not have written the code. Check the diff against [README.md](README.md) and [docs/data-sources.md](docs/data-sources.md).

## Checks

**Bugs**
- [ ] The code does what the PR says, including for empty, missing and repeated data.
- [ ] Re-running ingestion creates no duplicates, and a failed refresh keeps the old data.

**Metrics**
- [ ] Each metric counts what its label says, using columns confirmed in `docs/data-sources.md` and allowing for that dataset's caveats.
- [ ] Every number shows its source, time window and last update.
- [ ] Every number has a comparison, or the PR says it is still to come in step 4 of the README's build order.
- [ ] The site and summary show no number that is missing from the API.
- [ ] The site says what the data misses, and there is no overall neighborhood score.
- [ ] No data, columns or results are invented. Gaps are stated.

**Tests**
- [ ] New behavior is tested, and every metric is tested against a small, hand-checked fixture.
- [ ] Tests do not use live websites.
- [ ] No test was weakened or deleted to make it pass.

**Security and privacy**
- [ ] No secrets are committed. New variables are listed in `.env.example`.
- [ ] Outside input is validated, and SQL uses parameters.
- [ ] No names or views of individual people or households. Fire and medical calls appear only as area totals.
- [ ] Data terms are followed.

**Scope**
- [ ] The PR does one task, stays within version 1 and adds no paid service.
- [ ] The PR says what changed, how it was tested and what to check by hand.
- [ ] The README's Current status section, including its last-updated line, will be correct once this PR merges.

## Findings

Post findings on the PR, each with the file and line, what goes wrong and how serious it is:

- **Serious:** a bug, wrong metric, missing test for new behavior, weakened or deleted test, test that uses a live website, invented data, security or privacy problem, breach of the data terms or a README principle, or work outside the PR's task or version 1. Must be fixed before merging.
- **Minor:** anything else. Does not block merging.

If there are none, say so. Name anything you could not check.

## Branches and merging

- Branch from `dev` and open pull requests into `dev`, never `main`.
- Merge into `dev` only when CI passes and no serious findings remain.
- After two failed fix rounds, stop and ask Zach.
- Always ask Zach before merging changes to database migrations, CI, dependencies, secrets, metric definitions, or data terms and privacy.
- At each milestone, open a `dev`-to-`main` PR with a plain summary, known risks and a short list of things for Zach to try. Only Zach merges it.
