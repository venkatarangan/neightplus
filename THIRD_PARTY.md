# Third-party licenses

The [MIT license](LICENSE) covers NeightPlus's own source. This project uses third-party packages under their respective licenses. The two lockfiles identify exact versions. Shipped application bundles include the source license and the license resources under `licenses/`.

- Tauri, its Rust crates and JavaScript API use MIT or Apache-2.0 terms. The Windows and macOS system WebViews retain their platform terms.
- Markdown-it and its Markdown extensions and PDFMake use MIT terms. Highlight.js uses BSD-3-Clause. See the runtime notices for the rest of the dependency graph.
- Playwright Core (Apache-2.0) is used only for browser tests.
- Noto Sans Tamil is bundled for the editor fallback and PDF export under the [SIL Open Font License 1.1](public/licenses/NotoSansTamil-OFL.txt).
- The Rust dependency graph includes separately licensed MPL-2.0 crates. NeightPlus uses the upstream crates without edits. The exact source versions are identified by the lockfile and the notice inventory. Keep upstream notices and make the corresponding crate source available to executable recipients. [Mozilla’s MPL 2.0 FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/)

[Desktop runtime license notices and source locations](public/licenses/THIRD_PARTY_NOTICES.txt)
