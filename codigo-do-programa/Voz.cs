using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

/* Narrador: um Edge escondido que só fala, para usar as vozes naturais (Francisca, Antônio, Thalita),
   que o motor embutido (WebView2) não tem. */
static class Voz
{
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
    delegate bool EnumProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);

    static Process proc;
    static object trava = new object();
    static List<Dictionary<string, object>> fila = new List<Dictionary<string, object>>();
    public static string Lista = null;   // vozes que o narrador tem (JSON)
    public static List<string> Ultimos = new List<string>();   // últimos eventos do narrador (diagnóstico)

    public static void Iniciar()
    {
        lock (trava)
        {
            try { if (proc != null && !proc.HasExited) return; } catch { }
            var nav = Programa.CaminhoEdge();
            if (nav == null) return;
            var perfil = Path.Combine(Programa.Dados, "voz");
            var psi = new ProcessStartInfo(nav, "--app=\"" + Programa.Url + "voz.html\" --user-data-dir=\"" + perfil + "\" --no-first-run --no-default-browser-check --window-position=-32000,-32000 --window-size=320,200 --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion,msEdgeSidebarV2,TranslateUI");
            psi.UseShellExecute = false;
            proc = Process.Start(psi);
            var t = new Thread(() =>
            {
                // esconde a janela do narrador assim que ela aparece (some também da barra de tarefas)
                for (int i = 0; i < 60; i++)
                {
                    Thread.Sleep(250);
                    bool achou = false;
                    EnumWindows((h, p) =>
                    {
                        var sb = new StringBuilder(128); GetWindowText(h, sb, 128);
                        if (sb.ToString().StartsWith("Carreira FIFA narrador")) { ShowWindow(h, 0); achou = true; }
                        return true;
                    }, IntPtr.Zero);
                    if (achou && i > 8) break;
                }
            });
            t.IsBackground = true; t.Start();
        }
    }

    public static void Parar() { try { if (proc != null && !proc.HasExited) proc.Kill(); } catch { } }

    public static void Pedir(Dictionary<string, object> c)
    {
        lock (fila) { if (c.ContainsKey("tipo") && c["tipo"].ToString() == "parar") fila.RemoveAll(x => x["tipo"].ToString() == "falar"); fila.Add(c); Monitor.PulseAll(fila); }
    }
    public static List<Dictionary<string, object>> Esperar(int ms)
    {
        lock (fila) { if (fila.Count == 0) Monitor.Wait(fila, ms); var r = fila.ToList(); fila.Clear(); return r; }
    }
}
