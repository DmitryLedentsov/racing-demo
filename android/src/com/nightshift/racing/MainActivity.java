package com.nightshift.racing;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.DialogInterface;
import android.net.Uri;
import android.os.Bundle;
import android.graphics.Color;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.TextView;
import java.io.ByteArrayInputStream;

public final class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private static final int PICK_FILES = 7001;
    private static final String GAME_ORIGIN = "https://81-0-249-184.sslip.io:8443";
    private static final String CDN_HOST = "cdn.jsdelivr.net";

    private static boolean isGameOrigin(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
            && "81-0-249-184.sslip.io".equalsIgnoreCase(uri.getHost())
            && uri.getPort() == 8443 && uri.getUserInfo() == null;
    }

    private static boolean isDependencyCdn(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
            && CDN_HOST.equalsIgnoreCase(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443)
            && uri.getUserInfo() == null;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
        try {
            web = new WebView(this);
            web.setBackgroundColor(Color.rgb(24,19,21));
            WebView.setWebContentsDebuggingEnabled(false);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(true);
            settings.setMediaPlaybackRequiresUserGesture(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setSupportZoom(false);
            web.setOverScrollMode(View.OVER_SCROLL_NEVER);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return !isGameOrigin(request.getUrl());
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if (("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) &&
                        !isGameOrigin(uri) && !isDependencyCdn(uri)) {
                        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                    }
                    return null;
                }
            });
            web.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (chooser != null) chooser.onReceiveValue(null);
                    chooser = callback;
                    // FBX and textures can be selected in one operation via Android's Files UI.
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    try { startActivityForResult(intent, PICK_FILES); }
                    catch (Exception e) { chooser.onReceiveValue(null); chooser = null; }
                    return true;
                }
            });
            setContentView(web);
            web.clearCache(true);

            // The game HTML, relative module imports and workers must share the HTTPS origin.
            // No packaged HTML, local server or fallback to a previous loopback build.
            // Version the entry for upgrades from older APKs.
            final String startUrl = GAME_ORIGIN + "/index.html?android=2";
            android.util.Log.i("Nightshift", "Loading URL: " + startUrl);
            web.loadUrl(startUrl);
        } catch (Exception e) {
            TextView error = new TextView(this);
            error.setPadding(24,24,24,24);
            error.setText("Nightshift startup failed: " + e.getMessage());
            setContentView(error);
        }
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
    @Override public void onWindowFocusChanged(boolean focused) { super.onWindowFocusChanged(focused); if (focused) immersive(); }
    @Override protected void onPause() { if (web != null) { web.onPause(); web.pauseTimers(); } super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) { web.resumeTimers(); web.onResume(); } immersive(); }
    @Override protected void onDestroy() {
        if (chooser != null) { chooser.onReceiveValue(null); chooser = null; }
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(()=>{const p=document.getElementById('panel');if(p&&!p.hidden){document.getElementById('close').click();return true}return false})()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                if (!"true".equals(value)) new AlertDialog.Builder(MainActivity.this).setTitle("Quit Nightshift?")
                    .setNegativeButton("Cancel",null).setPositiveButton("Quit",new DialogInterface.OnClickListener(){
                        @Override public void onClick(DialogInterface dialog,int which){finish();}
                    }).show();
            }
        });
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if (request != PICK_FILES || chooser == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) { files = new Uri[clip.getItemCount()]; for (int i=0;i<files.length;i++) files[i]=clip.getItemAt(i).getUri(); }
            else if (data.getData() != null) files = new Uri[]{data.getData()};
        }
        chooser.onReceiveValue(files); chooser = null;
    }
}
