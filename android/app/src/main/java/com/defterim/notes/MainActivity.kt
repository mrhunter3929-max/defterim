package com.defterim.notes

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.ViewGroup
import android.webkit.DownloadListener
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.URLConnection
import java.nio.charset.StandardCharsets
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private lateinit var fileChooserLauncher: ActivityResultLauncher<Intent>

    private var pendingExportFilename: String? = null
    private var pendingExportMimeType: String = "application/octet-stream"
    private var pendingExportBytes: ByteArray? = null
    private lateinit var createDocumentLauncher: ActivityResultLauncher<Intent>

    companion object {
        private const val APP_HOST = "appassets.androidplatform.net"
        private const val START_URL = "https://$APP_HOST/index.html"
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        registerLaunchers()
        setupAssetLoader()

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#FAF7F0"))
        }
        setContentView(webView)

        // Klavye ve sistem çubuğu boşluklarını yönet
        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }

        configureWebView()
        setupBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(START_URL)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.removeJavascriptInterface("AndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    private fun registerLaunchers() {
        fileChooserLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return@registerForActivityResult

            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                callback.onReceiveValue(null)
                return@registerForActivityResult
            }

            val data = result.data!!
            val uris = mutableListOf<Uri>()
            val clipData = data.clipData
            if (clipData != null && clipData.itemCount > 0) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i).uri?.let { uris.add(it) }
                }
            } else {
                data.data?.let { uris.add(it) }
            }

            if (uris.isEmpty()) {
                callback.onReceiveValue(null)
            } else {
                callback.onReceiveValue(uris.toTypedArray())
            }
        }

        createDocumentLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            val bytes = pendingExportBytes
            val filename = pendingExportFilename ?: "defterim-yedek"
            pendingExportBytes = null
            pendingExportFilename = null

            if (result.resultCode == Activity.RESULT_OK && result.data?.data != null && bytes != null) {
                val uri = result.data!!.data!!
                try {
                    contentResolver.openOutputStream(uri)?.use { stream ->
                        stream.write(bytes)
                        stream.flush()
                    }
                    Toast.makeText(
                        this,
                        "Dosya kaydedildi: $filename",
                        Toast.LENGTH_SHORT
                    ).show()
                } catch (e: Exception) {
                    saveFallbackToDownloads(filename, pendingExportMimeType, bytes)
                }
            }
        }
    }

    private fun setupAssetLoader() {
        val publicHandler = PublicAssetsPathHandler(this)
        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_HOST)
            .addPathHandler("/", publicHandler)
            .build()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                if (uri.host == APP_HOST) {
                    return false
                }
                return try {
                    val intent = Intent(Intent.ACTION_VIEW, uri)
                    startActivity(intent)
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val allowMultiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    // Android dosya seçicisinde .md ve .json dosyalarının her zaman seçilebilmesi için */* kullan
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
                }

                return try {
                    fileChooserLauncher.launch(
                        Intent.createChooser(intent, "Not veya Yedek Dosyası Seç")
                    )
                    true
                } catch (e: Exception) {
                    this@MainActivity.filePathCallback = null
                    Toast.makeText(
                        this@MainActivity,
                        "Dosya seçici açılamadı.",
                        Toast.LENGTH_SHORT
                    ).show()
                    false
                }
            }
        }

        webView.setDownloadListener(DownloadListener { url, _, contentDisposition, mimeType, _ ->
            val guessedName = URLUtil.guessFileName(
                url,
                contentDisposition,
                mimeType ?: "application/octet-stream"
            )
            val resolvedMime = mimeType ?: guessMimeType(guessedName)

            when {
                url.startsWith("data:") -> {
                    saveDataUrl(guessedName, resolvedMime, url)
                }
                url.startsWith("blob:") -> {
                    val escapedUrl = escapeJsString(url)
                    val escapedName = escapeJsString(guessedName)
                    val escapedMime = escapeJsString(resolvedMime)
                    val js = """
                        (function() {
                          fetch('$escapedUrl')
                            .then(function(r) { return r.blob(); })
                            .then(function(blob) {
                              var reader = new FileReader();
                              reader.onloadend = function() {
                                if (window.AndroidBridge && typeof reader.result === 'string') {
                                  window.AndroidBridge.saveExportedFile('$escapedName', '$escapedMime', reader.result);
                                }
                              };
                              reader.readAsDataURL(blob);
                            })
                            .catch(function(err) { console.error('Blob indirme hatası:', err); });
                        })();
                    """.trimIndent()
                    webView.evaluateJavascript(js, null)
                }
                else -> {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: Exception) {
                        Toast.makeText(this, "İndirme bağlantısı açılamadı.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun saveDataUrl(filename: String, fallbackMime: String, dataUrl: String) {
        val commaIndex = dataUrl.indexOf(',')
        if (commaIndex <= 0) return

        val header = dataUrl.substring(5, commaIndex)
        val payload = dataUrl.substring(commaIndex + 1)
        val isBase64 = header.contains(";base64", ignoreCase = true)
        val mime = header.substringBefore(';').ifBlank { fallbackMime }

        val bytes = if (isBase64) {
            Base64.decode(payload, Base64.DEFAULT)
        } else {
            Uri.decode(payload).toByteArray(StandardCharsets.UTF_8)
        }
        launchSaveDocumentOrFallback(filename, mime, bytes)
    }

    private fun launchSaveDocumentOrFallback(filename: String, mimeType: String, bytes: ByteArray) {
        pendingExportFilename = filename
        pendingExportMimeType = mimeType
        pendingExportBytes = bytes

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType.ifBlank { "application/octet-stream" }
            putExtra(Intent.EXTRA_TITLE, filename)
        }

        try {
            createDocumentLauncher.launch(intent)
        } catch (_: Exception) {
            pendingExportBytes = null
            pendingExportFilename = null
            saveFallbackToDownloads(filename, mimeType, bytes)
        }
    }

    private fun saveFallbackToDownloads(filename: String, mimeType: String, bytes: ByteArray) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, filename)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Defterim")
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                    Toast.makeText(this, "İndirilenler/Defterim içine kaydedildi: $filename", Toast.LENGTH_LONG).show()
                    return
                }
            }

            val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
            if (!dir.exists()) dir.mkdirs()
            val outFile = File(dir, filename)
            FileOutputStream(outFile).use { it.write(bytes) }
            Toast.makeText(this, "Kaydedildi: ${outFile.absolutePath}", Toast.LENGTH_LONG).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Dosya kaydedilemedi: ${e.localizedMessage}", Toast.LENGTH_LONG).show()
        }
    }

    private fun escapeJsString(value: String): String {
        return value
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", "\\n")
            .replace("\r", "")
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun setSystemBarColor(hexColor: String, isDarkBackground: Boolean) {
            runOnUiThread {
                try {
                    val normalized = if (hexColor.startsWith("#")) hexColor else "#$hexColor"
                    val parsedColor = Color.parseColor(normalized)
                    window.statusBarColor = parsedColor
                    window.navigationBarColor = parsedColor
                    webView.setBackgroundColor(parsedColor)

                    val controller = WindowCompat.getInsetsController(window, window.decorView)
                    controller.isAppearanceLightStatusBars = !isDarkBackground
                    controller.isAppearanceLightNavigationBars = !isDarkBackground
                } catch (_: IllegalArgumentException) {
                    // Geçersiz renk değeri sessizce yoksayılır
                }
            }
        }

        @JavascriptInterface
        fun saveExportedFile(filename: String, mimeType: String, contentBase64OrText: String) {
            val safeName = filename.ifBlank { "defterim-not.md" }
            val resolvedMime = mimeType.ifBlank { guessMimeType(safeName) }

            val bytes: ByteArray = when {
                contentBase64OrText.startsWith("data:") -> {
                    runOnUiThread { saveDataUrl(safeName, resolvedMime, contentBase64OrText) }
                    return
                }
                contentBase64OrText.startsWith("base64:") -> {
                    Base64.decode(contentBase64OrText.removePrefix("base64:"), Base64.DEFAULT)
                }
                else -> {
                    contentBase64OrText.toByteArray(StandardCharsets.UTF_8)
                }
            }

            runOnUiThread {
                launchSaveDocumentOrFallback(safeName, resolvedMime, bytes)
            }
        }

        @JavascriptInterface
        fun exportPdf(jobName: String) {
            val safeName = jobName.ifBlank { "Defterim-Not" }
            runOnUiThread {
                try {
                    val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
                    val printAdapter = webView.createPrintDocumentAdapter(safeName)
                    val attributes = PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build()
                    printManager.print(safeName, printAdapter, attributes)
                } catch (e: Exception) {
                    Toast.makeText(
                        this@MainActivity,
                        "PDF dışa aktarma başlatılamadı: ${e.localizedMessage}",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }

        @JavascriptInterface
        fun getAppVersion(): String {
            return BuildConfig.VERSION_NAME
        }
    }

    private class PublicAssetsPathHandler(private val context: Context) : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? {
            val cleanPath = path.trimStart('/')
            val assetSubPath = when {
                cleanPath.isEmpty() || cleanPath == "/" -> "public/index.html"
                cleanPath.startsWith("assets/public/") -> cleanPath.removePrefix("assets/")
                else -> "public/$cleanPath"
            }

            return try {
                val inputStream = context.assets.open(assetSubPath)
                val mimeType = guessMimeType(assetSubPath)
                val encoding = if (isTextMime(mimeType)) "UTF-8" else null
                WebResourceResponse(mimeType, encoding, inputStream)
            } catch (_: IOException) {
                null
            }
        }
    }
}

private fun guessMimeType(path: String): String {
    val lower = path.lowercase(Locale.ROOT)
    return when {
        lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
        lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
        lower.endsWith(".css") -> "text/css"
        lower.endsWith(".json") -> "application/json"
        lower.endsWith(".webmanifest") -> "application/manifest+json"
        lower.endsWith(".woff2") -> "font/woff2"
        lower.endsWith(".woff") -> "font/woff"
        lower.endsWith(".ttf") -> "font/ttf"
        lower.endsWith(".svg") -> "image/svg+xml"
        lower.endsWith(".png") -> "image/png"
        lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
        lower.endsWith(".webp") -> "image/webp"
        lower.endsWith(".ico") -> "image/x-icon"
        lower.endsWith(".md") || lower.endsWith(".markdown") -> "text/markdown"
        lower.endsWith(".txt") -> "text/plain"
        else -> URLConnection.guessContentTypeFromName(path) ?: "application/octet-stream"
    }
}

private fun isTextMime(mimeType: String): Boolean {
    return mimeType.startsWith("text/") ||
        mimeType == "application/javascript" ||
        mimeType == "application/json" ||
        mimeType == "application/manifest+json" ||
        mimeType == "image/svg+xml"
}
