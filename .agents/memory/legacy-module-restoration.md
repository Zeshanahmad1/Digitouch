---
name: Legacy module restoration
description: Durable product constraint for the original Database Manager and Duplicate Search Engine.
---

The uploaded Database Manager and Duplicate Search Engine are source-of-truth legacy modules. Preserve their HTML, JavaScript behavior, and local interaction model byte-for-byte; expose them as isolated legacy assets and keep new product features outside them.

**Why:** The user explicitly rejected React rewrites after behavior and click interactions diverged from the originals.

**How to apply:** Future changes may update the surrounding authenticated shell, navigation, or additive modules, but must not patch the legacy files or port their logic into React.