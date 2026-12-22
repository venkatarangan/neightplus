# NeightPlus Phase 1 Tamil testing

The test control is a plain HTML textarea using the system WebView. The fixture comes from Neight revision `a2d6c34c96682cf60959e06a5a4deeb6ca8b30e7`. Vertical bars mark the expected caret boundary at UTF-16 offset 2. Enter the strings without bars.

| Fixture | Code points before and after the boundary |
| --- | --- |
| ற்¦க | 0BB1 0BCD / 0B95 |
| ர்¦க | 0BB0 0BCD / 0B95 |
| ண்¦டு | 0BA3 0BCD / 0B9F 0BC1 |
| ல்¦லா | 0BB2 0BCD / 0BB2 0BBE |
| த்¦த | 0BA4 0BCD / 0BA4 |
| ங்¦க | 0B99 0BCD / 0B95 |
| ப்¦பி | 0BAA 0BCD / 0BAA 0BBF |

Test each fixture alone and between English words. Approach offset 2 from both directions using Left and Right. Shift-select on each side, then compare mouse clicks, dragging and double-click selection. Insert ASCII X at offset 2 and check Undo and Redo. At fresh stops test Backspace and forward Delete independently, recording the remaining code points and any detached vowel signs. Repeat on pasted text and with each real system input layout. Synthetic input results belong in a separate row.

For the final-line regression, scroll through a wrapped file ending with `ஶ்ரீ முற்றும் ஞூமூகூ தூ பூ கூ`. Verify marks, click placement and the painted caret at 20 and 36 pixels. Verify selection and keyboard editing, title-bar close, native Quit, and guard behaviour after save refusal.

| OS/build | Architecture | Runtime | Input | Observation |
| --- | --- | --- | --- | --- |
| macOS 27.2.1 (26B131) | arm64 | WebKit 22625.2.8.11.9 | Built-in Tamil keyboard layouts | Not tested |
| macOS 27.2.1 (26B131) | arm64 | WebKit 22625.2.8.11.9 | Paste and synthetic input | Paste not tested; synthetic standalone harness results below |
| Windows 11 | x64 | Evergreen WebView2 version unavailable | Tamil 99 and Tamil phonetic | Not tested |
| Windows 11 | x64 | Evergreen WebView2 version unavailable | Paste and synthetic input | Not tested |

NHM Writer and Azhagi were not tested.

## Independent verification, 2026-12-21

On macOS 27.2.1 (26B131), arm64, WebKit 22625.2.8.11.9, a separate minimal WKWebView textarea probe set each fixture directly and sent AppKit key events to its test window. For all seven fixtures, Right from offset 0 and Left from the end reached offset 2; Shift-Right from offset 0 selected offsets 0–2. At offset 2 Backspace removed U+0BCD; forward Delete removed the following consonant and its vowel sign, when present. These are synthetic test-harness events, not input in the production app, real Tamil IME typing, or evidence of painted caret placement. Mouse, clipboard, English context, undo/redo, final-line rendering and actual keyboard layouts remain unverified. Accessibility and global synthetic event permissions were unavailable in this environment. Windows remains untested. Native acceptance remains open.

A second isolated WKWebView loaded the actual built `dist` assets over loopback with Tauri IPC stubbed. JavaScript set Tamil text and dispatched input, then invoked New: the unsaved dialog appeared and the textarea became read-only. Cancelling retained the text, offset 2 and textarea focus, and restored editing. Computed textarea style was 20px font size and 35px line height; WKWebView produced an 800×600 snapshot. Visual inspection showed the toolbar, unsaved status and the short Tamil sample; this did not test the final-line clipping regression or painted caret placement. This exercises the shipped frontend in a harness, not the native Tauri picker, real key input or a full application interaction.

## Phase 2 verification, 2026-12-22

Environment: Apple Silicon macOS 27.2.1 (26B131), WKWebView/WebKit 22625.2.8.11.9. A WKWebView test loaded the production frontend with the production content security policy and stubbed native IPC. In a mixed Tamil and English Markdown document it verified Find, Replace All, native Undo, Go To Line, preference storage, the unsaved New/Cancel guard and split preview. A simulated save refusal retained the draft and recovery snapshot and showed **Not saved yet** with a **Retry Save** button. The preview rendered a Tamil heading and a table. It rendered an external image as descriptive text, with no remote resource request.

