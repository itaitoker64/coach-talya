package app.coachtalya

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.Locale

/**
 * Home-screen buttons: +250 / +500 ml water, log a meal, scan. Each opens the app at #quick-<action>; the app saves
 * through its normal path (offline outbox, the coach sees it) and the action runs once (js/quick.js).
 */
class QuickWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        manager.updateAppWidget(ids, build(context, WidgetStore.load(context)))
    }

    companion object {
        val ACTIONS = listOf(R.id.water250 to "quick-water-250", R.id.water500 to "quick-water-500", R.id.meal to "quick-meal", R.id.scan to "quick-scan")

        fun refresh(context: Context) {
            val m = AppWidgetManager.getInstance(context)
            val ids = m.getAppWidgetIds(ComponentName(context, QuickWidget::class.java))
            if (ids.isNotEmpty()) m.updateAppWidget(ids, build(context, WidgetStore.load(context)))
        }

        /** Labels follow the app's language (from the last summary), not the phone's. */
        fun build(context: Context, o: JSONObject?): RemoteViews {
            val rtl = if (o != null) o.optString("dir") == "rtl" else Locale.getDefault().language in setOf("iw", "he")
            val v = RemoteViews(context.packageName, if (rtl) R.layout.widget_quick_rtl else R.layout.widget_quick)
            if (o != null) {
                val ml = o.optString("ml").ifBlank { "ml" }
                v.setTextViewText(R.id.water250, "+250 $ml")
                v.setTextViewText(R.id.water500, "+500 $ml")
                o.optString("quickMeal").takeIf { it.isNotBlank() }?.let { v.setTextViewText(R.id.meal, it) }
                o.optString("quickScan").takeIf { it.isNotBlank() }?.let { v.setTextViewText(R.id.scan, it) }
            }
            ACTIONS.forEachIndexed { i, (id, hash) -> v.setOnClickPendingIntent(id, TodayWidget.open(context, hash, 10 + i)) }
            return v
        }
    }
}
