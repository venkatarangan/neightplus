# Development

NeightPlus uses Tauri and Rust for desktop integration, with a TypeScript editor in WebView2 on Windows and WKWebView on macOS. See the [README](README.md) for platform prerequisites and production builds.

## Architecture

The writing surface is a native WebView textarea. The WebView handles text input, shaping, selection and undo, while TypeScript manages the editor, Markdown preview, shortcuts and preferences. Large-document statistics run in a Web Worker.

Tauri commands connect the interface to Rust for native menus, file dialogs, file access, recovery, input sources, PDF fonts and system sharing. The document controller coordinates foreground saves, background saves and recovery. File writes stage a replacement and check the saved baseline before replacing a document. Application settings and recovery are stored locally.

## Run and test

```sh
npm ci
npm run tauri dev
npm test
npm run build
npm run test:editor
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml -- -D warnings
```

The browser smoke test requires a Chromium browser. It uses Edge on Windows or Chrome elsewhere. Set `CHROMIUM_PATH` to use another executable. Build the frontend again before running it. The test mocks native commands, so check native shortcuts, pickers, sharing and input methods in the desktop app.

## Code map

| Area | Files |
| --- | --- |
| Editor, layout and settings | `src/main.ts`, `src/style.css`, `src/preferences.ts` |
| Shortcuts and native menus | `src/shortcuts.ts`, `src-tauri/src/menu.rs` |
| Document state and recovery | `src/controller.ts`, `src-tauri/src/files.rs`, `src-tauri/src/storage.rs` |
| Text editing and statistics | `src/writing.ts`, `src/parity.ts`, `src/decorations.ts`, `src/statistics.ts` |
| Markdown and PDF | `src/markdown.ts`, `src/pdf.ts` |
| Desktop integration and sharing | `src-tauri/src/`, `src/share.ts` |
| Site and public fixtures | `docs/`, `fixtures/` |

## Save and recovery

Unchanged files retain their original bytes. Editing UTF-16, UTF-32 or mixed-line-ending files requires conversion confirmation. Saves use a staged replacement and detect changes made since opening where possible. A failed save retains the draft and recovery copy. Other programs do not use NeightPlus's locks, so external change detection is best effort.

On macOS, **Settings → Writing Folders** can remember folder access. A sandboxed app may need a folder grant before it can rename or safely replace a file. Use **Save As** if access is refused.

## Release checks

Use the [Tamil input checklist](TAMIL_TESTING.md) after changes to input, WebView or the OS. Check rename with unsaved text, an existing destination, and both file types. Test the share sheet and shortcuts on each desktop platform.

The npm install step patches the pinned pdfmake renderer to retain logical Tamil text spans. When updating pdfmake, run the PDF extraction tests and check Tamil text in supported PDF readers. Review [third-party notices](THIRD_PARTY.md) when updating dependencies. See [Store release](STORE_RELEASE.md) for signing and packaging checks.

The December 2026 RustSec audit flagged `zbus` 5.19.1 even though its upstream changelog records the relevant fix as a backport. It also reported maintenance warnings for `zbus_names`, `zvariant` and `zvariant_derive`. Recheck with `cargo audit --file src-tauri/Cargo.lock` when updating dependencies.
