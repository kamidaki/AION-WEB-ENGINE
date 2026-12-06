package com.aionwebport.client

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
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
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString AionWebViewAPK/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(AionAndroidBridge(this), "AionAndroidWebView")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                // Keep navigation strictly inside the embedded Aion Browser Port session
                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.grant(request.resources)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ return Boolean(window.__aionAndroidLifecycle && window.__aionAndroidLifecycle.onBackPressed()); })();"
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
        webView.destroy()
        super.onDestroy()
    }

    private class AionAndroidBridge(private val activity: MainActivity) {
        @JavascriptInterface
        fun enterImmersiveMode() {
            activity.runOnUiThread { activity.enterImmersiveModeInternal() }
        }

        @JavascriptInterface
        fun setOrientation(mode: String?) {
            activity.runOnUiThread {
                activity.requestedOrientation = when (mode?.lowercase()) {
                    "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                    else -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }
            }
        }

        @JavascriptInterface
        fun vibrate(durationMs: Int) {
            val ms = durationMs.coerceIn(5, 80).toLong()
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    vm.defaultVibrator.vibrate(
                        VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
                    )
                } else {
                    @Suppress("DEPRECATION")
                    val vib = activity.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vib.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                    } else {
                        @Suppress("DEPRECATION")
                        vib.vibrate(ms)
                    }
                }
            } catch (_: Throwable) {
            }
        }

        @JavascriptInterface
        fun notifyGameReady() {
            activity.runOnUiThread { activity.enterImmersiveModeInternal() }
        }
    }
}
