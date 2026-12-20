using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

/* Atualização automática: confere versao.json no canal e baixa só o que mudou (com SHA-256). */
static class Atualizador
{
    static string estado = "ainda não verifiquei", notas = "";
    static int versaoNova = 0; static bool reiniciar = false, ocupado = false;
    static object trava = new object();

    public static int VersaoLocal()
    {
        try
        {
            var f = Path.Combine(Programa.AppDir, "versao.json");
            if (!File.Exists(f)) return 0;
            var d = Programa.J.Deserialize<Dictionary<string, object>>(File.ReadAllText(f, Encoding.UTF8));
            return Convert.ToInt32(d["versao"]);
        }
        catch { return 0; }
    }

    public static Dictionary<string, object> Estado()
    {
        return Programa.D("canal", Programa.UPDATE_URL != "", "estado", estado, "versao", VersaoLocal(), "exe", Programa.VERSAO_EXE, "nova", versaoNova, "notas", notas, "reiniciar", reiniciar);
    }

    public static void IniciarEmSegundoPlano()
    {
        var t = new Thread(() =>
        {
            Thread.Sleep(8000);
            while (true) { Verificar(false); Thread.Sleep(TimeSpan.FromHours(3)); }
        });
        t.IsBackground = true; t.Start();
    }

    static byte[] Baixar(string url)
    {
        using (var w = new WebClient())
        {
            w.Headers["User-Agent"] = "CarreiraFIFA/1";
            w.Headers["Cache-Control"] = "no-cache";
            return w.DownloadData(url + (url.Contains("?") ? "&" : "?") + "n=" + DateTime.UtcNow.Ticks);
        }
    }

    static string UrlDe(string rel)
    {
        return Programa.UPDATE_URL.TrimEnd('/') + "/" + string.Join("/", rel.Split('/').Select(Uri.EscapeDataString));
    }

    public static void Verificar(bool manual)
    {
        lock (trava) { if (ocupado) return; ocupado = true; }
        try
        {
            if (Programa.UPDATE_URL == "") { estado = "canal de atualização ainda não configurado"; if (manual) Programa.UI.BeginInvoke(new Action(() => Programa.UI.Aviso("Atualização", estado))); return; }
            if (!Programa.UPDATE_URL.StartsWith("https://")) { estado = "canal inválido (precisa ser https)"; return; }
            estado = "procurando atualização…";
            var man = Programa.J.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(Baixar(UrlDe("versao.json"))));
            int v = Convert.ToInt32(man["versao"]);
            notas = man.ContainsKey("notas") && man["notas"] != null ? man["notas"].ToString() : "";
            int local = VersaoLocal();
            bool mudouExe = false;

            if (v > local)
            {
                estado = "baixando a versão " + v + "…";
                var arqs = (Dictionary<string, object>)man["arquivos"];
                int n = 0;
                foreach (var kv in arqs)
                {
                    var rel = kv.Key.Replace('\\', '/').TrimStart('/');
                    if (rel.Contains("..") || rel.Equals("versao.json", StringComparison.OrdinalIgnoreCase)) continue;
                    var dest = Path.GetFullPath(Path.Combine(Programa.AppDir, rel.Replace('/', '\\')));
                    if (!dest.StartsWith(Programa.AppDir + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                    var sha = kv.Value.ToString().ToLowerInvariant();
                    if (File.Exists(dest) && Programa.Sha256(File.ReadAllBytes(dest)) == sha) continue;
                    var b = Baixar(UrlDe(rel));
                    if (Programa.Sha256(b) != sha) throw new Exception("arquivo corrompido no download: " + rel);
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    var tmp = dest + ".baixando"; File.WriteAllBytes(tmp, b);
                    if (File.Exists(dest)) File.Replace(tmp, dest, null); else File.Move(tmp, dest);
                    n++;
                }
                File.WriteAllText(Path.Combine(Programa.AppDir, "versao.json"), Programa.J.Serialize(Programa.D("versao", v, "notas", notas)), Encoding.UTF8);
                versaoNova = v;
                Eventos.Pub(Programa.D("tipo", "atualizado", "versao", v, "notas", notas, "arquivos", n));
            }

            if (man.ContainsKey("exe") && man["exe"] != null)
            {
                var ex = (Dictionary<string, object>)man["exe"];
                int ve = Convert.ToInt32(ex["versao"]);
                if (ve > Programa.VERSAO_EXE)
                {
                    var b = Baixar(UrlDe(ex["arquivo"].ToString()));
                    if (Programa.Sha256(b) != ex["sha256"].ToString().ToLowerInvariant()) throw new Exception("programa corrompido no download");
                    var exe = Application.ExecutablePath;
                    File.WriteAllBytes(exe + ".new", b);
                    if (File.Exists(exe + ".old")) File.Delete(exe + ".old");
                    File.Move(exe, exe + ".old");      // o Windows deixa renomear o programa aberto
                    File.Move(exe + ".new", exe);
                    reiniciar = mudouExe = true;
                    Eventos.Pub(Programa.D("tipo", "programa", "versao", ve));
                }
            }
            estado = v > local || mudouExe ? "atualizado para a versão " + v + (mudouExe ? " (feche e abra o programa para terminar)" : "") : "você já está na versão mais nova (" + local + ")";
            if (manual) Programa.UI.BeginInvoke(new Action(() => Programa.UI.Aviso("Atualização", estado)));
        }
        catch (Exception e)
        {
            estado = "não consegui atualizar agora: " + e.Message;
            if (manual) Programa.UI.BeginInvoke(new Action(() => Programa.UI.Aviso("Atualização", estado)));
        }
        finally { lock (trava) ocupado = false; }
    }
}
