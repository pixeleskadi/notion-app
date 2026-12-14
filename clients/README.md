# Personal Workspace apps

All clients open the same self-hosted Personal Workspace web app. Each client stores a workspace address and keeps its own sign-in session. Pages, databases and sharing permissions live on the server. Sign in with separate accounts on each device and share the pages you want to edit together.

On the Mac running the workspace, the Mac client defaults to `http://127.0.0.1:4120`. For use from another computer or phone, enter the HTTPS address of the same workspace server. A loopback address refers to the device running the client. The clients ship without a workspace database, credentials, or private pages.

## Downloads and build

- **Mac** — `macos/build.sh OUTPUT_DIRECTORY` builds an ad-hoc signed DMG with Apple silicon (macOS 12+) and Intel (macOS 14+) binaries. It is intended for direct local installation.
- **Windows** — The Windows client workflow builds a per-user x64 Inno Setup installer and verifies it on a Windows runner. Microsoft Edge WebView2 and .NET Framework 4.8 are required.
- **Linux** — `python3 linux/build.py OUTPUT_DIRECTORY` builds a Debian/Ubuntu package and a portable archive. The portable app requires Python 3, PyGObject, GTK 3 and WebKitGTK 4.1. The Linux client workflow exercises the installed package.
- **Android** — `android/build.sh OUTPUT_DIRECTORY` builds an APK for Android 8 and later using SDK and build tools 36 and Java 21. Set `ANDROID_KEYSTORE` and `ANDROID_KEYSTORE_PASSWORD_FILE` to use your own private signing key with alias `personal-workspace`. Keep the same key for future APK updates. CI generates a separate short-lived test key.

Use **Open in Browser** for flows requiring an external identity provider, such as Google Calendar authorization, or for Android file downloads. Browser and app sign-in sessions are separate.
