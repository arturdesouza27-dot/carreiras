using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;

/* IA opcional: chave do próprio usuário, Google Gemini (tem plano grátis) ou Anthropic (paga). */
static class IA
{
    public const string GEMINI_PADRAO = "gemini-2.5-flash";
    public const string CLAUDE_PADRAO = "claude-sonnet-5-5";

    class Resp { public int Status; public string Corpo; }

    static Resp Http(string metodo, string url, Dictionary<string, string> cab, string corpo)
    {
        var rq = (HttpWebRequest)WebRequest.Create(url);
        rq.Method = metodo; rq.Timeout = 180000; rq.ReadWriteTimeout = 180000;
        rq.UserAgent = "CarreiraFIFA/1";
        foreach (var kv in cab) rq.Headers[kv.Key] = kv.Value;
        if (corpo != null)
        {
            rq.ContentType = "application/json";
            var b = Encoding.UTF8.GetBytes(corpo); rq.ContentLength = b.Length;
            using (var s = rq.GetRequestStream()) s.Write(b, 0, b.Length);
        }
        try
        {
            using (var r = (HttpWebResponse)rq.GetResponse())
            using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8))
                return new Resp { Status = (int)r.StatusCode, Corpo = sr.ReadToEnd() };
        }
        catch (WebException e)
        {
            var r = e.Response as HttpWebResponse;
            if (r == null) return new Resp { Status = 0, Corpo = e.Message };
            using (var sr = new StreamReader(r.GetResponseStream(), Encoding.UTF8)) return new Resp { Status = (int)r.StatusCode, Corpo = sr.ReadToEnd() };
        }
    }

    static Dictionary<string, object> Erro(Resp r)
    {
        string code = r.Status == 429 ? "rate_limited" : (r.Status == 401 || r.Status == 403) ? "chave_invalida" : r.Status == 0 ? "sem_internet" : r.Status == 404 ? "modelo" : "erro";
        string msg = r.Corpo ?? "";
        try
        {
            var d = Programa.J.Deserialize<Dictionary<string, object>>(r.Corpo);
            var e = d["error"] as Dictionary<string, object>;
            if (e != null && e.ContainsKey("message")) msg = e["message"].ToString();
        }
        catch { }
        if (r.Status == 400 && msg.IndexOf("API key", StringComparison.OrdinalIgnoreCase) >= 0) code = "chave_invalida";
        if (msg.Length > 300) msg = msg.Substring(0, 300);
        return Programa.D("erro", msg, "code", code, "status", r.Status);
    }

    public static object Modelos()
    {
        var k = Config.Chave; if (k == "") return Programa.D("erro", "sem chave", "code", "sem_chave");
        if (Config.Provedor == "gemini")
        {
            var r = Http("GET", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", new Dictionary<string, string> { { "x-goog-api-key", k } }, null);
            if (r.Status != 200) return Erro(r);
            var d = Programa.J.Deserialize<Dictionary<string, object>>(r.Corpo);
            var l = new List<string>();
            foreach (Dictionary<string, object> m in (ArrayList)d["models"])
            {
                var met = m.ContainsKey("supportedGenerationMethods") ? ((ArrayList)m["supportedGenerationMethods"]).Cast<object>().Select(x => x.ToString()) : new string[0];
                if (met.Contains("generateContent")) l.Add(m["name"].ToString().Replace("models/", ""));
            }
            return Programa.D("modelos", l);
        }
        if (Config.Provedor == "anthropic")
        {
            var r = Http("GET", "https://api.anthropic.com/v1/models?limit=100", new Dictionary<string, string> { { "x-api-key", k }, { "anthropic-version", "2023-06-01" } }, null);
            if (r.Status != 200) return Erro(r);
            var d = Programa.J.Deserialize<Dictionary<string, object>>(r.Corpo);
            var l = new List<string>();
            foreach (Dictionary<string, object> m in (ArrayList)d["data"]) l.Add(m["id"].ToString());
            return Programa.D("modelos", l);
        }
        return Programa.D("erro", "nenhuma IA escolhida", "code", "sem_chave");
    }

    public static Dictionary<string, object> Rodar(Dictionary<string, object> d)
    {
        var k = Config.Chave; if (k == "" || Config.Provedor == "") return Programa.D("erro", "sem chave", "code", "sem_chave");
        var prompt = d.ContainsKey("prompt") ? d["prompt"].ToString() : "";
        var imgs = d.ContainsKey("imagens") && d["imagens"] != null ? ((ArrayList)d["imagens"]).Cast<Dictionary<string, object>>().ToList() : new List<Dictionary<string, object>>();
        bool json = d.ContainsKey("json") && Convert.ToBoolean(d["json"]);

        if (Config.Provedor == "gemini")
        {
            var modelo = Config.Modelo != "" ? Config.Modelo : GEMINI_PADRAO;
            var parts = new List<object>();
            foreach (var im in imgs) parts.Add(Programa.D("inline_data", Programa.D("mime_type", im["mime"].ToString(), "data", im["b64"].ToString())));
            parts.Add(Programa.D("text", prompt));
            var gen = Programa.D("temperature", 0.9);
            if (json) gen["responseMimeType"] = "application/json";
            var corpo = Programa.J.Serialize(Programa.D("contents", new object[] { Programa.D("role", "user", "parts", parts) }, "generationConfig", gen));
            var r = Http("POST", "https://generativelanguage.googleapis.com/v1beta/models/" + Uri.EscapeDataString(modelo) + ":generateContent", new Dictionary<string, string> { { "x-goog-api-key", k } }, corpo);
            if (r.Status != 200) return Erro(r);
            var res = Programa.J.Deserialize<Dictionary<string, object>>(r.Corpo);
            var sb = new StringBuilder();
            if (res.ContainsKey("candidates"))
                foreach (Dictionary<string, object> c in (ArrayList)res["candidates"])
                {
                    if (!c.ContainsKey("content")) continue;
                    var ct = (Dictionary<string, object>)c["content"];
                    if (!ct.ContainsKey("parts")) continue;
                    foreach (Dictionary<string, object> p in (ArrayList)ct["parts"]) if (p.ContainsKey("text") && !(p.ContainsKey("thought") && Convert.ToBoolean(p["thought"]))) sb.Append(p["text"]);
                    break;
                }
            if (sb.Length == 0) return Programa.D("erro", "a IA não respondeu (pode ter bloqueado o pedido)", "code", "vazio");
            return Programa.D("texto", sb.ToString(), "modelo", modelo);
        }
        else
        {
            var modelo = Config.Modelo != "" ? Config.Modelo : CLAUDE_PADRAO;
            var content = new List<object>();
            foreach (var im in imgs) content.Add(Programa.D("type", "image", "source", Programa.D("type", "base64", "media_type", im["mime"].ToString(), "data", im["b64"].ToString())));
            content.Add(Programa.D("type", "text", "text", prompt + (json ? "\n\nResponda somente com JSON válido, sem nenhum texto antes ou depois." : "")));
            var corpo = Programa.J.Serialize(Programa.D("model", modelo, "max_tokens", 8000, "messages", new object[] { Programa.D("role", "user", "content", content) }));
            var r = Http("POST", "https://api.anthropic.com/v1/messages", new Dictionary<string, string> { { "x-api-key", k }, { "anthropic-version", "2023-06-01" } }, corpo);
            if (r.Status != 200) return Erro(r);
            var res = Programa.J.Deserialize<Dictionary<string, object>>(r.Corpo);
            var sb = new StringBuilder();
            foreach (Dictionary<string, object> c in (ArrayList)res["content"]) if (c["type"].ToString() == "text") sb.Append(c["text"]);
            return Programa.D("texto", sb.ToString(), "modelo", modelo);
        }
    }
}
