// Carreira FIFA - programa de PC
// Servidor local (127.0.0.1) que serve o app, guarda os dados em arquivos,
// fala com a IA (chave do usuário), tira prints por atalho e se atualiza sozinho.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("Auxiliar de Carreira")]
[assembly: System.Reflection.AssemblyProduct("Auxiliar de Carreira")]
[assembly: System.Reflection.AssemblyVersion("10.0.0.0")]

static class Programa
{
    public const int VERSAO_EXE = 10;
    // Endereço da pasta pública com versao.json e os arquivos do app. Vazio = sem atualização.
    public static string UPDATE_URL = "https://raw.githubusercontent.com/arturdesouza27-dot/carreiras/main/app";

    public static string Base, AppDir, Dados, DbDir, Token;
    public static int Porta;
    public static JavaScriptSerializer J = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 512 };
    public static Ui UI;
    public static Process Edge;
    public static Form Principal;
    static Mutex mtx;

    [STAThread]
    static void Main(string[] args)
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        Base = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        AppDir = Path.Combine(Base, "app");
        Dados = Path.Combine(Base, "dados");
        DbDir = Path.Combine(Dados, "db");
        Directory.CreateDirectory(DbDir);
        try { var old = Application.ExecutablePath + ".old"; if (File.Exists(old)) File.Delete(old); } catch { }

        bool novo;
        var id = "CarreiraFIFA_" + Base.GetHashCode().ToString("x");
        mtx = new Mutex(true, id, out novo);
        // já está aberto (talvez na bandeja): pede para o que está rodando mostrar a janela
        var mostrar = new EventWaitHandle(false, EventResetMode.AutoReset, id + "_mostrar");
        if (!novo) { mostrar.Set(); return; }

        Config.Ler();
        if (!string.IsNullOrEmpty(Config.UpdateUrl)) UPDATE_URL = Config.UpdateUrl;
        Token = Guid.NewGuid().ToString("N");
        Servidor.Iniciar();

        Application.EnableVisualStyles();
        UI = new Ui();
        var pronta = UI.Handle; // cria a janela interna já: os outros trechos dependem dela
        bool semJanela = Array.IndexOf(args, "--sem-janela") >= 0; // usado só em testes
        var t = new Thread(() => { Thread.Sleep(300); if (!semJanela) UI.BeginInvoke(new Action(AbrirJanela)); });
        t.IsBackground = true; t.Start();
        var tm = new Thread(() => { while (true) { mostrar.WaitOne(); try { UI.BeginInvoke(new Action(Janela.Focar)); } catch { } } });
        tm.IsBackground = true; tm.Start();
        Atualizador.IniciarEmSegundoPlano();
        if (!semJanela) { var ta = new Thread(() => { try { Instalar.Atalho(false); } catch { } try { Instalar.Renomear(); } catch { } }); ta.IsBackground = true; ta.Start(); }
        Application.Run(UI);
        Processos.MatarTodos();
        Voz.Parar();
    }

    public static string Url { get { return "http://127.0.0.1:" + Porta + "/"; } }

    public static void AbrirJanela()
    {
        if (!Directory.Exists(AppDir) || !File.Exists(Path.Combine(AppDir, "index.html")))
        {
            MessageBox.Show("A pasta \"app\" não está ao lado do programa.\nExtraia o .zip inteiro antes de abrir.", "Auxiliar de Carreira", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Application.Exit(); return;
        }
        // janela própria com o motor do Edge embutido (WebView2); se faltar, abre pelo Edge
        if (Embutido.Preparar() && Embutido.MotorInstalado())
        {
            try
            {
                Principal = Embutido.CriarJanela();
                Principal.FormClosed += (s, e) => { if (Edge == null) Application.Exit(); };
                Principal.Show();
                return;
            }
            catch { Principal = null; }
        }
        AbrirNoNavegador();
    }

    public static void AbrirNoNavegador()
    {
        string nav = Navegador();
        if (nav == null)
        {
            MessageBox.Show("Não achei o Microsoft Edge nem o Google Chrome neste PC.", "Auxiliar de Carreira", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Application.Exit(); return;
        }
        string perfil = Path.Combine(Dados, "janela");
        var psi = new ProcessStartInfo(nav, "--app=\"" + Url + "\" --user-data-dir=\"" + perfil + "\" --no-first-run --no-default-browser-check --disable-features=msEdgeSidebarV2,TranslateUI --start-maximized");
        psi.UseShellExecute = false;
        Edge = Process.Start(psi);
        var w = new Thread(() =>
        {
            try
            {
                Edge.WaitForExit();
                // o Edge pode entregar a janela a outro processo do mesmo perfil: espera ele também
                for (int i = 0; i < 3600; i++)
                {
                    Thread.Sleep(1500);
                    if (!PerfilAberto(perfil)) break;
                }
            }
            catch { }
            try { UI.BeginInvoke(new Action(() => Application.Exit())); } catch { }
        });
        w.IsBackground = true; w.Start();
    }

    static bool PerfilAberto(string perfil)
    {
        try
        {
            using (var s = new System.Management.ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE Name='msedge.exe' OR Name='chrome.exe'"))
                foreach (System.Management.ManagementObject o in s.Get())
                {
                    var c = o["CommandLine"] as string;
                    if (c != null && c.IndexOf(perfil, StringComparison.OrdinalIgnoreCase) >= 0 && c.IndexOf("--type=", StringComparison.OrdinalIgnoreCase) < 0) return true;
                }
        }
        catch { }
        return false;
    }

    public static string CaminhoEdge()
    {
        foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            try
            {
                using (var k = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"))
                {
                    var v = k == null ? null : k.GetValue("") as string;
                    if (!string.IsNullOrEmpty(v) && File.Exists(v.Trim('"'))) return v.Trim('"');
                }
            }
            catch { }
        foreach (var p in new[] { @"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", @"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" })
        {
            var f = Environment.ExpandEnvironmentVariables(p);
            if (File.Exists(f)) return f;
        }
        return null;
    }

    static string Navegador()
    {
        foreach (var exe in new[] { "msedge.exe", "chrome.exe" })
            foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                try
                {
                    using (var k = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                    {
                        var v = k == null ? null : k.GetValue("") as string;
                        if (!string.IsNullOrEmpty(v) && File.Exists(v.Trim('"'))) return v.Trim('"');
                    }
                }
                catch { }
            }
        foreach (var p in new[] { @"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", @"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe", @"%ProgramFiles%\Google\Chrome\Application\chrome.exe" })
        {
            var f = Environment.ExpandEnvironmentVariables(p);
            if (File.Exists(f)) return f;
        }
        return null;
    }

    public static string Sha256(byte[] b)
    {
        using (var h = SHA256.Create()) return BitConverter.ToString(h.ComputeHash(b)).Replace("-", "").ToLowerInvariant();
    }

    public static Dictionary<string, object> D(params object[] kv)
    {
        var d = new Dictionary<string, object>();
        for (int i = 0; i + 1 < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
        return d;
    }
}

/* ---------------- configuração (chave guardada com proteção do Windows) ---------------- */
static class Config
{
    public static string Provedor = "", Modelo = "", UpdateUrl = "";
    public static bool Bandeja = true, AvisouBandeja = false;
    static byte[] chaveCifrada;
    static string Arq { get { return Path.Combine(Programa.Dados, "config.json"); } }

    public static void Ler()
    {
        try
        {
            if (!File.Exists(Arq)) return;
            var d = Programa.J.Deserialize<Dictionary<string, object>>(File.ReadAllText(Arq, Encoding.UTF8));
            Provedor = S(d, "provedor"); Modelo = S(d, "modelo"); UpdateUrl = S(d, "updateUrl");
            Bandeja = S(d, "bandeja") != "nao"; AvisouBandeja = S(d, "avisouBandeja") == "sim";
            var c = S(d, "chave"); if (c != "") chaveCifrada = Convert.FromBase64String(c);
        }
        catch { }
    }
    static string S(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

    public static void Salvar()
    {
        var d = Programa.D("provedor", Provedor, "modelo", Modelo, "updateUrl", UpdateUrl, "bandeja", Bandeja ? "sim" : "nao", "avisouBandeja", AvisouBandeja ? "sim" : "nao", "chave", chaveCifrada == null ? "" : Convert.ToBase64String(chaveCifrada));
        File.WriteAllText(Arq, Programa.J.Serialize(d), Encoding.UTF8);
    }

    public static string Chave
    {
        get
        {
            if (chaveCifrada == null) return "";
            try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(chaveCifrada, null, DataProtectionScope.CurrentUser)); } catch { return ""; }
        }
        set
        {
            chaveCifrada = string.IsNullOrEmpty(value) ? null : ProtectedData.Protect(Encoding.UTF8.GetBytes(value), null, DataProtectionScope.CurrentUser);
        }
    }
}

/* ---------------- janela escondida: bandeja, atalho global e avisos ---------------- */
class Ui : Form
{
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
    public NotifyIcon Tray;
    List<int> atalhos = new List<int>();
    Dictionary<int, string> nomeAtalho = new Dictionary<int, string>();
    int prox = 1;

    public Ui()
    {
        ShowInTaskbar = false; WindowState = FormWindowState.Minimized; FormBorderStyle = FormBorderStyle.FixedToolWindow;
        Opacity = 0; Size = new Size(1, 1);
        Tray = new NotifyIcon();
        try { Tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { Tray.Icon = SystemIcons.Application; }
        Tray.Text = "Auxiliar de Carreira";
        Tray.Visible = true;
        Tray.DoubleClick += (s, e) => Janela.Focar();
        // clicar no aviso abre o app na aba certa
        Tray.BalloonTipClicked += (s, e) => { Janela.Focar(); if (!string.IsNullOrEmpty(linkAviso)) Eventos.Pub(Programa.D("tipo", "aviso", "link", linkAviso)); };
        MenuBase(null);
    }
    protected override void SetVisibleCore(bool v) { if (!IsHandleCreated) CreateHandle(); base.SetVisibleCore(false); }

    public void MenuBase(List<string> extra)
    {
        var m = new ContextMenuStrip();
        if (extra != null)
            for (int i = 0; i < extra.Count; i++) { int k = i; m.Items.Add(extra[i], null, (s, e) => Eventos.Pub(Programa.D("tipo", "tray", "i", k))); }
        if (extra != null && extra.Count > 0) m.Items.Add(new ToolStripSeparator());
        m.Items.Add("Abrir o app", null, (s, e) => Janela.Focar());
        m.Items.Add("Procurar atualização", null, (s, e) => ThreadPool.QueueUserWorkItem(_ => Atualizador.Verificar(true)));
        m.Items.Add("Abrir pasta dos dados", null, (s, e) => Process.Start("explorer.exe", "\"" + Programa.Dados + "\""));
        var bj = new ToolStripMenuItem("Continuar na bandeja ao fechar") { Checked = Config.Bandeja };
        bj.Click += (s, e) => { Config.Bandeja = !Config.Bandeja; bj.Checked = Config.Bandeja; try { Config.Salvar(); } catch { } };
        m.Items.Add(bj);
        m.Items.Add("Sair", null, (s, e) => { try { if (Programa.Edge != null && !Programa.Edge.HasExited) Programa.Edge.CloseMainWindow(); } catch { } Application.Exit(); });
        Tray.ContextMenuStrip = m;
    }

    public bool Registrar(string accel)
    {
        uint mod = 0; Keys key = Keys.None;
        foreach (var p in accel.Split('+'))
        {
            var t = p.Trim().ToLowerInvariant();
            if (t == "control" || t == "ctrl" || t == "commandorcontrol") mod |= 2;
            else if (t == "shift") mod |= 4;
            else if (t == "alt") mod |= 1;
            else
            {
                Keys k;
                if (Enum.TryParse(t.Length == 1 ? t.ToUpperInvariant() : t, true, out k)) key = k;
            }
        }
        if (key == Keys.None) return false;
        // a página recarregou e pediu o mesmo atalho: ele já é nosso
        if (nomeAtalho.ContainsValue(accel)) return true;
        int id = prox++;
        bool ok = RegisterHotKey(Handle, id, mod | 0x4000, (uint)key);
        if (ok) { atalhos.Add(id); nomeAtalho[id] = accel; }
        return ok;
    }
    public void LimparAtalhos() { foreach (var id in atalhos) UnregisterHotKey(Handle, id); atalhos.Clear(); nomeAtalho.Clear(); }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x0312)
        {
            string n; nomeAtalho.TryGetValue(m.WParam.ToInt32(), out n);
            Eventos.Pub(Programa.D("tipo", "atalho", "accel", n ?? ""));
        }
        base.WndProc(ref m);
    }
    protected override void OnFormClosed(FormClosedEventArgs e) { LimparAtalhos(); Tray.Visible = false; base.OnFormClosed(e); }

    string linkAviso = "";
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    // ditado do Windows (Win+H) no campo que estiver com o foco
    public void Ditado()
    {
        Janela.Focar();
        keybd_event(0x5B, 0, 0, UIntPtr.Zero); keybd_event(0x48, 0, 0, UIntPtr.Zero);
        keybd_event(0x48, 0, 2, UIntPtr.Zero); keybd_event(0x5B, 0, 2, UIntPtr.Zero);
    }
    public void Aviso(string titulo, string texto, string link)
    {
        linkAviso = link ?? "";
        Tray.BalloonTipTitle = string.IsNullOrEmpty(titulo) ? "Auxiliar de Carreira" : titulo;
        Tray.BalloonTipText = string.IsNullOrEmpty(texto) ? " " : (texto.Length > 250 ? texto.Substring(0, 250) : texto);
        Tray.ShowBalloonTip(6000);
        // por cima do jogo (janela sem bordas), sem tirar o foco dele
        if (Tray.BalloonTipText.Trim() != "" && !Janela.AppNaFrente()) Faixa.Mostrar(Tray.BalloonTipText);
    }
}

/* ---------------- faixa de aviso por cima do jogo ---------------- */
class Faixa : Form
{
    static Faixa atual;
    string txt;
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x08000000 | 0x80 | 0x20 | 0x8; return c; } } // não ativa, fora do Alt+Tab, deixa o clique passar, sempre no topo
    Faixa(string t)
    {
        txt = t; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; DoubleBuffered = true;
        BackColor = Color.FromArgb(14, 17, 22); Opacity = 0.94; Size = new Size(460, 78);
        var a = Screen.PrimaryScreen.Bounds; Location = new Point(a.Right - Width - 24, a.Top + 24);
        var tm = new System.Windows.Forms.Timer { Interval = 5000 }; tm.Tick += (s, e) => { tm.Stop(); Close(); }; tm.Start();
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
        using (var b = new SolidBrush(Color.FromArgb(76, 208, 125))) g.FillRectangle(b, 0, 0, 6, Height);
        using (var f1 = new Font("Segoe UI", 8.5f, FontStyle.Bold)) TextRenderer.DrawText(g, "AUXILIAR DE CARREIRA", f1, new Point(18, 9), Color.FromArgb(150, 160, 172));
        using (var f2 = new Font("Segoe UI", 10.5f, FontStyle.Bold)) TextRenderer.DrawText(g, txt, f2, new Rectangle(18, 27, Width - 30, Height - 32), Color.White, TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }
    public static void Mostrar(string t)
    {
        try { if (atual != null && !atual.IsDisposed) atual.Close(); atual = new Faixa(t); atual.Show(); } catch { }
    }
}

static class Janela
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    delegate bool EnumProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    public static bool AppNaFrente() { var p = Programa.Principal; return p != null && !p.IsDisposed && p.Visible && GetForegroundWindow() == p.Handle; }

    public static void Focar()
    {
        var pr = Programa.Principal;
        if (pr != null && !pr.IsDisposed)
        {
            // pode estar escondida na bandeja
            if (pr.InvokeRequired) { pr.BeginInvoke(new Action(Focar)); return; }
            if (!pr.Visible) pr.Show();
            if (pr.WindowState == FormWindowState.Minimized) ShowWindow(pr.Handle, 9);
            pr.Activate(); SetForegroundWindow(pr.Handle); return;
        }
        IntPtr achou = IntPtr.Zero;
        EnumWindows((h, p) =>
        {
            if (!IsWindowVisible(h)) return true;
            var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
            if (sb.ToString().StartsWith("Auxiliar de Carreira")) { achou = h; return false; }
            return true;
        }, IntPtr.Zero);
        if (achou != IntPtr.Zero) { if (IsIconic(achou)) ShowWindow(achou, 9); SetForegroundWindow(achou); }
    }
}

