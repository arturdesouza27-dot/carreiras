using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

/* O kit WebView2 (Microsoft) vai embutido no .exe e é extraído para dados\bin na primeira vez. */
static class Embutido
{
    public static string Pasta;
    static readonly string[] Arqs = { "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll" };

    public static bool Preparar()
    {
        try
        {
            Pasta = Path.Combine(Programa.Dados, "bin");
            Directory.CreateDirectory(Pasta);
            var asm = Assembly.GetExecutingAssembly();
            foreach (var a in Arqs)
            {
                using (var s = asm.GetManifestResourceStream(a))
                {
                    if (s == null) return false;
                    var b = new byte[s.Length]; int k = 0; while (k < b.Length) { int n = s.Read(b, k, b.Length - k); if (n <= 0) break; k += n; }
                    var f = Path.Combine(Pasta, a);
                    if (!File.Exists(f) || Programa.Sha256(File.ReadAllBytes(f)) != Programa.Sha256(b)) File.WriteAllBytes(f, b);
                }
            }
            AppDomain.CurrentDomain.AssemblyResolve += (o, e) =>
            {
                var n = new AssemblyName(e.Name).Name + ".dll";
                var f = Path.Combine(Pasta, n);
                return File.Exists(f) ? Assembly.LoadFrom(f) : null;
            };
            return true;
        }
        catch { return false; }
    }

    // Separado para o .NET só carregar o kit quando ele existe de fato.
    [MethodImpl(MethodImplOptions.NoInlining)]
    public static bool MotorInstalado()
    {
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Pasta);
            return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString());
        }
        catch { return false; }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static Form CriarJanela() { return new JanelaApp(); }
}

class JanelaApp : Form
{
    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try { int um = 1; if (DwmSetWindowAttribute(Handle, 20, ref um, 4) != 0) DwmSetWindowAttribute(Handle, 19, ref um, 4); } catch { } // barra de título escura
    }

    WebView2 wv;

    public JanelaApp()
    {
        Text = "Auxiliar de Carreira";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        BackColor = Color.FromArgb(12, 12, 14);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1360, 860);
        MinimumSize = new Size(900, 600);
        WindowState = FormWindowState.Maximized;
        wv = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(12, 12, 14) };
        Controls.Add(wv);
        Load += Iniciar;
    }

    // fechar no X guarda o app na bandeja: ele continua lendo o save e os prints
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing && Config.Bandeja && !Atualizador.PrecisaReabrir && Programa.Edge == null)
        {
            e.Cancel = true; Hide();
            if (!Config.AvisouBandeja)
            {
                Config.AvisouBandeja = true; try { Config.Salvar(); } catch { }
                Programa.UI.Aviso("", "O app continua aberto aqui na bandeja, lendo o save e os prints. Para fechar de vez: botão direito no ícone › Sair.", "");
            }
        }
        base.OnFormClosing(e);
    }

    async void Iniciar(object sender, EventArgs e)
    {
        try
        {
            var op = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
            op.Language = "pt-BR";
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Programa.Dados, "webview"), op);
            await wv.EnsureCoreWebView2Async(env);
            var c = wv.CoreWebView2;
            c.Settings.IsStatusBarEnabled = false;
            c.Settings.AreDevToolsEnabled = false;
            c.Settings.IsGeneralAutofillEnabled = false;
            c.Settings.IsPasswordAutosaveEnabled = false;
            c.DocumentTitleChanged += (o, a) => { var t = c.DocumentTitle; if (!string.IsNullOrEmpty(t) && !t.StartsWith("127.0.0.1")) Text = t; };
            // links para fora abrem no navegador do usuário; o app nunca sai do endereço local
            c.NewWindowRequested += (o, a) => { a.Handled = true; Externo(a.Uri); };
            c.NavigationStarting += (o, a) => { if (!a.Uri.StartsWith(Programa.Url)) { a.Cancel = true; Externo(a.Uri); } };
            c.PermissionRequested += (o, a) => { if (a.PermissionKind == CoreWebView2PermissionKind.Notifications || a.PermissionKind == CoreWebView2PermissionKind.ClipboardRead) a.State = CoreWebView2PermissionState.Allow; };
            wv.Source = new Uri(Programa.Url);
        }
        catch (Exception ex)
        {
            MessageBox.Show("Não consegui abrir a janela do app:\n" + ex.Message + "\n\nVou abrir pelo Microsoft Edge.", "Auxiliar de Carreira", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Programa.AbrirNoNavegador();
            Hide();
        }
    }

    static void Externo(string u)
    {
        if (!string.IsNullOrEmpty(u) && (u.StartsWith("https://") || u.StartsWith("http://")) && !u.StartsWith(Programa.Url))
            try { Process.Start(u); } catch { }
    }

    public void Trazer()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Maximized;
        Show(); Activate();
    }
}
