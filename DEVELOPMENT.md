# Development

NeightPlus keeps the native menu and file picker in Tauri and the writing surface in a WebView. The editor is a plain HTML textarea. WKWebView or WebView2 owns shaping, input composition, selection, accessibility and the undo stack. This makes differences in Tamil caret stops and composition behavior visible in the test app.

## Build and run

Follow the [Windows or macOS prerequisites](README.md#build-on-windows). Keep `package-lock.json` and `src-tauri/Cargo.lock` checked in. Use `npm ci` for the locked frontend dependencies. The host compiler and system WebView can change independently of the app. Record both OS and WebView versions when comparing results.

```sh
npm ci
npm run tauri dev
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml -- -D warnings
```

Build the Windows x64 standalone executable and NSIS installer on Windows and the arm64 `.app` bundle on Apple Silicon. See the [build commands](README.md#build-on-windows). The first build downloads development dependencies. Windows Setup includes the WebView2 Evergreen offline installer. The standalone binary uses the system WebView2 Runtime.

The [Windows build workflow](.github/workflows/windows.yml) tests the installed app and launches the standalone executable from a separate directory. The [release attachment workflow](.github/workflows/publish-windows.yml) checks the build's source commit against the prerelease tag before uploading assets. The 0.4.1 standalone download was copied from the installed output of that release's verified Setup.

## Code map

| Area | Implementation |
| --- | --- |
| Editor, settings, prompts and preview | `src/main.ts`, `src/style.css`, `src/preferences.ts` |
| Document state and transition guards | `src/controller.ts` |
| Unicode counts, searches and editing commands | `src/writing.ts`, `src/parity.ts`, `src/decorations.ts` |
| Markdown and searchable PDF rendering | `src/markdown.ts`, `src/pdf.ts` |
| Menus, file access, encoding and recovery | `src-tauri/src/` |
| Public project site and screenshots | `docs/` |
| Reusable public test data | `fixtures/` |

## Save and recovery

Unchanged documents keep their original bytes, including BOM and line endings. Saving an edited UTF-16/UTF-32 file or a file with mixed line endings asks for conversion confirmation. Native writes stage a sibling file before replacing the destination. A rejected write or a changed-on-disk baseline preserves the destination and leaves the draft available for recovery. Background saves need the per-document lock.

The macOS app keeps a security-scoped selection when granted by the picker. **Settings → Writing Folders** can remember directory access. If a signed sandboxed build is refused permission to stage a sibling file, use Save As in a permitted directory. Keep a recovery copy until the replacement succeeds. The platform-specific acceptance checks are in the [store preparation guide](STORE_RELEASE.md).

WebView settings and the native recovery profile are local. **Help → Debug Info** lists the profile and runtime. A shared, bounded JSON file retains the last 100 save and recovery outcomes with timestamps. It records neither document paths nor text. File paths are collapsed by default and are excluded when copying the collapsed report. Each path entry supports copying and revealing the location. **Reset Configuration** resets editor preferences after confirmation. Saved mode files and document recovery have their own controls.

## Change checks

The pinned pdfmake browser renderer records the logical Tamil sequence in each drawn span. The npm install step applies the small renderer patch. When updating pdfmake, rerun the PDF extraction regression with `கௌ` and compare it in the PDF readers the project supports.

Run the two test suites after changes to editing or save behavior. Repeat the [Tamil checklist](TAMIL_TESTING.md) on the actual app after a WebView, Tauri or operating system update. Use the shared fixtures for bug reports and screenshots and capture only the app window. Review and update [dependency notices](THIRD_PARTY.md) when changing lockfiles. GitHub Pages publishes the static files under `docs/` from `main`.
