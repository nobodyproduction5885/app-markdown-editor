# Markdown Editor · Current scope

Write and preview single Markdown documents locally with desktop and browser components.

Desktop and browser components have different storage and file-access paths. Test opening, editing and restoring a disposable document in the selected mode.

## Validation boundaries

Start with the [source instructions](../README.md) and the [example or implementation](../offline/main.tsx). Compare the observed result with the expected behavior before relying on it.

Run `python scripts/check-public-source.py` with Python 3.10 or later for an offline link and inventory check. It does not install dependencies, start a service or validate application behavior.

## Test references

- [`tests/browser/product.spec.ts`](../tests/browser/product.spec.ts)
- [`tests/core.test.cjs`](../tests/core.test.cjs)

## Reporting results

Record the commit, operating system, tool versions, exact command and observed output. Distinguish source checks from interactive use, installation and release qualification. Mark checks that require unavailable inputs as unverified.
