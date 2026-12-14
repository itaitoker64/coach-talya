package app.coachtalya

import android.view.View
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WidgetTest {
    private val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val today = LocalDate.of(2026, 12, 14)

    // Shape produced by js/widget.js widgetSummary() (checked in tests/unit.mjs).
    private fun summary(date: String, dir: String = "ltr") = JSONObject(
        """{"v":1,"date":"$date","lang":"en","dir":"$dir","title":"Today's training","workout":"Upper Body · Completed",
        "kcalLabel":"Calories","kcal":"1,240 / 2,800 kcal","kcalPct":44,"proteinLabel":"Protein","protein":"96 / 180 g","proteinPct":53,
        "waterLabel":"Water","water":"1.5 / 3.0 L","waterPct":50,"stale":"Open the app to update"}""",
    )

    private fun render(o: JSONObject?): View = TodayWidget.build(ctx, o, today).apply(ctx, FrameLayout(ctx))
    private fun text(v: View, id: Int) = v.findViewById<TextView>(id).text.toString()

    @Test fun showsTodayExactlyAsTheAppPreparedIt() {
        val v = render(summary("2026-12-14"))
        assertEquals("Today's training", text(v, R.id.title))
        assertEquals("Upper Body · Completed", text(v, R.id.workout))
        assertEquals("1,240 / 2,800 kcal", text(v, R.id.kcal_value))
        assertEquals("96 / 180 g", text(v, R.id.protein_value))
        assertEquals("1.5 / 3.0 L", text(v, R.id.water_value))
        assertEquals(44, v.findViewById<ProgressBar>(R.id.kcal_bar).progress)
        assertEquals(50, v.findViewById<ProgressBar>(R.id.water_bar).progress)
        assertEquals(View.VISIBLE, v.findViewById<View>(R.id.rows).visibility)
        assertEquals(R.layout.widget_today, TodayWidget.build(ctx, summary("2026-12-14"), today).layoutId)
    }

    @Test fun yesterdaysNumbersAreNeverShownAsToday() {
        val v = render(summary("2026-12-13"))
        assertEquals("Open the app to update", text(v, R.id.workout))
        assertEquals(View.GONE, v.findViewById<View>(R.id.rows).visibility)
    }

    @Test fun hebrewIsRightToLeft() {
        // The RTL twin of the layout (layoutDirection="rtl"), chosen from the app's language, not the phone's.
        assertEquals(R.layout.widget_today_rtl, TodayWidget.build(ctx, summary("2026-12-14", "rtl"), today).layoutId)
        assertEquals("1,240 / 2,800 kcal", text(render(summary("2026-12-14", "rtl")), R.id.kcal_value))
    }

    @Test fun beforeTheFirstOpenItOnlyAsksToOpenTheApp() {
        val v = render(null)
        assertEquals(ctx.getString(R.string.widget_empty), text(v, R.id.workout))
        assertEquals(View.GONE, v.findViewById<View>(R.id.rows).visibility)
    }

    @Test fun bridgeStoresOnlyWellFormedSummaries() {
        WidgetBridge(ctx).update("not json")
        WidgetBridge(ctx).update("""{"v":2}""")
        assertEquals(null, WidgetStore.load(ctx))
        WidgetBridge(ctx).update(summary("2026-12-14").toString())
        assertEquals("Upper Body · Completed", WidgetStore.load(ctx)!!.optString("workout"))
        WidgetBridge(ctx).update("x".repeat(20_000))
        assertEquals("Upper Body · Completed", WidgetStore.load(ctx)!!.optString("workout"))
    }

    @Test fun updateOnlyForANewerBuildFromOurOwnSiteWithAChecksum() {
        val sha = "a".repeat(64)
        fun j(code: Long, apk: String = "https://coach-talya.vercel.app/download/coach-talya.apk", s: String = sha) =
            JSONObject().put("versionCode", code).put("apk", apk).put("sha256", s)
        assertTrue(Updater.isNewer(j(2), 1))
        assertFalse(Updater.isNewer(j(1), 1))
        assertFalse(Updater.isNewer(j(2, apk = "https://evil.example/x.apk"), 1))
        assertFalse(Updater.isNewer(j(2, apk = "http://coach-talya.vercel.app/a.apk"), 1))
        assertFalse(Updater.isNewer(j(2, s = "nope"), 1))
        assertFalse(Updater.isNewer(null, 1))
    }

    @Test fun quickButtonsInTheAppLanguageOpenTheirAction() {
        val he = JSONObject(summary("2026-12-14", "rtl").toString()).put("quickMeal", "ארוחה").put("quickScan", "סריקה").put("ml", "מ״ל")
        val rv = QuickWidget.build(ctx, he)
        assertEquals(R.layout.widget_quick_rtl, rv.layoutId)
        val v = rv.apply(ctx, FrameLayout(ctx))
        assertEquals("+250 מ״ל", text(v, R.id.water250))
        assertEquals("+500 מ״ל", text(v, R.id.water500))
        assertEquals("ארוחה", text(v, R.id.meal))
        assertEquals("סריקה", text(v, R.id.scan))
        val app = org.robolectric.Shadows.shadowOf(ctx as android.app.Application)
        for ((id, hash) in QuickWidget.ACTIONS) {
            v.findViewById<View>(id).performClick()
            val started = app.nextStartedActivity
            assertEquals(hash, started.getStringExtra(MainActivity.EXTRA_HASH))
            assertEquals(MainActivity::class.java.name, started.component!!.className)
        }
        // Before the app has sent anything: the phone's language (English in the test) and plain amounts.
        val plain = QuickWidget.build(ctx, null).apply(ctx, FrameLayout(ctx))
        assertEquals("+250", text(plain, R.id.water250))
        assertEquals("Meal", text(plain, R.id.meal))
    }

    @Test fun scanPhotoIsShrunkUprightAndHandedOverOnce() {
        val f = java.io.File(ctx.cacheDir, "big.jpg")
        val bmp = android.graphics.Bitmap.createBitmap(3000, 2000, android.graphics.Bitmap.Config.ARGB_8888)
        f.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, it) }
        val bytes = QuickPhoto.shrink(f)
        val small = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        assertEquals(1400, maxOf(small.width, small.height))
        QuickPhoto.keep(f)
        val b64 = QuickPhoto.take()
        assertTrue(b64 != null && b64.isNotEmpty())
        assertEquals(null, QuickPhoto.take()) // once
        assertFalse(f.exists()) // and the file is gone
        val old = java.io.File(ctx.cacheDir, "old.jpg").apply { outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, it) } }
        QuickPhoto.keep(old)
        assertEquals(null, QuickPhoto.take(System.currentTimeMillis() + 16 * 60 * 1000)) // too old: not used
    }
}
