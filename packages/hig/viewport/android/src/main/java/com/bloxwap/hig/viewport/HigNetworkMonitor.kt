package com.bloxwap.hig.viewport

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network

internal class HigNetworkMonitor(
  context: Context,
  private val onChange: () -> Unit
) {
  private val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
  private var registered = false
  private var seenInitial = false

  private val callback = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) {
      if (seenInitial) {
        onChange()
      } else {
        seenInitial = true
      }
    }
  }

  fun start() {
    if (registered) return
    val manager = cm ?: return
    try {
      manager.registerDefaultNetworkCallback(callback)
      registered = true
    } catch (_: SecurityException) {
      // Missing ACCESS_NETWORK_STATE — fall back to WebSocketTransport keepalive watchdog.
    }
  }

  fun stop() {
    if (!registered) return
    try {
      cm?.unregisterNetworkCallback(callback)
    } catch (_: IllegalArgumentException) {
      // Already unregistered.
    }
    registered = false
    seenInitial = false
  }
}
