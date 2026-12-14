import SwiftUI
import Capacitor

struct CapacitorView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> MoodleBridgeViewController {
        MoodleBridgeViewController()
    }

    func updateUIViewController(_ vc: MoodleBridgeViewController, context: Context) {}
}
