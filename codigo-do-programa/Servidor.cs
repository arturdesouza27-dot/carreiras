using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

/* Servidor HTTP mínimo, só em 127.0.0.1. As rotas /api exigem o token da sessão. */
static class Servidor
{
    static TcpListener lis;

    public static void Iniciar()
    {
        foreach (var p in new[] { 47817, 47818, 47819, 0 })
        {
            try { lis = new TcpListener(IPAddress.Loopback, p); lis.Start(); break; }
            catch { lis = null; }
        }
        Programa.Porta = ((IPEndPoint)lis.LocalEndpoint).Port;
        var t = new Thread(() =>
        {
            while (true)
            {
                TcpClient c;
                try { c = lis.AcceptTcpClient(); } catch { return; }
                ThreadPool.QueueUserWorkItem(_ => Atender(c));
            }
        });
        t.IsBackground = true; t.Start();
    }

    class Req { public string Metodo, Caminho, Query; public Dictionary<string, string> H = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase); public byte[] Corpo; }

    static string Linha(Stream s)
    {
        var sb = new StringBuilder(); int b;
        while ((b = s.ReadByte()) >= 0) { if (b == '\n') break; if (b != '\r') sb.Append((char)b); if (sb.Length > 16384) throw new Exception("linha longa"); }
        return b < 0 && sb.Length == 0 ? null : sb.ToString();
    }

    static void Atender(TcpClient c)
    {
        using (c)
        {
            try
            {
                c.ReceiveTimeout = 60000; c.SendTimeout = 60000;
                var s = c.GetStream();
                var l = Linha(s); if (string.IsNullOrEmpty(l)) return;
                var partes = l.Split(' '); if (partes.Length < 2) return;
                var r = new Req { Metodo = partes[0] };
                var alvo = partes[1]; int q = alvo.IndexOf('?');
                r.Caminho = Uri.UnescapeDataString(q < 0 ? alvo : alvo.Substring(0, q));
                r.Query = q < 0 ? "" : alvo.Substring(q + 1);
                string h;
                while (!string.IsNullOrEmpty(h = Linha(s))) { int i = h.IndexOf(':'); if (i > 0) r.H[h.Substring(0, i).Trim()] = h.Substring(i + 1).Trim(); }
                string cl; int n = 0;
                if (r.H.TryGetValue("Content-Length", out cl)) int.TryParse(cl, out n);
                r.Corpo = new byte[n]; int lido = 0;
                while (lido < n) { int k = s.Read(r.Corpo, lido, n - lido); if (k <= 0) break; lido += k; }

                // só aceita pedidos endereçados a este servidor (contra DNS rebinding)
                string host; r.H.TryGetValue("Host", out host);
                if (host != "127.0.0.1:" + Programa.Porta && host != "localhost:" + Programa.Porta) { Enviar(s, 403, "text/plain", Encoding.UTF8.GetBytes("proibido")); return; }

                if (r.Caminho.StartsWith("/api/"))
                {
                    string tk; r.H.TryGetValue("X-NT", out tk);
                    if (tk != Programa.Token || r.Metodo != "POST") { Enviar(s, 403, "text/plain", Encoding.UTF8.GetBytes("proibido")); return; }
                    Api(s, r); return;
                }
                Arquivo(s, r);
            }
            catch { }
        }
    }

    public static void Enviar(Stream s, int status, string tipo, byte[] corpo, string extra = "")
    {
        var cab = "HTTP/1.1 " + status + " " + (status == 200 ? "OK" : status == 404 ? "Not Found" : "Erro") + "\r\nContent-Type: " + tipo + "\r\nContent-Length: " + corpo.Length + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n" + extra + "\r\n";
        var b = Encoding.ASCII.GetBytes(cab);
        s.Write(b, 0, b.Length); s.Write(corpo, 0, corpo.Length); s.Flush();
    }
    static void Json(Stream s, object o, int st = 200) { Enviar(s, st, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(Programa.J.Serialize(o))); }

    static readonly Dictionary<string, string> Tipos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
        {".html","text/html; charset=utf-8"},{".js","text/javascript; charset=utf-8"},{".css","text/css; charset=utf-8"},{".json","application/json; charset=utf-8"},
        {".png","image/png"},{".jpg","image/jpeg"},{".jpeg","image/jpeg"},{".webp","image/webp"},{".svg","image/svg+xml"},{".gif","image/gif"},{".ico","image/x-icon"},
        {".woff2","font/woff2"},{".woff","font/woff"},{".ttf","font/ttf"},{".mp3","audio/mpeg"},{".mp4","video/mp4"},{".txt","text/plain; charset=utf-8"}};

    static void Arquivo(Stream s, Req r)
    {
        var rel = r.Caminho.TrimStart('/'); if (rel == "") rel = "index.html";
        var f = Path.GetFullPath(Path.Combine(Programa.AppDir, rel.Replace('/', '\\')));
        if (!f.StartsWith(Programa.AppDir + "\\", StringComparison.OrdinalIgnoreCase) || !File.Exists(f)) { Enviar(s, 404, "text/plain", Encoding.UTF8.GetBytes("não achei")); return; }
        string tipo; if (!Tipos.TryGetValue(Path.GetExtension(f), out tipo)) tipo = "application/octet-stream";
        var b = File.ReadAllBytes(f);
        if (rel == "index.html" || rel == "voz.html")
        {
            var html = Encoding.UTF8.GetString(b);
            var inj = "<script>window.__NT=\"" + Programa.Token + "\";window.__NV=" + Atualizador.VersaoLocal() + ";window.__NEXE=" + Programa.VERSAO_EXE + ";</script>" + (rel == "index.html" ? "<script src=\"nativo.js\"></script>" : "");
            int i = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase);
            html = i >= 0 ? html.Insert(i + 6, inj) : inj + html;
            b = Encoding.UTF8.GetBytes(html);
        }
        Enviar(s, 200, tipo, b, "Content-Security-Policy: frame-ancestors 'none'\r\n");
    }

    /* ------------------------------ API ------------------------------ */
    static Dictionary<string, object> Corpo(Req r)
    {
        if (r.Corpo.Length == 0) return new Dictionary<string, object>();
        return Programa.J.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(r.Corpo));
    }
    static string Str(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

    static string DbArq(string caminho, bool pasta = false)
    {
        var partes = caminho.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries).Select(p => new string(p.Where(ch => char.IsLetterOrDigit(ch) || ch == '-' || ch == '_' || ch == '.').ToArray()).Trim('.')).ToArray();
        if (partes.Length == 0 || partes.Any(p => p == "")) throw new Exception("caminho inválido");
        var f = Path.Combine(Programa.DbDir, string.Join("\\", partes));
        return pasta ? f : f + ".json";
    }

    static void GravarSeguro(string f, byte[] b)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(f));
        var tmp = f + ".tmp"; File.WriteAllBytes(tmp, b);
        if (File.Exists(f)) File.Replace(tmp, f, null); else File.Move(tmp, f);
    }

    static Dictionary<string, object> Stat(string p)
    {
        if (File.Exists(p)) { var i = new FileInfo(p); return Programa.D("size", i.Length, "mtimeMs", (i.LastWriteTimeUtc - new DateTime(1970, 1, 1)).TotalMilliseconds, "isFile", true, "isDirectory", false); }
        if (Directory.Exists(p)) { var i = new DirectoryInfo(p); return Programa.D("size", 0, "mtimeMs", (i.LastWriteTimeUtc - new DateTime(1970, 1, 1)).TotalMilliseconds, "isFile", false, "isDirectory", true); }
        return null;
    }

    static void Api(Stream s, Req r)
    {
        var rota = r.Caminho.Substring(5);
        Dictionary<string, object> d;
        try { d = Corpo(r); } catch { Json(s, Programa.D("erro", "json inválido"), 400); return; }
        try
        {
            switch (rota)
            {
                /* banco de dados local (substitui o banco do Claude) */
                case "db/get":
                    {
                        var f = DbArq(Str(d, "path"));
                        if (!File.Exists(f)) { Json(s, Programa.D("exists", false)); return; }
                        var txt = File.ReadAllText(f, Encoding.UTF8);
                        Enviar(s, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes("{\"exists\":true,\"data\":" + txt + "}")); return;
                    }
                case "db/set":
                    {
                        var f = DbArq(Str(d, "path"));
                        GravarSeguro(f, Encoding.UTF8.GetBytes(Programa.J.Serialize(d["data"]))); Json(s, Programa.D("ok", true)); return;
                    }
                case "db/del":
                    {
                        var f = DbArq(Str(d, "path")); if (File.Exists(f)) File.Delete(f); Json(s, Programa.D("ok", true)); return;
                    }
                case "db/list":
                    {
                        var dir = DbArq(Str(d, "path"), true);
                        var sb = new StringBuilder("[");
                        if (Directory.Exists(dir))
                        {
                            bool pri = true;
                            foreach (var f in Directory.GetFiles(dir, "*.json"))
                            {
                                string txt; try { txt = File.ReadAllText(f, Encoding.UTF8); } catch { continue; }
                                if (!pri) sb.Append(','); pri = false;
                                sb.Append("{\"id\":").Append(Programa.J.Serialize(Path.GetFileNameWithoutExtension(f))).Append(",\"data\":").Append(txt).Append('}');
                            }
                        }
                        sb.Append(']');
                        Enviar(s, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString())); return;
                    }

                /* arquivos do PC (o app só lê o save e o jogo; grava só na pasta de trabalho) */
                case "fs/readdir":
                    {
                        var p = Str(d, "path"); var l = new List<object>();
                        if (!Directory.Exists(p)) { Json(s, Programa.D("erro", "pasta não existe"), 404); return; }
                        foreach (var x in Directory.GetDirectories(p)) l.Add(Programa.D("name", Path.GetFileName(x), "isFile", false, "isDirectory", true));
                        foreach (var x in Directory.GetFiles(p)) l.Add(Programa.D("name", Path.GetFileName(x), "isFile", true, "isDirectory", false));
                        Json(s, l); return;
                    }
                case "fs/stat": { var st = Stat(Str(d, "path")); if (st == null) Json(s, Programa.D("erro", "não existe"), 404); else Json(s, st); return; }
                case "fs/exists": Json(s, Programa.D("v", Stat(Str(d, "path")) != null)); return;
                case "fs/read":
                    {
                        var p = Str(d, "path"); var enc = Str(d, "enc");
                        if (!File.Exists(p)) { Json(s, Programa.D("erro", "arquivo não existe"), 404); return; }
                        byte[] b;
                        using (var fs = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { b = new byte[fs.Length]; int k = 0; while (k < b.Length) { int m = fs.Read(b, k, b.Length - k); if (m <= 0) break; k += m; } }
                        if (enc == "utf8") Json(s, Programa.D("v", Encoding.UTF8.GetString(b)));
                        else if (enc == "base64") Json(s, Programa.D("v", Convert.ToBase64String(b)));
                        else Enviar(s, 200, "application/octet-stream", b);
                        return;
                    }
                case "fs/write":
                    {
                        var p = Path.GetFullPath(Str(d, "path")); Permitido(p);
                        var enc = Str(d, "enc"); var v = Str(d, "data");
                        Directory.CreateDirectory(Path.GetDirectoryName(p));
                        File.WriteAllBytes(p, enc == "base64" ? Convert.FromBase64String(v) : Encoding.UTF8.GetBytes(v));
                        Json(s, Programa.D("ok", true)); return;
                    }
                case "fs/mkdir": { var p = Path.GetFullPath(Str(d, "path")); Permitido(p); Directory.CreateDirectory(p); Json(s, Programa.D("ok", true)); return; }
                case "fs/rm": { var p = Path.GetFullPath(Str(d, "path")); Permitido(p); if (File.Exists(p)) File.Delete(p); Json(s, Programa.D("ok", true)); return; }
                case "os/homedir": Json(s, Programa.D("v", Environment.GetFolderPath(Environment.SpecialFolder.UserProfile))); return;

                case "proc/exec": { object to; int ms = d.TryGetValue("timeout", out to) ? Convert.ToInt32(to) : 60000; Json(s, Processos.Exec(Str(d, "cmd"), ms)); return; }
                case "proc/spawn":
                    {
                        var a = ((ArrayList)d["args"]).Cast<object>().Select(x => x.ToString()).ToList();
                        Json(s, Programa.D("id", Processos.Spawn(Str(d, "file"), a))); return;
                    }
                case "proc/state": Json(s, Processos.Estado(Convert.ToInt32(d["id"]))); return;
                case "proc/kill": Processos.Matar(Convert.ToInt32(d["id"])); Json(s, Programa.D("ok", true)); return;

                case "atalho/registrar": { bool ok = false; var a = Str(d, "accel"); Programa.UI.Invoke(new Action(() => ok = Programa.UI.Registrar(a))); Json(s, Programa.D("ok", ok)); return; }
                case "app/atalhos":
                    {
                        if (Str(d, "criar") == "1") Instalar.Atalho(true);
                        Json(s, Programa.D("mesa", Instalar.Existe(true), "menu", Instalar.Existe(false), "pasta", Programa.Base, "exe", Programa.VERSAO_EXE)); return;
                    }
                case "atalho/limpar": Programa.UI.Invoke(new Action(() => Programa.UI.LimparAtalhos())); Json(s, Programa.D("ok", true)); return;
                case "tray/menu":
                    {
                        var l = d.ContainsKey("menu") && d["menu"] != null ? ((ArrayList)d["menu"]).Cast<object>().Select(x => x.ToString()).ToList() : null;
                        Programa.UI.BeginInvoke(new Action(() => Programa.UI.MenuBase(l))); Json(s, Programa.D("ok", true)); return;
                    }
                case "aviso": { var t = Str(d, "title"); var b = Str(d, "body"); var lk = Str(d, "link"); Programa.UI.BeginInvoke(new Action(() => Programa.UI.Aviso(t, b, lk))); Json(s, Programa.D("ok", true)); return; }
                case "ditado": Programa.UI.BeginInvoke(new Action(() => Programa.UI.Ditado())); Json(s, Programa.D("ok", true)); return;
                case "focar": Janela.Focar(); Json(s, Programa.D("ok", true)); return;
                case "voz/iniciar": System.Threading.ThreadPool.QueueUserWorkItem(_ => Voz.Iniciar()); Json(s, Programa.D("ok", true)); return;
                case "voz/lista": Voz.Lista = Encoding.UTF8.GetString(r.Corpo); Eventos.Pub(Programa.D("tipo", "vozes")); Json(s, Programa.D("ok", true)); return;
                case "voz/vozes": Enviar(s, 200, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(Voz.Lista ?? "{\"vozes\":null}")); return;
                case "voz/falar": d["tipo"] = "falar"; Voz.Pedir(d); Json(s, Programa.D("ok", true)); return;
                case "voz/parar": Voz.Pedir(Programa.D("tipo", "parar")); Json(s, Programa.D("ok", true)); return;
                case "voz/ultimos": lock (Voz.Ultimos) Json(s, Voz.Ultimos.ToList()); return;
                case "voz/pedidos": Json(s, Voz.Esperar(20000)); return;
                case "voz/evento": d["tipo"] = "voz"; Eventos.Pub(d); lock (Voz.Ultimos) { Voz.Ultimos.Add(Programa.J.Serialize(d)); if (Voz.Ultimos.Count > 20) Voz.Ultimos.RemoveAt(0); } Json(s, Programa.D("ok", true)); return;
                case "diag": File.WriteAllText(Path.Combine(Programa.Dados, "diagnostico.json"), Encoding.UTF8.GetString(r.Corpo), Encoding.UTF8); Json(s, Programa.D("ok", true)); return;
                case "eventos": Json(s, Eventos.Esperar(20000)); return;
                case "abrir-link":
                    {
                        var u = Str(d, "url");
                        if (u.StartsWith("https://")) System.Diagnostics.Process.Start(u);
                        Json(s, Programa.D("ok", true)); return;
                    }

                case "ia/config":
                    Json(s, Programa.D("provedor", Config.Provedor, "modelo", Config.Modelo, "temChave", Config.Chave != "")); return;
                case "ia/salvar":
                    {
                        Config.Provedor = Str(d, "provedor"); Config.Modelo = Str(d, "modelo");
                        if (d.ContainsKey("chave")) Config.Chave = Str(d, "chave").Trim();
                        if (Config.Provedor == "") Config.Chave = "";
                        Config.Salvar(); Json(s, Programa.D("ok", true)); return;
                    }
                case "ia/modelos": Json(s, IA.Modelos()); return;
                case "ia/rodar": Json(s, IA.Rodar(d)); return;

                case "update/estado": Json(s, Atualizador.Estado()); return;
                case "update/verificar": ThreadPool.QueueUserWorkItem(_ => Atualizador.Verificar(true)); Json(s, Programa.D("ok", true)); return;
            }
            Json(s, Programa.D("erro", "rota desconhecida"), 404);
        }
        catch (Exception e) { try { Json(s, Programa.D("erro", e.Message), 500); } catch { } }
    }

    // o app só escreve na pasta de trabalho dele, nunca na pasta do jogo nem no save
    static void Permitido(string p)
    {
        var w = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "FIFA17Carreira");
        if (!(p + "\\").StartsWith(w + "\\", StringComparison.OrdinalIgnoreCase) && !p.StartsWith(Programa.Dados + "\\", StringComparison.OrdinalIgnoreCase))
            throw new Exception("o app só grava na pasta dele");
    }
}
