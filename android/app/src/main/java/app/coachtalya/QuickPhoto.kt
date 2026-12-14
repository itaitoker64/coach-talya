package app.coachtalya

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Home-screen Scan: the app opens the camera itself (a web page may not open it without a tap), keeps the photo, and
 * the scan screen takes it once through CoachTalyaNative.takePhoto(). Shrunk here to the size the page would send
 * anyway (longest side 1400 px, JPEG 85 %, upright), so a full-size camera photo never crosses the bridge.
 */
object QuickPhoto {
    private const val MAX_AGE_MS = 15 * 60 * 1000L
    private const val LONGEST = 1400
    private var file: File? = null
    private var at = 0L

    fun keep(f: File) { file = f; at = System.currentTimeMillis() }

    fun clear() { file?.delete(); file = null }

    /** The photo as base64 JPEG, once; null when there is none or it is older than 15 minutes. */
    fun take(now: Long = System.currentTimeMillis()): String? {
        val f = file ?: return null
        file = null
        try {
            if (now - at > MAX_AGE_MS || !f.exists() || f.length() == 0L) return null
            return Base64.encodeToString(shrink(f), Base64.NO_WRAP)
        } catch (_: Throwable) {
            return null
        } finally {
            f.delete()
        }
    }

    fun shrink(f: File): ByteArray {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= LONGEST) sample *= 2
        var bmp = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: throw IllegalStateException("not an image")
        val scale = LONGEST.toFloat() / maxOf(bmp.width, bmp.height)
        val m = Matrix()
        if (scale < 1f) m.postScale(scale, scale)
        when (ExifInterface(f.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
        }
        if (!m.isIdentity) bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
        return ByteArrayOutputStream().use { out -> bmp.compress(Bitmap.CompressFormat.JPEG, 85, out); out.toByteArray() }
    }
}
