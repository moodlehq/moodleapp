// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CapacitorPluginMoodleApp",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "CapacitorPluginMoodleapp",
            targets: ["BrowserLauncherPlugin", "DiskSpacePlugin", "PreventOverridePlugin", "SecureStoragePlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../node_modules/@capacitor/ios")
    ],
    targets: [
        .target(
            name: "BrowserLauncherPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/BrowserLauncherPlugin"),
        .target(
            name: "DiskSpacePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/DiskSpacePlugin"),
        .target(
            name: "PreventOverridePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/PreventOverridePlugin"),
        .target(
            name: "SecureStoragePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/SecureStoragePlugin")
    ]
)
