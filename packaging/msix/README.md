# Microsoft Store MSIX

The Windows Store package contains the x64 NeightPlus executable, app icons, file associations and license notices. It targets Windows 11 and uses the installed Evergreen WebView2 Runtime.

The identity-specific MSIX is created locally. Check its identity and test it on Windows before submission.

## Create the Store package

1. Reserve **NeightPlus** in Partner Center. Copy its exact **Package Identity Name**, **Publisher** and **Publisher Display Name** from the app's **Product identity** page. These values must match the app's reservation.
2. Build the current standalone x64 executable. On Windows, install the Windows SDK that includes `makeappx.exe`.
3. From the project root, run the following command with the three values from Partner Center.

   ```powershell
   node scripts/build-msix.mjs --name "PACKAGE IDENTITY NAME" --publisher "CN=PUBLISHER VALUE" --publisher-display-name "PUBLISHER DISPLAY NAME"
   ```

The script takes its version from `package.json`, adds a fourth zero component, and reads the matching executable in `NeightPlus-Windows-preview`. Pass `--exe` to use a different x64 executable, `--packer` to select a packaging tool, or `--output` to choose the package path. On Linux the script accepts Microsoft's `makemsix` as the packer.

The output is unsigned. Microsoft signs Store packages during submission. For local installation and Windows App Certification Kit testing, sign a separate test copy with a certificate matching the package Publisher and trust it on the test machine. Test launch, file associations, editing, fullscreen, sharing and recovery on Windows 11 before submitting. The runtime must be present; it is preinstalled on Windows 11.

References: [Microsoft Store package requirements](https://learn.microsoft.com/windows/apps/publish/store-readiness-checklist) · [Microsoft MSIX signing guide](https://learn.microsoft.com/windows/msix/package/sign-msix-package-guide) · [WebView2 Runtime distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/evergreen-vs-fixed-version) · [MSIX SDK for Linux](https://learn.microsoft.com/en-us/windows/msix/msix-sdk/msix-linux)

## Build with GitHub Actions

The manually started **Build Microsoft Store MSIX** workflow builds the current commit on Windows and uploads an unsigned package as the `neightplus-store-msix` artifact. Configure repository Actions secrets `NEIGHTPLUS_MSIX_NAME`, `NEIGHTPLUS_MSIX_PUBLISHER`, and `NEIGHTPLUS_MSIX_DISPLAY_NAME` with the exact Partner Center identity values before running it. Download the artifact from the workflow run. Remove the secrets when no longer needed.
