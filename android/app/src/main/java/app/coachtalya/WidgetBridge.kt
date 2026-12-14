package app.coachtalya

import android.content.Context
import android.webkit.JavascriptInterface
import org.json.JSONObject

/** window.CoachTalyaWidget.update(json): Today hands over what it shows; the widget keeps the last copy. */
class WidgetBridge(private val context: Context) {
    @JavascriptInterface
    fun update(json: String) {
        if (json.length > 16_000) return
        val o = try { JSONObject(json) } catch (_: Exception) { return }
        if (o.optInt("v") != 1) return
        WidgetStore.save(context, json)
        TodayWidget.refresh(context)
        QuickWidget.refresh(context)
    }
}

object WidgetStore {
    private const val PREFS = "widget"
    fun save(context: Context, json: String) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("today", json).apply()

    fun load(context: Context): JSONObject? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("today", null)
            ?.let { try { JSONObject(it) } catch (_: Exception) { null } }
}
