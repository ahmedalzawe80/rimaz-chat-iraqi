# Repository documentation

This directory contains the maintained project checkpoint, engineering audits, and operational procedures. Application entry points and runtime assets remain in their required locations.

## Repository map
- [Repository structure](REPOSITORY-STRUCTURE.md) — root-file ownership, runtime asset layout, and safe cleanup rules.
- [Architecture and module boundaries](architecture/README.md) — current application composition, authentication boundary, test layers, and refactoring rules.

## Project continuity
- [Latest continuation checkpoint](project/CHECKPOINT-2026-11-30.md) — public-media retention and announcement cleanup fixes, exact-head CI results, repository review, and remaining production release gates.
- [Previous checkpoint](project/CHECKPOINT-2026-11-28.md) — backup-media integrity work, upload cleanup protection, and the earlier release-gate status.
- [Historical checkpoint](project/CHECKPOINT-2026-11-26.md) — retained historical record; consult the 2026-11-30 checkpoint first for the current state.
- [Earlier checkpoint](project/CHECKPOINT-2026-11-25.md) — retained historical record.

## Engineering audits
- [Repository final review — 2026-12-03](audits/REPOSITORY-FINAL-REVIEW-2026-12-03.md) — exact PR head, CI evidence, repository-tree inspection, and remaining production gates.
- [Repository cleanup inventory](audits/REPOSITORY-CLEANUP-INVENTORY-2026-11-26.md) — tracked-file classification, exact duplicate findings, and evidence-based keep/delete decisions.
- [Code audit](audits/CODE-AUDIT.md) — historical source review.
- [Final deep audit](audits/FINAL-DEEP-AUDIT.md) — original v46.93.72 source snapshot.
- [Audit follow-up](audits/AUDIT-FOLLOWUP-2026-11-24.md) — follow-up findings and remediation notes.
- [Runtime resource audit](audits/RUNTIME-RESOURCE-AUDIT-2026-11-24.md) — resource lifecycle and memory review.
- [Transaction safety audit](audits/TRANSACTION-SAFETY-AUDIT-2026-11-24.md) — persistence, rollback, and failure handling.

## Operations
- [Final release gate](operations/FINAL-RELEASE-GATE.md) — exact-head CI evidence, staging requirements, and production promotion boundary.
- [Deployment reference](operations/DEPLOYMENT-46.93.72.md) — package-specific release archive validation and deployment precautions; this is a historical reference, not production approval.

## Contributor guidance
- [Contribution guide](../CONTRIBUTING.md) — branch policy, local checks, and data-safety requirements.

## Change history
- [Changelog](../CHANGELOG.md) — chronological application and repository changes.

## Runtime-data boundary
Git-tracked files and rollback branches do not back up the live Deplexo persistent volume. Before production replacement, create and verify an independent backup of live data and uploads, then complete staging smoke tests.
