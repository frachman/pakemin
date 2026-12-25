# Security Policy

## Supported Versions

Security fixes go into the latest release published on [npm](https://www.npmjs.com/package/pakemin). While Pakemin is pre-1.0, earlier releases do not receive separate fixes; upgrade to the latest release instead.

## Report a Vulnerability

Report it privately through GitHub: [open a private vulnerability report](https://github.com/frachman/pakemin/security/advisories/new). You need a GitHub account. Do not describe the vulnerability in a public issue, pull request, or discussion.

Please include:

- The output of `pakemin --version`, `node --version`, and `git --version`, and your operating system.
- The command you ran, and a minimal repository or manifest that shows the problem.
- What you expected and what happened.

Remove credentials and private project content first. Test only on repositories you own or have permission to test.

Pakemin is maintained by one person, so there is no guaranteed response time. The maintainer discusses the report with you in the private advisory and publishes details after a fixed version is released.

## What to Report

Examples of vulnerabilities:

- `pakemin check` reports `pass` for a change that breaks a rule in the baseline commit.
- `pakemin init` or `pakemin adapters generate` writes outside the target directory.
- Checking a repository runs code from that repository.

The [documented limits](docs/reference/cli.md#limits) of `check` and the setup requirements in the [CI guide](docs/getting-started/ci.md) are known. Report a way around them that the documentation does not describe. For other bugs, open a [public issue](https://github.com/frachman/pakemin/issues).
