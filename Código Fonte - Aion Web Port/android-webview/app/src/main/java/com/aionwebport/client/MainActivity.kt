package com.aionwebport.client

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.os.VibrationEffect
import java.lang.ref.WeakReference
import android.os.Vibrator
import android.os.VibratorManager
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        enterImmersiveModeInternal()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#04080e"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isFocusable = true
            isFocusableInTouchMode = true
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        setContentView(webView)

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString AionWebViewAPK/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(AionAndroidBridge(this), "AionAndroidWebView")

        val allowedOrigin = Uri.parse(BuildConfig.AION_WEB_URL)
        fun effectivePort(uri: Uri): Int = when {
            uri.port > 0 -> uri.port
            uri.scheme.equals("https", ignoreCase = true) -> 443
            uri.scheme.equals("http", ignoreCase = true) -> 80
            else -> -1
        }
        fun isAllowedOrigin(uri: Uri?): Boolean {
            if (uri == null || uri.userInfo != null || uri.toString().contains('\\')) return false
            val aScheme = allowedOrigin.scheme?.takeIf { it.isNotBlank() } ?: return false
            val aHost = allowedOrigin.host?.takeIf { it.isNotBlank() } ?: return false
            val uScheme = uri.scheme?.takeIf { it.isNotBlank() } ?: return false
            val uHost = uri.host?.takeIf { it.isNotBlank() } ?: return false
            if (!BuildConfig.DEBUG && !uScheme.equals("https", ignoreCase = true)) return false
            return uScheme.equals(aScheme, ignoreCase = true) &&
                uHost.equals(aHost, ignoreCase = true) &&
                effectivePort(uri) == effectivePort(allowedOrigin) &&
                effectivePort(uri) > 0
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                // Only load same-origin navigations while AionAndroidWebView JS bridge is bound (minSdk = 26)
                return !isAllowedOrigin(request?.url)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                // Browser port requires no WebView camera, microphone, or protected-media grants
                request?.deny()
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ return Boolean(window.__aionAndroidLifecycle && typeof window.__aionAndroidLifecycle.onBackPressed === 'function' && window.__aionAndroidLifecycle.onBackPressed()); })();"
                ) { handled ->
                    if (handled != "true") {
                        enterImmersiveModeInternal()
                    }
                }
            }
        })

        webView.loadUrl(BuildConfig.AION_WEB_URL)
    }

    internal fun enterImmersiveModeInternal() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterImmersiveModeInternal()
    }

    override fun onPause() {
        super.onPause()
        webView.evaluateJavascript(
            "window.__aionAndroidLifecycle && window.__aionAndroidLifecycle.onAppPause && window.__aionAndroidLifecycle.onAppPause();",
            null
        )
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        enterImmersiveModeInternal()
        webView.evaluateJavascript(
            "window.__aionAndroidLifecycle && window.__aionAndroidLifecycle.onAppResume && window.__aionAndroidLifecycle.onAppResume();",
            null
        )
    }

    override fun onDestroy() {
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.removeJavascriptInterface("AionAndroidWebView")
        webView.destroy()
        super.onDestroy()
    }

    private class AionAndroidBridge(activity: MainActivity) {
        private val activityRef = WeakReference(activity)
        @Volatile private var lastVibrateAtMs: Long = 0L

        private inline fun withActiveActivity(crossinline block: (MainActivity) -> Unit) {
            val act = activityRef.get() ?: return
            if (act.isFinishing || act.isDestroyed) return
            act.runOnUiThread {
                if (!act.isFinishing && !act.isDestroyed) block(act)
            }
        }

        @JavascriptInterface
        fun enterImmersiveMode() {
            withActiveActivity { it.enterImmersiveModeInternal() }
        }

        @JavascriptInterface
        fun setOrientation(mode: String?) {
            withActiveActivity { act ->
                act.requestedOrientation = when (mode?.lowercase()) {
                    "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                    else -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }
            }
        }

        @JavascriptInterface
        fun vibrate(durationMs: Int) {
            val act = activityRef.get() ?: return
            if (act.isFinishing || act.isDestroyed) return
            val ms = durationMs.coerceIn(5, 80).toLong()
            val now = SystemClock.elapsedRealtime()
            if (now - lastVibrateAtMs < ms + 40L) return
            lastVibrateAtMs = now
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = act.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    vm.defaultVibrator.vibrate(
                        VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
                    )
                } else {
                    @Suppress("DEPRECATION")
                    val vib = act.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                    vib.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                }
            } catch (_: RuntimeException) {
            }
        }

        @JavascriptInterface
        fun notifyGameReady() {
            withActiveActivity { it.enterImmersiveModeInternal() }
        }
    }
}
