package app.coachtalya

import android.app.Activity
import android.content.Intent
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.File

/**
 * Sharing and saving from the page. A WebView has no navigator.share and ignores <a download> for blob: links, so
 * POLYFILL routes both here and Android's share sheet takes over (save to Files, WhatsApp, Instagram…).
 */
class NativeBridge(private val activity: Activity) {
    companion object {
        private const val MAX_BYTES = 15 * 1024 * 1024
        private val NAME = Regex("[^A-Za-z0-9._-]")

        val POLYFILL = """
            (function(){
              if (window.__ctNative || !window.CoachTalyaNative) return; window.__ctNative = true;
              var N = window.CoachTalyaNative;
              function b64(blob){ return new Promise(function(ok, no){ var r = new FileReader();
                r.onload = function(){ ok(String(r.result).split(',')[1] || ''); }; r.onerror = no; r.readAsDataURL(blob); }); }
              if (!navigator.share) {
                navigator.share = function(d){ d = d || {}; var f = (d.files || [])[0];
                  var text = [d.text, d.url].filter(Boolean).join('\n');
                  return (f ? b64(f) : Promise.resolve(null)).then(function(data){
                    N.share(d.title || '', text, f ? f.name : null, f ? (f.type || 'application/octet-stream') : null, data); }); };
                navigator.canShare = function(d){ return ((d && d.files) || []).length <= 1; };
              }
              var click = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function(){
                var a = this;
                if (a.download && /^(blob|data):/.test(a.href)) {
                  fetch(a.href).then(function(r){ return r.blob(); }).then(function(b){
                    return b64(b).then(function(data){ N.share('', '', a.download, b.type || 'application/octet-stream', data); }); });
                  return;
                }
                return click.call(a);
              };
            })();
        """.trimIndent()
    }

    /** The photo taken by the home-screen Scan button, once (QuickPhoto). */
    @JavascriptInterface
    fun takePhoto(): String? = QuickPhoto.take()

    @JavascriptInterface
    fun share(title: String?, text: String?, name: String?, mime: String?, base64: String?) {
        val intent = Intent(Intent.ACTION_SEND)
        if (base64 != null && name != null) {
            val bytes = try { Base64.decode(base64, Base64.DEFAULT) } catch (_: Exception) { return }
            if (bytes.size > MAX_BYTES) return
            val dir = File(activity.cacheDir, "shared").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val f = File(dir, name.replace(NAME, "_").take(80).ifBlank { "file" })
            f.writeBytes(bytes)
            intent.type = mime ?: "application/octet-stream"
            intent.putExtra(Intent.EXTRA_STREAM, FileProvider.getUriForFile(activity, "${activity.packageName}.files", f))
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } else {
            intent.type = "text/plain"
        }
        if (!text.isNullOrBlank()) intent.putExtra(Intent.EXTRA_TEXT, text)
        if (!title.isNullOrBlank()) intent.putExtra(Intent.EXTRA_SUBJECT, title)
        activity.runOnUiThread {
            try { activity.startActivity(Intent.createChooser(intent, title?.ifBlank { null })) } catch (_: Exception) {}
        }
    }
}
