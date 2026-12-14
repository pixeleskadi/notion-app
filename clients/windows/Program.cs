using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace PersonalWorkspace
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new WorkspaceWindow());
        }
    }

    sealed class WorkspaceWindow : Form
    {
        readonly string dataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Personal Workspace");
        readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, Visible = false };
        readonly TextBox address = new TextBox { Dock = DockStyle.Fill, Font = new Font("Segoe UI", 11) };
        readonly Label status = new Label { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(12, 4, 12, 4) };
        readonly Button back = new Button { Text = "Back", AutoSize = true, Enabled = false };
        readonly Button reload = new Button { Text = "Reload", AutoSize = true, Enabled = false };
        bool browserAvailable;
        readonly Button connect = new Button { Text = "Connect", AutoSize = true, Enabled = false };
        Uri workspace;
        TableLayoutPanel connection;

        string AddressFile => Path.Combine(dataFolder, "workspace-url.txt");

        public WorkspaceWindow()
        {
            Text = "Personal Workspace";
            ClientSize = new Size(1130, 760);
            MinimumSize = new Size(640, 450);
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            var menu = new MenuStrip();
            var workspaceMenu = new ToolStripMenuItem("Workspace");
            workspaceMenu.DropDownItems.Add("Server settings…", null, (_, __) => {
                connection.Visible = !connection.Visible;
                if (connection.Visible) address.Focus();
            });
            workspaceMenu.DropDownItems.Add("Reload", null, (_, __) => {
                if (reload.Enabled) view.Reload();
            });
            workspaceMenu.DropDownItems.Add("Go back", null, (_, __) => {
                if (view.CanGoBack) view.GoBack();
            });
            workspaceMenu.DropDownItems.Add("Open in browser", null, (_, __) => {
                if (browserAvailable) OpenExternal(workspace?.AbsoluteUri ?? "https://developer.microsoft.com/microsoft-edge/webview2/");
            });
            menu.Items.Add(workspaceMenu);
            MainMenuStrip = menu;

            connection = new TableLayoutPanel {
                Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(8),
                ColumnCount = 2, RowCount = 1
            };
            connection.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            connection.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            connection.Controls.Add(address, 0, 0);
            connection.Controls.Add(connect, 1, 0);
            address.AccessibleName = "Workspace address";
            Controls.Add(view);
            Controls.Add(status);
            Controls.Add(connection);
            Controls.Add(menu);
            status.Text = "Enter the HTTPS address of your shared workspace.";
            connect.Click += (_, __) => Connect(address.Text);
            address.KeyDown += (_, e) => {
                if (e.KeyCode == Keys.Enter && connect.Enabled) {
                    Connect(address.Text);
                    e.SuppressKeyPress = true;
                }
            };
            back.Click += (_, __) => { if (view.CanGoBack) view.GoBack(); };
            reload.Click += (_, __) => view.Reload();
            Shown += async (_, __) => {
                try {
                    Directory.CreateDirectory(dataFolder);
                    var environment = await CoreWebView2Environment.CreateAsync(
                        userDataFolder: Path.Combine(dataFolder, "WebView"));
                    await view.EnsureCoreWebView2Async(environment);
                    ConfigureView();
                    connect.Enabled = true;
                    if (File.Exists(AddressFile)) {
                        address.Text = File.ReadAllText(AddressFile);
                        Connect(address.Text);
                    } else {
                        address.Focus();
                    }
                } catch (WebView2RuntimeNotFoundException) {
                    status.Text = "Install the Microsoft Edge WebView2 Runtime, then reopen this app.";
                    browserAvailable = true;
                } catch (Exception) {
                    status.Text = "The app could not start its browser. Try reopening it.";
                }
            };
        }

        void ConfigureView()
        {
            var settings = view.CoreWebView2.Settings;
            settings.AreHostObjectsAllowed = false;
            settings.IsWebMessageEnabled = false;
            settings.IsStatusBarEnabled = false;
            view.NavigationStarting += (_, e) => {
                if (IsWorkspace(e.Uri)) return;
                e.Cancel = true;
                if (e.IsUserInitiated || e.IsRedirected) OpenExternal(e.Uri);
            };
            view.CoreWebView2.NewWindowRequested += (_, e) => {
                e.Handled = true;
                if (IsWorkspace(e.Uri)) view.CoreWebView2.Navigate(e.Uri);
                else if (e.IsUserInitiated) OpenExternal(e.Uri);
            };
            view.NavigationCompleted += (_, e) => {
                back.Enabled = view.CanGoBack;
                status.Text = e.IsSuccess ? "" : "Could not open the workspace. Check the address and try Reload.";
            };
        }

        void Connect(string value)
        {
            if (!Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri) ||
                !string.IsNullOrEmpty(uri.UserInfo) || string.IsNullOrEmpty(uri.Host) ||
                !(uri.Scheme == "https" || uri.Scheme == "http" && uri.IsLoopback)) {
                status.Text = "Enter an HTTPS workspace address, or a local address on this computer.";
                return;
            }
            var origin = new Uri(uri.GetLeftPart(UriPartial.Authority));
            workspace = origin;
            address.Text = origin.GetLeftPart(UriPartial.Authority);
            try {
                File.WriteAllText(AddressFile, address.Text);
            } catch (IOException) {
                status.Text = "The workspace address could not be saved.";
                return;
            }
            connection.Hide();
            view.Visible = reload.Enabled = browserAvailable = true;
            status.Text = "Connecting…";
            view.CoreWebView2.Navigate(origin.AbsoluteUri);
        }

        bool IsWorkspace(string value)
        {
            return workspace != null && Uri.TryCreate(value, UriKind.Absolute, out var target) &&
                string.IsNullOrEmpty(target.UserInfo) &&
                Uri.Compare(workspace, target, UriComponents.SchemeAndServer, UriFormat.SafeUnescaped,
                    StringComparison.OrdinalIgnoreCase) == 0;
        }

        void OpenExternal(string value)
        {
            if (!Uri.TryCreate(value, UriKind.Absolute, out var link) ||
                !string.IsNullOrEmpty(link.UserInfo) || (link.Scheme != "https" && link.Scheme != "http")) return;
            try {
                Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true });
            } catch (System.ComponentModel.Win32Exception) {
                status.Text = "Could not open your default browser.";
            }
        }
    }
}
