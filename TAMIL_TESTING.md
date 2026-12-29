# Tamil input checks

Use the files in [fixtures](fixtures/) on Windows and macOS to check Tamil and English editing after an OS, WebView or editor change.

1. Type with each installed Tamil input source and switch between Tamil and English with the configured shortcuts.
2. Test caret movement, selection, Backspace, Delete and undo within Tamil character sequences. Check wrapped lines at different font sizes.
3. Save and reopen bilingual text. Check UTF-8, UTF-16, mixed line endings and Unicode filenames.
4. Preview Markdown and export PDF. Check Tamil rendering and copy extracted text in supported PDF readers.
5. Test shortcuts, rename, recovery and sharing in the native app.

For caret checks, approach the marked boundaries from both sides. The bar marks the position to test and is not part of the text.

| Sequence | Boundary |
| --- | --- |
| ற்¦க | U+0BB1 U+0BCD / U+0B95 |
| ர்¦க | U+0BB0 U+0BCD / U+0B95 |
| ண்¦டு | U+0BA3 U+0BCD / U+0B9F U+0BC1 |
| ல்¦லா | U+0BB2 U+0BCD / U+0BB2 U+0BBE |
| த்¦த | U+0BA4 U+0BCD / U+0BA4 |
| ங்¦க | U+0B99 U+0BCD / U+0B95 |
| ப்¦பி | U+0BAA U+0BCD / U+0BAA U+0BBF |

A December 2026 macOS WebView harness verified caret boundaries and editing commands with synthetic input. It did not establish physical keyboard behavior. A PDF test showed that PDFKit can copy the preposed components of `கௌ` in visual order, while MuPDF extracted the logical sequence. Test native behavior on the target OS and reader.
