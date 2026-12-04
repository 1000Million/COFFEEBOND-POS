# Codex handoff

Staff `8431f4def5d82e10` has the beverage configuration software. Customer Hosting remains `7282dc18c8094d1c`. The eight beverage Functions are deployed on the verified revisions in RELEASE-QA.md. Production menu configuration remains unchanged and dormant. Sector 51 remains closed.

This qualification changes only the POS store selector's mobile flex sizing in the local Staff source. The existing store change handler, options, permissions and desktop minimum widths remain. See RELEASE-QA.md for test results and limitations. No deployment, data write, commit, push or merge occurred for this qualification.

The outer project folder is an aggregation directory without a Git HEAD. The clean source-sync branch is `codex/beverage-production-20261202`; its tree matches synced production commit `a496c727bd54ab2d8b68a9d400b167e4cb437036`. The local main ref is older. Do not reset or switch branches to resolve it.

Owner and head barista decisions remain outstanding for measured recipes, milk/foam treatment, modifier assortment, exact store scope, standalone products, prices, GST and Barista routing. See BEVERAGE-OWNER-APPROVAL.md and APPROVAL-SHEET.csv. Complete the physical till and printer checks in ONSITE-TILL-TEST-CHECKLIST.md. Settlement source review and provider limitations are in SETTLEMENT-QA.md.

Operational activation is NO-GO until owner decisions are signed and onsite checks pass. Keep release QA PARTIAL.
