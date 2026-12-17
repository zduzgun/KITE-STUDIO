## Summary

<!-- Briefly describe what this Pull Request changes and why. -->

## Type of Change

- [ ] Bug fix (non-breaking)
- [ ] Scientific / numerical accuracy improvement or benchmark validation
- [ ] New feature (non-breaking)
- [ ] Documentation / governance / CI

## Verification Checklist

- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace` (including `medchem_rdkit_parity`)
- [ ] `npm test`
- [ ] `npm run audit:licenses` (confirmed **Zero GPL / LGPL / AGPL**)
- [ ] No machine-specific paths, private datasets, or workspace-root `target/` directories included

## Contributor License Agreement (CLA) & DCO Sign-Off (Required)

- [ ] I have read and agree to the [**KITE Studio Contributor License Agreement (`CLA.md`)**](../CLA.md) (Individual or authorized Corporate/Institutional Contributor), and my contribution introduces zero GPL/LGPL/AGPL-only code or dependencies.
- [ ] Every commit in this Pull Request is signed off with `git commit -s` (`Signed-off-by:` DCO 1.1).
