import Foundation
import Network

/// Watches iOS network interface transitions (Wi-Fi <-> cellular) and prompts `HigFeed`
/// to re-establish its WebSocket immediately rather than waiting on silent TCP timeouts.
final class HigNetworkMonitor {
  private let monitor = NWPathMonitor()
  private let queue = DispatchQueue(label: "com.bloxwap.hig.network", qos: .utility)
  private var lastStatus: NWPath.Status?
  private var lastInterfaces: Set<NWInterface.InterfaceType> = []
  private let onChange: () -> Void

  init(onChange: @escaping () -> Void) {
    self.onChange = onChange
  }

  func start() {
    monitor.pathUpdateHandler = { [weak self] path in
      guard let self else { return }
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
  }
}
