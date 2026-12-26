package com.marketregime.hq

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

class RegimeWidget : AppWidgetProvider() {
    private val root = "https://market-regime-hq-beta.fearlessverbena256.chatgpt.site"

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        draw(context, manager, id, cached(context), true)
        onUpdate(context, manager, intArrayOf(id))
    }

    private fun parse(raw: String?): JSONObject? = runCatching {
        val data = JSONObject(requireNotNull(raw))
        require(data.isNull("share_in_force_pct") || data.getInt("share_in_force_pct") in listOf(0,50,100))
        require(data.getInt("projected_share_pct") in listOf(0,50,100))
        data.getString("decision_date_et")
        data.getString("next_decision_date_et")
        data.getBoolean("stale")
        data.getLong("expires_at")
        data
    }.getOrNull()

    private fun cached(context: Context) = parse(context.getSharedPreferences("regime", Context.MODE_PRIVATE).getString(root, null))

    private fun fetch(): JSONObject? = runCatching {
        require(root.startsWith("https://"))
        val conn = URL(root + "/api/widget").openConnection() as HttpsURLConnection
        conn.connectTimeout = 2500
        conn.readTimeout = 3500
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        try {
            require(conn.responseCode == 200)
            parse(conn.inputStream.bufferedReader().use { it.readText() })
        } finally { conn.disconnect() }
    }.getOrNull()

    private fun draw(context: Context, manager: AppWidgetManager, id: Int, snap: JSONObject?, offline: Boolean) {
        val wide = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) >= 220
        val view = RemoteViews(context.packageName, R.layout.regime_widget)
        if (snap == null) {
            view.setTextViewText(R.id.posture, "Feed unavailable")
            view.setTextViewText(R.id.caption, "See dashboard")
        } else {
            val stale = snap.getBoolean("stale") || System.currentTimeMillis()/1000 >= snap.getLong("expires_at")
            val withheld=stale || snap.isNull("share_in_force_pct")
            view.setTextViewText(R.id.flag, if(withheld) "STALE FEED" else if(offline) "OFFLINE" else "Core Base (ME)")
            view.setTextViewText(R.id.rating, if(withheld) "Withdrawn" else "Share in Force · "+snap.getInt("share_in_force_pct")+"% Equity")
            view.setTextColor(R.id.rating,Color.parseColor(if(withheld) "#FFC066" else "#F7FBFF"))
            view.setTextViewText(R.id.posture, "Decided "+snap.getString("decision_date_et"))
            view.setTextViewText(R.id.caption, "Next decision "+snap.getString("next_decision_date_et"))
            view.setViewVisibility(R.id.allocation, if(wide) View.VISIBLE else View.GONE)
            view.setTextViewText(R.id.allocation, "Projected\nnot in force\n"+snap.getInt("projected_share_pct")+"%")
        }
        context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            view.setOnClickPendingIntent(R.id.widget_container, PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE))
        }
        manager.updateAppWidget(id, view)
    }
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        thread {
            try {
                val current = fetch()
                if (current != null) context.getSharedPreferences("regime", Context.MODE_PRIVATE).edit().putString(root, current.toString()).apply()
                val displayed = current ?: cached(context)
                ids.forEach { draw(context, manager, it, displayed, current == null) }
            } finally { pending.finish() }
        }
    }
}
