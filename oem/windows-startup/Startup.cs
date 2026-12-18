// MoLink OEM: runs before Chromium's ICU initialization. Target the Windows .NET Framework.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace MoLink
{
    internal static partial class Startup
    {
        private const string App = "MoLink Workbench.exe";
        private const string Installer = "https://www.getmolinkapi.com/downloads/workbench/MoLink-Workbench-x64.exe";

        internal sealed class Asset
        {
            internal readonly string Name;
            private readonly int size;
            private readonly string digest;

            internal Asset(string name, int size, string digest)
            {
                Name = name;
                this.size = size;
                this.digest = digest;
            }

            private bool Matches(string path)
            {
                using (var input = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var sha = new SHA256Cng())
                    return input.Length == size && Convert.ToBase64String(sha.ComputeHash(input)) == digest;
            }

            internal void Ensure(string dir)
            {
                string path = Path.Combine(dir, Name);
                bool exists = true;
                // A sharing violation or a denied read is not evidence of corruption.
                try
                {
                    RejectLink(path);
                    if (Matches(path)) return;
                }
                catch (FileNotFoundException) { exists = false; }

                bool staged = false;
                string temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(Name))
                    using (var gzip = new GZipStream(input, CompressionMode.Decompress))
                    using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        staged = true;
                        gzip.CopyTo(output);
                        output.Flush(true);
                    }
                    if (!Matches(temp)) throw new InvalidDataException(Name);
                    if (exists)
                    {
                        RejectLink(path);
                        File.Replace(temp, path, null);
                    }
                    else File.Move(temp, path);
                    staged = false;
                    if (!Matches(path)) throw new InvalidDataException(Name);
                }
                finally
                {
                    if (staged) File.Delete(temp);
                }
            }
        }

        private static void RejectLink(string path)
        {
            if ((File.GetAttributes(path) & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != 0)
                throw new InvalidDataException(Path.GetFileName(path));
        }

        private static void RequireFile(string dir, string name)
        {
            string path = Path.Combine(dir, name);
            RejectLink(path);
            using (var input = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                if (input.Length == 0) throw new InvalidDataException(name);
        }

        internal static void CheckAndRepair(string dir)
        {
            // Repeated shortcut clicks must not race when restoring the same file.
            using (var gate = new Mutex(false, @"Local\MoLink.Workbench.StartupRepair"))
            {
                try
                {
                    if (!gate.WaitOne(10000)) throw new IOException("请等待其他启动操作完成。");
                }
                catch (AbandonedMutexException) { /* ownership passed to this process */ }
                try
                {
                    RequireFile(dir, App);
                    var version = FileVersionInfo.GetVersionInfo(Path.Combine(dir, App)).FileVersion;
                    var expected = Assembly.GetExecutingAssembly().GetName().Version.ToString();
                    if (version != expected && version + ".0" != expected)
                        throw new InvalidDataException("程序版本与启动器不一致。");
                    RequireFile(dir, "ffmpeg.dll");
                    RequireFile(dir, @"resources\app\package.json");
                    RequireFile(dir, @"resources\app\dist\main.cjs");
                    foreach (var asset in Assets) asset.Ensure(dir);
                }
                finally { gate.ReleaseMutex(); }
            }
        }

        // ProcessStartInfo on .NET Framework predates ArgumentList. Quote for CommandLineToArgvW.
        private static string Quote(string arg)
        {
            var result = new StringBuilder("\"");
            int slashes = 0;
            foreach (char ch in arg)
            {
                if (ch == '\\') { slashes++; continue; }
                result.Append('\\', ch == '"' ? slashes * 2 + 1 : slashes);
                result.Append(ch);
                slashes = 0;
            }
            return result.Append('\\', slashes * 2).Append('"').ToString();
        }

        private static DialogResult RecoveryDialog(Exception error)
        {
            string hint = error is UnauthorizedAccessException
                ? "没有权限读取或修复安装文件。请检查安装目录权限和安全软件的保护历史。"
                : error is IOException && !(error is FileNotFoundException) && !(error is DirectoryNotFoundException)
                    ? "安装文件暂时无法读写。请重启电脑后重试，并检查磁盘剩余空间。"
                    : "安装文件可能缺失、损坏或版本不一致。请下载完整安装包，安装到原来的位置。";
            if (error is IOException && ((error.HResult & 0xffff) == 32 || (error.HResult & 0xffff) == 33))
                hint = "文件正被其他程序使用。请稍后点击“重试”。如果仍然打不开，请重启电脑。";
            using (var form = new Form {
                Text = "MoLink Workbench", StartPosition = FormStartPosition.CenterScreen,
                FormBorderStyle = FormBorderStyle.FixedDialog, MinimizeBox = false, MaximizeBox = false,
                Font = new Font("Microsoft YaHei UI", 10),
                AutoScaleDimensions = new SizeF(96, 96), AutoScaleMode = AutoScaleMode.Dpi,
                ClientSize = new Size(480, 244), Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath)
            })
            {
                var title = new Label { Text = "暂时无法启动 MoLink Workbench", AutoSize = true,
                    Font = new Font(form.Font, FontStyle.Bold), Location = new Point(20, 18) };
                var body = new Label { Text = hint + "\n\n重新安装前请备份重要资料，不要先卸载。", UseMnemonic = false };
                body.SetBounds(20, 54, 440, 98);
                var retry = new Button { Text = "重试", DialogResult = DialogResult.Retry };
                retry.SetBounds(116, 186, 90, 38);
                var download = new Button { Text = "下载完整安装包", DialogResult = DialogResult.Yes };
                download.SetBounds(216, 186, 144, 38);
                var close = new Button { Text = "关闭", DialogResult = DialogResult.Cancel };
                close.SetBounds(370, 186, 90, 38);
                form.Controls.AddRange(new Control[] { title, body, retry, download, close });
                form.AcceptButton = retry;
                form.CancelButton = close;
                return form.ShowDialog();
            }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            bool dialogInitialized = false;
            while (true)
            {
                try
                {
                    // Brief locks during startup normally clear without user intervention.
                    for (int i = 0; ; i++)
                    {
                        try { CheckAndRepair(dir); break; }
                        catch (IOException)
                        {
                            if (i == 2) throw;
                            Thread.Sleep(300 * (i + 1));
                        }
                    }
                    using (Process.Start(new ProcessStartInfo {
                        FileName = Path.Combine(dir, App), WorkingDirectory = dir, UseShellExecute = false,
                        Arguments = String.Join(" ", args.Select(Quote))
                    })) { }
                    return 0;
                }
                catch (Exception error)
                {
                    if (!dialogInitialized)
                    {
                        Application.EnableVisualStyles();
                        dialogInitialized = true;
                    }
                    var action = RecoveryDialog(error);
                    if (action == DialogResult.Retry) continue;
                    if (action == DialogResult.Yes)
                    {
                        try { Process.Start(new ProcessStartInfo(Installer) { UseShellExecute = true }); }
                        catch (Exception) { MessageBox.Show("请在浏览器打开 getmolinkapi.com，进入「一键AI插件」下载。", "MoLink Workbench"); }
                    }
                    return 1;
                }
            }
        }
    }
}
