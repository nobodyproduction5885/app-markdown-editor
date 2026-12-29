# Markdown Editor

**Application** · Source under review

Write and preview single Markdown documents locally with desktop and browser components.

[Current scope](docs/STATUS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## Try a small example

Start with [`offline/main.tsx`](offline/main.tsx).

Use a throwaway Markdown file with a heading and a local link. Compare the preview with the saved text, then restore an earlier snapshot. Check each delivery mode separately.

## Scope and data

Desktop and browser components have different storage and file-access paths. Test opening, editing and restoring a disposable document in the selected mode.

Use fictional inputs in a separate workspace. Keep credentials, personal data, exports and backups outside the checkout.

## Check the source

Use Node 24.18 or a compatible later 24.x release and `pnpm@11.22.0`. See [package scripts](package.json) for the full command list. Start in a clean checkout at the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck
```

After the type check, use `pnpm run test:core` to exercise the editor core. The `audit:source` script is absent, so `validate` and `checkpoint` cannot complete the source audit in this checkout. Keep the audit as a separate requirement before distribution.

These checks cover selected components. See [validation boundaries](docs/STATUS.md) before using the results to assess a release.

## License

[Source-available evaluation](LICENSE) applies to the original project material. Third-party components retain their own terms.
