import Foundation
import Network

/// Watches iOS network interface transitions (Wi-Fi <-> cellular) and prompts `HigFeed`
/// to re-establish its WebSocket immediately rather than waiting on silent TCP timeouts.
final class HigNetworkMonitor {
  private static let queueKey = DispatchSpecificKey<UInt8>()
  private let monitor = NWPathMonitor()
  private let queue: DispatchQueue
  private var stopped = false
  private var lastStatus: NWPath.Status?
  private var lastInterfaces: Set<NWInterface.InterfaceType> = []
  private let onChange: () -> Void

  init(onChange: @escaping () -> Void) {
    self.onChange = onChange
    let q = DispatchQueue(label: "com.bloxwap.hig.network", qos: .utility)
    q.setSpecific(key: Self.queueKey, value: 1)
    self.queue = q
  }

  func start() {
    monitor.pathUpdateHandler = { [weak self] path in
      guard let self, !self.stopped else { return }
      let interfaces = Set(path.availableInterfaces.map(\.type))
      defer {
        self.lastStatus = path.status
        self.lastInterfaces = interfaces
      }
      guard self.lastStatus != nil else { return }
      if path.status == .satisfied && (self.lastStatus != .satisfied || self.lastInterfaces != interfaces) {
        self.onChange()
      }
    }
    monitor.start(queue: queue)
  }

  func stop() {
    monitor.cancel()
    if DispatchQueue.getSpecific(key: Self.queueKey) != nil {
      stopped = true
    } else {
      queue.sync {
        self.stopped = true
      }
    }
  }
}
