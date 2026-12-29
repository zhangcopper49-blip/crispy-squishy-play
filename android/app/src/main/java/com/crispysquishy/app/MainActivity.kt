package com.crispysquishy.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.webkit.WebViewAssetLoader
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = Color.parseColor("#F6F1E9")
        window.navigationBarColor = Color.parseColor("#F6F1E9")

        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#F6F1E9"))
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }
        }

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }

        webView.addJavascriptInterface(AndroidHapticsBridge(this), "AndroidHaptics")
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}

class AndroidHapticsBridge(private val context: Context) {

    private val vibrator: Vibrator? by lazy {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            vm?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    @JavascriptInterface
    fun trigger(type: String, intensity: Float, distRatio: Float, material: String) {
        val vib = vibrator ?: return
        if (!vib.hasVibrator()) return

        val clampedIntensity = max(0.2f, min(1.0f, intensity))
        val centerBoost = 1.2f - max(0f, min(1f, distRatio)) * 0.45f
        val baseAmp = max(35, min(255, (clampedIntensity * centerBoost * 220f).roundToInt()))

        val effect: VibrationEffect = when (type) {
            "shatter" -> VibrationEffect.createWaveform(
                longArrayOf(0, 18, 16, 14, 14, 10, 12, 8),
                intArrayOf(0, 255, 0, max(80, (baseAmp * 0.85f).roundToInt()), 0, max(55, (baseAmp * 0.65f).roundToInt()), 0, 70),
                -1
            )
            "crack" -> {
                if (material == "glass") {
                    VibrationEffect.createWaveform(
                        longArrayOf(0, 9, 12, 7),
                        intArrayOf(0, min(255, (baseAmp * 1.1f).roundToInt()), 0, max(60, (baseAmp * 0.75f).roundToInt())),
                        -1
                    )
                } else {
                    VibrationEffect.createWaveform(
                        longArrayOf(0, 13, 15, 9),
                        intArrayOf(0, baseAmp, 0, max(50, (baseAmp * 0.65f).roundToInt())),
                        -1
                    )
                }
            }
            "ooze" -> VibrationEffect.createWaveform(
                longArrayOf(0, 12, 20, 18),
                intArrayOf(0, max(60, (baseAmp * 0.7f).roundToInt()), 0, min(255, baseAmp)),
                -1
            )
            "peel" -> VibrationEffect.createOneShot(8, max(45, (baseAmp * 0.55f).roundToInt()))
            "knead" -> VibrationEffect.createOneShot(6, max(30, (baseAmp * 0.35f).roundToInt()))
            "plate" -> VibrationEffect.createOneShot(5, 65)
            else -> VibrationEffect.createOneShot(10, max(45, (baseAmp * 0.6f).roundToInt()))
        }

        try {
            vib.vibrate(effect)
        } catch (_: Exception) {
        }
    }
}
