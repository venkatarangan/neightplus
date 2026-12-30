# NeightPlus handover

## Current request

Keep only the latest local build. Review the recent code changes with Sol. Rewrite the README, documentation and user guides as concise, standalone NeightPlus materials, acknowledging Neight near the top. Explain the origin and the move to a web framework and WebView for Unicode and text shaping. Generate a social preview. Capture screenshots using the text in the reference Neight screenshot, changing the app name to NeightPlus. Commit and publish the work.

Continue with a Windows standalone-only distribution that uses the installed WebView2 Runtime. Expand the architecture description and project site, including appropriate acknowledgments and more screenshots. Add distraction-free fullscreen with edge-revealed controls, group the context and toolbar menus, move writing modes and their presets to View, and update the About screen with the requested credits and disclaimer.

Prepare a Microsoft Store MSIX and listing metadata that identifies NeightPlus as a sister implementation of Neight and explains the choice between them. Add macOS Codex instructions for an Apple App Store build. Store submission and signing require the real identities and credentials from the respective developer accounts.

This handover contains project information only. Update its status as the work proceeds.

## Work from this session

- Modernized the editor, toolbar and status bar and repaired keyboard shortcut routing. The shortcut card groups commands by menu and uses platform-appropriate modifiers.
- Added inline filename editing and text/Markdown switching, a New Window toolbar button and shortcuts for inserting and collapsing blank lines.
- Added whole-document text sharing to the editor context menu with a 50,000-byte UTF-8 limit. Native share implementations exist for Windows and macOS.
- Updated About and made the filename area flexible for long Unicode names.
- Windows was previously tested successfully by the user. The most recent context-menu and sharing update still needs Windows desktop testing. macOS native shortcuts, sharing and sandboxed renaming need desktop testing.
- Sol reviewed the latest changes and identified a Markdown preview context-menu issue. The preview menu was corrected and covered by a browser smoke check.
- The latest Windows standalone executable is under the NeightPlus-Windows-preview folder. Browser smoke checks, 64 JavaScript tests, 19 Rust tests and Windows cross-compilation passed. macOS modules were cross-checked, but the full macOS app was not built in this environment.
- The README, site and guides were shortened and updated for a standalone application. New writing and Markdown screenshots use the supplied reference text. A new social preview is in the site assets.
- Added fullscreen with platform shortcuts and edge-revealed controls, grouped editor and toolbar menus, moved writing modes to View, and updated About and the site acknowledgments. Fullscreen still needs a native desktop check, particularly on macOS.
- Prepared a Microsoft Store listing in `store/microsoft-store-listing.md`, an MSIX manifest and build script in `packaging/msix/`, and a local unsigned MSIX using the supplied Partner Center identity. Test the package on Windows and run the Windows App Certification Kit before submission.
- The Mac App Store build and signing instructions are in `handover/macos-app-store.md`. No Apple credentials or submission have been prepared.

## Publishing

Version 0.4.6 updates Windows menu access-key underline rendering after 0.4.5 failed to show visible cues. The About dialog and site use the current application version. The public macOS 0.4.1 download predates these changes. Check the branch, generated assets, documentation links, and release status when continuing work. Future Windows releases should publish only the standalone executable and its license notices.

## User preferences

Use Sol for a quick review. Keep documentation short and direct. Treat NeightPlus as a standalone application. Keep the handover directory free of personal information, local usernames, credentials and machine-specific paths.

## Keyboard verification for 0.4.4

- Sol reviewed shortcut coverage. Windows menu items now have unique access keys; Alt menu keys account for non-Latin layouts, and Alt alone and F10 request menu focus. Text inputs retain their own editing shortcuts.
- JavaScript tests and the browser editor smoke test cover shortcut mappings and WebView dispatch. Verify Alt, F10, menu navigation, Ctrl+Z/Y/X/C/V/A, edit-menu actions, Tamil input, fullscreen and dialogs on Windows with the final build. The browser mock cannot verify the native WebView2/Win32 menu path.
- The Store MSIX is unsigned and uses the Partner Center identity. Test it on Windows and run the Windows App Certification Kit before submission.

## Alt menu cues in 0.4.5

- Alt keydown requests Windows to reveal menu access-key underlines and redraws the menu bar; releasing Alt activates the menu. Alt-letter and F10 still use the native menu path.
- The browser smoke test checks the keydown request and menu activation sequence. Verify the visible underlines and native menu navigation interactively in the packaged Windows application before Store submission.

## Alt cue rendering and release notes in 0.4.6

- What’s new in 0.4.6 appears in the README, project site and About dialog.
- Windows menu bar access-key labels receive a visible combining underline while keyboard cues are active, preserving each native ampersand mnemonic. Labels return to normal when the editor regains input.
- A Windows desktop test captured visible File underline pixels, verified all seven top-level cue labels, checked Alt+E/O/V/S/H and Alt+F, S, and confirmed menu labels return to normal. Test the Store package on the intended Windows desktop before submission.
