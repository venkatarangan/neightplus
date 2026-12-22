# NeightPlus progress

| Phase | Outcome |
| --- | --- |
| 1 | Built the Tauri editor shell, tested Unicode save fidelity and recovery, and ran the first Tamil caret probes. |
| 2 | Added the Neight menu structure and writing workflows, including language switching, both modes, installed fonts, Markdown preview and searchable Tamil PDF export. |
| 3 | Audited against Neight v2026.089, added the project About dialog, PDF success actions, Markdown extensions, configuration reset, save activity diagnostics and separate appearance resets. Prepared the Windows build workflow, GitHub Pages, public fixtures and store build notes. |

[Version 0.4.1](https://github.com/venkatarangan/neightplus/releases/tag/v0.4.1) publishes an Apple Silicon app ZIP, Windows Setup and a standalone Windows x64 executable. It preserves a redacted save activity log and supports embeddable system fonts in PDFs with Tamil fallback.

See the [feature audit](FEATURE_PARITY.md) for differences, the [Tamil test record](TAMIL_TESTING.md) for observed behavior and the [store preparation guide](STORE_RELEASE.md) for signing and installer checks. The app remains a test build for comparing Tamil input, shaping, caret behavior and save fidelity.