/* ---------------- eventos para a página (long-poll) ---------------- */
static class Eventos
{
    static List<Dictionary<string, object>> fila = new List<Dictionary<string, object>>();
    static object trava = new object();
    public static void Pub(Dictionary<string, object> e) { lock (trava) { fila.Add(e); if (fila.Count > 200) fila.RemoveAt(0); Monitor.PulseAll(trava); } }
    public static List<Dictionary<string, object>> Esperar(int ms)
    {
        lock (trava)
        {
            if (fila.Count == 0) Monitor.Wait(trava, ms);
            var r = fila.ToList(); fila.Clear(); return r;
        }
    }
}

/* ---------------- processos (só o script de captura do próprio app) ---------------- */
static class Processos
{
    static Dictionary<int, Process> vivos = new Dictionary<int, Process>();
    static int prox = 1;

    static string PastaTrabalho() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "FIFA17Carreira"); }

    static void Checar(string arquivo, string args)
    {
        var nome = Path.GetFileName(arquivo).ToLowerInvariant();
        if (nome != "powershell.exe") throw new Exception("comando não permitido");
        int i = args.IndexOf("-File", StringComparison.OrdinalIgnoreCase);
        if (i < 0) throw new Exception("comando não permitido");
        var resto = args.Substring(i + 5).Trim();
        string f = resto.StartsWith("\"") ? resto.Substring(1, resto.IndexOf('"', 1) - 1) : resto.Split(' ')[0];
        var full = Path.GetFullPath(f);
        if (!full.StartsWith(PastaTrabalho() + "\\", StringComparison.OrdinalIgnoreCase) || !full.EndsWith(".ps1", StringComparison.OrdinalIgnoreCase))
            throw new Exception("script fora da pasta do app");
    }

    static string Q(string a) { return a.IndexOfAny(new[] { ' ', '"' }) >= 0 ? "\"" + a.Replace("\"", "\\\"") + "\"" : a; }

    public static Dictionary<string, object> Exec(string cmd, int timeout)
    {
        cmd = cmd.Trim();
        int sp = cmd.IndexOf(' ');
        string arq = sp < 0 ? cmd : cmd.Substring(0, sp), args = sp < 0 ? "" : cmd.Substring(sp + 1);
        Checar(arq, args);
        var psi = new ProcessStartInfo("powershell.exe", args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        using (var p = Process.Start(psi))
        {
            var o = p.StandardOutput.ReadToEndAsync(); var e = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(timeout > 0 ? timeout : 60000)) { try { p.Kill(); } catch { } throw new Exception("tempo esgotado"); }
            return Programa.D("stdout", o.Result, "stderr", e.Result, "code", p.ExitCode);
        }
    }

    public static int Spawn(string arq, List<string> args)
    {
        var a = string.Join(" ", args.Select(Q));
        Checar(arq, a);
        var psi = new ProcessStartInfo("powershell.exe", a) { UseShellExecute = false, CreateNoWindow = true };
        var p = Process.Start(psi);
        lock (vivos) { int id = prox++; vivos[id] = p; return id; }
    }
    public static Dictionary<string, object> Estado(int id)
    {
        Process p; lock (vivos) vivos.TryGetValue(id, out p);
        if (p == null) return Programa.D("vivo", false, "code", -1);
        return p.HasExited ? Programa.D("vivo", false, "code", p.ExitCode) : Programa.D("vivo", true);
    }
    public static void Matar(int id)
    {
        Process p; lock (vivos) { vivos.TryGetValue(id, out p); vivos.Remove(id); }
        try { if (p != null && !p.HasExited) p.Kill(); } catch { }
    }
    public static void MatarTodos() { List<int> ids; lock (vivos) ids = vivos.Keys.ToList(); foreach (var i in ids) Matar(i); }
}

