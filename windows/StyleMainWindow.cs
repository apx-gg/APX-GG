using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class StyleMainWindow
{
    private const int ExtendedStyle = -20;
    private const int DialogModalFrame = 0x1;
    private const int SetIcon = 0x80;
    private const uint RefreshFrame = 0x37;

    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] private static extern int SetWindowLong(IntPtr window, int index, int value);
    [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr window, int message, IntPtr parameter, IntPtr value, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr CreateIcon(IntPtr instance, int width, int height, byte planes, byte bitsPerPixel, byte[] andBits, byte[] xorBits);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref uint length);

    private static int WatchForeground(int ownerPid)
    {
        using (var owner = Process.GetProcessById(ownerPid))
        {
            uint previous = UInt32.MaxValue;
            var image = new StringBuilder(32768);
            do
            {
                uint pid;
                GetWindowThreadProcessId(GetForegroundWindow(), out pid);
                if (pid == previous) continue;
                previous = pid;
                var handle = OpenProcess(0x1000, false, pid);
                string name = "";
                if (handle != IntPtr.Zero)
                {
                    try
                    {
                        uint length = (uint)image.Capacity;
                        if (QueryFullProcessImageName(handle, 0, image, ref length)) name = Path.GetFileName(image.ToString());
                    }
                    finally { CloseHandle(handle); }
                }
                Console.WriteLine(name);
            } while (!owner.WaitForExit(750));
        }
        return 0;
    }

    private static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--foreground") return WatchForeground(int.Parse(args[1], CultureInfo.InvariantCulture));
        var window = new IntPtr(long.Parse(args[0], CultureInfo.InvariantCulture));
        bool light = args[1] == "light";
        int style = GetWindowLong(window, ExtendedStyle);
        if ((style & DialogModalFrame) == 0)
        {
            // Suppress the caption icon while keeping the normal window frame.
            SetWindowLong(window, ExtendedStyle, style | DialogModalFrame);
            // A null small icon lets Windows fall back to the app's large icon.
            var transparentMask = new byte[32];
            for (int index = 0; index < transparentMask.Length; index++) transparentMask[index] = 0xff;
            var transparentIcon = CreateIcon(IntPtr.Zero, 16, 16, 1, 1, transparentMask, new byte[32]);
            IntPtr previousIcon;
            SendMessageTimeout(window, SetIcon, IntPtr.Zero, transparentIcon, 2, 1000, out previousIcon);
            SetWindowPos(window, IntPtr.Zero, 0, 0, 0, 0, RefreshFrame);
        }

        int immersiveDark = light ? 0 : 1;
        int captionColor = light ? 0xF4F2F1 : 0x090909;
        int textColor = light ? 0x1B1817 : 0xF5F5F5;
        DwmSetWindowAttribute(window, 20, ref immersiveDark, sizeof(int));
        DwmSetWindowAttribute(window, 35, ref captionColor, sizeof(int));
        DwmSetWindowAttribute(window, 36, ref textColor, sizeof(int));
        return 0;
    }
}
