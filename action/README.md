# RepoMind structure check

Fails a pull request that adds an import cycle or a broken import, and marks the line that did it. The job summary shows what changed structurally, with a diagram.

```yaml
name: structure
on: pull_request
permissions:
  contents: read
jobs:
  repomind:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # the base branch is needed to compare with
      - uses: SahilSahu731/repomind/action@main
```

| Input          | Default                                       | Meaning                                        |
| -------------- | --------------------------------------------- | ---------------------------------------------- |
| `base`         | the pull request's base branch, else `HEAD~1` | Git ref to compare with                        |
| `directory`    | `.`                                           | Folder to check                                |
| `max-findings` | `0`                                           | Fail only when there are more errors than this |
| `summary`      | `true`                                        | Write the structure changes to the job summary |
| `version`      | `latest`                                      | Version of the `repomind` npm package          |

Warnings, such as a copied function or an oversized file, show up as annotations but never fail the check. The action needs no secrets and sends your code nowhere: the analysis runs on the runner.

For repeatable builds, set `version` to an exact version and pin the action to a commit.
