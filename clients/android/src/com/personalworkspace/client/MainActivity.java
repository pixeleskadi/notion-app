package com.personalworkspace.client;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.TextView;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final int CHOOSE_FILE = 10;
    private LinearLayout connection;
    private EditText address;
    private TextView status;
    private WebView workspace;
    private URI origin;
    private ValueCallback<Uri[]> fileChooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
        }

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = new TextView(this);
        title.setText("Personal Workspace");
        title.setTextSize(16);
        int titlePad = Math.round(12 * getResources().getDisplayMetrics().density);
        title.setPadding(titlePad, 0, 0, 0);
        actions.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        Button menu = button("⋮", anchor -> {
            PopupMenu popup = new PopupMenu(this, anchor);
            popup.getMenu().add(0, 1, 0, "Server settings");
            popup.getMenu().add(0, 2, 1, "Reload");
            popup.getMenu().add(0, 3, 2, "Open in browser");
            popup.setOnMenuItemClickListener(item -> {
                switch (item.getItemId()) {
                    case 1:
                        connection.setVisibility(connection.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE);
                        return true;
                    case 2:
                        if (origin != null) {
                            if (workspace.getUrl() == null) connect();
                            else workspace.reload();
                        }
                        return true;
                    case 3:
                        if (origin != null) openExternal(workspace.getUrl() == null ? origin.toString() : workspace.getUrl());
                        return true;
                    default:
                        return false;
                }
            });
            popup.show();
        });
        menu.setContentDescription("Workspace menu");
        actions.addView(menu, new LinearLayout.LayoutParams(Math.round(48 * getResources().getDisplayMetrics().density), -2));
        root.addView(actions);

        connection = new LinearLayout(this);
        connection.setOrientation(LinearLayout.VERTICAL);
        int pad = Math.round(12 * getResources().getDisplayMetrics().density);
        connection.setPadding(pad, 0, pad, pad);
        address = new EditText(this);
        address.setSingleLine(true);
        address.setHint("https://your-workspace.example");
        address.setContentDescription("Workspace address");
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((view, action, event) -> {
            if (action != EditorInfo.IME_ACTION_GO) return false;
            connect();
            return true;
        });
        connection.addView(address);
        connection.addView(button("Connect", v -> connect()));
        root.addView(connection);

        status = new TextView(this);
        status.setPadding(pad, pad / 2, pad, pad / 2);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);
        setStatus("Enter the HTTPS address of your shared workspace.");
        workspace = new WebView(this);
        root.addView(workspace, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        configureBrowser();
        String saved = getPreferences(MODE_PRIVATE).getString("workspace", "");
        if (!saved.isEmpty()) {
            address.setText(saved);
            connect();
        }
    }

    private Button button(String title, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(title);
        button.setOnClickListener(listener);
        return button;
    }

    private static URI base(String raw) {
        if (raw == null) return null;
        try {
            URI value = new URI(raw.trim());
            if (value.getHost() == null || value.getRawUserInfo() != null || value.getScheme() == null) return null;
            String scheme = value.getScheme().toLowerCase(Locale.ROOT);
            String host = value.getHost().toLowerCase(Locale.ROOT);
            boolean localHttp = scheme.equals("http") && (host.equals("localhost") || host.equals("127.0.0.1"));
            if (!scheme.equals("https") && !localHttp) return null;
            int port = value.getPort();
            if (port == 0 || port > 65535) return null;
            if (port == (scheme.equals("https") ? 443 : 80)) port = -1;
            return new URI(scheme, null, host, port, null, null, null);
        } catch (URISyntaxException error) {
            return null;
        }
    }

    private void connect() {
        URI entered = base(address.getText().toString());
        if (entered == null) {
            setStatus("Use an HTTPS workspace address, or a loopback address on this device.");
            return;
        }
        origin = entered;
        address.setText(origin.toString());
        getPreferences(MODE_PRIVATE).edit().putString("workspace", origin.toString()).apply();
        connection.setVisibility(View.GONE);
        android.view.inputmethod.InputMethodManager keyboard =
            (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        keyboard.hideSoftInputFromWindow(address.getWindowToken(), 0);
        setStatus("Connecting…");
        workspace.loadUrl(origin.toString());
    }

    private void configureBrowser() {
        WebSettings settings = workspace.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(workspace, false);

        workspace.setWebViewClient(new WebViewClient() {
            private boolean failed;

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                String target = request.getUrl().toString();
                if (origin != null && origin.equals(base(target))) return false;
                if (request.hasGesture()) openExternal(target);
                else setStatus("To continue on another site, open the workspace in your browser.");
                return true;
            }

            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                failed = false;
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                failed = true;
                setStatus("Could not connect. Check the workspace address or try Reload.");
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (!failed && origin != null && origin.equals(base(url))) setStatus("");
            }
        });
        workspace.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooser != null) fileChooser.onReceiveValue(null);
                fileChooser = callback;
                try {
                    startActivityForResult(params.createIntent(), CHOOSE_FILE);
                    return true;
                } catch (ActivityNotFoundException error) {
                    fileChooser = null;
                    return false;
                }
            }
        });
        workspace.setDownloadListener((url, agent, disposition, mime, size) -> {
            setStatus("Open the workspace in your browser to download this file.");
        });
    }

    private void openExternal(String url) {
        if (url == null) return;
        Uri target = Uri.parse(url);
        if (target.getHost() == null || target.getUserInfo() != null ||
            !("https".equalsIgnoreCase(target.getScheme()) || "http".equalsIgnoreCase(target.getScheme()))) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, target));
        } catch (ActivityNotFoundException error) {
            setStatus("No browser is available to open this link.");
        }
    }

    private void setStatus(String message) {
        status.setText(message);
        status.setVisibility(message.isEmpty() ? View.GONE : View.VISIBLE);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == CHOOSE_FILE && fileChooser != null) {
            fileChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileChooser = null;
        }
    }

    @Override public void onBackPressed() {
        if (workspace.canGoBack()) workspace.goBack();
        else super.onBackPressed();
    }
}
