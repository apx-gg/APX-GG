using Microsoft.Win32;
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Path = System.IO.Path;

namespace APXInstaller
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            var application = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
            application.Run(new InstallerWindow());
        }
    }

    internal sealed class InstallerWindow : Window
    {
        private const string AppId = "gg.apx.desktop";
        private const string InstallerKey = @"Software\APX\Installer";
        private const string PendingKey = @"Software\APX\InstallerPending";
        private const string AppExe = "APX.exe";
        private static readonly Brush BackgroundBrush = BrushOf("#0B0B0D");
        private static readonly Brush PanelBrush = BrushOf("#111114");
        private static readonly Brush CrimsonBrush = BrushOf("#D51136");
        private static readonly Brush CrimsonHoverBrush = BrushOf("#EA1D45");
        private static readonly Brush TextBrush = BrushOf("#F5F5F7");
        private static readonly Brush MutedBrush = BrushOf("#96969F");
        private static readonly Brush BorderBrush = BrushOf("#29292F");
        private readonly Grid contentHost = new Grid();
        private readonly Button minimizeButton;
        private readonly Button closeButton;
        private readonly DispatcherTimer statusTimer;
        private readonly InstallationOptions options;
        private readonly string version;
        private readonly string installerLogPath;
        private readonly string statusPath;
        private string engineTempPath;
        private string installDirectory;
        private string currentPhase = "";
        private Stage stage = Stage.Welcome;
        private bool optionsExpanded;
        private readonly TextBlock progressStatus = Label("Installing APX", 16, MutedBrush, FontWeights.Normal);
        private readonly Border progressBar = new Border();
        private readonly Button installButton;
        private readonly Button enterButton;
        private readonly Button retryButton;
        private readonly TextBlock errorMessage = Label("APX could not finish installing.", 15, TextBrush, FontWeights.Normal);

        private enum Stage { Welcome, Installing, Complete, Error }

        public InstallerWindow()
        {
            version = ResourceText("APXInstaller.Version").Trim();
            statusPath = Path.Combine(Path.GetTempPath(), "APX-Install-" + Guid.NewGuid().ToString("N") + ".ini");
            var logDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "APX", "InstallerLogs");
            Directory.CreateDirectory(logDirectory);
            installerLogPath = Path.Combine(logDirectory, "setup-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".log");
            options = ReadOptions();
            installDirectory = options.InstallDirectory;

            Title = "APX";
            Width = 848;
            Height = 592;
            MinWidth = 720;
            MinHeight = 540;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.CanMinimize;
            Background = BackgroundBrush;
            SnapsToDevicePixels = true;
            UseLayoutRounding = true;
            AutomationProperties.SetName(this, "APX installer");

            var shell = new Grid { Background = BackgroundBrush };
            shell.RowDefinitions.Add(new RowDefinition { Height = new GridLength(42) });
            shell.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            shell.RowDefinitions.Add(new RowDefinition { Height = new GridLength(34) });
            Content = shell;

            var titleBar = BuildTitleBar(out minimizeButton, out closeButton);
            shell.Children.Add(titleBar);
            Grid.SetRow(titleBar, 0);

            contentHost.ClipToBounds = true;
            shell.Children.Add(contentHost);
            Grid.SetRow(contentHost, 1);

            var footer = BuildFooter();
            shell.Children.Add(footer);
            Grid.SetRow(footer, 2);

            installButton = CreateButton("Install APX", true, InstallClicked);
            installButton.IsDefault = true;
            enterButton = CreateButton("Enter APX", true, EnterClicked);
            enterButton.IsDefault = true;
            retryButton = CreateButton("Try again", false, RetryClicked);
            statusTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(250) };
            statusTimer.Tick += StatusTimerTick;
            Closed += delegate { statusTimer.Stop(); CleanupEngine(); };
            RenderWelcome(false);
        }

        private UIElement BuildTitleBar(out Button minimize, out Button close)
        {
            var bar = new Grid { Background = BackgroundBrush, Margin = new Thickness(18, 0, 12, 0) };
            bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var label = Label("APX", 13, TextBrush, FontWeights.SemiBold);
            label.VerticalAlignment = VerticalAlignment.Center;
            AutomationProperties.SetName(label, "APX");
            bar.Children.Add(label);
            label.MouseLeftButtonDown += DragWindow;
            minimize = CreateWindowButton("−", "Minimize APX installer", delegate { WindowState = WindowState.Minimized; });
            close = CreateWindowButton("×", "Close APX installer", delegate { Close(); });
            var controls = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            controls.Children.Add(minimize);
            controls.Children.Add(close);
            bar.Children.Add(controls);
            Grid.SetColumn(controls, 1);
            bar.MouseLeftButtonDown += DragWindow;
            return bar;
        }

        private static Button CreateWindowButton(string glyph, string name, Action click)
        {
            var button = new Button {
                Content = glyph, Width = 36, Height = 30, Margin = new Thickness(4, 0, 0, 0),
                Background = BackgroundBrush, Foreground = MutedBrush, BorderBrush = Brushes.Transparent,
                BorderThickness = new Thickness(1), FontFamily = new FontFamily("Segoe UI"), FontSize = 17,
                Template = ButtonTemplate(BackgroundBrush, BrushOf("#1B1B20"), BrushOf("#24242A"), BorderBrush),
                Focusable = true
            };
            AutomationProperties.SetName(button, name);
            button.Click += delegate { click(); };
            return button;
        }

        private UIElement BuildFooter()
        {
            var footer = new Grid { Margin = new Thickness(22, 0, 22, 0), Background = BackgroundBrush };
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var versionText = Label("APX Desktop  " + version, 11, BrushOf("#777780"), FontWeights.Normal);
            versionText.VerticalAlignment = VerticalAlignment.Center;
            footer.Children.Add(versionText);
            var privacy = Label("Your APX account and files stay yours.", 11, BrushOf("#62626B"), FontWeights.Normal);
            privacy.VerticalAlignment = VerticalAlignment.Center;
            footer.Children.Add(privacy);
            Grid.SetColumn(privacy, 1);
            return footer;
        }

        private void RenderWelcome(bool animate)
        {
            stage = Stage.Welcome;
            closeButton.IsEnabled = true;
            minimizeButton.IsEnabled = true;
            var panel = new Grid { Margin = new Thickness(48, 20, 48, 12) };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Width = 580 };
            stack.Children.Add(BuildLogo(260, 69));

            var headline = Label("Your game. Your people.", 31, TextBrush, FontWeights.SemiBold);
            headline.HorizontalAlignment = HorizontalAlignment.Center;
            headline.Margin = new Thickness(0, 26, 0, 0);
            AutomationProperties.SetName(headline, "Your game. Your people.");
            stack.Children.Add(headline);

            var subtitle = Label("A new home for the way you play.", 16, MutedBrush, FontWeights.Normal);
            subtitle.HorizontalAlignment = HorizontalAlignment.Center;
            subtitle.Margin = new Thickness(0, 8, 0, 28);
            stack.Children.Add(subtitle);

            installButton.Width = 236;
            installButton.Height = 58;
            installButton.HorizontalAlignment = HorizontalAlignment.Center;
            stack.Children.Add(installButton);

            Border optionPanel = null;
            var optionsToggle = new ToggleButton {
                Content = optionsExpanded ? "⌃   Installation options" : "⌄   Installation options",
                Background = Brushes.Transparent, Foreground = MutedBrush, BorderBrush = Brushes.Transparent,
                BorderThickness = new Thickness(0), FontSize = 13, Margin = new Thickness(0, 15, 0, 8),
                HorizontalAlignment = HorizontalAlignment.Center, Padding = new Thickness(12, 8, 12, 8),
                Template = ButtonTemplate(Brushes.Transparent, BrushOf("#151519"), BrushOf("#19191E"), Brushes.Transparent, typeof(ToggleButton))
            };
            AutomationProperties.SetName(optionsToggle, "Installation options");
            optionsToggle.IsChecked = optionsExpanded;
            optionsToggle.Click += delegate {
                optionsExpanded = optionsToggle.IsChecked == true;
                optionsToggle.Content = optionsExpanded ? "⌃   Installation options" : "⌄   Installation options";
                AnimateOptionsPanel(optionPanel, optionsExpanded);
                Height = optionsExpanded ? 704 : 592;
            };
            stack.Children.Add(optionsToggle);

            optionPanel = BuildOptionsPanel();
            optionPanel.Visibility = optionsExpanded ? Visibility.Visible : Visibility.Collapsed;
            optionPanel.Opacity = optionsExpanded ? 1 : 0;
            stack.Children.Add(optionPanel);

            panel.Children.Add(stack);
            SwapContent(panel, animate, installButton);
        }

        private Border BuildOptionsPanel()
        {
            var border = new Border {
                Background = PanelBrush, BorderBrush = BorderBrush, BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(13), Padding = new Thickness(17, 14, 17, 15),
                HorizontalAlignment = HorizontalAlignment.Stretch, Margin = new Thickness(0, 0, 0, 2)
            };
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            var caption = Label("INSTALL LOCATION", 10, BrushOf("#E02B4C"), FontWeights.SemiBold);
            caption.Margin = new Thickness(0, 0, 0, 6);
            grid.Children.Add(caption);
            var pathRow = new Grid { Margin = new Thickness(0, 0, 0, 9) };
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var pathBox = new TextBox {
                Text = installDirectory, Height = 37, Padding = new Thickness(10, 8, 10, 8),
                Background = BrushOf("#09090B"), Foreground = TextBrush, CaretBrush = CrimsonBrush,
                BorderBrush = BorderBrush, BorderThickness = new Thickness(1), FontSize = 12,
                VerticalContentAlignment = VerticalAlignment.Center,
                Template = TextBoxTemplate()
            };
            AutomationProperties.SetName(pathBox, "APX installation folder");
            pathBox.TextChanged += delegate { installDirectory = pathBox.Text.Trim(); };
            pathRow.Children.Add(pathBox);
            var browse = CreateButton("Browse", false, delegate { BrowseFolder(pathBox); });
            browse.Width = 76;
            browse.Height = 37;
            browse.Margin = new Thickness(8, 0, 0, 0);
            pathRow.Children.Add(browse);
            Grid.SetColumn(browse, 1);
            grid.Children.Add(pathRow);
            Grid.SetRow(pathRow, 1);

            var checks = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Left };
            checks.Children.Add(StyledCheckBox("Desktop shortcut", options.DesktopShortcut, value => options.DesktopShortcut = value));
            checks.Children.Add(StyledCheckBox("Start menu", options.StartMenuShortcut, value => options.StartMenuShortcut = value));
            checks.Children.Add(StyledCheckBox("Start with Windows", options.Startup, value => options.Startup = value));
            grid.Children.Add(checks);
            Grid.SetRow(checks, 2);

            var allUsers = StyledCheckBox("Install for all users", options.AllUsers, value => {
                if (!options.ExistingMachineInstall) options.AllUsers = value;
            });
            allUsers.Margin = new Thickness(0, 9, 0, 0);
            allUsers.IsEnabled = !options.ExistingMachineInstall;
            AutomationProperties.SetHelpText(allUsers, options.ExistingMachineInstall
                ? "This APX installation already belongs to all users and will remain in that location."
                : "Windows will ask for permission only if this option needs it.");
            grid.Children.Add(allUsers);
            Grid.SetRow(allUsers, 3);

            var note = Label(options.ExistingMachineInstall
                ? "This will update APX where it is already installed."
                : "APX installs just for you by default.", 11, BrushOf("#777780"), FontWeights.Normal);
            note.Margin = new Thickness(0, 7, 0, 0);
            grid.Children.Add(note);
            Grid.SetRow(note, 4);
            border.Child = grid;
            return border;
        }

        private static CheckBox StyledCheckBox(string text, bool isChecked, Action<bool> changed)
        {
            var box = new CheckBox {
                Content = text, IsChecked = isChecked, Foreground = MutedBrush, FontSize = 11,
                Margin = new Thickness(0, 0, 16, 0), VerticalAlignment = VerticalAlignment.Center,
                Focusable = true
            };
            var visual = new FrameworkElementFactory(typeof(StackPanel));
            visual.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);
            var square = new FrameworkElementFactory(typeof(Border));
            square.Name = "markBox";
            square.SetValue(Border.WidthProperty, 15.0);
            square.SetValue(Border.HeightProperty, 15.0);
            square.SetValue(Border.CornerRadiusProperty, new CornerRadius(4));
            square.SetValue(Border.BorderBrushProperty, BorderBrush);
            square.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            square.SetValue(Border.BackgroundProperty, BrushOf("#09090B"));
            square.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            var check = new FrameworkElementFactory(typeof(TextBlock));
            check.SetValue(TextBlock.TextProperty, "✓");
            check.SetValue(TextBlock.ForegroundProperty, TextBrush);
            check.SetValue(TextBlock.FontSizeProperty, 11.0);
            check.SetValue(TextBlock.FontWeightProperty, FontWeights.Bold);
            check.SetValue(TextBlock.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            check.SetValue(TextBlock.VerticalAlignmentProperty, VerticalAlignment.Center);
            check.SetValue(UIElement.VisibilityProperty, Visibility.Collapsed);
            check.Name = "checkGlyph";
            square.AppendChild(check);
            var label = new FrameworkElementFactory(typeof(ContentPresenter));
            label.SetValue(ContentPresenter.ContentSourceProperty, "Content");
            label.SetValue(FrameworkElement.MarginProperty, new Thickness(7, 0, 0, 0));
            label.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            visual.AppendChild(square);
            visual.AppendChild(label);
            var template = new ControlTemplate(typeof(CheckBox)) { VisualTree = visual };
            var checkedTrigger = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
            checkedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, CrimsonBrush, "markBox"));
            checkedTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, CrimsonBrush, "markBox"));
            checkedTrigger.Setters.Add(new Setter(UIElement.VisibilityProperty, Visibility.Visible, "checkGlyph"));
            template.Triggers.Add(checkedTrigger);
            var focusTrigger = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focusTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, TextBrush, "markBox"));
            focusTrigger.Setters.Add(new Setter(Border.BorderThicknessProperty, new Thickness(2), "markBox"));
            template.Triggers.Add(focusTrigger);
            box.Template = template;
            AutomationProperties.SetName(box, text);
            box.Checked += delegate { changed(true); };
            box.Unchecked += delegate { changed(false); };
            return box;
        }

        private void InstallClicked(object sender, RoutedEventArgs e)
        {
            if (String.IsNullOrWhiteSpace(installDirectory)) {
                ShowError("Choose an installation folder to continue.", false);
                return;
            }
            var downgrade = CheckDowngrade();
            if (!String.IsNullOrEmpty(downgrade)) {
                ShowError(downgrade, false);
                return;
            }

            try {
                SaveOptions();
                Directory.CreateDirectory(Path.GetDirectoryName(statusPath));
                File.WriteAllText(statusPath, "[Install]\r\nphase=Starting\r\n", Encoding.UTF8);
                AppendLog("Starting APX engine " + version + ".");
                RenderInstalling(true);
                statusTimer.Start();
                Task.Run(() => RunInstallerEngine());
            } catch (Exception exception) {
                AppendLog("Could not start installer: " + exception.GetType().Name + " " + exception.Message);
                ShowError("APX couldn't start the installation. Check that you have enough free space and try again.", true);
            }
        }

        private void RunInstallerEngine()
        {
            int exitCode = -1;
            Exception error = null;
            try {
                engineTempPath = ExtractEngine();
                var startInfo = new ProcessStartInfo {
                    FileName = engineTempPath,
                    Arguments = "/S",
                    UseShellExecute = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                    WorkingDirectory = Path.GetDirectoryName(engineTempPath)
                };
                using (var process = Process.Start(startInfo)) {
                    if (process == null) throw new InvalidOperationException("The APX installation engine could not be started.");
                    process.WaitForExit();
                    exitCode = process.ExitCode;
                }
            } catch (Exception exception) {
                error = exception;
            }

            var result = exitCode;
            var failure = error;
            Dispatcher.BeginInvoke(new Action(() => FinishInstallation(result, failure)));
        }

        private string ExtractEngine()
        {
            var folder = Path.Combine(Path.GetTempPath(), "APX-Setup-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            var target = Path.Combine(folder, "APX-Install-Engine.exe");
            var expectedHash = ResourceText("APXInstaller.EngineSha256").Trim();
            using (var input = Resource("APXInstaller.Engine"))
            using (var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var sha = SHA256.Create()) {
                var buffer = new byte[128 * 1024];
                int count;
                while ((count = input.Read(buffer, 0, buffer.Length)) > 0) {
                    output.Write(buffer, 0, count);
                    sha.TransformBlock(buffer, 0, count, null, 0);
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                output.Flush(true);
                var actual = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
                if (!String.Equals(actual, expectedHash, StringComparison.OrdinalIgnoreCase)) {
                    throw new InvalidDataException("The APX installer payload failed its integrity check.");
                }
            }
            AppendLog("Installer payload hash verified.");
            return target;
        }

        private void FinishInstallation(int exitCode, Exception failure)
        {
            statusTimer.Stop();
            if (failure != null) {
                AppendLog("Installation failed: " + failure.GetType().Name + " " + failure.Message);
                CleanupEngine();
                ShowError("APX couldn't finish installing. Check your connection and available disk space, then try again. Your APX account and settings are kept.", true);
                return;
            }
            AppendLog("Installer engine returned " + exitCode.ToString(CultureInfo.InvariantCulture) + ".");
            if (exitCode != 0) {
                CleanupEngine();
                ShowError("APX couldn't finish installing. Windows stopped the installation or the setup engine reported an error. Try again, and choose Install for all users only if you approve the Windows permission prompt.", true);
                return;
            }
            if (!File.Exists(Path.Combine(installDirectory, AppExe))
                || !File.Exists(Path.Combine(installDirectory, "resources", "app.asar"))) {
                AppendLog("Installation did not leave the APX application files in the selected folder.");
                CleanupEngine();
                ShowError("APX didn't finish installing. The installed application files could not be verified. Try again or choose a different folder.", true);
                return;
            }
            AppendLog("Installation verified at " + installDirectory + ".");
            CleanupEngine();
            RenderComplete(true);
        }

        private void RenderInstalling(bool animate)
        {
            stage = Stage.Installing;
            closeButton.IsEnabled = false;
            var panel = new Grid { Margin = new Thickness(52, 24, 52, 20) };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            stack.Children.Add(BuildLogo(216, 58));
            var headline = Label("Making yourself at home.", 28, TextBrush, FontWeights.SemiBold);
            headline.HorizontalAlignment = HorizontalAlignment.Center;
            headline.Margin = new Thickness(0, 26, 0, 0);
            stack.Children.Add(headline);
            progressStatus.Text = "Preparing your APX installation…";
            progressStatus.HorizontalAlignment = HorizontalAlignment.Center;
            progressStatus.Margin = new Thickness(0, 9, 0, 23);
            stack.Children.Add(progressStatus);
            var track = new Grid { Width = 420, Height = 4, ClipToBounds = true, Background = BrushOf("#222228"), HorizontalAlignment = HorizontalAlignment.Center };
            progressBar.Background = CrimsonBrush;
            progressBar.CornerRadius = new CornerRadius(4);
            progressBar.Width = 120;
            progressBar.HorizontalAlignment = HorizontalAlignment.Left;
            track.Children.Add(progressBar);
            stack.Children.Add(track);
            var info = Label("Your settings and files are staying right where they are.", 12, BrushOf("#777780"), FontWeights.Normal);
            info.HorizontalAlignment = HorizontalAlignment.Center;
            info.Margin = new Thickness(0, 22, 0, 0);
            stack.Children.Add(info);
            panel.Children.Add(stack);
            SwapContent(panel, animate, null);

            if (SystemParameters.ClientAreaAnimation) progressBar.BeginAnimation(FrameworkElement.MarginProperty, new ThicknessAnimation { From = new Thickness(-140, 0, 0, 0), To = new Thickness(440, 0, 0, 0), Duration = TimeSpan.FromSeconds(1.6), RepeatBehavior = RepeatBehavior.Forever });
        }

        private void RenderComplete(bool animate)
        {
            stage = Stage.Complete;
            closeButton.IsEnabled = true;
            progressBar.BeginAnimation(FrameworkElement.MarginProperty, null);
            var panel = new Grid { Margin = new Thickness(52, 24, 52, 20) };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            stack.Children.Add(BuildLogo(224, 60));
            var headline = Label("You're all set.", 30, TextBrush, FontWeights.SemiBold);
            headline.HorizontalAlignment = HorizontalAlignment.Center;
            headline.Margin = new Thickness(0, 27, 0, 0);
            stack.Children.Add(headline);
            var subtitle = Label("Your new home for gaming is ready.", 16, MutedBrush, FontWeights.Normal);
            subtitle.HorizontalAlignment = HorizontalAlignment.Center;
            subtitle.Margin = new Thickness(0, 8, 0, 25);
            stack.Children.Add(subtitle);
            enterButton.Width = 220;
            enterButton.Height = 56;
            enterButton.HorizontalAlignment = HorizontalAlignment.Center;
            stack.Children.Add(enterButton);
            panel.Children.Add(stack);
            SwapContent(panel, animate, enterButton);
        }

        private void RenderError(bool animate)
        {
            stage = Stage.Error;
            closeButton.IsEnabled = true;
            progressBar.BeginAnimation(FrameworkElement.MarginProperty, null);
            var panel = new Grid { Margin = new Thickness(52, 24, 52, 20) };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Width = 530 };
            stack.Children.Add(BuildLogo(184, 49));
            var headline = Label("We couldn't install APX.", 27, TextBrush, FontWeights.SemiBold);
            headline.HorizontalAlignment = HorizontalAlignment.Center;
            headline.Margin = new Thickness(0, 27, 0, 0);
            stack.Children.Add(headline);
            errorMessage.TextWrapping = TextWrapping.Wrap;
            errorMessage.TextAlignment = TextAlignment.Center;
            errorMessage.HorizontalAlignment = HorizontalAlignment.Center;
            errorMessage.Margin = new Thickness(0, 10, 0, 20);
            stack.Children.Add(errorMessage);
            retryButton.Width = 164;
            retryButton.Height = 50;
            retryButton.HorizontalAlignment = HorizontalAlignment.Center;
            stack.Children.Add(retryButton);
            var log = Label("A setup log is saved in your APX installer logs folder.", 11, BrushOf("#707079"), FontWeights.Normal);
            log.HorizontalAlignment = HorizontalAlignment.Center;
            log.Margin = new Thickness(0, 14, 0, 0);
            stack.Children.Add(log);
            panel.Children.Add(stack);
            SwapContent(panel, animate, retryButton);
        }

        private void ShowError(string message, bool withLog)
        {
            errorMessage.Text = message;
            if (withLog) AppendLog(message);
            RenderError(stage != Stage.Welcome);
        }

        private void StatusTimerTick(object sender, EventArgs e)
        {
            try {
                if (!File.Exists(statusPath)) return;
                var phase = ReadIniValue(statusPath, "phase");
                if (String.IsNullOrEmpty(phase) || phase == currentPhase) return;
                currentPhase = phase;
                if (phase == "Preparing") progressStatus.Text = "Preparing your APX installation…";
                else if (phase == "Finishing") progressStatus.Text = "Putting the finishing touches on APX…";
                else if (phase == "Complete") progressStatus.Text = "Finalizing APX…";
            } catch { }
        }

        private void RetryClicked(object sender, RoutedEventArgs e) { RenderWelcome(true); }

        private void EnterClicked(object sender, RoutedEventArgs e)
        {
            var executable = Path.Combine(installDirectory, AppExe);
            if (!File.Exists(executable)) {
                ShowError("APX is installed, but Windows couldn't open it from the selected folder.", true);
                return;
            }
            try {
                Process.Start(new ProcessStartInfo { FileName = executable, UseShellExecute = true, WorkingDirectory = installDirectory });
                Close();
            } catch (Exception exception) {
                AppendLog("APX launch failed: " + exception.GetType().Name + " " + exception.Message);
                ShowError("APX is installed, but couldn't be opened. You can launch it from the Start menu.", true);
            }
        }

        private void BrowseFolder(TextBox pathBox)
        {
            using (var dialog = new System.Windows.Forms.FolderBrowserDialog()) {
                dialog.Description = "Choose where APX should be installed";
                dialog.SelectedPath = installDirectory;
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog() == System.Windows.Forms.DialogResult.OK) pathBox.Text = dialog.SelectedPath;
            }
        }

        private void SaveOptions()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(statusPath));
            using (var key = Registry.CurrentUser.CreateSubKey(PendingKey)) {
                key.SetValue("Bootstrapper", "1", RegistryValueKind.String);
                key.SetValue("AdvancedRequested", "1", RegistryValueKind.String);
                key.SetValue("InstallDirectory", installDirectory, RegistryValueKind.String);
                key.SetValue("DesktopShortcut", options.DesktopShortcut ? "1" : "0", RegistryValueKind.String);
                key.SetValue("StartMenuShortcut", options.StartMenuShortcut ? "1" : "0", RegistryValueKind.String);
                key.SetValue("Startup", options.Startup ? "1" : "0", RegistryValueKind.String);
                key.SetValue("AllUsers", options.AllUsers ? "1" : "0", RegistryValueKind.String);
                key.SetValue("StatusPath", statusPath, RegistryValueKind.String);
            }
        }

        private void AppendLog(string message)
        {
            try { File.AppendAllText(installerLogPath, DateTime.Now.ToString("u", CultureInfo.InvariantCulture) + "  " + message + Environment.NewLine, Encoding.UTF8); } catch { }
        }

        private void CleanupEngine()
        {
            if (String.IsNullOrEmpty(engineTempPath)) return;
            try {
                var folder = Path.GetDirectoryName(engineTempPath);
                File.Delete(engineTempPath);
                Directory.Delete(folder, false);
            } catch { }
            engineTempPath = null;
        }

        private string CheckDowngrade()
        {
            var installed = FindInstalledVersion();
            if (String.IsNullOrEmpty(installed)) return null;
            Version currentVersion;
            Version installedVersion;
            if (Version.TryParse(version.Split('-')[0].Split('+')[0], out currentVersion)
                && Version.TryParse(installed.Split('-')[0].Split('+')[0], out installedVersion)
                && installedVersion > currentVersion) {
                return "A newer APX version is already installed. Download the latest installer to continue.";
            }
            return null;
        }

        private string FindInstalledVersion()
        {
            return FindInstalledVersion(Registry.CurrentUser) ?? FindInstalledVersion(Registry.LocalMachine);
        }

        private static string FindInstalledVersion(RegistryKey root)
        {
            const string uninstallPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
            try {
                using (var uninstall = root.OpenSubKey(uninstallPath)) {
                    if (uninstall == null) return null;
                    foreach (var childName in uninstall.GetSubKeyNames()) {
                        using (var child = uninstall.OpenSubKey(childName)) {
                            if (child == null) continue;
                            var displayName = child.GetValue("DisplayName") as string;
                            if (String.Equals(displayName, "APX", StringComparison.OrdinalIgnoreCase)
                                || childName.IndexOf(AppId, StringComparison.OrdinalIgnoreCase) >= 0) {
                                var displayVersion = child.GetValue("DisplayVersion") as string;
                                if (!String.IsNullOrEmpty(displayVersion)) return displayVersion;
                            }
                        }
                    }
                }
            } catch { }
            return null;
        }

        private InstallationOptions ReadOptions()
        {
            var result = new InstallationOptions {
                InstallDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "APX"),
                DesktopShortcut = false,
                StartMenuShortcut = true,
                Startup = false,
                AllUsers = false
            };
            try {
                using (var key = Registry.CurrentUser.OpenSubKey(InstallerKey)) {
                    if (key != null) {
                        result.DesktopShortcut = ReadBool(key, "DesktopShortcut", result.DesktopShortcut);
                        result.StartMenuShortcut = ReadBool(key, "StartMenuShortcut", result.StartMenuShortcut);
                        result.Startup = ReadBool(key, "Startup", result.Startup);
                    }
                }
            } catch { }

            var machine = FindInstalledLocation(Registry.LocalMachine);
            if (!String.IsNullOrEmpty(machine)) {
                result.InstallDirectory = machine;
                result.AllUsers = true;
                result.ExistingMachineInstall = true;
            } else {
                var user = FindInstalledLocation(Registry.CurrentUser);
                if (!String.IsNullOrEmpty(user)) result.InstallDirectory = user;
            }
            return result;
        }

        private static string FindInstalledLocation(RegistryKey root)
        {
            const string uninstallPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
            try {
                using (var uninstall = root.OpenSubKey(uninstallPath)) {
                    if (uninstall == null) return null;
                    foreach (var childName in uninstall.GetSubKeyNames()) {
                        using (var child = uninstall.OpenSubKey(childName)) {
                            if (child == null) continue;
                            var displayName = child.GetValue("DisplayName") as string;
                            if (String.Equals(displayName, "APX", StringComparison.OrdinalIgnoreCase)
                                || childName.IndexOf(AppId, StringComparison.OrdinalIgnoreCase) >= 0) {
                                var location = child.GetValue("InstallLocation") as string;
                                if (!String.IsNullOrWhiteSpace(location)) return location;
                            }
                        }
                    }
                }
            } catch { }
            return null;
        }

        private static bool ReadBool(RegistryKey key, string name, bool fallback)
        {
            var value = key.GetValue(name);
            if (value == null) return fallback;
            var text = Convert.ToString(value, CultureInfo.InvariantCulture);
            return text == "1" || text.Equals("true", StringComparison.OrdinalIgnoreCase);
        }

        private static string ReadIniValue(string path, string key)
        {
            foreach (var line in File.ReadAllLines(path)) {
                var index = line.IndexOf('=');
                if (index > 0 && line.Substring(0, index).Trim().Equals(key, StringComparison.OrdinalIgnoreCase)) return line.Substring(index + 1).Trim();
            }
            return "";
        }

        private static UIElement BuildLogo(double width, double height)
        {
            var logo = new Grid { Width = width, Height = height, HorizontalAlignment = HorizontalAlignment.Center };
            var image = new Image { Stretch = Stretch.Fill, SnapsToDevicePixels = true };
            using (var stream = Resource("APXInstaller.Mark")) {
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.CacheOption = BitmapCacheOption.OnLoad;
                bitmap.StreamSource = stream;
                bitmap.EndInit();
                image.Source = bitmap;
            }
            logo.Children.Add(image);
            var x = new System.Windows.Shapes.Path {
                Data = Geometry.Parse("M438,11 L492,11 L664,166 L606,166 Z M432,166 L488,166 L659,11 L605,11 Z"),
                Fill = CrimsonBrush,
                Stretch = Stretch.Fill,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                VerticalAlignment = VerticalAlignment.Stretch,
                IsHitTestVisible = false
            };
            logo.Children.Add(x);
            AutomationProperties.SetName(logo, "APX");
            return logo;
        }

        private void SwapContent(UIElement next, bool animate, IInputElement focus)
        {
            Action show = delegate {
                contentHost.Children.Clear();
                contentHost.Opacity = 0;
                contentHost.Children.Add(next);
                if (animate && SystemParameters.ClientAreaAnimation) {
                    var fade = new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(220)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } };
                    contentHost.BeginAnimation(OpacityProperty, fade);
                } else contentHost.Opacity = 1;
                if (focus != null) Dispatcher.BeginInvoke(new Action(() => Keyboard.Focus(focus)), DispatcherPriority.Input);
            };
            if (contentHost.Children.Count > 0 && animate && SystemParameters.ClientAreaAnimation) {
                var fade = new DoubleAnimation(1, 0, TimeSpan.FromMilliseconds(110));
                fade.Completed += delegate { show(); };
                contentHost.BeginAnimation(OpacityProperty, fade);
            } else show();
        }

        private static void AnimateOptionsPanel(Border panel, bool expanded)
        {
            panel.Visibility = Visibility.Visible;
            var animation = new DoubleAnimation(expanded ? 0 : 1, expanded ? 1 : 0, TimeSpan.FromMilliseconds(180)) {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
            };
            animation.Completed += delegate { if (!expanded) panel.Visibility = Visibility.Collapsed; };
            panel.BeginAnimation(OpacityProperty, SystemParameters.ClientAreaAnimation ? animation : null);
            if (!SystemParameters.ClientAreaAnimation) panel.Visibility = expanded ? Visibility.Visible : Visibility.Collapsed;
        }

        private static Button CreateButton(string text, bool primary, RoutedEventHandler handler)
        {
            var button = new Button {
                Content = text, Height = 48, MinWidth = 132, Padding = new Thickness(20, 0, 20, 0),
                Background = primary ? CrimsonBrush : PanelBrush, Foreground = TextBrush,
                BorderBrush = primary ? CrimsonBrush : BorderBrush, BorderThickness = new Thickness(1),
                FontFamily = new FontFamily("Segoe UI"), FontWeight = FontWeights.SemiBold, FontSize = 14,
                Cursor = Cursors.Hand, Focusable = true,
                Template = ButtonTemplate(primary ? CrimsonBrush : PanelBrush,
                    primary ? CrimsonHoverBrush : BrushOf("#18181D"),
                    primary ? BrushOf("#B80E2D") : BrushOf("#202025"),
                    primary ? CrimsonBrush : BorderBrush)
            };
            AutomationProperties.SetName(button, text);
            if (handler != null) button.Click += handler;
            return button;
        }

        private static ControlTemplate ButtonTemplate(Brush background, Brush hover, Brush pressed, Brush border, Type controlType = null)
        {
            if (controlType == null) controlType = typeof(Button);
            var root = new FrameworkElementFactory(typeof(Border));
            root.Name = "buttonBorder";
            root.SetValue(Border.BackgroundProperty, background);
            root.SetValue(Border.BorderBrushProperty, border);
            root.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            root.SetValue(Border.CornerRadiusProperty, new CornerRadius(11));
            root.SetValue(Border.SnapsToDevicePixelsProperty, true);
            var content = new FrameworkElementFactory(typeof(ContentPresenter));
            content.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            content.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
            content.SetValue(ContentPresenter.MarginProperty, new TemplateBindingExtension(Control.PaddingProperty));
            root.AppendChild(content);
            var template = new ControlTemplate(controlType) { VisualTree = root };
            var hoverTrigger = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hoverTrigger.Setters.Add(new Setter(Border.BackgroundProperty, hover, "buttonBorder"));
            template.Triggers.Add(hoverTrigger);
            var pressedTrigger = new Trigger { Property = ButtonBase.IsPressedProperty, Value = true };
            pressedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, pressed, "buttonBorder"));
            template.Triggers.Add(pressedTrigger);
            var focusTrigger = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focusTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, TextBrush, "buttonBorder"));
            template.Triggers.Add(focusTrigger);
            var disabledTrigger = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
            disabledTrigger.Setters.Add(new Setter(UIElement.OpacityProperty, 0.45));
            template.Triggers.Add(disabledTrigger);
            return template;
        }

        private static ControlTemplate TextBoxTemplate()
        {
            var root = new FrameworkElementFactory(typeof(Border));
            root.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Control.BackgroundProperty));
            root.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(Control.BorderBrushProperty));
            root.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(Control.BorderThicknessProperty));
            root.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
            var content = new FrameworkElementFactory(typeof(ScrollViewer));
            content.Name = "PART_ContentHost";
            root.AppendChild(content);
            var template = new ControlTemplate(typeof(TextBox)) { VisualTree = root };
            var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focus.Setters.Add(new Setter(Control.BorderBrushProperty, CrimsonBrush));
            template.Triggers.Add(focus);
            return template;
        }

        private void DragWindow(object sender, MouseButtonEventArgs e)
        {
            if (e.LeftButton == MouseButtonState.Pressed) DragMove();
        }

        protected override void OnClosing(System.ComponentModel.CancelEventArgs e)
        {
            if (stage == Stage.Installing) {
                e.Cancel = true;
                System.Media.SystemSounds.Asterisk.Play();
            }
            base.OnClosing(e);
        }

        private static TextBlock Label(string text, double size, Brush color, FontWeight weight)
        {
            var block = new TextBlock {
                Text = text, FontFamily = new FontFamily("Segoe UI"), FontSize = size, Foreground = color,
                FontWeight = weight
            };
            TextOptions.SetTextFormattingMode(block, TextFormattingMode.Display);
            TextOptions.SetTextRenderingMode(block, TextRenderingMode.ClearType);
            return block;
        }

        private static Brush BrushOf(string value)
        {
            var brush = (SolidColorBrush)new BrushConverter().ConvertFromString(value);
            brush.Freeze();
            return brush;
        }

        private static Stream Resource(string name)
        {
            var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            if (stream == null) throw new InvalidDataException("Required APX installer resource is missing.");
            return stream;
        }

        private static string ResourceText(string name)
        {
            using (var stream = Resource(name))
            using (var reader = new StreamReader(stream, Encoding.UTF8)) return reader.ReadToEnd();
        }

        private sealed class InstallationOptions
        {
            public string InstallDirectory;
            public bool DesktopShortcut;
            public bool StartMenuShortcut;
            public bool Startup;
            public bool AllUsers;
            public bool ExistingMachineInstall;
        }
    }
}
