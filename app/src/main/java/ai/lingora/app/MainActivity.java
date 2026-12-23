package ai.lingora.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

public class MainActivity extends Activity {

    private WebView web;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsInitFailed = false;
    private SpeechRecognizer sr;
    private volatile boolean listening = false;
    private int utteranceSeq = 0;
    private static final int REQ_MIC = 4201;
    private static final int REQ_SPEECH_FALLBACK = 4202;
    private static final String APP_VERSION = "1.0.1";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setTextZoom(100);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.setBackgroundColor(0xFF14213D);
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");

        initTts();
        initRecognizer();
    }

    private void initTts() {
        try {
            tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int status) {
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        ttsReady = true;
                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override
                            public void onStart(String utteranceId) {
                                js("window.LingoraNative&&window.LingoraNative.onSpeakStart&&window.LingoraNative.onSpeakStart(" + JSONObject.quote(utteranceId) + ")");
                            }

                            @Override
                            public void onDone(String utteranceId) {
                                js("window.LingoraNative&&window.LingoraNative.onSpeakDone&&window.LingoraNative.onSpeakDone(" + JSONObject.quote(utteranceId) + ")");
                            }

                            @Override
                            public void onError(String utteranceId) {
                                js("window.LingoraNative&&window.LingoraNative.onSpeakDone&&window.LingoraNative.onSpeakDone(" + JSONObject.quote(utteranceId) + ")");
                            }
                        });
                        js("window.LingoraNative&&window.LingoraNative.onTtsReady&&window.LingoraNative.onTtsReady()");
                    } else {
                        ttsInitFailed = true;
                        js("window.LingoraNative&&window.LingoraNative.onTtsUnavailable&&window.LingoraNative.onTtsUnavailable()");
                    }
                }
            });
        } catch (Throwable t) {
            ttsInitFailed = true;
        }
    }

    private void initRecognizer() {
        try {
            if (SpeechRecognizer.isRecognitionAvailable(this)) {
                sr = SpeechRecognizer.createSpeechRecognizer(this);
                sr.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {
                        js("window.LingoraNative&&window.LingoraNative.onListenState&&window.LingoraNative.onListenState('ready')");
                    }
                    @Override public void onBeginningOfSpeech() {
                        js("window.LingoraNative&&window.LingoraNative.onListenState&&window.LingoraNative.onListenState('speaking')");
                    }
                    @Override public void onRmsChanged(float rmsdB) {
                        js("window.LingoraNative&&window.LingoraNative.onRms&&window.LingoraNative.onRms(" + (double) rmsdB + ")");
                    }
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {
                        js("window.LingoraNative&&window.LingoraNative.onListenState&&window.LingoraNative.onListenState('processing')");
                    }
                    @Override public void onError(int error) {
                        listening = false;
                        js("window.LingoraNative&&window.LingoraNative.onListenError&&window.LingoraNative.onListenError(" + error + ")");
                    }
                    @Override public void onResults(Bundle results) {
                        listening = false;
                        ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                        float conf = 0f;
                        float[] scores = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                        if (scores != null && scores.length > 0) conf = scores[0];
                        js("window.LingoraNative&&window.LingoraNative.onSpeechResult&&window.LingoraNative.onSpeechResult("
                                + JSONObject.quote(text) + "," + conf + ")");
                    }
                    @Override public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> matches = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (matches != null && !matches.isEmpty()) {
                            js("window.LingoraNative&&window.LingoraNative.onPartialResult&&window.LingoraNative.onPartialResult("
                                    + JSONObject.quote(matches.get(0)) + ")");
                        }
                    }
                    @Override public void onEvent(int eventType, Bundle params) {}
                });
            }
        } catch (Throwable t) {
            sr = null;
        }
    }

    private void js(final String code) {
        if (web == null) return;
        web.post(new Runnable() {
            @Override
            public void run() {
                try { web.evaluateJavascript(code, null); } catch (Throwable ignored) {}
            }
        });
    }

    private boolean hasMicPermission() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            js("window.LingoraNative&&window.LingoraNative.onPermission&&window.LingoraNative.onPermission('RECORD_AUDIO'," + granted + ")");
        }
    }

    /** Fallback used when the in-app SpeechRecognizer is unavailable: opens the
     *  system speech-input activity (Google app or the phone's voice service). */
    private Intent buildRecognizerIntent(String tag) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, mapLocale(tag).toLanguageTag());
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, mapLocale(tag).toLanguageTag());
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your answer");
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        return intent;
    }

    private String startSystemRecognizer(final String tag) {
        try {
            if (buildRecognizerIntent(tag).resolveActivity(getPackageManager()) == null) return "unavailable";
            listening = true;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivityForResult(buildRecognizerIntent(tag), REQ_SPEECH_FALLBACK);
                    } catch (Throwable t) {
                        listening = false;
                        js("window.LingoraNative&&window.LingoraNative.onListenError&&window.LingoraNative.onListenError(-1)");
                    }
                }
            });
            return "ok";
        } catch (Throwable t) {
            listening = false;
            return "unavailable";
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_SPEECH_FALLBACK) return;
        listening = false;
        if (resultCode == RESULT_OK && data != null) {
            ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            if (text != null && !text.trim().isEmpty()) {
                js("window.LingoraNative&&window.LingoraNative.onSpeechResult&&window.LingoraNative.onSpeechResult("
                        + JSONObject.quote(text.trim()) + ",0)");
                return;
            }
            js("window.LingoraNative&&window.LingoraNative.onListenError&&window.LingoraNative.onListenError(6)");
        } else {
            js("window.LingoraNative&&window.LingoraNative.onListenError&&window.LingoraNative.onListenError(-2)");
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null) {
            web.evaluateJavascript("(window.LingoraNative&&window.LingoraNative.onBack&&window.LingoraNative.onBack())||false", new android.webkit.ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (!"true".equals(value) && !"\"true\"".equals(value)) {
                        if (web.canGoBack()) web.goBack(); else finish();
                    }
                }
            });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        try { if (sr != null) { sr.destroy(); sr = null; } } catch (Throwable ignored) {}
        try { if (tts != null) { tts.stop(); tts.shutdown(); } } catch (Throwable ignored) {}
        super.onDestroy();
    }

    private class Bridge {

        @JavascriptInterface
        public String getAppVersion() { return APP_VERSION; }

        @JavascriptInterface
        public String getPlatformInfo() {
            return Build.MANUFACTURER + " " + Build.MODEL + "|Android " + Build.VERSION.RELEASE + "|API " + Build.VERSION.SDK_INT;
        }

        @JavascriptInterface
        public String hasTts() {
            return (ttsReady && !ttsInitFailed) ? "1" : "0";
        }

        @JavascriptInterface
        public String hasSpeech() {
            try {
                if (SpeechRecognizer.isRecognitionAvailable(MainActivity.this)) return "1";
                // Android 11+ may hide the recognition service; a system speech
                // activity can still be available.
                Intent probe = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                if (probe.resolveActivity(getPackageManager()) != null) return "1";
            } catch (Throwable ignored) {}
            return "0";
        }

        @JavascriptInterface
        public boolean hasMicPermission() {
            return hasMicPermission();
        }

        @JavascriptInterface
        public void requestMicPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!hasMicPermission()) {
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                    } else {
                        js("window.LingoraNative&&window.LingoraNative.onPermission&&window.LingoraNative.onPermission('RECORD_AUDIO',true)");
                    }
                }
            });
        }

        @JavascriptInterface
        public String speak(final String text, final String localeTag, final float rate, final float pitch) {
            if (text == null || text.trim().isEmpty()) return "empty";
            if (!ttsReady || tts == null) return ttsInitFailed ? "unavailable" : "notready";
            final String utterId = "u" + (++utteranceSeq);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Locale loc = mapLocale(localeTag);
                        tts.setLanguage(loc);
                        tts.setSpeechRate(rate <= 0 ? 1.0f : rate);
                        tts.setPitch(pitch <= 0 ? 1.0f : pitch);
                        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utterId);
                    } catch (Throwable t) {
                        js("window.LingoraNative&&window.LingoraNative.onSpeakDone&&window.LingoraNative.onSpeakDone(" + JSONObject.quote(utterId) + ")");
                    }
                }
            });
            return utterId;
        }

        @JavascriptInterface
        public void stopSpeaking() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try { if (tts != null) tts.stop(); } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public String startListening(final String localeTag) {
            if (!hasMicPermission()) {
                requestMicPermission();
                return "needpermission";
            }
            if (sr == null) {
                initRecognizer();
                if (sr == null) return startSystemRecognizer(localeTag);
            }
            if (listening) return "busy";
            final String tag = localeTag;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, mapLocale(tag).toLanguageTag());
                        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, mapLocale(tag).toLanguageTag());
                        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
                        try { intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L); } catch (Throwable ignored) {}
                        sr.startListening(intent);
                        listening = true;
                    } catch (Throwable t) {
                        listening = false;
                        if (!"ok".equals(startSystemRecognizer(tag))) {
                            js("window.LingoraNative&&window.LingoraNative.onListenError&&window.LingoraNative.onListenError(-1)");
                        }
                    }
                }
            });
            return "ok";
        }

        @JavascriptInterface
        public void stopListening() {
            listening = false;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try { if (sr != null) sr.stopListening(); } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void cancelListening() {
            listening = false;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try { if (sr != null) sr.cancel(); } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null && v.hasVibrator()) {
                    if (Build.VERSION.SDK_INT >= 26) {
                        v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(ms);
                    }
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void toast(final String msg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    private Locale mapLocale(String tag) {
        if (tag == null) return Locale.US;
        if (tag.equalsIgnoreCase("en-GB") || tag.equalsIgnoreCase("en_GB")) return Locale.UK;
        if (tag.equalsIgnoreCase("en-IN") || tag.equalsIgnoreCase("en_IN")) return new Locale("en", "IN");
        return Locale.US;
    }
}
