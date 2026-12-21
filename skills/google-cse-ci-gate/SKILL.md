---
name: google-cse-ci-gate
description: Add a zero-dependency GitHub Actions CI gate that blocks regressions reintroducing deprecated Google Custom Search JSON API URLs before 2027-01-01.
---
# Google CSE CI Deprecation Gate
Add `cseshift scan . --fail-on-hits` to CI to exit with code 2 whenever deprecated `customsearch.googleapis.com` calls appear in pull requests.
