# Neight v2026.089 feature audit

The comparison uses the [Neight v2026.089 source and menu definitions](https://github.com/venkatarangan/neight/tree/5ab7ab5cb8e96935c7abc978b08ed30b27063229). Neight runs Python and Qt 6 via PySide6. NeightPlus runs Tauri 2 with Rust for native integration and TypeScript, HTML and CSS in the platform WebView.

## Menu coverage and order

| Menu | Commands in NeightPlus |
| --- | --- |
| File | New, New Window, Open, Save, Save As, context-sensitive Export Text or Markdown to PDF, View Recovery Folder, Empty Recovery Folder, Exit |
| Edit | Undo, Redo, Cut, Copy, Paste, Find, Find Next, Replace, Replace All, Go To, Search with Google, Select All, Time/Date, Collapse Blank Lines, Insert Blank Lines, Normalize Unicode (NFC) |
| Markdown | Preview, Refresh Preview, Heading 1–6, Unordered List, Ordered List, Checkbox, Emphasis, Strong, Strong Emphasis, Highlight, Strikethrough, Quote, Code Block, Image, Hyperlink, Horizontal Rule, Table Template |
| Format | Font, Word Wrap |
| View | Line Spacing, Margins, Gutter Line Numbers, Word Index Overlay, Auto-Hide Scrollbar, Partial Word Highlighting, Status Bar |
| Settings | Continue where you left off, Appearance, Save Current Settings to, Language Switch, Writing Folders on macOS, Auto-Save Interval |
| Help | Writer (சொல்வெளி) Mode, Techie (நுட்பர்) Mode, Debug Info, NeightPlus on GitHub, About |

View includes Condensed, Single Line, 1.5 Lines, Double and Triple spacing, six margin choices, five status counters and reading time. Settings includes both named portable presets and all five autosave choices. NeightPlus has its own help links and About dialog.

## Behavior audited

| Workflow | Coverage and difference |
| --- | --- |
| Editing and searching | WebView undo, redo, clipboard, literal Find and Replace with escape sequences, line navigation, blank-line tools and explicit NFC normalization. Google triple-click and Google/Sorkuvai context actions are implemented. WebView word segmentation and click/caret boundaries can differ from Qt. |
| Keyboard input | Switch between a detected Tamil and English pair or any two enabled layouts. Optional double-Control and individual Control+Comma / Control+Period shortcuts guard against active composition. See the [real input checklist](TAMIL_TESTING.md) for remaining physical keyboard tests. |
| Display and modes | Installed font picker, font size, weight and italic, zoom, both modes, margins, spacing, reading speeds, gutters, overlay position, opacity, adaptive density and separate theme/overlay resets. The layout follows the system WebView. |
| Markdown preview | Live split preview, manual refresh, insertion commands, headings, tasks, tables, footnotes, abbreviations, definition lists, `[TOC]`, and syntax highlighting for supported fenced-code languages. Headings and paragraphs accept IDs and classes, and common inline HTML formatting tags render without attributes. Other raw HTML and unrestricted attribute lists remain outside the preview. Relative or remote images require explicit loading. |
| PDF export | A4 with selectable Tamil, page numbers, headings, lists, tables, notes and a table of contents. The PDF embeds supported selected fonts, including available italic faces, when their embedding flags permit subsetting. Noto Sans Tamil supplies missing glyphs and styles. Loaded PNG, JPEG, GIF and WebP images export, with the first frame used for animated images. The success dialog offers Copy Path and Open PDF and identifies when font fallback was used. Readers that ignore the PDF's logical text spans, including the tested macOS PDFKit, can copy preposed Tamil vowel components in visual order. |
| File fidelity and recovery | Detects UTF-8, UTF-16 and UTF-32 and preserves unchanged bytes. Edited legacy Unicode or mixed line endings prompt before conversion. Recovery, background save with ownership, quiet retry, Save As, reopen, drag-to-open and macOS writing folders are available. Cloud-provider behavior and signed sandbox permissions still need runtime tests. |
| Configuration and diagnostics | Report includes runtime, display and editor settings, plus a collapsed file path section. Reset Configuration restores editor defaults on confirmation. The latest 100 save, retry and recovery events persist across windows and restarts without document content, paths or error messages. File path entries, including the save log, have individual Copy and Show actions. |
| File associations | Bundle registers plain text and Markdown for Open With. Debug Info opens Default Apps on Windows and offers a Markdown default change on macOS. Signed installation, upgrade, and live file-association changes remain acceptance checks. |

See the [test record](TAMIL_TESTING.md) for the distinction between automated coverage, operating-system checks and real typing. The [store preparation guide](STORE_RELEASE.md) tracks release-specific checks.
