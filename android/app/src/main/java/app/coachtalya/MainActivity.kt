package app.coachtalya

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File

/**
 * The whole app is the website (coach-talya.vercel.app) in a WebView, so every website deploy reaches the app by
 * itself. This shell only adds what a browser tab cannot: the home-screen widget, the camera/gallery picker, GPS
 * permission, sharing files, and installing a newer version of the shell (Updater).
 */
class MainActivity : Activity() {
    companion object {
        const val HOST = "coach-talya.vercel.app"
        const val HOME = "https://$HOST/"
        const val EXTRA_HASH = "hash"
        private const val REQ_FILE = 1
        private const val REQ_LOCATION = 2
        private const val REQ_QUICK_CAMERA = 3
        const val QUICK_SCAN = "quick-scan"
        private val HASH = Regex("^[a-z0-9-]{1,40}$")
    }

    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var cameraFile: File? = null
    private var cameraUri: Uri? = null
    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null
    private var pageLoaded = false
    private var pendingHash: String? = null
    private var quickFile: File? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.bg)) }
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        // Android 15 draws apps under the status and navigation bars; keep the page inside them.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        WindowCompat.getInsetsController(window, root).isAppearanceLightStatusBars = true

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
            allowFileAccess = false
            userAgentString = "$userAgentString CoachTalyaAndroid/1"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        web.addJavascriptInterface(WidgetBridge(applicationContext), "CoachTalyaWidget")
        web.addJavascriptInterface(NativeBridge(this), "CoachTalyaNative")
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, NativeBridge.POLYFILL, setOf("https://$HOST"))
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.scheme == "https" && u.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: ActivityNotFoundException) {}
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (Uri.parse(url).host != HOST) return
                // Older WebViews without document-start scripts get the same polyfill here (it runs once per page).
                view.evaluateJavascript(NativeBridge.POLYFILL, null)
                pageLoaded = true
                pendingHash?.let { pendingHash = null; go(it) }
            }
        }
        web.webChromeClient = Chrome()

        val first = hashOf(intent)
        savedInstanceState?.getString("quickFile")?.let { quickFile = File(it) } // the camera was open when Android closed the app
        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl(if (first == QUICK_SCAN) HOME else urlFor(intent))
        intent.removeExtra(EXTRA_HASH) // a widget tap is acted on once, even if Android recreates the screen
        if (first == QUICK_SCAN && savedInstanceState == null) openQuickCamera()
        Updater.check(this)
    }

    private fun hashOf(i: Intent?): String? = i?.getStringExtra(EXTRA_HASH)?.takeIf { HASH.matches(it) }

    private fun urlFor(i: Intent?): String = HOME + (hashOf(i)?.let { "#$it" } ?: "")

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val h = hashOf(intent)
        intent.removeExtra(EXTRA_HASH)
        if (h == QUICK_SCAN) openQuickCamera() else h?.let { go(it) }
    }

    /** Sets the page's hash now, or once the first page has loaded (a cold start from a widget). */
    private fun go(hash: String) {
        if (pageLoaded) web.evaluateJavascript("location.hash=" + JSONObject.quote("#$hash"), null) else pendingHash = hash
    }

    /** Home-screen Scan: the camera first; the photo then goes to the scan screen (QuickPhoto, js/quick.js). */
    private fun openQuickCamera() {
        val dir = File(cacheDir, "quick").apply { mkdirs() }
        val f = File(dir, "scan-${System.currentTimeMillis()}.jpg")
        quickFile = f
        val uri = FileProvider.getUriForFile(this, "$packageName.files", f)
        val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(camera, REQ_QUICK_CAMERA)
        } catch (_: ActivityNotFoundException) {
            quickFile = null
            go(QUICK_SCAN) // no camera app: the scan screen, with its own buttons
        }
    }

    override fun onResume() {
        super.onResume()
        // Coming back to the app: ask the website for its newest version. The site's own service worker then switches
        // to it (the same update path as the browser), so a deploy shows up without closing the app.
        web.evaluateJavascript(
            "navigator.serviceWorker&&navigator.serviceWorker.getRegistration().then(function(r){r&&r.update()}).catch(function(){})",
            null,
        )
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
        quickFile?.let { outState.putString("quickFile", it.path) }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            val accept = params.acceptTypes.joinToString(",")
            val images = accept.isBlank() || accept.contains("image")
            val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (images) "image/*" else "*/*"
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
            val camera = if (images) cameraIntent() else null
            // capture="environment" in the page = the camera straight away; otherwise the gallery, with the camera offered.
            val intent = if (params.isCaptureEnabled && camera != null) camera else Intent.createChooser(pick, null).apply {
                if (camera != null) putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
            }
            return try {
                startActivityForResult(intent, REQ_FILE)
                true
            } catch (_: ActivityNotFoundException) {
                fileCallback = null
                callback.onReceiveValue(null)
                true
            }
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            if (Uri.parse(origin).host != HOST) return callback.invoke(origin, false, false)
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                callback.invoke(origin, true, false)
            } else {
                geoPending = origin to callback
                requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), REQ_LOCATION)
            }
        }
    }

    private fun cameraIntent(): Intent? = try {
        val dir = File(cacheDir, "camera").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val f = File(dir, "photo-${System.currentTimeMillis()}.jpg")
        cameraFile = f
        cameraUri = FileProvider.getUriForFile(this, "$packageName.files", f)
        Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, cameraUri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    } catch (_: Exception) { null }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == Updater.REQ_UNKNOWN_SOURCES) return Updater.onSettingsReturned(this)
        if (requestCode == REQ_QUICK_CAMERA) {
            val f = quickFile
            quickFile = null
            if (resultCode == RESULT_OK && f != null && f.exists() && f.length() > 0) {
                QuickPhoto.keep(f)
                go(QUICK_SCAN)
            } else {
                f?.delete()
            }
            return
        }
        if (requestCode != REQ_FILE) {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val cb = fileCallback ?: return
        fileCallback = null
        if (resultCode != RESULT_OK) return cb.onReceiveValue(null)
        val clip = data?.clipData
        val uris = when {
            clip != null -> (0 until clip.itemCount).map { clip.getItemAt(it).uri }
            data?.data != null -> listOf(data.data!!)
            cameraFile?.let { it.exists() && it.length() > 0 } == true -> listOf(cameraUri!!)
            else -> emptyList()
        }
        cb.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (requestCode != REQ_LOCATION) return
        val (origin, cb) = geoPending ?: return
        geoPending = null
        cb.invoke(origin, grantResults.any { it == PackageManager.PERMISSION_GRANTED }, false)
    }
}
