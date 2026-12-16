using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace DeskVault.PtyHost
{
    internal static class Native
    {
        public const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
        public const int PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = 0x00020016;
        public const uint INFINITE = 0xFFFFFFFF;

        [StructLayout(LayoutKind.Sequential)]
        public struct COORD
        {
            public short X;
            public short Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SECURITY_ATTRIBUTES
        {
            public int nLength;
            public IntPtr lpSecurityDescriptor;
            public bool bInheritHandle;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct STARTUPINFO
        {
            public int cb;
            public string lpReserved;
            public string lpDesktop;
            public string lpTitle;
            public int dwX;
            public int dwY;
            public int dwXSize;
            public int dwYSize;
            public int dwXCountChars;
            public int dwYCountChars;
            public int dwFillAttribute;
            public int dwFlags;
            public short wShowWindow;
            public short cbReserved2;
            public IntPtr lpReserved2;
            public IntPtr hStdInput;
            public IntPtr hStdOutput;
            public IntPtr hStdError;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct STARTUPINFOEX
        {
            public STARTUPINFO StartupInfo;
            public IntPtr lpAttributeList;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct PROCESS_INFORMATION
        {
            public IntPtr hProcess;
            public IntPtr hThread;
            public int dwProcessId;
            public int dwThreadId;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CreatePipe(out SafeFileHandle hReadPipe, out SafeFileHandle hWritePipe, ref SECURITY_ATTRIBUTES lpPipeAttributes, int nSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern int CreatePseudoConsole(COORD size, SafeFileHandle hInput, SafeFileHandle hOutput, uint dwFlags, out IntPtr phPC);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern int ResizePseudoConsole(IntPtr hPC, COORD size);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern void ClosePseudoConsole(IntPtr hPC);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool InitializeProcThreadAttributeList(IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool UpdateProcThreadAttribute(IntPtr lpAttributeList, uint dwFlags, IntPtr Attribute, IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CreateProcess(
            string lpApplicationName,
            string lpCommandLine,
            IntPtr lpProcessAttributes,
            IntPtr lpThreadAttributes,
            bool bInheritHandles,
            uint dwCreationFlags,
            IntPtr lpEnvironment,
            string lpCurrentDirectory,
            ref STARTUPINFOEX lpStartupInfo,
            out PROCESS_INFORMATION lpProcessInformation);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);
    }

    internal static class Program
    {
        private static IntPtr _hPC = IntPtr.Zero;
        private static FileStream _ptyIn;
        private static readonly object _writeLock = new object();

        // Args: <commandLine> <cols> <rows> [cwd]
        // Control protocol on stdin: base64 lines:
        //   "D:<base64>" -> write raw bytes to PTY
        //   "R:<cols>,<rows>" -> resize PTY
        //   "Q" -> terminate
        private static int Main(string[] args)
        {
            string cmdLine = args.Length > 0 && !string.IsNullOrWhiteSpace(args[0]) ? args[0] : "powershell.exe";
            short cols = args.Length > 1 ? short.Parse(args[1]) : (short)100;
            short rows = args.Length > 2 ? short.Parse(args[2]) : (short)30;
            string cwd = args.Length > 3 && Directory.Exists(args[3]) ? args[3] : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

            var sa = new Native.SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(Native.SECURITY_ATTRIBUTES)), bInheritHandle = false };
            SafeFileHandle inputRead, inputWrite, outputRead, outputWrite;
            if (!Native.CreatePipe(out inputRead, out inputWrite, ref sa, 0) ||
                !Native.CreatePipe(out outputRead, out outputWrite, ref sa, 0))
            {
                Console.Error.WriteLine("CreatePipe failed");
                return 1;
            }

            var size = new Native.COORD { X = cols, Y = rows };
            int hr = Native.CreatePseudoConsole(size, inputRead, outputWrite, 0, out _hPC);
            inputRead.Dispose();
            outputWrite.Dispose();
            if (hr != 0)
            {
                Console.Error.WriteLine("CreatePseudoConsole failed: 0x" + hr.ToString("X"));
                return 2;
            }

            IntPtr attrSize = IntPtr.Zero;
            Native.InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attrSize);
            IntPtr attrList = Marshal.AllocHGlobal(attrSize);
            Native.InitializeProcThreadAttributeList(attrList, 1, 0, ref attrSize);
            Native.UpdateProcThreadAttribute(attrList, 0, (IntPtr)Native.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, _hPC, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero);

            var si = new Native.STARTUPINFOEX();
            si.StartupInfo.cb = Marshal.SizeOf(typeof(Native.STARTUPINFOEX));
            si.lpAttributeList = attrList;

            Native.PROCESS_INFORMATION pi;
            bool ok = Native.CreateProcess(null, cmdLine, IntPtr.Zero, IntPtr.Zero, false, Native.EXTENDED_STARTUPINFO_PRESENT, IntPtr.Zero, cwd, ref si, out pi);
            Native.DeleteProcThreadAttributeList(attrList);
            Marshal.FreeHGlobal(attrList);

            if (!ok)
            {
                Console.Error.WriteLine("CreateProcess failed: " + Marshal.GetLastWin32Error());
                Native.ClosePseudoConsole(_hPC);
                return 3;
            }

            _ptyIn = new FileStream(inputWrite, FileAccess.Write, 4096, false);
            var ptyOut = new FileStream(outputRead, FileAccess.Read, 4096, false);
            var stdOut = Console.OpenStandardOutput();

            var outThread = new Thread(() =>
            {
                byte[] buf = new byte[4096];
                try
                {
                    int n;
                    while ((n = ptyOut.Read(buf, 0, buf.Length)) > 0)
                    {
                        stdOut.Write(buf, 0, n);
                        stdOut.Flush();
                    }
                }
                catch { }
            }) { IsBackground = true };
            outThread.Start();

            var inThread = new Thread(() =>
            {
                try
                {
                    using (var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8))
                    {
                        string line;
                        while ((line = reader.ReadLine()) != null)
                        {
                            if (line.StartsWith("D:"))
                            {
                                byte[] data = Convert.FromBase64String(line.Substring(2));
                                lock (_writeLock)
                                {
                                    _ptyIn.Write(data, 0, data.Length);
                                    _ptyIn.Flush();
                                }
                            }
                            else if (line.StartsWith("R:"))
                            {
                                var parts = line.Substring(2).Split(',');
                                short c, r;
                                if (parts.Length == 2 && short.TryParse(parts[0], out c) && short.TryParse(parts[1], out r))
                                {
                                    Native.ResizePseudoConsole(_hPC, new Native.COORD { X = Math.Max((short)10, c), Y = Math.Max((short)4, r) });
                                }
                            }
                            else if (line == "Q")
                            {
                                Native.TerminateProcess(pi.hProcess, 0);
                                break;
                            }
                        }
                    }
                }
                catch { }
                finally
                {
                    try { Native.TerminateProcess(pi.hProcess, 0); } catch { }
                }
            }) { IsBackground = true };
            inThread.Start();

            Native.WaitForSingleObject(pi.hProcess, Native.INFINITE);
            try { Native.ClosePseudoConsole(_hPC); } catch { }
            try { Native.CloseHandle(pi.hThread); } catch { }
            try { Native.CloseHandle(pi.hProcess); } catch { }
            return 0;
        }
    }
}
