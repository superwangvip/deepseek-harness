---
description: "Browse, open, and edit mai-specs Features from the Web sidebar, with phase and ROADMAP writes."
kind: "package-bundle"
---

# @deepseek-ai/dsh-sdd-workbench

English | [中文](README.zh.md)

## Summary

Add an **my-ai-infra Workbench** entry to the Web sidebar that reads `mai-specs/` in the current Workspace. It lists Features by ROADMAP section, shows each BRIEF's phase, Profile, and priority, opens the registered artifacts read-only, creates Features with the same numbering and file contract as `my-create-feature`, and advances phases or edits metadata while synchronizing `ROADMAP.md`. The bundle ships switched off and appears under Plugins → More.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Open **Plugins → More** and switch on **my-ai-infra Workbench**. The entry appears in the left sidebar; selecting it opens the workbench in the main column.

- Pick a Workspace in the header. The default is the Workspace that contains the current main Session, then the first listed Workspace.
- Search by id, title, or summary and filter by phase.
- Open a Feature to see its metadata and registered artifacts. Missing artifacts are listed as **Not created**.
- **New feature** writes `NNN-slug/BRIEF.md`, `context/_INDEX.md`, and one row in the 规划中 section of `ROADMAP.md`.
- A phase change writes BRIEF first and then ROADMAP. If the second write fails, the panel says the index is not in sync and offers a repair.
- Title, priority, and ROADMAP summary are editable; Profile is read-only.

Writes participate in `mai-specs/.feature-init.lock`, so the panel and `my-create-feature` never initialize at the same time. Under `DSH_PERMISSION_MODE=read-only` every write is refused.

<a id="understand-the-implementation"></a>
## Understand the implementation

The package is one dual-end plugin. The Host half registers the `sddWorkbench` Remote: one `follow` stream per Workspace, a document reader, and four writes. It reads with `ctx.fs`, rejects symlinks, and writes with an explicit `workspace-write` policy rooted at the target Workspace so the base composition's agentless fallback root is never used. Every replacement carries the `FsVersion` observed in the last frame, so an external edit becomes a stale result instead of an overwrite.

Format handling is line-level: BRIEF metadata rows and the H1 are replaced in place, while ROADMAP rows are parsed by header text (four or five columns), moved between sections, and rendered with the initializer's escaping rules. A single read error marks one row, not the whole list. The browser half registers a `sidebar.panellist` entry and one `main` panel, keeps the last complete frame, and reopens the stream on manual refresh or window focus.

<a id="further-exploration"></a>
## Further Exploration

- [`mai-specs/_templates`](../../../mai-specs/_templates) — Feature layout, BRIEF, and ROADMAP templates.
- [`my-create-feature`](../../../.claude/skills/my-create-feature) — the numbering, lock, and file contract this panel mirrors.
- [`@deepseek-ai/dsh-api-workspace-controller`](../../api/workspace-controller) — Workspace identity and access.

<a id="model-experience"></a>
## Model Experience

This package adds no tools, prompt sections, or model-visible text. It reads and writes the same files an Agent sees through `ctx.fs`; a concurrent Agent edit shows up as a stale write or a new frame, never as a silent overwrite.

## Known Limitations and Deferred Work

- Only local Host Workspaces are supported. A remote or SSH Workspace path cannot be read through this panel.
- The watcher covers `mai-specs/`, `ROADMAP.md`, and each Feature directory's direct children. New artifacts in `spec/` or `design/` do not trigger an event; refresh the panel to see them.
- Markdown is shown as plain text because the client package exposes no shared Markdown renderer.
- An interrupted `.feature-init.lock` is not removed automatically, matching the initializer's rule; resolve it manually.
- A failed second write leaves BRIEF updated and reports `index-out-of-sync`; there is no transaction across the two files.
