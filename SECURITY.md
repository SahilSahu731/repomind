# Security policy

## Report a vulnerability

Report it privately through [GitHub's private vulnerability reporting](https://github.com/SahilSahu731/repomind/security/advisories/new). Please don't open a public issue.

Include what you found, how to reproduce it, and what an attacker could do with it. A small repository or archive that triggers the problem helps a lot.

- You'll get a reply within 3 business days.
- Please don't test against other people's data or private repositories. Use your own, or run RepoMind locally.
- Tell us if you'd like to be credited when the fix is published.

There is no bug bounty.

## Supported versions

Fixes go into the latest release of each npm package.

## What we care about most

RepoMind reads repositories it doesn't trust, so these are always in scope:

- Running code from an analyzed repository. RepoMind must only ever parse files, never execute, install or `require()` them.
- Reading or writing outside the analyzed folder, through links, `..` paths or crafted archives.
- Script or markup injection through file names, in the map or in exported SVG, Mermaid and Markdown.
- Reaching the local server (`repomind open`, `live`) from another machine or website, or without its token.
- Seeing a private repository's map without access to the repository.
