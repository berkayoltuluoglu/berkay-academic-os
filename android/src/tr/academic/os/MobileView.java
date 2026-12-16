package tr.academic.os;



import android.webkit.*;
import java.io.IOException;

final class MobileView {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";


    static WebView create(FinanceActivity activity, SmsInbox inbox, ReminderBridge reminders) {
        WebView web = new WebView(activity);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<android.net.Uri[]> result, FileChooserParams params) {
                if (!(ORIGIN + "index.html").equals(view.getUrl())) return false;
                return activity.chooseStatement(result);
            }
        });
        web.addJavascriptInterface(activity, "AcademicAndroid");
        web.addJavascriptInterface(inbox, "AcademicSms");
        web.addJavascriptInterface(reminders, "AcademicReminders");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!request.getUrl().toString().startsWith(ORIGIN)) return null;
                String path = request.getUrl().getPath().substring(1);
                if (path.contains("..") || path.equals("sw.js")) return new WebResourceResponse(null, null, null);
                String mime = path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css"
                    : path.endsWith(".png") ? "image/png" : path.endsWith(".webmanifest")
                    ? "application/manifest+json" : "text/javascript";
                try {
                    return new WebResourceResponse(mime, "UTF-8", activity.getAssets().open(path));
                } catch (IOException missing) {
                    return new WebResourceResponse(null, null, null);
                }
            }
        });
        web.loadUrl(ORIGIN + "index.html");
        return web;
    }
}