The frontend generated plain-text and Markdown A4 PDFs, passed their bytes to the stubbed Save command, and preserved the expected text on extraction with PDFKit. The compiled renderer separately produced an A4 Markdown fixture with a heading, table, list, quote and code, and a four-page plain-text fixture of 100 numbered bilingual lines. PDFKit and pypdf extracted Tamil and English from those files. Rendered pages were visually checked for Tamil marks, headings, margins and table alignment. The font is embedded Noto Sans Tamil. A macOS system-print prototype rendered Tamil legibly but lost marks on extraction, so PDF export uses the local renderer instead.

Exact plain-text PDF fixture:

```text
Tamil தமிழ்
வணக்கம் Tamil
ஶ்ரீ முற்றும் ஞூமூகூ தூ பூ கூ
```

The packaged Apple Silicon app launched and exited cleanly on request. Real Tamil Anjal and Tamil 99 typing, the native PDF Save dialog, dirty close/quit in the packaged app, and Windows still require direct testing.

## Neight parity build, 2026-12-22

A production-asset WKWebView run used the packaged content policy with native IPC stubbed. It exercised font selection and application, the Language Switch dialog, double-Control and direct layout shortcuts, suppression during a composition event, both writing presets, gutter and word-index rendering, Tamil partial word highlights, Markdown formatting and explicit image loading, Debug Info copying with and without paths, the new-window command, and cancellation of an unsaved transition.

The macOS Carbon API switched the active ABC – India input source to Tamil Anjal and restored the original input source in the same test. This verifies system selection and restoration. Physical keyboard input and composed Tamil text in the packaged editor still need testing. The Windows keyboard-layout and font code cross-type-checked on the MSVC x64 target. Windows native WebView behavior remains unverified.

The parity PDF fixture produced selectable Tamil, retained Markdown tasks and table text, and embedded the explicitly loaded PNG.

## Phase 3 test build, 0.4.0

A WKWebView run loaded the built frontend under its packaged content policy. It opened the public bilingual fixture, used the installed font picker, rendered the split preview, and captured the [editor](docs/assets/markdown-preview.png) and [About](docs/assets/about.png) screenshots. About included the version, native runtime name and repository documentation links. With save and clipboard IPC stubbed in this harness, it verified the export path dialog, copy/open commands, Debug Info path redaction, and configuration reset with cancellation. It rendered the Markdown extension fixture successfully, and PDFKit extracted Tamil and English from the resulting PDF with footnotes, a table of contents and a definition list.

The [Windows build workflow](.github/workflows/windows.yml) runs the TypeScript and Rust suites and builds a Windows x64 NSIS installer. Real Windows and macOS keyboard composition, App Store sandbox acceptance, and behavior after cloud-provider access changes require hands-on checks. Use the [public Unicode and newline variants](fixtures/) for those checks.

## PDF and save-log follow-up, 0.4.1

An isolated macOS 27.2.1 arm64 Tauri instance loaded Georgia and Georgia Italic through the native font command, opened a synthetic Markdown file, exported Georgia regular, bold and italic with Noto Sans Tamil fallback, and embedded a GIF loaded explicitly from a local test server. MuPDF read `கௌ வணக்கம்` with the original Tamil code points after normalizing extraction whitespace. PDFKit opened the file and extracted the Latin text and `வணக்கம்`, but copied `கௌ` as `ெகௗ` even though the PDF carries the logical sequence in an ActualText span.

The same Tauri test checked that the save log excluded fixture content and names, then launched a second instance with the same isolated profile and read the saved events. Rust tests exercised concurrent log writes, persistence, and the 100-event limit. No valid Apple code-signing identity was available for testing an App Store-signed build. Physical keyboard composition requires a separate check.

GitHub Actions ran the TypeScript and Rust suites, including the test for Windows Arial regular and italic, on Windows Server 2025 x64 with WebView2 158.0.4370.61. It installed Setup silently and launched the app with the public bilingual Markdown fixture. The release attachment workflow launched the standalone executable from an otherwise empty directory and checked that opening the same fixture left its bytes intact. These are automated startup and file checks. [Build logs](https://github.com/venkatarangan/neightplus/actions/runs/50969993622) · [Standalone launch logs](https://github.com/venkatarangan/neightplus/actions/runs/51075299342)