// "instalação": atalhos no Menu Iniciar (sozinho) e na Área de trabalho (quando pedir)
static class Instalar
{
    static string Lnk(bool mesa) { return Lnk(mesa, "Auxiliar de Carreira.lnk"); }
    static string Lnk(bool mesa, string nome)
    {
        var dir = mesa ? Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
                       : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "");
        return Path.Combine(dir, nome);
    }
    static string Alvo(string lnk)
    {
        object sh = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        try
        {
            object a = sh.GetType().InvokeMember("CreateShortcut", System.Reflection.BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
            try { return a.GetType().InvokeMember("TargetPath", System.Reflection.BindingFlags.GetProperty, null, a, null) as string; }
            finally { Marshal.FinalReleaseComObject(a); }
        }
        finally { Marshal.FinalReleaseComObject(sh); }
    }
    // área de trabalho: só atualiza se a pessoa já tinha o atalho antigo
    public static void Renomear() { var v = Lnk(true, "Carreira FIFA.lnk"); if (File.Exists(v) && string.Equals(Alvo(v), Application.ExecutablePath, StringComparison.OrdinalIgnoreCase)) Atalho(true); }
    public static bool Existe(bool mesa) { return File.Exists(Lnk(mesa)); }
    public static void Atalho(bool mesa)
    {
        var lnk = Lnk(mesa);
        var exe = Application.ExecutablePath;
        if (File.Exists(lnk) && !mesa) return;
        // atalho com o nome antigo: troca pelo novo, só se ele abre este mesmo programa
        var velho = Lnk(mesa, "Carreira FIFA.lnk");
        var trocar = File.Exists(velho) && string.Equals(Alvo(velho), exe, StringComparison.OrdinalIgnoreCase);
        if (File.Exists(velho) && !trocar && !mesa) return;
        var tipo = Type.GetTypeFromProgID("WScript.Shell");
        object sh = Activator.CreateInstance(tipo);
        try
        {
            object a = tipo.InvokeMember("CreateShortcut", System.Reflection.BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
            var ta = a.GetType();
            ta.InvokeMember("TargetPath", System.Reflection.BindingFlags.SetProperty, null, a, new object[] { exe });
            ta.InvokeMember("WorkingDirectory", System.Reflection.BindingFlags.SetProperty, null, a, new object[] { Programa.Base });
            ta.InvokeMember("IconLocation", System.Reflection.BindingFlags.SetProperty, null, a, new object[] { exe + ",0" });
            ta.InvokeMember("Description", System.Reflection.BindingFlags.SetProperty, null, a, new object[] { "Auxiliar de Carreira - companheiro do modo carreira" });
            ta.InvokeMember("Save", System.Reflection.BindingFlags.InvokeMethod, null, a, null);
            if (trocar && File.Exists(lnk)) File.Delete(velho);
            Marshal.FinalReleaseComObject(a);
        }
        finally { Marshal.FinalReleaseComObject(sh); }
    }
}
