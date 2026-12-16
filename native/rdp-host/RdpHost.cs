using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace DeskVault.RdpHost
{
    internal static class NativeMethods
    {
        public const int GWL_STYLE = -16;
        public const int GWL_EXSTYLE = -20;
        public const int GWLP_HWNDPARENT = -8;

        public const uint WS_POPUP = 0x80000000;
        public const uint WS_CLIPCHILDREN = 0x02000000;
        public const uint WS_CLIPSIBLINGS = 0x04000000;
        public const uint WS_EX_TOOLWINDOW = 0x00000080;

        public const int SW_HIDE = 0;
        public const int SW_SHOWNA = 8;

        public const uint SWP_NOZORDER = 0x0004;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_FRAMECHANGED = 0x0020;
        public const uint SWP_SHOWWINDOW = 0x0040;
        public const uint SWP_HIDEWINDOW = 0x0080;

        public static readonly IntPtr HWND_TOP = IntPtr.Zero;

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr", SetLastError = true)]
        public static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", EntryPoint = "SetWindowLong", SetLastError = true)]
        public static extern IntPtr SetWindowLong32(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        public static IntPtr SetOwnerHwnd(IntPtr child, IntPtr owner)
        {
            return IntPtr.Size == 8
                ? SetWindowLongPtr64(child, GWLP_HWNDPARENT, owner)
                : SetWindowLong32(child, GWLP_HWNDPARENT, owner);
        }

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();
    }

    [ComImport]
    [Guid("336D5562-EFA8-482E-8CB3-C5C0FC7A7DB6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    public interface IMsTscAxEvents
    {
        [DispId(1)] void OnConnecting();
        [DispId(2)] void OnConnected();
        [DispId(3)] void OnLoginComplete();
        [DispId(4)] void OnDisconnected(int discReason);
        [DispId(5)] void OnEnterFullScreenMode();
        [DispId(6)] void OnLeaveFullScreenMode();
        [DispId(10)] void OnFatalError(int errorCode);
        [DispId(11)] void OnWarning(int warningCode);
        [DispId(12)] void OnRemoteDesktopSizeChange(int width, int height);
        [DispId(18)] void OnAuthenticationWarningDisplayed();
        [DispId(19)] void OnAuthenticationWarningDismissed();
    }

    [ComImport]
    [Guid("C1E6743A-41C1-4A74-832A-0DD06C1C7A0E")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMsTscNonScriptable
    {
        string ClearTextPassword { set; }
    }

    [ComImport]
    [Guid("2F079C4C-87B2-4AFD-97AB-20CDB43038AE")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMsRdpClientNonScriptable
    {
        string ClearTextPassword { set; }
        string PortablePassword { get; set; }
        string PortableSalt { get; set; }
        string BinaryPassword { get; set; }
        string BinarySalt { get; set; }
        void ResetPassword();
        void NotifyRedirectDeviceChange(UIntPtr wParam, IntPtr lParam);
        void SendKeys(int numKeys, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.Bool)] bool[] pbArrayKeyUp, [MarshalAs(UnmanagedType.LPArray)] int[] plKeyData);
    }

    [ClassInterface(ClassInterfaceType.None)]
    public sealed class RdpEventSink : IMsTscAxEvents
    {
        private readonly Action<string, Dictionary<string, object>> _emit;
        private readonly Action<bool> _setConnected;

        public RdpEventSink(Action<string, Dictionary<string, object>> emit, Action<bool> setConnected)
        {
            _emit = emit;
            _setConnected = setConnected;
        }

        public void OnConnecting() { _emit("connecting", null); }

        public void OnConnected()
        {
            _setConnected(true);
            _emit("connected", null);
        }

        public void OnLoginComplete()
        {
            _setConnected(true);
            _emit("login_complete", null);
        }

        public void OnDisconnected(int discReason)
        {
            _setConnected(false);
            var data = new Dictionary<string, object>
            {
                { "code", discReason },
                { "reason", DescribeDisconnectReason(discReason) }
            };
            _emit("disconnected", data);
        }

        public void OnEnterFullScreenMode() { }
        public void OnLeaveFullScreenMode() { }

        public void OnFatalError(int errorCode)
        {
            _setConnected(false);
            _emit("error", new Dictionary<string, object>
            {
                { "code", errorCode },
                { "message", "RDP fatal error code: " + errorCode }
            });
        }

        public void OnWarning(int warningCode)
        {
            _emit("warning", new Dictionary<string, object> { { "code", warningCode } });
        }

        public void OnRemoteDesktopSizeChange(int width, int height)
        {
            _emit("desktop_resized", new Dictionary<string, object>
            {
                { "width", width },
                { "height", height }
            });
        }

        public void OnAuthenticationWarningDisplayed() { }
        public void OnAuthenticationWarningDismissed() { }

        private static string DescribeDisconnectReason(int code)
        {
            switch (code)
            {
                case 0: return "No information available";
                case 1: return "本地主动断开";
                case 2: return "远程用户断开连接";
                case 3: return "远程服务器断开连接";
                case 260: return "DNS 解析失败";
                case 262: return "内存不足";
                case 264: return "连接超时";
                case 516: return "无法建立 TCP 连接（请检查 IP、端口与防火墙）";
                case 520: return "找不到主机";
                case 772: return "Socket 发送失败";
                case 1028: return "Socket 接收失败";
                case 1286: return "加密方式无效";
                case 1540: return "主机名查找失败";
                case 1796: return "连接超时";
                case 1800: return "不能从同一会话连接到本机自身";
                case 2052: return "IP 地址无效";
                case 2055: return "登录失败（请检查用户名或密码）";
                case 2056: return "无可用远程桌面许可证";
                case 2308: return "网络套接字已关闭";
                case 2566: return "内部安全错误";
                case 2822: return "加密错误";
                case 2825: return "目标主机要求开启网络级身份验证 (NLA)";
                case 3078: return "解密错误";
                case 3080: return "解压缩错误";
                case 3334: return "协议错误";
                default: return "连接已断开 (错误码 " + code + ")";
            }
        }
    }

    public sealed class MsRdpAxControl : AxHost
    {
        private ConnectionPointCookie _cookie;
        private readonly RdpEventSink _sink;
        public dynamic Ocx { get; private set; }

        public MsRdpAxControl(string clsid, RdpEventSink sink) : base(clsid)
        {
            _sink = sink;
        }

        protected override void AttachInterfaces()
        {
            Ocx = GetOcx();
        }

        protected override void CreateSink()
        {
            try
            {
                if (Ocx != null && _sink != null)
                {
                    _cookie = new ConnectionPointCookie(Ocx, _sink, typeof(IMsTscAxEvents));
                }
            }
            catch { }
        }

        protected override void DetachSink()
        {
            if (_cookie != null)
            {
                try { _cookie.Disconnect(); } catch { }
                _cookie = null;
            }
        }
    }

    public sealed class RdpHostForm : Form
    {
        private static readonly string[] ClsidCandidates = new[]
        {
            "8B918B82-7985-4C24-89DF-C33AD2BBFBCD", // MsRdpClient9NotSafeForScripting
            "A3BC03A0-041D-42E3-AD22-882B7865C9C5", // MsRdpClient8NotSafeForScripting
            "A9D7038D-B5ED-472E-9C47-94BEA90A5910"  // MsRdpClient7NotSafeForScripting
        };

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 10 * 1024 * 1024 };
        private static readonly object StdoutLock = new object();
        private static readonly StreamWriter StdoutWriter = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

        private MsRdpAxControl _rdp;
        private IntPtr _ownerHwnd = IntPtr.Zero;
        private bool _isConnecting = false;
        private bool _isConnected = false;
        private bool _isVisible = false;
        private bool _hasShownOnce = false;
        private System.Windows.Forms.Timer _watchdogTimer;
        private System.Windows.Forms.Timer _resizeTimer;
        private int _pendingWidth = 0;
        private int _pendingHeight = 0;

        public RdpHostForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(15, 23, 42);
            Location = new Point(-20000, -20000);
            Size = new Size(800, 600);

            _watchdogTimer = new System.Windows.Forms.Timer { Interval = 1500 };
            _watchdogTimer.Tick += (s, e) =>
            {
                if (_ownerHwnd != IntPtr.Zero && !NativeMethods.IsWindow(_ownerHwnd))
                {
                    ShutdownAndExit();
                }
            };
            _watchdogTimer.Start();

            _resizeTimer = new System.Windows.Forms.Timer { Interval = 400 };
            _resizeTimer.Tick += (s, e) =>
            {
                _resizeTimer.Stop();
                ApplyDynamicRemoteResize();
            };
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.Style = unchecked((int)(NativeMethods.WS_POPUP | NativeMethods.WS_CLIPCHILDREN | NativeMethods.WS_CLIPSIBLINGS));
                cp.ExStyle |= unchecked((int)NativeMethods.WS_EX_TOOLWINDOW);
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            InitializeRdpControl();
            StartCommandLoop();
            Emit("ready", new Dictionary<string, object> { { "hwnd", Handle.ToInt64().ToString() } });
        }

        private void InitializeRdpControl()
        {
            Exception lastError = null;
            var sink = new RdpEventSink(Emit, connected =>
            {
                _isConnected = connected;
                _isConnecting = false;
                if (!connected)
                {
                    // Hide native overlay when disconnected so React UI shows disconnect/reconnect overlay cleanly
                    try
                    {
                        if (!IsDisposed && IsHandleCreated)
                        {
                            BeginInvoke(new Action(() => NativeMethods.ShowWindow(Handle, NativeMethods.SW_HIDE)));
                        }
                    }
                    catch { }
                }
                else
                {
                    try
                    {
                        if (!IsDisposed && IsHandleCreated)
                        {
                            BeginInvoke(new Action(() =>
                            {
                                if (_isVisible) ShowOwnedWindow();
                            }));
                        }
                    }
                    catch { }
                }
            });

            foreach (var clsid in ClsidCandidates)
            {
                try
                {
                    var ctrl = new MsRdpAxControl(clsid, sink);
                    ((System.ComponentModel.ISupportInitialize)ctrl).BeginInit();
                    ctrl.Dock = DockStyle.Fill;
                    Controls.Add(ctrl);
                    ((System.ComponentModel.ISupportInitialize)ctrl).EndInit();
                    ctrl.CreateControl();
                    if (ctrl.Ocx != null)
                    {
                        _rdp = ctrl;
                        Emit("initialized", new Dictionary<string, object> { { "clsid", clsid } });
                        return;
                    }
                    Controls.Remove(ctrl);
                    ctrl.Dispose();
                }
                catch (Exception ex)
                {
                    lastError = ex;
                }
            }

            Emit("error", new Dictionary<string, object>
            {
                { "message", "Failed to initialize MsRdpClient ActiveX control: " + (lastError != null ? lastError.Message : "Unknown error") }
            });
        }

        private void StartCommandLoop()
        {
            var thread = new Thread(() =>
            {
                try
                {
                    using (var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8))
                    {
                        string line;
                        while ((line = reader.ReadLine()) != null)
                        {
                            if (string.IsNullOrWhiteSpace(line)) continue;
                            Dictionary<string, object> msg;
                            try
                            {
                                msg = Json.Deserialize<Dictionary<string, object>>(line);
                            }
                            catch (Exception ex)
                            {
                                Emit("error", new Dictionary<string, object> { { "message", "Invalid JSON: " + ex.Message } });
                                continue;
                            }

                            if (msg == null) continue;
                            try
                            {
                                if (!IsDisposed && IsHandleCreated)
                                {
                                    BeginInvoke(new Action(() => HandleCommand(msg)));
                                }
                            }
                            catch { }
                        }
                    }
                }
                catch { }
                finally
                {
                    try
                    {
                        if (!IsDisposed && IsHandleCreated)
                        {
                            BeginInvoke(new Action(ShutdownAndExit));
                        }
                    }
                    catch { }
                }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        private void HandleCommand(Dictionary<string, object> msg)
        {
            var cmd = GetString(msg, "cmd", "");
            try
            {
                switch (cmd)
                {
                    case "attach":
                        AttachOwner(msg);
                        break;
                    case "connect":
                        ConnectRdp(msg);
                        break;
                    case "bounds":
                        UpdateBounds(msg);
                        break;
                    case "visibility":
                        SetOwnedVisibility(GetBool(msg, "visible", false));
                        break;
                    case "focus":
                        if (_rdp != null && _isVisible && _isConnected)
                        {
                            ShowOwnedWindow();
                            NativeMethods.SetForegroundWindow(Handle);
                            _rdp.Focus();
                        }
                        break;
                    case "fullscreen":
                        ToggleFullScreen(GetBool(msg, "fullscreen", true));
                        break;
                    case "sendKeys":
                        SendKeyCombo(GetString(msg, "combo", ""));
                        break;
                    case "setResolution":
                        ApplyExplicitResolution(GetInt(msg, "width", Width), GetInt(msg, "height", Height));
                        break;
                    case "screenshot":
                        CaptureScreenshot(GetString(msg, "reqId", ""));
                        break;
                    case "disconnect":
                        DisconnectRdp();
                        break;
                    case "exit":
                        ShutdownAndExit();
                        break;
                }
            }
            catch (Exception ex)
            {
                Emit("error", new Dictionary<string, object> { { "message", cmd + " failed: " + ex.Message } });
            }
        }

        private void AttachOwner(Dictionary<string, object> msg)
        {
            var parentStr = GetString(msg, "parentHwnd", "0");
            long hwndVal;
            if (!long.TryParse(parentStr, out hwndVal) || hwndVal == 0)
            {
                Emit("error", new Dictionary<string, object> { { "message", "Invalid parentHwnd" } });
                return;
            }

            _ownerHwnd = new IntPtr(hwndVal);
            NativeMethods.SetOwnerHwnd(Handle, _ownerHwnd);
            UpdateBounds(msg);
            Emit("attached", new Dictionary<string, object> { { "parentHwnd", parentStr } });
        }

        private void ShowOwnedWindow()
        {
            if (!_hasShownOnce)
            {
                _hasShownOnce = true;
                Visible = true;
            }
            NativeMethods.ShowWindow(Handle, NativeMethods.SW_SHOWNA);
        }

        private void UpdateBounds(Dictionary<string, object> msg)
        {
            int x = GetInt(msg, "x", 0);
            int y = GetInt(msg, "y", 0);
            int w = Math.Max(100, GetInt(msg, "width", 800));
            int h = Math.Max(100, GetInt(msg, "height", 600));
            bool visible = GetBool(msg, "visible", _isVisible);
            bool resizeRemote = GetBool(msg, "resizeRemote", true);

            _isVisible = visible;
            bool shouldShow = visible && (_isConnected || _isConnecting);

            if (shouldShow && !_hasShownOnce)
            {
                _hasShownOnce = true;
                Visible = true;
            }

            uint flags = NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_FRAMECHANGED |
                         (shouldShow ? NativeMethods.SWP_SHOWWINDOW : NativeMethods.SWP_HIDEWINDOW);
            NativeMethods.SetWindowPos(Handle, NativeMethods.HWND_TOP, x, y, w, h, flags);

            if (_rdp != null)
            {
                _rdp.Bounds = new Rectangle(0, 0, w, h);
            }

            if (resizeRemote && _isConnected && (w != _pendingWidth || h != _pendingHeight))
            {
                _pendingWidth = w;
                _pendingHeight = h;
                _resizeTimer.Stop();
                _resizeTimer.Start();
            }
        }

        private void ApplyDynamicRemoteResize()
        {
            if (!_isConnected || _rdp == null || _rdp.Ocx == null) return;
            try
            {
                uint w = (uint)Math.Max(200, Math.Min(8192, _pendingWidth));
                uint h = (uint)Math.Max(200, Math.Min(8192, _pendingHeight));
                _rdp.Ocx.UpdateSessionDisplaySettings(w, h, w, h, 0u, 100u, 100u);
            }
            catch { }
        }

        private void SetOwnedVisibility(bool visible)
        {
            _isVisible = visible;
            bool shouldShow = visible && (_isConnected || _isConnecting);
            if (shouldShow)
            {
                ShowOwnedWindow();
            }
            else
            {
                NativeMethods.ShowWindow(Handle, NativeMethods.SW_HIDE);
            }
        }

        private void ConnectRdp(Dictionary<string, object> msg)
        {
            if (_rdp == null || _rdp.Ocx == null)
            {
                Emit("error", new Dictionary<string, object> { { "message", "RDP control is not initialized" } });
                return;
            }

            DisconnectRdp();

            // Ensure ActiveX control is in-place active (window handle visible briefly or active) before Connect()
            dynamic ocx = _rdp.Ocx;
            string host = GetString(msg, "host", "");
            int port = GetInt(msg, "port", 3389);
            string username = GetString(msg, "username", "");
            string domain = GetString(msg, "domain", "");
            string password = GetString(msg, "password", "");
            int width = Math.Max(320, GetInt(msg, "width", Width > 0 ? Width : 1280));
            int height = Math.Max(240, GetInt(msg, "height", Height > 0 ? Height : 720));
            int colorDepth = GetInt(msg, "colorDepth", 32);
            bool smartSizing = GetBool(msg, "smartSizing", true);
            bool redirectClipboard = GetBool(msg, "redirectClipboard", true);
            bool redirectDrives = GetBool(msg, "redirectDrives", false);
            bool redirectAudio = GetBool(msg, "redirectAudio", true);
            bool enableNla = GetBool(msg, "enableNla", true);
            int authLevel = GetInt(msg, "authLevel", 2);

            ocx.Server = host;
            if (!string.IsNullOrEmpty(username)) ocx.UserName = username;
            if (!string.IsNullOrEmpty(domain)) ocx.Domain = domain;
            ocx.DesktopWidth = width;
            ocx.DesktopHeight = height;
            ocx.ColorDepth = colorDepth;
            _pendingWidth = width;
            _pendingHeight = height;

            if (!string.IsNullOrEmpty(password))
            {
                try { ((IMsTscNonScriptable)ocx).ClearTextPassword = password; } catch { }
            }

            dynamic adv = null;
            try { adv = ocx.AdvancedSettings9; } catch { }
            if (adv == null) { try { adv = ocx.AdvancedSettings8; } catch { } }
            if (adv == null) { try { adv = ocx.AdvancedSettings7; } catch { } }
            if (adv == null) { try { adv = ocx.AdvancedSettings2; } catch { } }

            if (adv != null)
            {
                try { adv.RDPPort = port; } catch { }
                try { if (!string.IsNullOrEmpty(password)) adv.ClearTextPassword = password; } catch { }
                try { adv.EnableCredSspSupport = enableNla; } catch { }
                try { adv.AuthenticationLevel = (uint)authLevel; } catch { }
                try { adv.SmartSizing = smartSizing; } catch { }
                try { adv.RedirectClipboard = redirectClipboard; } catch { }
                try { adv.RedirectDrives = redirectDrives; } catch { }
                try { adv.AudioRedirectionMode = redirectAudio ? 0u : 2u; } catch { }
                try { adv.NegotiateSecurityLayer = true; } catch { }
                try { adv.DisplayConnectionBar = true; } catch { }
                try { adv.ConnectionBarShowPinButton = true; } catch { }
                try { adv.EnableAutoReconnect = true; } catch { }
                try { adv.MaxReconnectAttempts = 3; } catch { }
                try { adv.BitmapPeristence = 1; } catch { }
                try { adv.Compress = 1; } catch { }
            }

            // Optional RD Gateway support via TransportSettings2
            bool gatewayEnabled = GetBool(msg, "gatewayEnabled", false);
            string gatewayHost = GetString(msg, "gatewayHost", "");
            if (gatewayEnabled && !string.IsNullOrEmpty(gatewayHost))
            {
                try
                {
                    dynamic ts = ocx.TransportSettings2;
                    ts.GatewayUsageMethod = 1u; // Always use RD Gateway
                    ts.GatewayHostname = gatewayHost;
                    ts.GatewayProfileUsageMethod = 1u;
                    string gwUser = GetString(msg, "gatewayUsername", "");
                    string gwDomain = GetString(msg, "gatewayDomain", "");
                    string gwPass = GetString(msg, "gatewayPassword", "");
                    if (!string.IsNullOrEmpty(gwUser))
                    {
                        ts.GatewayCredsSource = 0u; // Userpass
                        ts.GatewayCredSharing = 0u;
                        ts.GatewayUsername = gwUser;
                        if (!string.IsNullOrEmpty(gwDomain)) ts.GatewayDomain = gwDomain;
                        if (!string.IsNullOrEmpty(gwPass)) ts.GatewayPassword = gwPass;
                    }
                    else
                    {
                        ts.GatewayCredsSource = 4u; // Share RDP creds
                        ts.GatewayCredSharing = 1u;
                    }
                }
                catch { }
            }

            _isConnecting = true;
            if (_isVisible)
            {
                ShowOwnedWindow();
            }
            ocx.Connect();
        }

        private void ToggleFullScreen(bool fullscreen)
        {
            if (_rdp == null || _rdp.Ocx == null || !_isConnected) return;
            try
            {
                _rdp.Ocx.FullScreen = fullscreen;
            }
            catch (Exception ex)
            {
                Emit("error", new Dictionary<string, object> { { "message", "全屏切换失败: " + ex.Message } });
            }
        }

        private void ApplyExplicitResolution(int width, int height)
        {
            if (!_isConnected || _rdp == null || _rdp.Ocx == null) return;
            try
            {
                uint w = (uint)Math.Max(640, Math.Min(8192, width));
                uint h = (uint)Math.Max(480, Math.Min(8192, height));
                _pendingWidth = (int)w;
                _pendingHeight = (int)h;
                _rdp.Ocx.UpdateSessionDisplaySettings(w, h, w, h, 0u, 100u, 100u);
            }
            catch { }
        }

        private void CaptureScreenshot(string reqId)
        {
            try
            {
                int w = Math.Max(1, Width);
                int h = Math.Max(1, Height);
                using (var bmp = new Bitmap(w, h, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
                using (var g = Graphics.FromImage(bmp))
                using (var ms = new MemoryStream())
                {
                    g.CopyFromScreen(Location, Point.Empty, new Size(w, h), CopyPixelOperation.SourceCopy);
                    bmp.Save(ms, System.Drawing.Imaging.ImageFormat.Png);
                    string b64 = Convert.ToBase64String(ms.ToArray());
                    Emit("screenshot", new Dictionary<string, object>
                    {
                        { "reqId", reqId },
                        { "pngBase64", b64 }
                    });
                }
            }
            catch (Exception ex)
            {
                Emit("screenshot", new Dictionary<string, object>
                {
                    { "reqId", reqId },
                    { "error", ex.Message }
                });
            }
        }

        private void SendKeyCombo(string combo)
        {
            if (!_isConnected || _rdp == null || _rdp.Ocx == null) return;
            try
            {
                var ns = (IMsRdpClientNonScriptable)_rdp.Ocx;
                int[] keys;
                bool[] up;
                switch (combo)
                {
                    case "ctrl-alt-del":
                        // Ctrl (0x1D), Alt (0x38), Del (0x53)
                        keys = new[] { 0x1D, 0x38, 0x53, 0x53, 0x38, 0x1D };
                        up = new[] { false, false, false, true, true, true };
                        break;
                    case "win-r":
                        // LWin (0xE05B -> 0x5B), R (0x13)
                        keys = new[] { 0x5B, 0x13, 0x13, 0x5B };
                        up = new[] { false, false, true, true };
                        break;
                    case "win-d":
                        // LWin (0x5B), D (0x20)
                        keys = new[] { 0x5B, 0x20, 0x20, 0x5B };
                        up = new[] { false, false, true, true };
                        break;
                    case "alt-tab":
                        // Alt (0x38), Tab (0x0F)
                        keys = new[] { 0x38, 0x0F, 0x0F, 0x38 };
                        up = new[] { false, false, true, true };
                        break;
                    default:
                        return;
                }
                ns.SendKeys(keys.Length, up, keys);
            }
            catch (Exception ex)
            {
                Emit("error", new Dictionary<string, object> { { "message", "发送快捷键失败: " + ex.Message } });
            }
        }

        private void DisconnectRdp()
        {
            if (_rdp == null || _rdp.Ocx == null) return;
            try
            {
                int state = Convert.ToInt32(_rdp.Ocx.Connected);
                if (state != 0)
                {
                    _rdp.Ocx.Disconnect();
                }
            }
            catch { }
            _isConnected = false;
            _isConnecting = false;
            NativeMethods.ShowWindow(Handle, NativeMethods.SW_HIDE);
        }

        private void ShutdownAndExit()
        {
            try { _watchdogTimer.Stop(); } catch { }
            try { _resizeTimer.Stop(); } catch { }
            DisconnectRdp();
            try { Application.Exit(); } catch { Environment.Exit(0); }
        }

        private static void Emit(string evt, Dictionary<string, object> payload)
        {
            var obj = new Dictionary<string, object> { { "event", evt } };
            if (payload != null)
            {
                foreach (var kv in payload)
                {
                    obj[kv.Key] = kv.Value;
                }
            }
            var line = Json.Serialize(obj);
            lock (StdoutLock)
            {
                StdoutWriter.WriteLine(line);
                StdoutWriter.Flush();
            }
        }

        private static string GetString(Dictionary<string, object> d, string key, string def)
        {
            object v;
            return d.TryGetValue(key, out v) && v != null ? v.ToString() : def;
        }

        private static int GetInt(Dictionary<string, object> d, string key, int def)
        {
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return def;
            try { return Convert.ToInt32(v); } catch { return def; }
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool def)
        {
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return def;
            try { return Convert.ToBoolean(v); } catch { return def; }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            try { NativeMethods.SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var form = new RdpHostForm();
            var _ = form.Handle;
            Application.Run();
        }
    }
}
