package app.coachtalya

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * The app's screens come from the website and update on their own. Only this small Android shell needs installing
 * again, and only when it changes (rarely). On start the app reads https://coach-talya.vercel.app/download/latest.json
 * ({ versionCode, apk, sha256 }); if it is newer, one tap downloads it, checks its SHA-256 and opens Android's installer
 * (Android always asks to confirm an install from outside the Play Store — that cannot be skipped). Android itself
 * refuses an update signed with a different key.
 */
object Updater {
    const val REQ_UNKNOWN_SOURCES = 9
    private const val LATEST = "https://${MainActivity.HOST}/download/latest.json"
    private const val PREFS = "updater"
    private const val ASK_AGAIN_MS = 24L * 3600 * 1000
    private var pending: File? = null

    fun installedCode(c: Context): Long {
        val p = c.packageManager.getPackageInfo(c.packageName, 0)
        @Suppress("DEPRECATION")
        return if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()
    }

    /** True when latest.json describes a newer, well-formed build on our own host. Pure: unit-testable. */
    fun isNewer(latest: JSONObject?, installed: Long): Boolean {
        if (latest == null) return false
        val apk = latest.optString("apk")
        val sha = latest.optString("sha256")
        return latest.optLong("versionCode") > installed &&
            apk.startsWith("https://${MainActivity.HOST}/") && Regex("^[0-9a-f]{64}$").matches(sha)
    }

    fun check(a: Activity) {
        Thread {
            val latest = try { JSONObject(get(LATEST).toString(Charsets.UTF_8)) } catch (_: Exception) { null }
            if (!isNewer(latest, installedCode(a))) return@Thread
            val prefs = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val code = latest!!.optLong("versionCode")
            if (prefs.getLong("later_code", -1) == code &&
                System.currentTimeMillis() - prefs.getLong("later_at", 0) < ASK_AGAIN_MS) return@Thread
            a.runOnUiThread {
                if (a.isFinishing) return@runOnUiThread
                AlertDialog.Builder(a)
                    .setTitle(R.string.update_title)
                    .setMessage(R.string.update_body)
                    .setPositiveButton(R.string.update_install) { _, _ -> download(a, latest) }
                    .setNegativeButton(R.string.update_later) { _, _ ->
                        prefs.edit().putLong("later_code", code).putLong("later_at", System.currentTimeMillis()).apply()
                    }
                    .show()
            }
        }.start()
    }

    private fun download(a: Activity, latest: JSONObject) {
        Thread {
            val file = try {
                val bytes = get(latest.optString("apk"))
                val sha = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
                if (sha != latest.optString("sha256")) throw IllegalStateException("checksum")
                File(File(a.cacheDir, "update").apply { mkdirs() }, "coach-talya.apk").apply { writeBytes(bytes) }
            } catch (_: Exception) { null }
            a.runOnUiThread {
                if (file == null) return@runOnUiThread Toast.makeText(a, R.string.update_failed, Toast.LENGTH_LONG).show()
                pending = file
                if (a.packageManager.canRequestPackageInstalls()) install(a, file)
                else {
                    @Suppress("DEPRECATION")
                    a.startActivityForResult(
                        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${a.packageName}")),
                        REQ_UNKNOWN_SOURCES,
                    )
                }
            }
        }.start()
    }

    fun onSettingsReturned(a: Activity) {
        val f = pending ?: return
        if (a.packageManager.canRequestPackageInstalls()) install(a, f)
    }

    private fun install(a: Activity, f: File) {
        val uri = FileProvider.getUriForFile(a, "${a.packageName}.files", f)
        a.startActivity(
            Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
        )
    }

    private fun get(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 10_000
        c.readTimeout = 60_000
        c.useCaches = false
        try {
            if (c.responseCode != 200) throw IllegalStateException("http ${c.responseCode}")
            return c.inputStream.use { it.readBytes() }
        } finally { c.disconnect() }
    }
}
