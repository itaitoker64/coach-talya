package app.coachtalya

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.util.Locale

/**
 * Home-screen widget: today's workout, calories and protein against the target, and water — exactly the text the app
 * prepared on Home. A summary from another day is never shown as today's: the widget then only asks to open the app.
 */
class TodayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        manager.updateAppWidget(ids, build(context, WidgetStore.load(context), LocalDate.now()))
    }

    companion object {
        fun refresh(context: Context) {
            val m = AppWidgetManager.getInstance(context)
            val ids = m.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
            if (ids.isNotEmpty()) m.updateAppWidget(ids, build(context, WidgetStore.load(context), LocalDate.now()))
        }

        fun isCurrent(o: JSONObject?, today: LocalDate): Boolean = o != null && o.optString("date") == today.toString()

        fun build(context: Context, o: JSONObject?, today: LocalDate): RemoteViews {
            val rtl = if (o != null) o.optString("dir") == "rtl" else Locale.getDefault().language in setOf("iw", "he")
            val v = RemoteViews(context.packageName, if (rtl) R.layout.widget_today_rtl else R.layout.widget_today)
            v.setOnClickPendingIntent(R.id.root, open(context, "today", 0))
            if (o == null) return v
            v.setTextViewText(R.id.title, o.optString("title"))
            if (!isCurrent(o, today)) {
                v.setTextViewText(R.id.workout, o.optString("stale"))
                v.setViewVisibility(R.id.rows, View.GONE)
                return v
            }
            v.setTextViewText(R.id.workout, o.optString("workout"))
            v.setOnClickPendingIntent(R.id.workout, open(context, "training", 1))
            v.setViewVisibility(R.id.rows, View.VISIBLE)
            v.setOnClickPendingIntent(R.id.rows, open(context, "nutrition", 2))
            for ((key, ids) in listOf(
                "kcal" to Triple(R.id.kcal_label, R.id.kcal_value, R.id.kcal_bar),
                "protein" to Triple(R.id.protein_label, R.id.protein_value, R.id.protein_bar),
                "water" to Triple(R.id.water_label, R.id.water_value, R.id.water_bar),
            )) {
                v.setTextViewText(ids.first, o.optString(key + "Label"))
                v.setTextViewText(ids.second, o.optString(key))
                v.setProgressBar(ids.third, 100, o.optInt(key + "Pct").coerceIn(0, 100), false)
            }
            return v
        }

        private fun open(context: Context, hash: String, code: Int): PendingIntent =
            PendingIntent.getActivity(
                context, code,
                Intent(context, MainActivity::class.java).putExtra(MainActivity.EXTRA_HASH, hash)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
    }
}
